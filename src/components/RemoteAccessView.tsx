import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  UserPlus,
  Trash2,
  QrCode,
  Mail,
  Copy,
  Check,
  Download,
  ExternalLink,
  Ban,
  BookOpen,
} from 'lucide-react';
import {
  type IntercomState,
  type InviteRecord,
  type PanelUserSummary,
  type SecuritySettings,
  type TunnelMode,
  isPanelPort,
} from '../types/intercom';

interface RemoteAccessViewProps {
  state: IntercomState;
  onOpenGuide?: () => void;
}

const TUNNEL_MODES: Array<{
  id: TunnelMode;
  title: string;
  firewallNote: string;
  configFile: string;
}> = [
  {
    id: 'cloudflare-tunnel',
    title: 'Cloudflare Tunnel (Zero Open Ports)',
    firewallNote: 'Server dials outbound only. No router port forwarding needed; automatic HTTPS & WSS.',
    configFile: 'cloudflared-config.yml',
  },
  {
    id: 'tailscale-vpn',
    title: 'Tailscale Mesh VPN (Private)',
    firewallNote: 'Zero public exposure. Off-site phones & laptops join your encrypted private tailnet.',
    configFile: 'tailscale-setup.sh',
  },
  {
    id: 'direct-tls-turn',
    title: 'Direct HTTPS + coturn TURN-TLS (443)',
    firewallNote: 'Best for strict corporate/stadium firewalls that block WebRTC UDP media.',
    configFile: 'turnserver.conf',
  },
  {
    id: 'wireguard',
    title: 'WireGuard Site-to-Site',
    firewallNote: 'Lightweight kernel VPN linking OB trucks and remote galleries directly.',
    configFile: 'Caddyfile',
  },
];

export function RemoteAccessView({ state, onOpenGuide }: RemoteAccessViewProps) {
  const [settings, setSettings] = useState<SecuritySettings | null>(null);
  const [transportEncrypted, setTransportEncrypted] = useState(false);
  const [users, setUsers] = useState<PanelUserSummary[]>([]);
  const [invites, setInvites] = useState<InviteRecord[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Add user form
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Create invite form
  const panelPorts = state.channels.filter((c) => isPanelPort(c));
  const [invitePanelId, setInvitePanelId] = useState(panelPorts[0]?.id || 'dir');
  const [inviteLabel, setInviteLabel] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteUsernameHint, setInviteUsernameHint] = useState('');
  const [inviteTtlHours, setInviteTtlHours] = useState(24);
  const [latestInvite, setLatestInvite] = useState<InviteRecord | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [secRes, usrRes, invRes] = await Promise.all([
        fetch('/api/security'),
        fetch('/api/users'),
        fetch('/api/invites'),
      ]);
      if (secRes.ok) {
        const d = (await secRes.json()) as {
          settings: SecuritySettings;
          currentTransportEncrypted: boolean;
        };
        setSettings(d.settings);
        setTransportEncrypted(d.currentTransportEncrypted);
      }
      if (usrRes.ok) {
        const d = (await usrRes.json()) as { users: PanelUserSummary[] };
        setUsers(d.users);
      }
      if (invRes.ok) {
        const d = (await invRes.json()) as { invites: InviteRecord[] };
        setInvites(d.invites);
        if (d.invites.length > 0 && !latestInvite) setLatestInvite(d.invites[0]);
      }
    } catch {
      setErrorMsg('Could not load remote access settings.');
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const flash = (msg: string) => {
    setFeedback(msg);
    setErrorMsg(null);
    window.setTimeout(() => setFeedback(null), 2600);
  };

  const handleSaveSettings = async (patch: Partial<SecuritySettings>) => {
    setErrorMsg(null);
    const res = await fetch('/api/security', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const d = (await res.json()) as { settings: SecuritySettings };
      setSettings(d.settings);
      flash('Remote access settings saved.');
    } else {
      setErrorMsg('Failed to update settings.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: newUsername,
        displayName: newDisplayName || newUsername,
        password: newPassword,
        allowedPanelIds: panelPorts.map((p) => p.id),
      }),
    });
    const data = (await res.json()) as { user?: PanelUserSummary; error?: string };
    if (!res.ok || !data.user) {
      setErrorMsg(data.error || 'Could not create user.');
      return;
    }
    setUsers((prev) => [...prev, data.user!]);
    setNewUsername('');
    setNewDisplayName('');
    setNewPassword('');
    flash(`Added panel user "${data.user.username}" (password hashed securely on server).`);
  };

  const handleDeleteUser = async (userId: string) => {
    const res = await fetch(`/api/users/${userId}`, { method: 'DELETE' });
    if (res.ok) {
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      flash('User removed.');
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const baseUrl = settings?.publicExternalUrl?.trim() || window.location.origin;
    const res = await fetch('/api/invites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        panelId: invitePanelId,
        label: inviteLabel || `Remote ${invitePanelId.toUpperCase()}`,
        baseUrl,
        ttlHours: inviteTtlHours,
        usernameHint: inviteUsernameHint || undefined,
        recipientEmail: inviteEmail || undefined,
      }),
    });
    const data = (await res.json()) as { invite?: InviteRecord; error?: string };
    if (!res.ok || !data.invite) {
      setErrorMsg(data.error || 'Could not generate invite.');
      return;
    }
    setLatestInvite(data.invite);
    setInvites((prev) => [data.invite!, ...prev]);
    setInviteLabel('');
    flash('Generated expiring QR code & invite link (password is never embedded in link).');
  };

  const handleRevokeInvite = async (inviteId: string) => {
    const res = await fetch(`/api/invites/${inviteId}`, { method: 'DELETE' });
    if (res.ok) {
      setInvites((prev) => prev.map((inv) => (inv.id === inviteId ? { ...inv, revoked: true } : inv)));
      if (latestInvite?.id === inviteId) {
        setLatestInvite({ ...latestInvite, revoked: true });
      }
      flash('Invite revoked.');
    }
  };

  const copyText = async (text: string, id: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  const buildMailtoHref = (inv: InviteRecord) => {
    const to = encodeURIComponent(inv.recipientEmail || '');
    const subject = encodeURIComponent(`Korsak Intercom Remote Panel Setup — ${inv.label}`);
    const body = encodeURIComponent(
      [
        `You have been invited to connect to Korsak Intercom (${inv.panelId.toUpperCase()}).`,
        ``,
        `1. Open this encrypted setup link (valid until ${new Date(inv.expiresAt).toLocaleString()}):`,
        inv.inviteUrl,
        ``,
        inv.usernameHint ? `2. Username: ${inv.usernameHint}` : `2. Sign in with your assigned username.`,
        `3. Enter your password separately (for security, passwords are never included in invite emails).`,
        ``,
        `Audio runs over encrypted WebRTC Opus (DTLS-SRTP) for off-site Wi-Fi / cellular use.`,
      ].join('\n')
    );
    return `mailto:${to}?subject=${subject}&body=${body}`;
  };

  if (!settings) {
    return <div className="p-6 text-xs text-[#8e99a8]">Loading remote access settings…</div>;
  }

  return (
    <div className="flex flex-col gap-7">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Remote Access, Encryption & Invites
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Secure off-site virtual panels with username/password sign-in, TLS/WSS + DTLS-SRTP Opus encryption, zero-pain firewall traversal, and scannable QR / email setup links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs font-mono">
            <Lock className={`w-3.5 h-3.5 ${transportEncrypted ? 'text-[#22c55e]' : 'text-[#f59e0b]'}`} />
            <span className={transportEncrypted ? 'text-[#86efac]' : 'text-[#fde68a]'}>
              {transportEncrypted ? 'HTTPS / WSS Active' : 'Local HTTP (Use Tunnel/TLS Externally)'}
            </span>
          </div>
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#12161b] border border-[#2b333e] text-xs font-medium text-[#e6ecf2] hover:border-[#f59e0b] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#f59e0b]" />
              Setup Guide
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-md bg-[#10291b] border border-[#22c55e]/50 text-xs text-[#86efac]">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="px-4 py-2.5 rounded-md bg-[#3b121c] border border-[#f43f5e]/60 text-xs text-[#fecdd3]">
          {errorMsg}
        </div>
      )}

      {/* Section 1: Security & Encryption Policy */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#f59e0b]" />
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
            Authentication & Encryption Policy
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="flex items-start gap-3 p-3.5 rounded-md bg-[#0b0e11] border border-[#232a33] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.requirePanelAuth}
              onChange={(e) => void handleSaveSettings({ requirePanelAuth: e.target.checked })}
              className="mt-0.5 accent-[#f59e0b]"
            />
            <div className="text-xs">
              <div className="font-semibold text-[#f3f6fa]">Require Username & Password</div>
              <div className="text-[#8e99a8] mt-0.5">
                Gates Virtual Panel access behind server-verified credentials (salted scrypt hashes).
              </div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3.5 rounded-md bg-[#0b0e11] border border-[#232a33] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.requireEncryptedExternal}
              onChange={(e) => void handleSaveSettings({ requireEncryptedExternal: e.target.checked })}
              className="mt-0.5 accent-[#22c55e]"
            />
            <div className="text-xs">
              <div className="font-semibold text-[#f3f6fa]">Require Encrypted External Links</div>
              <div className="text-[#8e99a8] mt-0.5">
                Blocks off-site logins over unencrypted HTTP; audio uses WebRTC DTLS-SRTP Opus.
              </div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3.5 rounded-md bg-[#0b0e11] border border-[#232a33] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.enableControlEnvelopeEncryption}
              onChange={(e) => void handleSaveSettings({ enableControlEnvelopeEncryption: e.target.checked })}
              className="mt-0.5 accent-[#38bdf8]"
            />
            <div className="text-xs">
              <div className="font-semibold text-[#f3f6fa]">Encrypt Off-Site Control & Media</div>
              <div className="text-[#8e99a8] mt-0.5">
                Enforces TLS 1.3 / WSS for keypanel signaling plus encrypted SRTP Opus frames.
              </div>
            </div>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
            Public External Server URL (used for QR codes & email invites)
            <input
              type="url"
              placeholder="https://comms.your-studio.example"
              value={settings.publicExternalUrl}
              onChange={(e) => setSettings({ ...settings, publicExternalUrl: e.target.value })}
              onBlur={() => void handleSaveSettings({ publicExternalUrl: settings.publicExternalUrl })}
              className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#7dd3fc] focus:outline-none focus:border-[#38bdf8]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
            TURN-over-TLS Relay Server (for strict firewalls blocking UDP)
            <input
              type="text"
              placeholder="turns:turn.your-studio.example:443?transport=tcp"
              value={settings.turnServerUrl}
              onChange={(e) => setSettings({ ...settings, turnServerUrl: e.target.value })}
              onBlur={() => void handleSaveSettings({ turnServerUrl: settings.turnServerUrl })}
              className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#e6ecf2] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>
        </div>
      </section>

      {/* Section 2: QR Code & Email Invite Generator + Live Preview */}
      <section className="grid grid-cols-1 xl:grid-cols-[1.2fr_360px] gap-5 items-start">
        <form
          onSubmit={(e) => void handleCreateInvite(e)}
          className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4"
        >
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[#f59e0b]" />
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              Create Off-Site Invite (QR Code & Email Link)
            </h3>
          </div>
          <p className="text-xs text-[#8e99a8]">
            Generates an expiring, signed setup link pointing to the user’s assigned Panel Port. For security, passwords are never stored inside the URL, QR code, or email body.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
              Assigned Panel Port
              <select
                value={invitePanelId}
                onChange={(e) => setInvitePanelId(e.target.value)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa]"
              >
                {panelPorts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
              Link Expiry
              <select
                value={inviteTtlHours}
                onChange={(e) => setInviteTtlHours(Number(e.target.value))}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa]"
              >
                <option value={1}>1 Hour (One-off Guest)</option>
                <option value={24}>24 Hours (Show Day)</option>
                <option value={168}>7 Days (Production Week)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
              Invite Label
              <input
                type="text"
                placeholder="Remote Producer iPad"
                value={inviteLabel}
                onChange={(e) => setInviteLabel(e.target.value)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs text-[#f3f6fa]"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
              Username Hint (Optional)
              <input
                type="text"
                placeholder="sarah.prod"
                value={inviteUsernameHint}
                onChange={(e) => setInviteUsernameHint(e.target.value)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa]"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
              Recipient Email (Optional)
              <input
                type="email"
                placeholder="crew@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs text-[#f3f6fa]"
              />
            </label>
          </div>

          <div className="flex items-center justify-end pt-1">
            <button
              type="submit"
              className="flex items-center gap-2 px-4 py-2 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              Generate QR & Invite Link
            </button>
          </div>

          {/* Active Invites List */}
          {invites.length > 0 && (
            <div className="border-t border-[#232a33] pt-4 flex flex-col gap-2">
              <div className="text-[11px] text-[#8e99a8] font-medium">Issued Invites</div>
              <div className="divide-y divide-[#1e252e] max-h-[180px] overflow-y-auto">
                {invites.map((inv) => (
                  <div
                    key={inv.id}
                    onClick={() => setLatestInvite(inv)}
                    className="py-2 flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-[#161c23] px-2 rounded"
                  >
                    <div className="min-w-0">
                      <div className={`font-medium truncate ${inv.revoked ? 'text-[#64748b] line-through' : 'text-[#e6ecf2]'}`}>
                        {inv.label} · <span className="font-mono text-[#7dd3fc]">{inv.panelId.toUpperCase()}</span>
                      </div>
                      <div className="text-[10px] text-[#7a8696] font-mono">
                        {inv.revoked ? 'Revoked' : `Expires ${new Date(inv.expiresAt).toLocaleString()}`}
                      </div>
                    </div>
                    {!inv.revoked && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRevokeInvite(inv.id);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#fca5a5] hover:bg-[#3b121c] rounded cursor-pointer shrink-0"
                      >
                        <Ban className="w-3 h-3" />
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>

        {/* Live QR Code Card */}
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col items-center gap-4 text-center">
          {latestInvite ? (
            <>
              <div>
                <div className="font-display text-sm font-semibold text-[#f3f6fa]">
                  {latestInvite.label}
                </div>
                <div className="text-[11px] font-mono text-[#8e99a8] mt-0.5">
                  Panel {latestInvite.panelId.toUpperCase()} · {latestInvite.revoked ? 'Revoked' : `Valid until ${new Date(latestInvite.expiresAt).toLocaleTimeString()}`}
                </div>
              </div>

              <div className={`p-3 rounded-lg bg-[#f8fafc] ${latestInvite.revoked ? 'opacity-30' : ''}`}>
                <img
                  src={latestInvite.qrDataUrl}
                  alt={`QR code for ${latestInvite.label}`}
                  className="w-[210px] h-[210px] block"
                />
              </div>

              <div className="w-full text-left bg-[#0b0e11] border border-[#232a33] rounded px-3 py-2 text-[10px] font-mono text-[#7dd3fc] break-all">
                {latestInvite.inviteUrl}
              </div>

              <div className="grid grid-cols-2 gap-2 w-full">
                <button
                  type="button"
                  onClick={() => void copyText(latestInvite.inviteUrl, latestInvite.id)}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
                >
                  {copiedId === latestInvite.id ? <Check className="w-3.5 h-3.5 text-[#22c55e]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === latestInvite.id ? 'Copied' : 'Copy Link'}
                </button>
                <a
                  href={latestInvite.qrDataUrl}
                  download={`korsak-invite-${latestInvite.panelId}.png`}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#38bdf8]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save QR
                </a>
              </div>

              <a
                href={buildMailtoHref(latestInvite)}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#38bdf8] text-[#0b0e11] text-xs font-semibold hover:bg-[#7dd3fc]"
              >
                <Mail className="w-3.5 h-3.5" />
                Send Email Invite
              </a>
            </>
          ) : (
            <div className="py-12 text-xs text-[#8e99a8] flex flex-col items-center gap-2">
              <QrCode className="w-8 h-8 text-[#3b4654]" />
              <div>Generate an invite to display a scannable QR code for iOS, Android, or laptops.</div>
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Virtual Panel User Accounts */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-[#22c55e]" />
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
            Virtual Panel Users (Username & Password)
          </h3>
        </div>

        <form onSubmit={(e) => void handleCreateUser(e)} className="grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-3 items-end">
          <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
            Username
            <input
              type="text"
              required
              placeholder="sarah.prod"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              className="bg-[#0b0e11] border border-[#2b333e] rounded px-3 py-2 text-xs font-mono text-[#f3f6fa]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
            Display Name
            <input
              type="text"
              placeholder="Sarah (Producer)"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              className="bg-[#0b0e11] border border-[#2b333e] rounded px-3 py-2 text-xs text-[#f3f6fa]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
            Password (min 8 chars)
            <input
              type="password"
              required
              minLength={8}
              placeholder="••••••••"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="bg-[#0b0e11] border border-[#2b333e] rounded px-3 py-2 text-xs text-[#f3f6fa]"
            />
          </label>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-semibold rounded bg-[#22c55e] text-[#0b0e11] hover:bg-[#4ade80] cursor-pointer whitespace-nowrap"
          >
            Add User
          </button>
        </form>

        <div className="overflow-x-auto border border-[#232a33] rounded-md">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] text-[#8e99a8]">
                <th className="py-2.5 px-4">Username</th>
                <th className="py-2.5 px-4">Display Name</th>
                <th className="py-2.5 px-4">Created</th>
                <th className="py-2.5 px-4">Last Sign-In</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-5 px-4 text-center text-[#8e99a8]">
                    No panel accounts created yet. Add one above before turning on mandatory panel sign-in.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#f8fafc]">{u.username}</td>
                    <td className="py-2.5 px-4 text-[#cbd5e1]">{u.displayName}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-[#8e99a8]">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-[#8e99a8]">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleTimeString() : 'Never'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDeleteUser(u.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-[#94a3b8] hover:text-[#fca5a5] rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 4: Firewall Traversal Configs */}
      <section className="flex flex-col gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
            Firewall Traversal Options (No Painful Port Forwarding)
          </h3>
          <p className="text-xs text-[#8e99a8] mt-0.5">
            Download turnkey server configs for connecting off-site phones and laptops reliably behind studio or hotel firewalls.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {TUNNEL_MODES.map((m) => {
            const active = settings.tunnelMode === m.id;
            return (
              <div
                key={m.id}
                onClick={() => void handleSaveSettings({ tunnelMode: m.id })}
                className={`p-4 rounded-lg border transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                  active ? 'bg-[#171f29] border-[#f59e0b]' : 'bg-[#12161b] border-[#232a33] hover:border-[#3b4654]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-display text-xs font-semibold text-[#f8fafc]">{m.title}</div>
                    {active && <span className="font-mono text-[10px] text-[#fde047]">Selected</span>}
                  </div>
                  <p className="text-xs text-[#8e99a8] mt-1 leading-relaxed">{m.firewallNote}</p>
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-[#7dd3fc]">{m.configFile}</span>
                  <a
                    href={`/api/download/remote-access-configs/${m.configFile}`}
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#f59e0b]"
                  >
                    <Download className="w-3 h-3" />
                    Download
                    <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
