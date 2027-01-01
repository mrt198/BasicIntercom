import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import {
  type AuthSession,
  type InviteRecord,
  type LdapConfig,
  type LdapRoleMapping,
  type PanelUserSummary,
  type SecuritySettings,
  type UserPermissions,
  type UserRole,
  createEmptyPermissions,
  createPermissionsForRole,
} from '../src/types/intercom';
import { authenticateViaLdap, testLdapConnection, validateLdapUrl } from './ldapClient';

interface StoredPanelUser extends PanelUserSummary {
  passwordSalt: string;
  passwordHashHex: string;
  passwordVersion: number;
  mustChangePassword: boolean;
}

interface StoredInvite extends InviteRecord {
  tokenHashHex: string;
}

const SESSION_SECRET =
  process.env.KORSAK_SESSION_SECRET && process.env.KORSAK_SESSION_SECRET.length >= 16
    ? process.env.KORSAK_SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const DEFAULT_TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_USERS = 200;
const MAX_INVITES = 200;
const MAX_LDAP_MAPPINGS = 200;
const MAX_REVOKED_TOKENS = 5000;
const MAX_LDAP_SESSIONS = 500;
const LOGIN_WINDOW_MS = 60_000;
const MAX_LOGIN_ATTEMPTS_PER_WINDOW = 10;

const AUTH_STORE_DIR = path.resolve(process.cwd(), 'data');
const AUTH_STORE_FILE = path.join(AUTH_STORE_DIR, 'auth-store.json');

interface PersistedAuthStore {
  version: 1;
  users: StoredPanelUser[];
  securitySettings?: Partial<SecuritySettings>;
  ldapConfig?: Partial<LdapConfig>;
  ldapMappings?: LdapRoleMapping[];
}

function saveAuthStore(): void {
  try {
    if (!fs.existsSync(AUTH_STORE_DIR)) {
      fs.mkdirSync(AUTH_STORE_DIR, { recursive: true, mode: 0o700 });
    }
    const safeLdap: Partial<LdapConfig> = { ...ldapConfig };
    delete (safeLdap as { bindPasswordSet?: boolean }).bindPasswordSet;
    const payload: PersistedAuthStore = {
      version: 1,
      users: Array.from(users.values()),
      securitySettings: { ...securitySettings },
      ldapConfig: safeLdap,
      ldapMappings: Array.from(ldapMappings.values()),
    };
    const tmpPath = `${AUTH_STORE_FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, AUTH_STORE_FILE);
  } catch (err) {
    console.warn('[auth-store] Failed to persist auth store:', err instanceof Error ? err.message : err);
  }
}

function loadAuthStore(): boolean {
  try {
    if (!fs.existsSync(AUTH_STORE_FILE)) return false;
    const raw = JSON.parse(fs.readFileSync(AUTH_STORE_FILE, 'utf8')) as PersistedAuthStore;
    if (!raw || !Array.isArray(raw.users)) return false;
    let loadedUsers = 0;
    for (const u of raw.users) {
      if (
        !u ||
        typeof u.id !== 'string' ||
        typeof u.username !== 'string' ||
        typeof u.passwordSalt !== 'string' ||
        typeof u.passwordHashHex !== 'string'
      ) {
        continue;
      }
      const nr = normalizeRole(u.role);
      users.set(u.id, {
        ...u,
        username: u.username.toLowerCase(),
        role: nr,
        permissions: sanitizePermissions(u.permissions, nr),
        allowedPanelIds: Array.isArray(u.allowedPanelIds) ? u.allowedPanelIds : [],
        passwordVersion: typeof u.passwordVersion === 'number' && u.passwordVersion >= 1 ? u.passwordVersion : 1,
        mustChangePassword: Boolean(u.mustChangePassword),
        source: 'local',
      });
      loadedUsers++;
    }
    if (raw.securitySettings && typeof raw.securitySettings === 'object') {
      const p = raw.securitySettings;
      if (typeof p.requirePanelAuth === 'boolean') securitySettings.requirePanelAuth = p.requirePanelAuth;
      if (typeof p.requireEncryptedExternal === 'boolean') securitySettings.requireEncryptedExternal = p.requireEncryptedExternal;
      if (typeof p.enableControlEnvelopeEncryption === 'boolean') securitySettings.enableControlEnvelopeEncryption = p.enableControlEnvelopeEncryption;
      if (p.tunnelMode === 'cloudflare-tunnel' || p.tunnelMode === 'tailscale-vpn' || p.tunnelMode === 'direct-tls-turn' || p.tunnelMode === 'wireguard') {
        securitySettings.tunnelMode = p.tunnelMode;
      }
      if (typeof p.publicExternalUrl === 'string' && p.publicExternalUrl.trim()) {
        securitySettings.publicExternalUrl = sanitizeBaseUrl(p.publicExternalUrl);
      }
      if (typeof p.turnServerUrl === 'string') {
        securitySettings.turnServerUrl = p.turnServerUrl;
      }
      if (typeof p.turnTlsPort === 'number' && p.turnTlsPort >= 1 && p.turnTlsPort <= 65535) {
        securitySettings.turnTlsPort = Math.round(p.turnTlsPort);
      }
    }
    if (raw.ldapConfig && typeof raw.ldapConfig === 'object') {
      ldapConfig = {
        ...ldapConfig,
        ...raw.ldapConfig,
        bindPasswordSet: Boolean(ldapBindPassword),
      };
    }
    if (Array.isArray(raw.ldapMappings)) {
      for (const m of raw.ldapMappings) {
        if (m && typeof m.id === 'string' && typeof m.identifier === 'string') {
          ldapMappings.set(m.id, m);
        }
      }
    }
    return loadedUsers > 0;
  } catch (err) {
    console.warn('[auth-store] Failed to load auth store:', err instanceof Error ? err.message : err);
    return false;
  }
}

const users = new Map<string, StoredPanelUser>();
const invites = new Map<string, StoredInvite>();
const revokedTokens = new Set<string>();
const loginAttempts = new Map<string, number[]>();
const ldapSessions = new Map<string, { user: PanelUserSummary; expiresAt: number }>();
const ldapMappings = new Map<string, LdapRoleMapping>();

let securitySettings: SecuritySettings = {
  requirePanelAuth: true, // Enabled by default so users must sign in on first access
  requireEncryptedExternal: true,
  enableControlEnvelopeEncryption: true,
  tunnelMode: 'cloudflare-tunnel',
  publicExternalUrl: process.env.KORSAK_PUBLIC_URL || process.env.APP_URL || '',
  turnServerUrl: process.env.KORSAK_TURN_URL || 'turns:turn.your-studio.example:443?transport=tcp',
  turnTlsPort: 443,
};

let ldapBindPassword: string = process.env.KORSAK_LDAP_BIND_PASSWORD || '';

let ldapConfig: LdapConfig = {
  enabled: false,
  url: '',
  startTls: false,
  rejectUnauthorized: true,
  baseDn: 'dc=studio,dc=example,dc=com',
  bindDn: '',
  bindPasswordSet: Boolean(ldapBindPassword),
  userSearchBase: 'ou=users,dc=studio,dc=example,dc=com',
  userFilter: '(uid={{username}})',
  groupSearchBase: 'ou=groups,dc=studio,dc=example,dc=com',
  groupFilter: '(|(member={{dn}})(memberUid={{username}}))',
  defaultRole: 'user',
};

function sanitizeStr(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
}

export function normalizeRole(raw: unknown): UserRole {
  if (raw === 'admin' || raw === 'config' || raw === 'user' || raw === 'custom') return raw;
  if (raw === 'operator') return 'user';
  return 'user';
}

export function sanitizePermissions(raw: unknown, fallbackRole: UserRole = 'user'): UserPermissions {
  const base =
    fallbackRole === 'admin' || fallbackRole === 'config' || fallbackRole === 'user'
      ? createPermissionsForRole(fallbackRole)
      : createEmptyPermissions();
  if (!raw || typeof raw !== 'object') return base;
  const p = raw as Partial<Record<keyof UserPermissions, unknown>>;
  return {
    panelOperate: typeof p.panelOperate === 'boolean' ? p.panelOperate : base.panelOperate,
    panelLayouts: typeof p.panelLayouts === 'boolean' ? p.panelLayouts : base.panelLayouts,
    panelTypes: typeof p.panelTypes === 'boolean' ? p.panelTypes : base.panelTypes,
    dsp: typeof p.dsp === 'boolean' ? p.dsp : base.dsp,
    ifb: typeof p.ifb === 'boolean' ? p.ifb : base.ifb,
    channels: typeof p.channels === 'boolean' ? p.channels : base.channels,
    routing: typeof p.routing === 'boolean' ? p.routing : base.routing,
    aes67: typeof p.aes67 === 'boolean' ? p.aes67 : base.aes67,
    configs: typeof p.configs === 'boolean' ? p.configs : base.configs,
    systemOptions: typeof p.systemOptions === 'boolean' ? p.systemOptions : base.systemOptions,
    accessControl: typeof p.accessControl === 'boolean' ? p.accessControl : base.accessControl,
  };
}

export function mergePermissions(a: UserPermissions, b: UserPermissions): UserPermissions {
  return {
    panelOperate: a.panelOperate || b.panelOperate,
    panelLayouts: a.panelLayouts || b.panelLayouts,
    panelTypes: a.panelTypes || b.panelTypes,
    dsp: a.dsp || b.dsp,
    ifb: a.ifb || b.ifb,
    channels: a.channels || b.channels,
    routing: a.routing || b.routing,
    aes67: a.aes67 || b.aes67,
    configs: a.configs || b.configs,
    systemOptions: a.systemOptions || b.systemOptions,
    accessControl: a.accessControl || b.accessControl,
  };
}

export function deriveRoleLabel(perms: UserPermissions): UserRole {
  const presets: Array<'admin' | 'config' | 'user'> = ['admin', 'config', 'user'];
  for (const r of presets) {
    const p = createPermissionsForRole(r);
    const matches = (Object.keys(p) as Array<keyof UserPermissions>).every((k) => p[k] === perms[k]);
    if (matches) return r;
  }
  return 'custom';
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function verifyPassword(password: string, saltHex: string, expectedHashHex: string): boolean {
  const actual = Buffer.from(hashPassword(password, saltHex), 'hex');
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function signPayload(payloadB64: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function toSummary(u: StoredPanelUser): PanelUserSummary {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    allowedPanelIds: [...u.allowedPanelIds],
    role: u.role,
    permissions: { ...u.permissions },
    source: 'local',
    mustChangePassword: Boolean(u.mustChangePassword),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
}

export function sanitizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getSecuritySettings(): SecuritySettings {
  return { ...securitySettings };
}

export function updateSecuritySettings(patch: Partial<SecuritySettings>): SecuritySettings {
  if (typeof patch.requirePanelAuth === 'boolean') {
    securitySettings.requirePanelAuth = patch.requirePanelAuth;
  }
  if (typeof patch.requireEncryptedExternal === 'boolean') {
    securitySettings.requireEncryptedExternal = patch.requireEncryptedExternal;
  }
  if (typeof patch.enableControlEnvelopeEncryption === 'boolean') {
    securitySettings.enableControlEnvelopeEncryption = patch.enableControlEnvelopeEncryption;
  }
  if (
    patch.tunnelMode === 'cloudflare-tunnel' ||
    patch.tunnelMode === 'tailscale-vpn' ||
    patch.tunnelMode === 'direct-tls-turn' ||
    patch.tunnelMode === 'wireguard'
  ) {
    securitySettings.tunnelMode = patch.tunnelMode;
  }
  if (typeof patch.publicExternalUrl === 'string') {
    const clean = patch.publicExternalUrl.trim() ? sanitizeBaseUrl(patch.publicExternalUrl) : '';
    securitySettings.publicExternalUrl = clean;
  }
  if (typeof patch.turnServerUrl === 'string') {
    const val = patch.turnServerUrl.trim();
    if (!val || val.startsWith('turns:') || val.startsWith('turn:') || val.startsWith('stuns:') || val.startsWith('stun:')) {
      securitySettings.turnServerUrl = val;
    }
  }
  if (typeof patch.turnTlsPort === 'number' && patch.turnTlsPort >= 1 && patch.turnTlsPort <= 65535) {
    securitySettings.turnTlsPort = Math.round(patch.turnTlsPort);
  }
  saveAuthStore();
  return getSecuritySettings();
}

export function listPanelUsers(): PanelUserSummary[] {
  return Array.from(users.values()).map(toSummary);
}

export function hasAnyUsers(): boolean {
  return users.size > 0;
}

export function createPanelUser(params: {
  username: string;
  password: string;
  displayName?: string;
  allowedPanelIds?: string[];
  role?: string;
  permissions?: Partial<UserPermissions>;
}): { ok: true; user: PanelUserSummary } | { ok: false; error: string } {
  if (users.size >= MAX_USERS) {
    return { ok: false, error: `Maximum account limit (${MAX_USERS}) reached.` };
  }
  const username = params.username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return { ok: false, error: 'Username must be 3–32 characters (letters, numbers, ., _, -).' };
  }
  if (!params.password || params.password.length < 8 || params.password.length > 256) {
    return { ok: false, error: 'Password must be 8–256 characters long.' };
  }
  for (const existing of users.values()) {
    if (existing.username === username) {
      return { ok: false, error: `Username "${username}" already exists.` };
    }
  }

  const baseRole = normalizeRole(params.role);
  const permissions = params.permissions
    ? sanitizePermissions(params.permissions, baseRole)
    : baseRole === 'admin' || baseRole === 'config' || baseRole === 'user'
    ? createPermissionsForRole(baseRole)
    : createPermissionsForRole('user');
  const finalRole = deriveRoleLabel(permissions);

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHashHex = hashPassword(params.password, salt);
  const id = crypto.randomUUID();
  const user: StoredPanelUser = {
    id,
    username,
    displayName: sanitizeStr(params.displayName || username, 60, username),
    allowedPanelIds: Array.isArray(params.allowedPanelIds)
      ? params.allowedPanelIds.filter((s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(s)).slice(0, 64)
      : [],
    role: finalRole,
    permissions,
    source: 'local',
    mustChangePassword: false,
    passwordVersion: 1,
    createdAt: Date.now(),
    passwordSalt: salt,
    passwordHashHex,
  };
  users.set(id, user);
  saveAuthStore();
  return { ok: true, user: toSummary(user) };
}

export function updatePanelUser(
  userId: string,
  patch: {
    displayName?: string;
    password?: string;
    allowedPanelIds?: string[];
    role?: string;
    permissions?: Partial<UserPermissions>;
    mustChangePassword?: boolean;
  }
): { ok: true; user: PanelUserSummary } | { ok: false; error: string } {
  const user = users.get(userId);
  if (!user) return { ok: false, error: 'User not found.' };

  if (typeof patch.displayName === 'string') {
    user.displayName = sanitizeStr(patch.displayName, 60, user.username);
  }
  if (typeof patch.password === 'string' && patch.password.length > 0) {
    if (patch.password.length < 8 || patch.password.length > 256) {
      return { ok: false, error: 'Password must be 8–256 characters long.' };
    }
    const salt = crypto.randomBytes(16).toString('hex');
    user.passwordSalt = salt;
    user.passwordHashHex = hashPassword(patch.password, salt);
    user.passwordVersion += 1;
    user.mustChangePassword = patch.mustChangePassword ?? true;
  } else if (typeof patch.mustChangePassword === 'boolean') {
    user.mustChangePassword = patch.mustChangePassword;
  }
  if (Array.isArray(patch.allowedPanelIds)) {
    user.allowedPanelIds = patch.allowedPanelIds
      .filter((s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(s))
      .slice(0, 64);
  }
  if (patch.permissions) {
    user.permissions = sanitizePermissions(patch.permissions, patch.role ? normalizeRole(patch.role) : user.role);
    user.role = deriveRoleLabel(user.permissions);
  } else if (patch.role) {
    const nr = normalizeRole(patch.role);
    if (nr === 'admin' || nr === 'config' || nr === 'user') {
      user.permissions = createPermissionsForRole(nr);
      user.role = nr;
    }
  }
  saveAuthStore();
  return { ok: true, user: toSummary(user) };
}

export function changeOwnPassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  isEncryptedTransport: boolean
): { ok: true; session: AuthSession } | { ok: false; error: string } {
  const user = users.get(userId);
  if (!user) return { ok: false, error: 'Password changes are only available for local accounts.' };

  if (!currentPassword || !verifyPassword(currentPassword.slice(0, 256), user.passwordSalt, user.passwordHashHex)) {
    return { ok: false, error: 'Current password is incorrect.' };
  }
  const cleanNew = String(newPassword || '');
  if (cleanNew.length < 8 || cleanNew.length > 256) {
    return { ok: false, error: 'New password must be 8–256 characters long.' };
  }
  if (cleanNew === currentPassword) {
    return { ok: false, error: 'New password must be different from your current password.' };
  }
  if (cleanNew.toLowerCase() === user.username.toLowerCase()) {
    return { ok: false, error: 'New password cannot match your username.' };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  user.passwordSalt = salt;
  user.passwordHashHex = hashPassword(cleanNew, salt);
  user.passwordVersion += 1;
  user.mustChangePassword = false;
  saveAuthStore();
  return { ok: true, session: issueToken(toSummary(user), isEncryptedTransport, user.passwordVersion) };
}

function seedDefaultUsers() {
  const defaults: Array<{
    username: string;
    password: string;
    displayName: string;
    role: 'admin' | 'config' | 'user';
  }> = [
    { username: 'admin', password: process.env.KORSAK_DEFAULT_ADMIN_PASSWORD || 'admin', displayName: 'Administrator', role: 'admin' },
    { username: 'config', password: process.env.KORSAK_DEFAULT_CONFIG_PASSWORD || 'config', displayName: 'Configuration Engineer', role: 'config' },
    { username: 'user', password: process.env.KORSAK_DEFAULT_USER_PASSWORD || 'user', displayName: 'Panel User', role: 'user' },
  ];
  for (const d of defaults) {
    const exists = Array.from(users.values()).some((u) => u.username === d.username);
    if (exists) continue;
    const salt = crypto.randomBytes(16).toString('hex');
    const id = `default-${d.username}`;
    users.set(id, {
      id,
      username: d.username,
      displayName: d.displayName,
      allowedPanelIds: [],
      role: d.role,
      permissions: createPermissionsForRole(d.role),
      source: 'local',
      mustChangePassword: true,
      passwordVersion: 1,
      createdAt: Date.now(),
      passwordSalt: salt,
      passwordHashHex: hashPassword(d.password, salt),
    });
  }
}

const loadedExistingAuth = loadAuthStore();
if (!loadedExistingAuth) {
  seedDefaultUsers();
  saveAuthStore();
}

export function deletePanelUser(userId: string): boolean {
  const deleted = users.delete(userId);
  if (deleted) saveAuthStore();
  return deleted;
}

// --- LDAP Configuration & User/Group Role Mappings ---

export function getLdapConfig(): LdapConfig {
  return {
    ...ldapConfig,
    bindPasswordSet: Boolean(ldapBindPassword),
  };
}

export function updateLdapConfig(
  patch: Partial<LdapConfig> & { bindPassword?: string; clearBindPassword?: boolean }
): { ok: true; config: LdapConfig } | { ok: false; error: string } {
  const next: LdapConfig = { ...ldapConfig };
  if (typeof patch.url === 'string') {
    const trimmed = patch.url.trim();
    if (trimmed) {
      const check = validateLdapUrl(trimmed);
      if (!check.ok) return { ok: false, error: check.error };
      next.url = check.normalized;
    } else {
      next.url = '';
    }
  }
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
  if (typeof patch.startTls === 'boolean') next.startTls = patch.startTls;
  if (typeof patch.rejectUnauthorized === 'boolean') next.rejectUnauthorized = patch.rejectUnauthorized;
  if (typeof patch.baseDn === 'string') next.baseDn = sanitizeStr(patch.baseDn, 200);
  if (typeof patch.bindDn === 'string') next.bindDn = sanitizeStr(patch.bindDn, 200);
  if (typeof patch.userSearchBase === 'string') next.userSearchBase = sanitizeStr(patch.userSearchBase, 200);
  if (typeof patch.userFilter === 'string') next.userFilter = sanitizeStr(patch.userFilter, 160, '(uid={{username}})');
  if (typeof patch.groupSearchBase === 'string') next.groupSearchBase = sanitizeStr(patch.groupSearchBase, 200);
  if (typeof patch.groupFilter === 'string') {
    next.groupFilter = sanitizeStr(patch.groupFilter, 200, '(|(member={{dn}})(memberUid={{username}}))');
  }
  if (
    patch.defaultRole === 'none' ||
    patch.defaultRole === 'user' ||
    patch.defaultRole === 'config' ||
    patch.defaultRole === 'admin'
  ) {
    next.defaultRole = patch.defaultRole;
  }

  if (patch.clearBindPassword) {
    ldapBindPassword = '';
  } else if (typeof patch.bindPassword === 'string' && patch.bindPassword.length > 0) {
    ldapBindPassword = patch.bindPassword.slice(0, 256);
  }

  next.bindPasswordSet = Boolean(ldapBindPassword);
  ldapConfig = next;
  saveAuthStore();
  return { ok: true, config: getLdapConfig() };
}

export async function runLdapConnectionTest() {
  return testLdapConnection(getLdapConfig(), ldapBindPassword);
}

export function listLdapMappings(): LdapRoleMapping[] {
  return Array.from(ldapMappings.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export function createLdapMapping(params: {
  matchType: 'user' | 'group';
  identifier: string;
  label?: string;
  role?: string;
  permissions?: Partial<UserPermissions>;
  allowedPanelIds?: string[];
}): { ok: true; mapping: LdapRoleMapping } | { ok: false; error: string } {
  if (ldapMappings.size >= MAX_LDAP_MAPPINGS) {
    return { ok: false, error: `Maximum of ${MAX_LDAP_MAPPINGS} LDAP mappings reached.` };
  }
  const matchType = params.matchType === 'group' ? 'group' : 'user';
  const identifier = sanitizeStr(params.identifier, 200);
  if (!identifier) {
    return { ok: false, error: 'Enter an LDAP username, DN, or group CN/DN.' };
  }
  const baseRole = normalizeRole(params.role);
  const permissions = params.permissions
    ? sanitizePermissions(params.permissions, baseRole)
    : baseRole === 'admin' || baseRole === 'config' || baseRole === 'user'
    ? createPermissionsForRole(baseRole)
    : createPermissionsForRole('user');
  const mapping: LdapRoleMapping = {
    id: crypto.randomUUID(),
    matchType,
    identifier,
    label: sanitizeStr(params.label || identifier, 64, identifier),
    role: deriveRoleLabel(permissions),
    permissions,
    allowedPanelIds: Array.isArray(params.allowedPanelIds)
      ? params.allowedPanelIds.filter((s) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(s)).slice(0, 64)
      : [],
    createdAt: Date.now(),
  };
  ldapMappings.set(mapping.id, mapping);
  saveAuthStore();
  return { ok: true, mapping };
}

export function deleteLdapMapping(id: string): boolean {
  const deleted = ldapMappings.delete(id);
  if (deleted) saveAuthStore();
  return deleted;
}

function resolveLdapAccess(username: string, userDn: string, groups: string[]): {
  role: UserRole;
  permissions: UserPermissions;
  allowedPanelIds: string[];
} | null {
  const userLower = username.toLowerCase();
  const dnLower = userDn.toLowerCase();
  const groupsLower = new Set(groups.map((g) => g.toLowerCase()));

  let matchedAny = false;
  let merged = createEmptyPermissions();
  const panelSet = new Set<string>();

  for (const m of ldapMappings.values()) {
    const idLower = m.identifier.toLowerCase();
    const isMatch =
      (m.matchType === 'user' && (idLower === userLower || idLower === dnLower)) ||
      (m.matchType === 'group' && groupsLower.has(idLower));
    if (isMatch) {
      matchedAny = true;
      merged = mergePermissions(merged, m.permissions);
      m.allowedPanelIds.forEach((pid) => panelSet.add(pid));
    }
  }

  if (matchedAny) {
    return {
      role: deriveRoleLabel(merged),
      permissions: merged,
      allowedPanelIds: Array.from(panelSet),
    };
  }

  if (ldapConfig.defaultRole === 'none') {
    return null;
  }
  const defPerms = createPermissionsForRole(ldapConfig.defaultRole);
  return {
    role: ldapConfig.defaultRole,
    permissions: defPerms,
    allowedPanelIds: [],
  };
}

function issueToken(user: PanelUserSummary, isEncryptedTransport: boolean, passwordVersion = 1): AuthSession {
  const now = Date.now();
  const expiresAt = now + DEFAULT_TOKEN_TTL_MS;
  const jti = crypto.randomUUID();
  const payload = {
    sub: user.id,
    u: user.username,
    src: user.source || 'local',
    pv: passwordVersion,
    exp: expiresAt,
    jti,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = signPayload(payloadB64);

  if (user.source === 'ldap') {
    if (ldapSessions.size >= MAX_LDAP_SESSIONS) {
      const firstKey = ldapSessions.keys().next().value;
      if (firstKey) ldapSessions.delete(firstKey);
    }
    ldapSessions.set(user.id, { user, expiresAt });
  }

  return {
    token: `${payloadB64}.${sig}`,
    user,
    expiresAt,
    encryptedTransport: isEncryptedTransport,
  };
}

export async function authenticatePanelUser(
  usernameRaw: string,
  passwordRaw: string,
  isEncryptedTransport: boolean,
  clientKey = 'unknown'
): Promise<{ ok: true; session: AuthSession } | { ok: false; error: string }> {
  const now = Date.now();
  const rateKey = `${clientKey}:${String(usernameRaw || '').trim().toLowerCase().slice(0, 32)}`;
  const recent = (loginAttempts.get(rateKey) || []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  if (recent.length >= MAX_LOGIN_ATTEMPTS_PER_WINDOW) {
    return { ok: false, error: 'Too many sign-in attempts. Please wait a minute and try again.' };
  }

  const username = String(usernameRaw || '').trim().toLowerCase();
  const password = String(passwordRaw || '').slice(0, 256);
  let matched: StoredPanelUser | undefined;
  for (const u of users.values()) {
    if (u.username === username) {
      matched = u;
      break;
    }
  }
  if (matched && verifyPassword(password, matched.passwordSalt, matched.passwordHashHex)) {
    loginAttempts.delete(rateKey);
    matched.lastLoginAt = now;
    return {
      ok: true,
      session: issueToken(toSummary(matched), isEncryptedTransport, matched.passwordVersion),
    };
  }

  // Fallback to LDAP directory authentication when enabled
  if (ldapConfig.enabled && ldapConfig.url) {
    const ldapRes = await authenticateViaLdap(getLdapConfig(), ldapBindPassword, username, password);
    if (ldapRes.ok) {
      const access = resolveLdapAccess(username, ldapRes.userDn, ldapRes.groups);
      if (!access) {
        return { ok: false, error: 'Your LDAP account is not assigned to any Korsak access role.' };
      }
      loginAttempts.delete(rateKey);
      const summary: PanelUserSummary = {
        id: `ldap:${crypto.createHash('sha256').update(ldapRes.userDn).digest('hex').slice(0, 20)}`,
        username,
        displayName: ldapRes.displayName,
        allowedPanelIds: access.allowedPanelIds,
        role: access.role,
        permissions: access.permissions,
        source: 'ldap',
        ldapDn: ldapRes.userDn,
        ldapGroups: ldapRes.groups,
        createdAt: now,
        lastLoginAt: now,
      };
      return { ok: true, session: issueToken(summary, isEncryptedTransport) };
    }
  }

  recent.push(now);
  loginAttempts.set(rateKey, recent);
  if (loginAttempts.size > 1000) loginAttempts.clear();
  return { ok: false, error: 'Invalid username or password.' };
}

export function verifySessionToken(token: string | undefined | null): PanelUserSummary | null {
  if (!token || typeof token !== 'string' || token.length > 2048) return null;
  if (revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = signPayload(payloadB64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      sub: string;
      src?: string;
      pv?: number;
      exp: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (parsed.src === 'ldap') {
      const entry = ldapSessions.get(parsed.sub);
      if (!entry || Date.now() > entry.expiresAt) return null;
      return { ...entry.user, permissions: { ...entry.user.permissions } };
    }
    const user = users.get(parsed.sub);
    if (!user) return null;
    if (typeof parsed.pv === 'number' && parsed.pv !== user.passwordVersion) return null;
    return toSummary(user);
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string) {
  if (!token || token.length > 2048) return;
  if (revokedTokens.size >= MAX_REVOKED_TOKENS) {
    const first = revokedTokens.values().next().value;
    if (first) revokedTokens.delete(first);
  }
  revokedTokens.add(token);
}

export function listInvites(): InviteRecord[] {
  return Array.from(invites.values())
    .map(({ tokenHashHex: _omit, ...rest }) => rest)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function createInvite(params: {
  panelId: string;
  label: string;
  baseUrl: string;
  ttlHours: number;
  usernameHint?: string;
  recipientEmail?: string;
}): Promise<{ ok: true; invite: InviteRecord } | { ok: false; error: string }> {
  const safeBase = sanitizeBaseUrl(params.baseUrl);
  if (!safeBase) {
    return { ok: false, error: 'Please enter a valid https:// or http:// server URL.' };
  }
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(params.panelId)) {
    return { ok: false, error: 'Invalid panel ID format.' };
  }
  if (invites.size >= MAX_INVITES) {
    return { ok: false, error: `Maximum active invite limit (${MAX_INVITES}) reached. Revoke old invites first.` };
  }
  const ttlHours = Math.max(1, Math.min(168, Number(params.ttlHours) || 24));
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  const expiresAt = createdAt + ttlHours * 60 * 60 * 1000;

  // Cryptographically random opaque invite token (never contains user password)
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const url = new URL(safeBase);
  url.searchParams.set('invite', rawToken);
  url.searchParams.set('panel', params.panelId);
  if (params.usernameHint?.trim()) {
    url.searchParams.set('user', params.usernameHint.trim().toLowerCase());
  }
  const inviteUrl = url.toString();

  const qrDataUrl = await QRCode.toDataURL(inviteUrl, {
    width: 280,
    margin: 2,
    color: { dark: '#0b0e11', light: '#f8fafc' },
  });

  const record: StoredInvite = {
    id,
    label: sanitizeStr(params.label, 60, `Panel ${params.panelId.toUpperCase()}`),
    panelId: params.panelId,
    usernameHint: params.usernameHint?.trim().toLowerCase() || undefined,
    recipientEmail: params.recipientEmail?.trim() || undefined,
    inviteUrl,
    qrDataUrl,
    expiresAt,
    createdAt,
    revoked: false,
    tokenHashHex: hashToken(rawToken),
  };

  invites.set(id, record);
  const { tokenHashHex: _omit, ...publicRecord } = record;
  return { ok: true, invite: publicRecord };
}

export function verifyInviteToken(rawToken: string): {
  valid: boolean;
  panelId?: string;
  label?: string;
  usernameHint?: string;
  expiresAt?: number;
  reason?: string;
} {
  if (!rawToken || typeof rawToken !== 'string') {
    return { valid: false, reason: 'Missing invite token.' };
  }
  const candidateHash = Buffer.from(hashToken(rawToken), 'hex');
  for (const inv of invites.values()) {
    const storedHash = Buffer.from(inv.tokenHashHex, 'hex');
    if (storedHash.length === candidateHash.length && crypto.timingSafeEqual(storedHash, candidateHash)) {
      if (inv.revoked) return { valid: false, reason: 'This invite has been revoked.' };
      if (Date.now() > inv.expiresAt) return { valid: false, reason: 'This invite has expired.' };
      return {
        valid: true,
        panelId: inv.panelId,
        label: inv.label,
        usernameHint: inv.usernameHint,
        expiresAt: inv.expiresAt,
      };
    }
  }
  return { valid: false, reason: 'Invite link not recognized or server restarted.' };
}

export function revokeInvite(inviteId: string): boolean {
  const inv = invites.get(inviteId);
  if (!inv) return false;
  inv.revoked = true;
  return true;
}
