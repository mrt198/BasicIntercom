import { useState } from 'react';
import { Headphones, KeyRound, Lock, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import type { AuthSession } from '../types/intercom';

interface AuthGateProps {
  mode: 'login' | 'change-password';
  panelOnly?: boolean;
  session?: AuthSession | null;
  connected?: boolean;
  onAuthenticated: (session: AuthSession) => void;
  onCancelOrLogout?: () => void;
  voluntary?: boolean;
}

export function AuthGate({
  mode,
  panelOnly = false,
  session,
  connected = false,
  onAuthenticated,
  onCancelOrLogout,
  voluntary = false,
}: AuthGateProps) {
  const [username, setUsername] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('user') || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = (await res.json()) as Partial<AuthSession> & { error?: string };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Invalid username or password.');
        return;
      }
      setPassword('');
      onAuthenticated({
        token: data.token,
        user: data.user,
        expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 12 * 3600 * 1000,
        encryptedTransport: Boolean(data.encryptedTransport),
      });
    } catch {
      setError('Unable to reach the Korsak authentication server.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('New password must be different from your current password.');
      return;
    }
    if (session && newPassword.toLowerCase() === session.user.username.toLowerCase()) {
      setError('New password cannot match your username.');
      return;
    }
    if (!session?.token) {
      setError('Session expired. Please sign in again.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json()) as Partial<AuthSession> & { error?: string };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || 'Unable to update password.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onAuthenticated({
        token: data.token,
        user: data.user,
        expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 12 * 3600 * 1000,
        encryptedTransport: Boolean(data.encryptedTransport),
      });
    } catch {
      setError('Unable to reach the Korsak authentication server.');
    } finally {
      setBusy(false);
    }
  };

  const card = (
    <div className="w-full max-w-md bg-[#12161b] border border-[#2a3340] rounded-xl shadow-2xl overflow-hidden">
      <div className="px-6 py-5 border-b border-[#232a33] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#f59e0b]/15 border border-[#f59e0b]/40 flex items-center justify-center shrink-0">
            {mode === 'login' ? (
              panelOnly ? <Headphones className="w-4 h-4 text-[#f59e0b]" /> : <Lock className="w-4 h-4 text-[#f59e0b]" />
            ) : (
              <KeyRound className="w-4 h-4 text-[#f59e0b]" />
            )}
          </div>
          <div>
            <h1 className="font-display text-base font-bold text-[#f8fafc] leading-tight">
              {mode === 'login'
                ? panelOnly
                  ? 'Korsak Virtual Panel'
                  : 'Korsak Intercom'
                : voluntary
                ? 'Change Password'
                : 'Password Change Required'}
            </h1>
            <p className="text-[11px] text-[#8e99a8] mt-0.5">
              {mode === 'login'
                ? 'Sign in to access the intercom system.'
                : session
                ? `Signed in as ${session.user.username} (${session.user.role})`
                : 'Update your account password to continue.'}
            </p>
          </div>
        </div>
        {!voluntary && (
          <span
            className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
              connected
                ? 'border-[#22c55e]/40 text-[#86efac] bg-[#22c55e]/10'
                : 'border-[#f59e0b]/40 text-[#fde68a] bg-[#f59e0b]/10'
            }`}
          >
            {connected ? 'Online' : 'Connecting'}
          </span>
        )}
      </div>

      {mode === 'login' ? (
        <form onSubmit={handleLogin} className="p-6 flex flex-col gap-4">
          {error && (
            <div className="px-3.5 py-2.5 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 text-xs text-[#fca5a5]">
              {error}
            </div>
          )}

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#cbd5e1] font-medium">Username</span>
            <input
              type="text"
              autoComplete="username"
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin, config, user, or LDAP username"
              required
              className="px-3 py-2.5 rounded-md bg-[#0b0e11] border border-[#2a3340] text-sm text-[#f8fafc] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#cbd5e1] font-medium">Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="px-3 py-2.5 rounded-md bg-[#0b0e11] border border-[#2a3340] text-sm text-[#f8fafc] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <button
            type="submit"
            disabled={busy}
            className="mt-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#f59e0b] text-[#0b0e11] font-semibold text-sm hover:bg-[#fbbf24] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            {busy ? 'Signing in…' : 'Sign In'}
          </button>

          <div className="pt-3 border-t border-[#1e252e] flex items-start gap-2 text-[11px] text-[#8e99a8] leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[#22c55e] shrink-0 mt-0.5" />
            <span>
              Default accounts (<span className="font-mono text-[#cbd5e1]">admin</span>,{' '}
              <span className="font-mono text-[#cbd5e1]">config</span>,{' '}
              <span className="font-mono text-[#cbd5e1]">user</span>) require setting a new password on first use.
              Session tokens stay strictly in memory.
            </span>
          </div>
        </form>
      ) : (
        <form onSubmit={handleChangePassword} className="p-6 flex flex-col gap-4">
          {!voluntary && (
            <div className="px-3.5 py-2.5 rounded-md border border-[#f59e0b]/40 bg-[#f59e0b]/10 text-xs text-[#fde68a] leading-relaxed">
              For security, please replace your default password with a new password (minimum 8 characters) before accessing the system.
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 text-xs text-[#fca5a5]">
              {error}
            </div>
          )}

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#cbd5e1] font-medium">Current Password</span>
            <input
              type="password"
              autoComplete="current-password"
              autoFocus
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              className="px-3 py-2.5 rounded-md bg-[#0b0e11] border border-[#2a3340] text-sm text-[#f8fafc] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#cbd5e1] font-medium">New Password</span>
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
              required
              className="px-3 py-2.5 rounded-md bg-[#0b0e11] border border-[#2a3340] text-sm text-[#f8fafc] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#cbd5e1] font-medium">Confirm New Password</span>
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              className="px-3 py-2.5 rounded-md bg-[#0b0e11] border border-[#2a3340] text-sm text-[#f8fafc] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <div className="flex items-center gap-2 pt-1">
            {onCancelOrLogout && (
              <button
                type="button"
                onClick={onCancelOrLogout}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-md border border-[#2a3340] text-xs font-medium text-[#cbd5e1] hover:text-white cursor-pointer"
              >
                {voluntary ? 'Cancel' : (
                  <>
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </>
                )}
              </button>
            )}
            <button
              type="submit"
              disabled={busy}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#f59e0b] text-[#0b0e11] font-semibold text-sm hover:bg-[#fbbf24] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              {busy ? 'Updating…' : 'Save New Password'}
            </button>
          </div>
        </form>
      )}
    </div>
  );

  if (voluntary) {
    return (
      <div
        className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        onClick={onCancelOrLogout}
      >
        <div className="w-full max-w-md" onClick={(e) => e.stopPropagation()}>
          {card}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0b0e11] text-[#e6ecf2] p-4">
      {card}
    </div>
  );
}
