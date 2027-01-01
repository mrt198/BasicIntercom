import { useEffect, useMemo, useState } from 'react';
import {
  Grid3X3,
  Headphones,
  Layers,
  Radio,
  Cpu,
  Gauge,
  BookOpen,
  GitBranch,
  ShieldCheck,
  SlidersHorizontal,
  AudioWaveform,
  Activity,
  ArrowLeftRight,
  Settings,
  Plus,
  Menu,
  X,
  FolderOpen,
  Users,
  LogOut,
  AlertTriangle,
  ExternalLink,
  KeyRound,
  BarChart3,
  Phone,
} from 'lucide-react';
import type { AuthSession, UiThemeId, UserPermissions } from './types/intercom';
import { useIntercomClient } from './hooks/useIntercomClient';
import { CrosspointMatrix } from './components/CrosspointMatrix';
import { VirtualPanel } from './components/VirtualPanel';
import { PanelConfigView } from './components/PanelConfigView';
import { SourceDspView } from './components/SourceDspView';
import { MeterbridgeView } from './components/MeterbridgeView';
import { EngineHealthView } from './components/EngineHealthView';
import { ChannelsView } from './components/ChannelsView';
import { IfbConfigView } from './components/IfbConfigView';
import { Aes67View } from './components/Aes67View';
import { ControllersAndCodeView } from './components/ControllersAndCodeView';
import { SystemTestView } from './components/SystemTestView';
import { DocsView, type DocTab } from './components/DocsView';
import { GeneralOptionsView } from './components/GeneralOptionsView';
import { NetworkRoutingView } from './components/NetworkRoutingView';
import { RemoteAccessView } from './components/RemoteAccessView';
import { AccessControlView } from './components/AccessControlView';
import { ConfigurationsView } from './components/ConfigurationsView';
import { AuthGate } from './components/AuthGate';
import { AddChannelModal } from './components/AddChannelModal';
import { SipTelephoneView } from './components/SipTelephoneView';

type TabId =
  | 'matrix'
  | 'panel'
  | 'panel-config'
  | 'dsp'
  | 'meterbridge'
  | 'engine-health'
  | 'channels'
  | 'ifb'
  | 'aes67'
  | 'sip'
  | 'routing'
  | 'remote'
  | 'controllers'
  | 'benchmark'
  | 'configs'
  | 'access'
  | 'options'
  | 'docs';

const VALID_THEMES: UiThemeId[] = ['slate', 'obsidian', 'amber', 'daylight'];

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  icon: typeof Grid3X3;
  perm?: keyof UserPermissions;
}> = [
  { id: 'matrix', label: 'Crosspoint Matrix', icon: Grid3X3, perm: 'routing' },
  { id: 'panel', label: 'Virtual Panel', icon: Headphones, perm: 'panelOperate' },
  { id: 'panel-config', label: 'Panel Config', icon: SlidersHorizontal, perm: 'panelLayouts' },
  { id: 'dsp', label: 'Source DSP', icon: AudioWaveform, perm: 'dsp' },
  { id: 'meterbridge', label: 'Meterbridge', icon: BarChart3, perm: 'channels' },
  { id: 'engine-health', label: 'Engine Health', icon: Activity, perm: 'systemOptions' },
  { id: 'channels', label: 'Channels & 4-Wire', icon: Layers, perm: 'channels' },
  { id: 'ifb', label: 'IFB Config', icon: GitBranch, perm: 'ifb' },
  { id: 'aes67', label: 'AES67, SAP & Ravenna', icon: Radio, perm: 'aes67' },
  { id: 'sip', label: 'SIP Telephone', icon: Phone, perm: 'panelOperate' },
  { id: 'routing', label: 'Network Routing', icon: ArrowLeftRight, perm: 'routing' },
  { id: 'remote', label: 'Remote Access', icon: ShieldCheck, perm: 'systemOptions' },
  { id: 'controllers', label: 'Hardware & Code', icon: Cpu, perm: 'systemOptions' },
  { id: 'benchmark', label: 'System Test', icon: Gauge, perm: 'systemOptions' },
  { id: 'configs', label: 'Configurations', icon: FolderOpen, perm: 'configs' },
  { id: 'access', label: 'Access Control', icon: Users, perm: 'accessControl' },
  { id: 'options', label: 'General Options', icon: Settings, perm: 'systemOptions' },
  { id: 'docs', label: 'Docs & README', icon: BookOpen },
];

export default function App() {
  const client = useIntercomClient();
  const [activeTab, setActiveTab] = useState<TabId>('matrix');
  const [docsInitialTab, setDocsInitialTab] = useState<DocTab>('manual');
  const [addOpen, setAddOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [restoringSession, setRestoringSession] = useState<boolean>(() => {
    try {
      return Boolean(window.localStorage.getItem('korsak.authToken'));
    } catch {
      return false;
    }
  });
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const [uiTheme, setUiTheme] = useState<UiThemeId>(() => {
    try {
      const saved = window.localStorage.getItem('korsak.uiTheme') as UiThemeId | null;
      return saved && VALID_THEMES.includes(saved) ? saved : 'slate';
    } catch {
      return 'slate';
    }
  });

  const panelOnly = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as { __KORSAK_PANEL_ONLY__?: boolean };
    if (w.__KORSAK_PANEL_ONLY__ === true) return true;
    const params = new URLSearchParams(window.location.search);
    return params.get('mode') === 'panel';
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', uiTheme);
    try {
      window.localStorage.setItem('korsak.uiTheme', uiTheme);
    } catch {
      // ignore storage errors in restricted iframes
    }
  }, [uiTheme]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('invite')) {
      setActiveTab('panel');
    }
  }, []);

  // Restore existing session seamlessly after mobile lock / tab discard / page reload
  useEffect(() => {
    let savedToken: string | null = null;
    try {
      savedToken = window.localStorage.getItem('korsak.authToken');
    } catch {
      savedToken = null;
    }
    if (!savedToken) {
      setRestoringSession(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${savedToken}` },
        });
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            try {
              window.localStorage.removeItem('korsak.authToken');
            } catch {
              // ignore
            }
          }
          return;
        }
        const data = (await res.json()) as {
          user: AuthSession['user'];
          expiresAt?: number;
          encryptedTransport?: boolean;
        };
        if (!cancelled && data?.user) {
          setAuthSession({
            token: savedToken!,
            user: data.user,
            expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 12 * 3600 * 1000,
            encryptedTransport: Boolean(data.encryptedTransport),
          });
        }
      } catch {
        // leave token in storage for retry when network returns
      } finally {
        if (!cancelled) setRestoringSession(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist auth token when signed in
  useEffect(() => {
    if (!authSession?.token) return;
    try {
      window.localStorage.setItem('korsak.authToken', authSession.token);
    } catch {
      // ignore storage errors
    }
  }, [authSession?.token]);

  // Restore last selected panel for this user (and fall back cleanly if restricted/deleted)
  useEffect(() => {
    if (!authSession?.user) return;
    const usernameKey = `korsak.lastPanelId.${authSession.user.username.toLowerCase()}`;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(usernameKey) || window.localStorage.getItem('korsak.lastPanelId');
    } catch {
      saved = null;
    }
    const allowed = authSession.user.allowedPanelIds || [];
    const panelChannels = client.state?.channels.filter((c) => c.type === 'panel') || [];
    const isPermitted = (id: string) =>
      (allowed.length === 0 || allowed.includes(id)) &&
      (panelChannels.length === 0 || panelChannels.some((c) => c.id === id));

    if (saved && isPermitted(saved) && client.activePanelId !== saved) {
      client.setActivePanelId(saved);
    } else if (panelChannels.length > 0 && !isPermitted(client.activePanelId)) {
      const firstValid = panelChannels.find((c) => allowed.length === 0 || allowed.includes(c.id));
      if (firstValid) client.setActivePanelId(firstValid.id);
    }
    // Only run on user change or initial state load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authSession?.user.username, Boolean(client.state)]);

  // Persist active panel per user whenever the user selects a different panel
  useEffect(() => {
    if (!authSession?.user || !client.activePanelId) return;
    try {
      window.localStorage.setItem(
        `korsak.lastPanelId.${authSession.user.username.toLowerCase()}`,
        client.activePanelId
      );
      window.localStorage.setItem('korsak.lastPanelId', client.activePanelId);
    } catch {
      // ignore storage errors
    }
  }, [authSession?.user.username, client.activePanelId]);

  // Keep WebSocket connection synchronized with the current Bearer token
  useEffect(() => {
    const activeToken =
      authSession && !authSession.user.mustChangePassword ? authSession.token : null;
    client.sendAuthToken(activeToken);
  }, [authSession, client.connected, client.sendAuthToken]);

  // Reset dismissed state when a new error arrives from the engine
  useEffect(() => {
    if (client.lastError && client.lastError !== dismissedError) {
      setDismissedError(null);
    }
  }, [client.lastError, dismissedError]);

  const visibleNavItems = useMemo(() => {
    if (!authSession) return NAV_ITEMS;
    return NAV_ITEMS.filter((item) => {
      if (!item.perm) return true;
      return Boolean(authSession.user.permissions[item.perm]);
    });
  }, [authSession]);

  // If the signed-in user loses permission for the active tab, switch to the first allowed tab
  useEffect(() => {
    if (!authSession) return;
    const isAllowed = visibleNavItems.some((item) => item.id === activeTab);
    if (!isAllowed && visibleNavItems.length > 0) {
      setActiveTab(visibleNavItems[0].id);
    }
  }, [authSession, visibleNavItems, activeTab]);

  const canAddChannel = !authSession || Boolean(authSession.user.permissions.channels);
  const canEditPanelTypes = !authSession || Boolean(authSession.user.permissions.panelTypes);

  const stats = useMemo(() => {
    if (!client.state) {
      return { channels: 0, crosspoints: 0, talks: 0, peers: 0 };
    }
    const xps = Object.values(client.state.crosspoints);
    return {
      channels: client.state.channels.length,
      crosspoints: xps.filter((x) => !x.muted).length,
      talks: xps.filter((x) => x.active && x.mode !== 'pgm' && !x.muted).length,
      peers: client.state.peers.length,
    };
  }, [client.state]);

  const currentNav = visibleNavItems.find((n) => n.id === activeTab) || visibleNavItems[0] || NAV_ITEMS[0];

  const handleNavClick = (id: TabId) => {
    setActiveTab(id);
    setSidebarOpen(false);
  };

  const handleSignOut = async () => {
    const token = authSession?.token;
    setAuthSession(null);
    setChangePasswordOpen(false);
    try {
      window.localStorage.removeItem('korsak.authToken');
    } catch {
      // ignore
    }
    if (token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // ignore network errors during logout
      }
    }
  };

  if (restoringSession && !authSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0b0e11] text-[#94a3b8] text-xs font-mono">
        Restoring session...
      </div>
    );
  }

  // Always ask users to sign in on first access
  if (!authSession) {
    return (
      <AuthGate
        mode="login"
        panelOnly={panelOnly}
        connected={client.connected}
        onAuthenticated={(session) => setAuthSession(session)}
      />
    );
  }

  // Force default-password accounts to choose a new password before entering
  if (authSession.user.mustChangePassword) {
    return (
      <AuthGate
        mode="change-password"
        panelOnly={panelOnly}
        session={authSession}
        connected={client.connected}
        onAuthenticated={(session) => setAuthSession(session)}
        onCancelOrLogout={handleSignOut}
      />
    );
  }

  // Dedicated Virtual Panel-Only interface (served on panelPort or via ?mode=panel)
  if (panelOnly) {
    return (
      <div className="min-h-screen flex flex-col bg-[#0b0e11] text-[#e6ecf2]">
        <header className="sticky top-0 z-20 h-[56px] bg-[#0e1216] border-b border-[#232a33] px-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Headphones className="w-4 h-4 text-[#f59e0b]" />
            <span className="font-display text-sm font-bold tracking-tight text-[#f8fafc] whitespace-nowrap">
              Korsak Intercom — Virtual Panel
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="text-[#cbd5e1] hidden sm:inline">
              {authSession.user.displayName}{' '}
              <span className="text-[#f59e0b] font-mono uppercase">({authSession.user.role})</span>
            </span>
            {authSession.user.source !== 'ldap' && (
              <button
                type="button"
                onClick={() => setChangePasswordOpen(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#2a3340] text-[#cbd5e1] hover:border-[#f59e0b]/60 hover:text-white cursor-pointer"
                title="Change password"
              >
                <KeyRound className="w-3 h-3" />
                Password
              </button>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#2a3340] text-[#cbd5e1] hover:border-[#ef4444]/60 hover:text-white cursor-pointer"
              title="Sign out"
            >
              <LogOut className="w-3 h-3" />
              Sign Out
            </button>
            <span className={`font-mono font-medium ${client.connected ? 'text-[#22c55e]' : 'text-[#f59e0b]'}`}>
              {client.connected ? 'Connected' : 'Reconnecting'}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {client.lastError && client.lastError !== dismissedError && (
            <div className="mb-4 px-3.5 py-2.5 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 text-xs text-[#fca5a5] flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {client.lastError}
              </span>
              <button
                type="button"
                onClick={() => setDismissedError(client.lastError)}
                className="text-[#fca5a5] hover:text-white cursor-pointer"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!client.state ? (
            <div className="flex flex-col items-center justify-center py-24 text-center gap-2">
              <div className="text-sm font-medium text-[#e6ecf2]">Connecting to Korsak intercom panel service</div>
              <div className="text-xs text-[#8e99a8]">Loading assigned panel keys and audio routes…</div>
            </div>
          ) : (
            <VirtualPanel
              state={client.state}
              activePanelId={client.activePanelId}
              setActivePanelId={client.setActivePanelId}
              onSetTalk={client.setTalk}
              onSetCrosspoint={client.setCrosspoint}
              onSetPanelKey={client.setPanelKey}
              soundEnabled={client.soundEnabled}
              setSoundEnabled={client.setSoundEnabled}
              opusBitrateKbps={client.opusBitrateKbps}
              setOpusBitrateKbps={client.setOpusBitrateKbps}
              micActive={client.micActive}
              onToggleMic={client.toggleMic}
              activeInputLabel={client.activeInputLabel}
              outputDeviceId={client.outputDeviceId}
              onSetOutputDevice={client.setOutputDevice}
              audioError={client.audioError}
              connectedAudioPeers={client.connectedAudioPeers}
              detectedLocalProfile={client.detectedLocalProfile}
              masterVolumePct={client.masterVolumePct}
              onSetMasterVolumePct={client.setMasterVolumePct}
              sipState={client.sipState}
              onSipCall={client.sendSipCall}
              onSipHangup={client.sendSipHangup}
              onSipDtmf={client.sendSipDtmf}
              externalAuthSession={authSession}
              onAuthSessionChange={setAuthSession}
              panelOnly
            />
          )}
        </main>

        {changePasswordOpen && (
          <AuthGate
            mode="change-password"
            panelOnly
            voluntary
            session={authSession}
            connected={client.connected}
            onAuthenticated={(session) => {
              setAuthSession(session);
              setChangePasswordOpen(false);
            }}
            onCancelOrLogout={() => setChangePasswordOpen(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#0b0e11] text-[#e6ecf2]">
      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Console Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[232px] shrink-0 bg-[#0e1216] border-r border-[#232a33] flex flex-col transition-transform duration-150 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-[60px] shrink-0 px-5 border-b border-[#232a33] flex items-center justify-between">
          <span className="font-display text-base font-bold tracking-tight text-[#f8fafc] whitespace-nowrap">
            Korsak Intercom
          </span>
          <button
            className="lg:hidden p-1 text-[#8e99a8] hover:text-[#f8fafc] cursor-pointer"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 flex flex-col gap-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition-colors text-left whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#1a212a] text-[#f8fafc]'
                    : 'text-[#8e99a8] hover:bg-[#141920] hover:text-[#e6ecf2]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#f59e0b]' : 'text-[#64748b]'}`} />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Auth Session & Live Engine Summary */}
        <div className="shrink-0 p-4 border-t border-[#232a33] text-[11px] flex flex-col gap-2">
          <div className="pb-2 mb-1 border-b border-[#1e252e] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[#f8fafc] font-medium truncate">{authSession.user.displayName}</div>
              <div className="text-[10px] text-[#f59e0b] uppercase tracking-wider font-mono">
                {authSession.user.role}
                {authSession.user.source === 'ldap' ? ' · LDAP' : ''}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {authSession.user.source !== 'ldap' && (
                <button
                  type="button"
                  onClick={() => setChangePasswordOpen(true)}
                  className="p-1.5 rounded hover:bg-[#1a212a] text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
                  title="Change password"
                  aria-label="Change password"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="p-1.5 rounded hover:bg-[#1a212a] text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-[#94a3b8]">
            <span>Matrix Sync</span>
            <span className={`font-mono font-medium ${client.connected ? 'text-[#22c55e]' : 'text-[#f59e0b]'}`}>
              {client.connected ? 'Connected' : 'Reconnecting'}
            </span>
          </div>
          {client.state && (
            <>
              <div className="flex items-center justify-between text-[#94a3b8]">
                <span>Graph Revision</span>
                <span className="font-mono tabular-nums text-[#e6ecf2]">v{client.state.graphVersion}</span>
              </div>
              <div className="flex items-center justify-between text-[#94a3b8]">
                <span>Connected Panels</span>
                <span className="font-mono tabular-nums text-[#e6ecf2]">{stats.peers}</span>
              </div>
              {client.engineHealth && (
                <button
                  type="button"
                  onClick={() => handleNavClick('engine-health')}
                  className="mt-1 pt-2 border-t border-[#1e252e] flex flex-col gap-1.5 text-left cursor-pointer group"
                >
                  <div className="flex items-center justify-between text-[#94a3b8]">
                    <span className="group-hover:text-[#f8fafc]">Host CPU</span>
                    <span className="font-mono tabular-nums text-[#e6ecf2]">
                      {client.engineHealth.cpuUsagePct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[#0b0e11] rounded-sm overflow-hidden">
                    <div
                      className={`h-full transition-all duration-200 ${
                        client.engineHealth.cpuUsagePct > 85
                          ? 'bg-[#ef4444]'
                          : client.engineHealth.cpuUsagePct > 65
                          ? 'bg-[#eab308]'
                          : 'bg-[#22c55e]'
                      }`}
                      style={{ width: `${Math.min(100, client.engineHealth.cpuUsagePct)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[#94a3b8] pt-0.5">
                    <span className="group-hover:text-[#f8fafc]">1 ms Block</span>
                    <span
                      className={`font-mono tabular-nums ${
                        client.engineHealth.deadlineStatus === 'overload'
                          ? 'text-[#ef4444]'
                          : client.engineHealth.deadlineStatus === 'warning'
                          ? 'text-[#eab308]'
                          : 'text-[#86efac]'
                      }`}
                    >
                      {client.engineHealth.blockTimePeakUs.toFixed(0)} µs
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-[#0b0e11] rounded-sm overflow-hidden">
                    <div
                      className={`h-full transition-all duration-150 ${
                        client.engineHealth.deadlineStatus === 'overload'
                          ? 'bg-[#ef4444]'
                          : client.engineHealth.deadlineStatus === 'warning'
                          ? 'bg-[#eab308]'
                          : 'bg-[#22c55e]'
                      }`}
                      style={{
                        width: `${Math.min(100, (client.engineHealth.blockTimePeakUs / 1000) * 100)}%`,
                      }}
                    />
                  </div>
                </button>
              )}
            </>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb + primary action */}
        <header className="sticky top-0 z-20 h-[60px] bg-[#0b0e11]/95 backdrop-blur-sm border-b border-[#232a33] px-5 lg:px-7 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden p-1.5 -ml-1.5 text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-[#8e99a8] whitespace-nowrap truncate">
              <span>Korsak</span>
              <span aria-hidden="true">/</span>
              <span className="text-[#f3f6fa] font-medium">{currentNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/?mode=panel"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#2a3340] text-[#cbd5e1] hover:border-[#f59e0b]/60 hover:text-[#f8fafc] transition-colors whitespace-nowrap"
              title="Open the stripped-down Virtual Panel-only view"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Panel-Only View
            </a>
            {canAddChannel && (
              <button
                onClick={() => setAddOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#f59e0b] text-[#0b0e11] hover:bg-[#fbbf24] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Channel
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 lg:p-7 max-w-[1600px] w-full mx-auto">
          {client.lastError && client.lastError !== dismissedError && (
            <div className="mb-5 px-4 py-2.5 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 text-xs text-[#fca5a5] flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {client.lastError}
              </span>
              <button
                type="button"
                onClick={() => setDismissedError(client.lastError)}
                className="text-[#fca5a5] hover:text-white cursor-pointer"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!client.state ? (
            <div className="flex flex-col items-center justify-center py-24 text-center gap-2">
              <div className="text-sm font-medium text-[#e6ecf2]">Connecting to Korsak intercom matrix</div>
              <div className="text-xs text-[#8e99a8]">
                Loading live channels, variable-level crosspoints, and AES67 stream definitions…
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              {/* Quiet inline metric row strictly on main Matrix view */}
              {activeTab === 'matrix' && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 border-b border-[#232a33] pb-5">
                  <div>
                    <div className="text-[11px] text-[#8e99a8]">Active Channels</div>
                    <div className="font-mono text-2xl font-semibold tabular-nums text-[#f8fafc] mt-0.5">
                      {stats.channels}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#8e99a8]">Open Crosspoints</div>
                    <div className="font-mono text-2xl font-semibold tabular-nums text-[#86efac] mt-0.5">
                      {stats.crosspoints}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#8e99a8]">Active Talks</div>
                    <div className={`font-mono text-2xl font-semibold tabular-nums mt-0.5 ${stats.talks > 0 ? 'text-[#ef4444]' : 'text-[#e6ecf2]'}`}>
                      {stats.talks}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#8e99a8]">Audio Dropout Samples</div>
                    <div className="font-mono text-2xl font-semibold tabular-nums text-[#7dd3fc] mt-0.5">
                      0
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'matrix' && (
                <CrosspointMatrix
                  state={client.state}
                  onSetCrosspoint={client.setCrosspoint}
                  onClearCrosspoint={client.clearCrosspoint}
                  onSetTalk={client.setTalk}
                  onOpenAddChannel={() => setAddOpen(true)}
                />
              )}

              {activeTab === 'panel' && (
                <VirtualPanel
                  state={client.state}
                  activePanelId={client.activePanelId}
                  setActivePanelId={client.setActivePanelId}
                  onSetTalk={client.setTalk}
                  onSetCrosspoint={client.setCrosspoint}
                  onSetPanelKey={client.setPanelKey}
                  soundEnabled={client.soundEnabled}
                  setSoundEnabled={client.setSoundEnabled}
                  opusBitrateKbps={client.opusBitrateKbps}
                  setOpusBitrateKbps={client.setOpusBitrateKbps}
                  micActive={client.micActive}
                  onToggleMic={client.toggleMic}
                  activeInputLabel={client.activeInputLabel}
                  outputDeviceId={client.outputDeviceId}
                  onSetOutputDevice={client.setOutputDevice}
                  audioError={client.audioError}
                  connectedAudioPeers={client.connectedAudioPeers}
                  detectedLocalProfile={client.detectedLocalProfile}
                  masterVolumePct={client.masterVolumePct}
                  onSetMasterVolumePct={client.setMasterVolumePct}
                  sipState={client.sipState}
                  onSipCall={client.sendSipCall}
                  onSipHangup={client.sendSipHangup}
                  onSipDtmf={client.sendSipDtmf}
                  onOpenPanelConfig={() => setActiveTab('panel-config')}
                  externalAuthSession={authSession}
                  onAuthSessionChange={setAuthSession}
                />
              )}

              {activeTab === 'panel-config' && (
                <PanelConfigView
                  state={client.state}
                  activePanelId={client.activePanelId}
                  setActivePanelId={client.setActivePanelId}
                  onSetPanelKey={client.setPanelKey}
                  onSetPanelLayout={client.setPanelLayout}
                  onSetPanelPageCount={client.setPanelPageCount}
                  onUpdateChannel={client.updateChannel}
                  onSetPanelProfile={canEditPanelTypes ? client.setPanelProfile : () => {}}
                  onResetPanelLayout={client.resetPanelLayout}
                  onSetHardwareAudio={canEditPanelTypes ? client.setHardwareAudio : () => {}}
                  onReportEndpointDetection={client.reportEndpointDetection}
                  detectedLocalProfile={client.detectedLocalProfile}
                  authToken={authSession?.token ?? null}
                />
              )}

              {activeTab === 'dsp' && (
                <SourceDspView
                  state={client.state}
                  engineHealth={client.engineHealth}
                  onSetSourceDsp={client.setSourceDsp}
                  onResetSourceDsp={client.resetSourceDsp}
                  onOpenEngineHealth={() => setActiveTab('engine-health')}
                />
              )}

              {activeTab === 'meterbridge' && (
                <MeterbridgeView
                  state={client.state}
                  activePanelId={client.activePanelId}
                  isAdmin={authSession.user.role === 'admin'}
                  canAdjustGain={canAddChannel}
                  micActive={client.micActive}
                  soloChannelId={client.soloChannelId}
                  onSetSoloChannel={client.setSoloChannelId}
                  liveInputDbfs={client.liveInputDbfs}
                  setMeteringEnabled={client.setMeteringEnabled}
                  onUpdateChannel={client.updateChannel}
                />
              )}

              {activeTab === 'engine-health' && (
                <EngineHealthView
                  engineHealth={client.engineHealth}
                  overloadLog={client.overloadLog}
                  debugLog={client.debugLog}
                  debugLoggingEnabled={client.state.debugLoggingEnabled}
                  onSetDebugLogging={client.setDebugLogging}
                  onClearLogs={client.clearEngineLogs}
                />
              )}

              {activeTab === 'channels' && (
                <ChannelsView
                  state={client.state}
                  onCreateChannel={client.createChannel}
                  onUpdateChannel={client.updateChannel}
                  onSetCrosspoint={client.setCrosspoint}
                  onDeleteChannel={client.deleteChannel}
                  onOpenAddChannel={() => setAddOpen(true)}
                  onResetPreset={client.resetPreset}
                />
              )}

              {activeTab === 'ifb' && (
                <IfbConfigView
                  state={client.state}
                  onConfigureIfb={client.configureIfb}
                  onSetTalk={client.setTalk}
                  onCreateChannel={client.createChannel}
                />
              )}

              {activeTab === 'aes67' && (
                <Aes67View
                  state={client.state}
                  onUpdateChannel={client.updateChannel}
                  onOpenRouting={() => setActiveTab('routing')}
                />
              )}

              {activeTab === 'sip' && (
                <SipTelephoneView
                  state={client.state}
                  sipState={client.sipState}
                  onSipStateChange={client.setSipState}
                  authToken={authSession?.token ?? null}
                  canConfigure={!authSession || Boolean(authSession.user.permissions.channels || authSession.user.permissions.systemOptions)}
                />
              )}

              {activeTab === 'routing' && (
                <NetworkRoutingView state={client.state} />
              )}

              {activeTab === 'remote' && (
                <RemoteAccessView
                  state={client.state}
                  onOpenGuide={() => {
                    setDocsInitialTab('remote-access');
                    setActiveTab('docs');
                  }}
                />
              )}

              {activeTab === 'controllers' && (
                <ControllersAndCodeView
                  state={client.state}
                  activePanelId={client.activePanelId}
                  onSetTalk={client.setTalk}
                  onSetCrosspoint={client.setCrosspoint}
                />
              )}

              {activeTab === 'benchmark' && <SystemTestView />}

              {activeTab === 'configs' && (
                <ConfigurationsView
                  state={client.state}
                  onResetPreset={client.resetPreset}
                  authToken={authSession?.token ?? null}
                />
              )}

              {activeTab === 'access' && (
                <AccessControlView
                  state={client.state}
                  authToken={authSession?.token ?? null}
                />
              )}

              {activeTab === 'options' && (
                <GeneralOptionsView
                  uiTheme={uiTheme}
                  onChangeTheme={setUiTheme}
                  connected={client.connected}
                  authToken={authSession?.token ?? null}
                />
              )}

              {activeTab === 'docs' && <DocsView initialDoc={docsInitialTab} />}
            </div>
          )}
        </main>
      </div>

      {changePasswordOpen && (
        <AuthGate
          mode="change-password"
          voluntary
          session={authSession}
          connected={client.connected}
          onAuthenticated={(session) => {
            setAuthSession(session);
            setChangePasswordOpen(false);
          }}
          onCancelOrLogout={() => setChangePasswordOpen(false)}
        />
      )}

      {client.state && canAddChannel && (
        <AddChannelModal
          open={addOpen}
          onClose={() => setAddOpen(false)}
          existingChannels={client.state.channels}
          onCreate={client.createChannel}
        />
      )}
    </div>
  );
}
