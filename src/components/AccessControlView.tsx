import { useEffect, useState } from 'react';
import {
  Check,
  KeyRound,
  Lock,
  Plus,
  Server,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  AlertTriangle,
  Edit3,
  X,
} from 'lucide-react';
import {
  type IntercomState,
  type LdapConfig,
  type LdapRoleMapping,
  type PanelUserSummary,
  type SecuritySettings,
  type UserPermissions,
  type UserRole,
  PERMISSION_META,
  ROLE_PRESETS,
  createPermissionsForRole,
  isPanelPort,
} from '../types/intercom';

interface AccessControlViewProps {
  state: IntercomState;
  authToken?: string | null;
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  config: 'Config',
  user: 'User',
  custom: 'Custom',
};

const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  admin: 'bg-[#f59e0b]/15 border-[#f59e0b]/50 text-[#fde047]',
  config: 'bg-[#38bdf8]/15 border-[#38bdf8]/50 text-[#7dd3fc]',
  user: 'bg-[#22c55e]/15 border-[#22c55e]/50 text-[#86efac]',
  custom: 'bg-[#a78bfa]/15 border-[#a78bfa]/50 text-[#ddd6fe]',
};

const BASE_ROLE_SUMMARY: Array<{ role: 'admin' | 'config' | 'user'; title: string; summary: string }> = [
  {
    role: 'admin',
    title: 'Admin',
    summary: 'Full access to everything: routing, matrix, AES67, configs, ports, restart, users, and LDAP.',
  },
  {
    role: 'config',
    title: 'Config',
    summary: 'Panel types & layouts, DSP, IFB, and channels/4-wires. Routing & crosspoints are blocked.',
  },
  {
    role: 'user',
    title: 'User',
    summary: 'Virtual Panel operation and panel layouts only. No DSP, IFB, channels, routing, or system access.',
  },
];

function PermissionTickGrid({
  permissions,
  onChange,
}: {
  permissions: UserPermissions;
  onChange: (next: UserPermissions) => void;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
      {PERMISSION_META.map((item) => {
        const checked = Boolean(permissions[item.key]);
        return (
          <label
            key={item.key}
            className={`flex items-start gap-2.5 p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
              checked
                ? 'bg-[#1a212a] border-[#f59e0b]/60 text-[#f3f6fa]'
                : 'bg-[#0b0e11] border-[#232a33] text-[#94a3b8] hover:border-[#334155]'
            }`}
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => onChange({ ...permissions, [item.key]: e.target.checked })}
              className="mt-0.5 accent-[#f59e0b] w-3.5 h-3.5 shrink-0 cursor-pointer"
            />
            <div className="min-w-0">
              <div className="font-medium leading-tight">{item.label}</div>
              <div className="text-[11px] text-[#7a8696] leading-snug mt-0.5">{item.description}</div>
            </div>
          </label>
        );
      })}
    </div>
  );
}

export function AccessControlView({ state, authToken }: AccessControlViewProps) {
  const [settings, setSettings] = useState<SecuritySettings | null>(null);
  const [users, setUsers] = useState<PanelUserSummary[]>([]);
  const [ldap, setLdap] = useState<LdapConfig | null>(null);
  const [ldapPasswordInput, setLdapPasswordInput] = useState('');
  const [mappings, setMappings] = useState<LdapRoleMapping[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ldapTestResult, setLdapTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingLdap, setTestingLdap] = useState(false);

  // Add / Edit Local User state
  const panelPorts = state.channels.filter((c) => isPanelPort(c));
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('user');
  const [newPerms, setNewPerms] = useState<UserPermissions>(createPermissionsForRole('user'));
  const [newAllowedPanels, setNewAllowedPanels] = useState<string[]>([]);

  // Add LDAP mapping state
  const [mapMatchType, setMapMatchType] = useState<'group' | 'user'>('group');
  const [mapIdentifier, setMapIdentifier] = useState('');
  const [mapLabel, setMapLabel] = useState('');
  const [mapRole, setMapRole] = useState<UserRole>('config');
  const [mapPerms, setMapPerms] = useState<UserPermissions>(createPermissionsForRole('config'));
  const [mapPanels, setMapPanels] = useState<string[]>([]);

  const authHeaders = (): HeadersInit => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  };

  const flash = (msg: string) => {
    setFeedback(msg);
    setErrorMsg(null);
    window.setTimeout(() => setFeedback(null), 3200);
  };

  const loadAll = async () => {
    try {
      const headers = authToken ? { Authorization: `Bearer ${authToken}` } : undefined;
      const [secR, usrR, ldapR, mapR] = await Promise.all([
        fetch('/api/security', { headers }),
        fetch('/api/users', { headers }),
        fetch('/api/ldap/config', { headers }),
        fetch('/api/ldap/mappings', { headers }),
      ]);
      if (secR.ok) {
        const d = (await secR.json()) as { settings: SecuritySettings };
        setSettings(d.settings);
      }
      if (usrR.ok) {
        const d = (await usrR.json()) as { users: PanelUserSummary[] };
        setUsers(d.users);
      }
      if (ldapR.ok) {
        const d = (await ldapR.json()) as { config: LdapConfig };
        setLdap(d.config);
      }
      if (mapR.ok) {
        const d = (await mapR.json()) as { mappings: LdapRoleMapping[] };
        setMappings(d.mappings);
      }
    } catch {
      setErrorMsg('Unable to load access control settings.');
    }
  };

  useEffect(() => {
    void loadAll();
  }, [authToken]);

  const applyUserPreset = (role: 'admin' | 'config' | 'user') => {
    setNewRole(role);
    setNewPerms(createPermissionsForRole(role));
  };

  const applyMapPreset = (role: 'admin' | 'config' | 'user') => {
    setMapRole(role);
    setMapPerms(createPermissionsForRole(role));
  };

  const resetUserForm = () => {
    setEditingUserId(null);
    setNewUsername('');
    setNewDisplayName('');
    setNewPassword('');
    setNewRole('user');
    setNewPerms(createPermissionsForRole('user'));
    setNewAllowedPanels([]);
  };

  const startEditUser = (u: PanelUserSummary) => {
    setEditingUserId(u.id);
    setNewUsername(u.username);
    setNewDisplayName(u.displayName);
    setNewPassword('');
    setNewRole(u.role);
    setNewPerms({ ...u.permissions });
    setNewAllowedPanels([...u.allowedPanelIds]);
  };

  const handleToggleAuth = async (checked: boolean) => {
    const res = await fetch('/api/security', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ requirePanelAuth: checked }),
    });
    if (res.ok) {
      const d = (await res.json()) as { settings: SecuritySettings };
      setSettings(d.settings);
      flash(checked ? 'Console and panel sign-in is now enforced.' : 'Sign-in requirement disabled for local access.');
    } else {
      setErrorMsg('Could not update authentication toggle.');
    }
  };

  const handleSubmitUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (editingUserId) {
      const res = await fetch(`/api/users/${encodeURIComponent(editingUserId)}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({
          displayName: newDisplayName || newUsername,
          password: newPassword || undefined,
          role: newRole,
          permissions: newPerms,
          allowedPanelIds: newAllowedPanels,
        }),
      });
      const data = (await res.json()) as { user?: PanelUserSummary; error?: string };
      if (!res.ok || !data.user) {
        setErrorMsg(data.error || 'Could not update user.');
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === editingUserId ? data.user! : u)));
      resetUserForm();
      flash(`Updated permissions for "${data.user.username}".`);
      return;
    }

    const res = await fetch('/api/users', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        username: newUsername,
        displayName: newDisplayName || newUsername,
        password: newPassword,
        role: newRole,
        permissions: newPerms,
        allowedPanelIds: newAllowedPanels,
      }),
    });
    const data = (await res.json()) as { user?: PanelUserSummary; error?: string };
    if (!res.ok || !data.user) {
      setErrorMsg(data.error || 'Could not add user.');
      return;
    }
    setUsers((prev) => [...prev, data.user!]);
    resetUserForm();
    flash(`Added user "${data.user.username}" (${ROLE_LABELS[data.user.role]}).`);
  };

  const handleDeleteUser = async (userId: string) => {
    const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok) {
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      if (editingUserId === userId) resetUserForm();
      flash('User deleted.');
    } else {
      setErrorMsg('Could not delete user.');
    }
  };

  const handleSaveLdap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ldap) return;
    setErrorMsg(null);
    setLdapTestResult(null);
    const res = await fetch('/api/ldap/config', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({
        ...ldap,
        bindPassword: ldapPasswordInput || undefined,
      }),
    });
    const data = (await res.json()) as { config?: LdapConfig; error?: string };
    if (!res.ok || !data.config) {
      setErrorMsg(data.error || 'Could not save LDAP settings.');
      return;
    }
    setLdap(data.config);
    setLdapPasswordInput('');
    flash('LDAP directory settings saved.');
  };

  const handleTestLdap = async () => {
    setTestingLdap(true);
    setLdapTestResult(null);
    try {
      const res = await fetch('/api/ldap/test', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = (await res.json()) as { ok: boolean; message: string };
      setLdapTestResult({ ok: Boolean(data.ok), message: data.message || 'LDAP test complete.' });
    } catch {
      setLdapTestResult({ ok: false, message: 'Network error contacting server.' });
    } finally {
      setTestingLdap(false);
    }
  };

  const handleAddMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = await fetch('/api/ldap/mappings', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        matchType: mapMatchType,
        identifier: mapIdentifier,
        label: mapLabel || mapIdentifier,
        role: mapRole,
        permissions: mapPerms,
        allowedPanelIds: mapPanels,
      }),
    });
    const data = (await res.json()) as { mapping?: LdapRoleMapping; error?: string };
    if (!res.ok || !data.mapping) {
      setErrorMsg(data.error || 'Could not add LDAP mapping.');
      return;
    }
    setMappings((prev) => [data.mapping!, ...prev]);
    setMapIdentifier('');
    setMapLabel('');
    setMapPanels([]);
    flash(`Added LDAP ${data.mapping.matchType} mapping "${data.mapping.label}".`);
  };

  const handleDeleteMapping = async (id: string) => {
    const res = await fetch(`/api/ldap/mappings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok) {
      setMappings((prev) => prev.filter((m) => m.id !== id));
      flash('LDAP mapping removed.');
    }
  };

  const toggleInList = (list: string[], id: string, setList: (next: string[]) => void) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            User Access Levels & LDAP
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Configure Admin, Config, and User access levels, add extra local accounts with per-option tick boxes, and map LDAP users or groups to intercom functions.
          </p>
        </div>

        {settings && (
          <label className="flex items-center gap-2.5 px-3.5 py-2 rounded-md bg-[#12161b] border border-[#232a33] text-xs text-[#e6ecf2] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.requirePanelAuth}
              onChange={(e) => void handleToggleAuth(e.target.checked)}
              className="accent-[#f59e0b] w-3.5 h-3.5 cursor-pointer"
            />
            <Lock className="w-3.5 h-3.5 text-[#f59e0b]" />
            Enforce Sign-In & Role Permissions
          </label>
        )}
      </div>

      {/* Feedback Banner */}
      {(errorMsg || feedback) && (
        <div
          className={`px-4 py-3 rounded-md border text-xs flex items-center gap-2.5 ${
            errorMsg
              ? 'bg-[#2a1518] border-[#7f1d1d] text-[#fecaca]'
              : 'bg-[#112217] border-[#14532d] text-[#bbf7d0]'
          }`}
        >
          {errorMsg ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#ef4444]" />
          ) : (
            <Check className="w-4 h-4 shrink-0 text-[#22c55e]" />
          )}
          <span>{errorMsg || feedback}</span>
        </div>
      )}

      {/* Base Roles Overview Matrix */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#f59e0b]" />
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
            Base Access Levels
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {BASE_ROLE_SUMMARY.map((item) => {
            const perms = ROLE_PRESETS[item.role];
            const enabledCount = Object.values(perms).filter(Boolean).length;
            return (
              <div
                key={item.role}
                className="p-4 rounded-md bg-[#0b0e11] border border-[#232a33] flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${ROLE_BADGE_CLASSES[item.role]}`}>
                    {item.title}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-[#8e99a8]">
                    {enabledCount}/{PERMISSION_META.length} options
                  </span>
                </div>
                <p className="text-[11px] text-[#94a3b8] leading-relaxed">{item.summary}</p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {PERMISSION_META.filter((m) => perms[m.key]).map((m) => (
                    <span
                      key={m.key}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#181d24] text-[#cbd5e1]"
                    >
                      {m.label}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Local Users & Per-Option Permission Tick Boxes */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#f59e0b]" />
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              Local Users & Custom Permissions
            </h3>
          </div>
          <span className="font-mono text-[11px] text-[#8e99a8]">
            {users.length} account{users.length === 1 ? '' : 's'} (salted scrypt hashes)
          </span>
        </div>

        <form onSubmit={(e) => void handleSubmitUser(e)} className="bg-[#0e1216] border border-[#232a33] rounded-md p-4 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-semibold text-[#f3f6fa] flex items-center gap-2">
              {editingUserId ? <Edit3 className="w-3.5 h-3.5 text-[#f59e0b]" /> : <UserPlus className="w-3.5 h-3.5 text-[#f59e0b]" />}
              {editingUserId ? `Edit User: ${newUsername}` : 'Add Local User'}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-[#8e99a8] mr-1">Apply Role Preset:</span>
              {(['admin', 'config', 'user'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => applyUserPreset(r)}
                  className={`px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                    newRole === r
                      ? ROLE_BADGE_CLASSES[r]
                      : 'bg-[#0b0e11] border-[#2b333e] text-[#94a3b8] hover:text-[#e6ecf2]'
                  }`}
                >
                  {ROLE_LABELS[r]}
                </button>
              ))}
              {editingUserId && (
                <button
                  type="button"
                  onClick={resetUserForm}
                  className="ml-2 p-1 rounded text-[#8e99a8] hover:text-[#f8fafc] cursor-pointer"
                  title="Cancel editing"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
              Username
              <input
                type="text"
                required
                disabled={Boolean(editingUserId)}
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="e.g. gallery_tech"
                className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa] disabled:opacity-50"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
              Display Name
              <input
                type="text"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Gallery Engineer"
                className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
              {editingUserId ? 'New Password (leave blank to keep)' : 'Password (min 8 chars)'}
              <input
                type="password"
                required={!editingUserId}
                minLength={editingUserId ? undefined : 8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa]"
              />
            </label>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium text-[#cbd5e1]">
              Allowed Functions (tick individual options to customize)
            </span>
            <PermissionTickGrid
              permissions={newPerms}
              onChange={(next) => {
                setNewPerms(next);
                setNewRole('custom');
              }}
            />
          </div>

          {panelPorts.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] text-[#94a3b8]">
                Allowed Panel Stations (leave all unchecked for unrestricted panel access)
              </span>
              <div className="flex flex-wrap gap-2">
                {panelPorts.map((p) => (
                  <label
                    key={p.id}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#2b333e] bg-[#0b0e11] text-[11px] font-mono text-[#cbd5e1] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={newAllowedPanels.includes(p.id)}
                      onChange={() => toggleInList(newAllowedPanels, p.id, setNewAllowedPanels)}
                      className="accent-[#f59e0b]"
                    />
                    {p.label}
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            {editingUserId && (
              <button
                type="button"
                onClick={resetUserForm}
                className="px-3.5 py-2 rounded-md border border-[#2b333e] text-xs text-[#cbd5e1] cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] cursor-pointer"
            >
              {editingUserId ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {editingUserId ? 'Save User Changes' : 'Add User'}
            </button>
          </div>
        </form>

        {/* Existing users table */}
        {users.length === 0 ? (
          <div className="text-xs text-[#8e99a8] py-4 text-center border border-dashed border-[#232a33] rounded-md">
            No local users yet. Add an Admin account first before enabling sign-in enforcement.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#232a33] text-[#8e99a8]">
                  <th className="py-2 pr-3 font-medium">User</th>
                  <th className="py-2 px-3 font-medium">Access Level</th>
                  <th className="py-2 px-3 font-medium">Enabled Options</th>
                  <th className="py-2 pl-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const enabled = PERMISSION_META.filter((m) => u.permissions?.[m.key]).map((m) => m.label);
                  return (
                    <tr key={u.id} className="border-b border-[#1c222a] hover:bg-[#161b22]">
                      <td className="py-2.5 pr-3">
                        <div className="font-mono font-medium text-[#f3f6fa]">{u.username}</div>
                        <div className="text-[11px] text-[#8e99a8]">{u.displayName}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${ROLE_BADGE_CLASSES[u.role]}`}>
                          {ROLE_LABELS[u.role]}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap gap-1 max-w-xl">
                          {enabled.map((lbl) => (
                            <span key={lbl} className="px-1.5 py-0.5 rounded bg-[#0b0e11] border border-[#232a33] text-[10px] text-[#cbd5e1]">
                              {lbl}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => startEditUser(u)}
                          className="p-1.5 rounded text-[#94a3b8] hover:text-[#f59e0b] cursor-pointer mr-1"
                          title="Edit permissions"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteUser(u.id)}
                          className="p-1.5 rounded text-[#94a3b8] hover:text-[#ef4444] cursor-pointer"
                          title="Delete user"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* LDAP Directory Integration */}
      {ldap && (
        <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-[#38bdf8]" />
              <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                LDAP / Active Directory Integration
              </h3>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={ldap.enabled}
                onChange={(e) => setLdap({ ...ldap, enabled: e.target.checked })}
                className="accent-[#38bdf8] w-3.5 h-3.5 cursor-pointer"
              />
              Enable LDAP Authentication
            </label>
          </div>

          <form onSubmit={(e) => void handleSaveLdap(e)} className="flex flex-col gap-4">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                LDAP Server URL
                <input
                  type="text"
                  value={ldap.url}
                  onChange={(e) => setLdap({ ...ldap, url: e.target.value })}
                  placeholder="ldaps://ldap.studio.local:636"
                  className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                Base DN
                <input
                  type="text"
                  value={ldap.baseDn}
                  onChange={(e) => setLdap({ ...ldap, baseDn: e.target.value })}
                  placeholder="dc=studio,dc=example,dc=com"
                  className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                Default Role (unmapped LDAP users)
                <select
                  value={ldap.defaultRole}
                  onChange={(e) => setLdap({ ...ldap, defaultRole: e.target.value as LdapConfig['defaultRole'] })}
                  className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa]"
                >
                  <option value="none">Deny unless mapped</option>
                  <option value="user">User (Panel Layouts only)</option>
                  <option value="config">Config (No Routing)</option>
                  <option value="admin">Admin (Full Access)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                Bind DN (service account)
                <input
                  type="text"
                  value={ldap.bindDn}
                  onChange={(e) => setLdap({ ...ldap, bindDn: e.target.value })}
                  placeholder="cn=korsak-svc,ou=services,dc=studio,dc=com"
                  className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                Bind Password {ldap.bindPasswordSet ? '(saved server-side)' : '(not set)'}
                <input
                  type="password"
                  value={ldapPasswordInput}
                  onChange={(e) => setLdapPasswordInput(e.target.value)}
                  placeholder={ldap.bindPasswordSet ? '•••••••• (unchanged)' : 'Enter service password'}
                  className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                User Search Filter
                <input
                  type="text"
                  value={ldap.userFilter}
                  onChange={(e) => setLdap({ ...ldap, userFilter: e.target.value })}
                  placeholder="(uid={{username}})"
                  className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                User Search Base DN
                <input
                  type="text"
                  value={ldap.userSearchBase}
                  onChange={(e) => setLdap({ ...ldap, userSearchBase: e.target.value })}
                  placeholder="ou=users,dc=studio,dc=example,dc=com"
                  className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                Group Search Base DN
                <input
                  type="text"
                  value={ldap.groupSearchBase}
                  onChange={(e) => setLdap({ ...ldap, groupSearchBase: e.target.value })}
                  placeholder="ou=groups,dc=studio,dc=example,dc=com"
                  className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                Group Search Filter
                <input
                  type="text"
                  value={ldap.groupFilter}
                  onChange={(e) => setLdap({ ...ldap, groupFilter: e.target.value })}
                  placeholder="(|(member={{dn}})(memberUid={{username}}))"
                  className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#232a33]">
              <label className="flex items-center gap-2 text-xs text-[#94a3b8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ldap.rejectUnauthorized}
                  onChange={(e) => setLdap({ ...ldap, rejectUnauthorized: e.target.checked })}
                  className="accent-[#38bdf8] w-3.5 h-3.5 cursor-pointer"
                />
                Verify TLS certificate (recommended for ldaps://)
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testingLdap || !ldap.url}
                  onClick={() => void handleTestLdap()}
                  className="px-3.5 py-2 rounded-md border border-[#2b333e] bg-[#0b0e11] text-xs text-[#e6ecf2] hover:border-[#38bdf8] disabled:opacity-50 cursor-pointer"
                >
                  {testingLdap ? 'Testing…' : 'Test LDAP Connection'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] cursor-pointer"
                >
                  Save LDAP Settings
                </button>
              </div>
            </div>

            {ldapTestResult && (
              <div
                className={`px-3.5 py-2.5 rounded-md border text-xs ${
                  ldapTestResult.ok
                    ? 'bg-[#112217] border-[#14532d] text-[#bbf7d0]'
                    : 'bg-[#2a1518] border-[#7f1d1d] text-[#fecaca]'
                }`}
              >
                {ldapTestResult.message}
              </div>
            )}
          </form>

          {/* LDAP User / Group Mappings */}
          <div className="border-t border-[#232a33] pt-5 flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#f59e0b]" />
              <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-[#cbd5e1]">
                LDAP User & Group Role Assignments
              </h4>
            </div>

            <form onSubmit={(e) => void handleAddMapping(e)} className="bg-[#0e1216] border border-[#232a33] rounded-md p-4 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-medium text-[#f3f6fa]">Assign LDAP User or Group</div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-[#8e99a8] mr-1">Preset:</span>
                  {(['admin', 'config', 'user'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => applyMapPreset(r)}
                      className={`px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                        mapRole === r
                          ? ROLE_BADGE_CLASSES[r]
                          : 'bg-[#0b0e11] border-[#2b333e] text-[#94a3b8]'
                      }`}
                    >
                      {ROLE_LABELS[r]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                  Match Type
                  <select
                    value={mapMatchType}
                    onChange={(e) => setMapMatchType(e.target.value as 'group' | 'user')}
                    className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa]"
                  >
                    <option value="group">LDAP Group (CN or DN)</option>
                    <option value="user">LDAP User (username or DN)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                  {mapMatchType === 'group' ? 'Group CN or DN' : 'Username or User DN'}
                  <input
                    type="text"
                    required
                    value={mapIdentifier}
                    onChange={(e) => setMapIdentifier(e.target.value)}
                    placeholder={mapMatchType === 'group' ? 'cn=Broadcast Engineers,ou=groups,...' : 'jdoe'}
                    className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
                  Friendly Label
                  <input
                    type="text"
                    value={mapLabel}
                    onChange={(e) => setMapLabel(e.target.value)}
                    placeholder="Broadcast Engineers"
                    className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa]"
                  />
                </label>
              </div>

              <PermissionTickGrid
                permissions={mapPerms}
                onChange={(next) => {
                  setMapPerms(next);
                  setMapRole('custom');
                }}
              />

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38bdf8] text-[#0b0e11] text-xs font-semibold hover:bg-[#7dd3fc] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add LDAP Mapping
                </button>
              </div>
            </form>

            {mappings.length === 0 ? (
              <div className="text-xs text-[#8e99a8] py-3 text-center border border-dashed border-[#232a33] rounded-md">
                No LDAP user or group mappings configured yet.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {mappings.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-md bg-[#0b0e11] border border-[#232a33]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="uppercase font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#181d24] text-[#94a3b8]">
                          {m.matchType}
                        </span>
                        <span className="font-semibold text-[#f3f6fa]">{m.label}</span>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${ROLE_BADGE_CLASSES[m.role]}`}>
                          {ROLE_LABELS[m.role]}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-[#7a8696] mt-0.5 truncate">{m.identifier}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMapping(m.id)}
                      className="p-1.5 rounded text-[#94a3b8] hover:text-[#ef4444] cursor-pointer"
                      title="Delete mapping"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
