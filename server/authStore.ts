import crypto from 'crypto';
import QRCode from 'qrcode';
import type {
  AuthSession,
  InviteRecord,
  PanelUserSummary,
  SecuritySettings,
} from '../src/types/intercom';

interface StoredPanelUser extends PanelUserSummary {
  passwordSalt: string;
  passwordHashHex: string;
}

interface StoredInvite extends InviteRecord {
  tokenHashHex: string;
}

const SESSION_SECRET =
  process.env.KORSAK_SESSION_SECRET && process.env.KORSAK_SESSION_SECRET.length >= 16
    ? process.env.KORSAK_SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const DEFAULT_TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const users = new Map<string, StoredPanelUser>();
const invites = new Map<string, StoredInvite>();
const revokedTokens = new Set<string>();

let securitySettings: SecuritySettings = {
  requirePanelAuth: false, // Off by default in local preview; operators can enable with 1 click after adding users
  requireEncryptedExternal: true,
  enableControlEnvelopeEncryption: true,
  tunnelMode: 'cloudflare-tunnel',
  publicExternalUrl: process.env.KORSAK_PUBLIC_URL || process.env.APP_URL || '',
  turnServerUrl: process.env.KORSAK_TURN_URL || 'turns:turn.your-studio.example:443?transport=tcp',
  turnTlsPort: 443,
};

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
  role?: 'operator' | 'admin';
}): { ok: true; user: PanelUserSummary } | { ok: false; error: string } {
  const username = params.username.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return { ok: false, error: 'Username must be 3–32 characters (letters, numbers, ., _, -).' };
  }
  if (!params.password || params.password.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }
  for (const existing of users.values()) {
    if (existing.username === username) {
      return { ok: false, error: `Username "${username}" already exists.` };
    }
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHashHex = hashPassword(params.password, salt);
  const id = crypto.randomUUID();
  const user: StoredPanelUser = {
    id,
    username,
    displayName: (params.displayName || username).trim().slice(0, 60),
    allowedPanelIds: Array.isArray(params.allowedPanelIds) ? params.allowedPanelIds.slice(0, 32) : [],
    role: params.role === 'admin' ? 'admin' : 'operator',
    createdAt: Date.now(),
    passwordSalt: salt,
    passwordHashHex,
  };
  users.set(id, user);
  return { ok: true, user: toSummary(user) };
}

export function deletePanelUser(userId: string): boolean {
  return users.delete(userId);
}

export function authenticatePanelUser(
  usernameRaw: string,
  passwordRaw: string,
  isEncryptedTransport: boolean
): { ok: true; session: AuthSession } | { ok: false; error: string } {
  const username = usernameRaw.trim().toLowerCase();
  let matched: StoredPanelUser | undefined;
  for (const u of users.values()) {
    if (u.username === username) {
      matched = u;
      break;
    }
  }
  if (!matched || !verifyPassword(passwordRaw, matched.passwordSalt, matched.passwordHashHex)) {
    return { ok: false, error: 'Invalid username or password.' };
  }
  matched.lastLoginAt = Date.now();
  const expiresAt = Date.now() + DEFAULT_TOKEN_TTL_MS;
  const payload = { sub: matched.id, u: matched.username, exp: expiresAt, jti: crypto.randomUUID() };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = signPayload(payloadB64);
  return {
    ok: true,
    session: {
      token: `${payloadB64}.${sig}`,
      user: toSummary(matched),
      expiresAt,
      encryptedTransport: isEncryptedTransport,
    },
  };
}

export function verifySessionToken(token: string | undefined | null): PanelUserSummary | null {
  if (!token || typeof token !== 'string') return null;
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
      exp: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    const user = users.get(parsed.sub);
    return user ? toSummary(user) : null;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string) {
  if (token) revokedTokens.add(token);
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
    label: params.label.trim().slice(0, 60) || `Panel ${params.panelId.toUpperCase()}`,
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
