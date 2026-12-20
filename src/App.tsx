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
  LogIn,
  LogOut,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import type { AuthSession, UiThemeId, UserPermissions } from './types/intercom';
import { useIntercomClient } from './hooks/useIntercomClient';
import { CrosspointMatrix } from './components/CrosspointMatrix';
import { VirtualPanel } from './components/VirtualPanel';
import { PanelConfigView } from './components/PanelConfigView';
import { SourceDspView } from './components/SourceDspView';
import { EngineHealthView } from './components/EngineHealthView';
import { ChannelsView } from './components/ChannelsView';
import { IfbConfigView } from './components/IfbConfigView';
import { Aes67View } from './components/Aes67View';
import { ControllersAndCodeView } from './components/ControllersAndCodeView';
import { SystemTestView } from './components/SystemTestView';
import { DocsView } from './components/DocsView';
import { GeneralOptionsView } from './components/GeneralOptionsView';
import { NetworkRoutingView } from './components/NetworkRoutingView';
import { RemoteAccessView } from './components/RemoteAccessView';
import { AccessControlView } from './components/AccessControlView';
import { ConfigurationsView } from './components/ConfigurationsView';
import { AddChannelModal } from './components/AddChannelModal';

type TabId =
  | 'matrix'
  | 'panel'
  | 'panel-config'
  | 'dsp'
  | 'engine-health'
  | 'channels'
  | 'ifb'
  | 'aes67'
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
  { id: 'engine-health', label: 'Engine Health', icon: Activity, perm: 'systemOptions' },
  { id: 'channels', label: 'Channels & 4-Wire', icon: Layers, perm: 'channels' },
  { id: 'ifb', label: 'IFB Config', icon: GitBranch, perm: 'ifb' },
  { id: 'aes67', label: 'AES67, SAP & Ravenna', icon: Radio, perm: 'aes67' },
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
  const [addOpen, setAddOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);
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

  // Keep WebSocket connection synchronized with the current in-memory Bearer token
  useEffect(() => {
    client.sendAuthToken(authSession?.token ?? null);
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

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername.trim(), password: loginPassword }),
      });
      const data = (await res.json()) as Partial<AuthSession> & { error?: string };
      if (!res.ok || !data.token || !data.user) {
        setLoginError(data.error || 'Sign-in failed.');
        return;
      }
      setAuthSession({
        token: data.token,
        user: data.user,
        expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 12 * 3600 * 1000,
        encryptedTransport: Boolean(data.encryptedTransport),
      });
      setLoginOpen(false);
      setLoginPassword('');
      setLoginUsername('');
    } catch {
      setLoginError('Unable to reach authentication server.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleSignOut = async () => {
    const token = authSession?.token;
    setAuthSession(null);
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
              externalAuthSession={authSession}
              onAuthSessionChange={setAuthSession}
              panelOnly
            />
          )}
        </main>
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
          {authSession ? (
            <div className="pb-2 mb-1 border-b border-[#1e252e] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[#f8fafc] font-medium truncate">{authSession.user.displayName}</div>
                <div className="text-[10px] text-[#f59e0b] uppercase tracking-wider font-mono">
                  {authSession.user.role}
                  {authSession.user.source === 'ldap' ? ' · LDAP' : ''}
                </div>
              </div>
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
          ) : (
            <button
              type="button"
              onClick={() => {
                setLoginError(null);
                setLoginOpen(true);
              }}
              className="mb-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#2a3340] bg-[#141920] text-[#e6ecf2] hover:border-[#f59e0b]/60 hover:text-[#f8fafc] transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 text-[#f59e0b]" />
              Sign In
            </button>
          )}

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
                  onSetPanelProfile={canEditPanelTypes ? client.setPanelProfile : () => {}}
                  onResetPanelLayout={client.resetPanelLayout}
                  onReportEndpointDetection={client.reportEndpointDetection}
                  detectedLocalProfile={client.detectedLocalProfile}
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

              {activeTab === 'routing' && (
                <NetworkRoutingView state={client.state} />
              )}

              {activeTab === 'remote' && <RemoteAccessView state={client.state} />}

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

              {activeTab === 'docs' && <DocsView />}
            </div>
          )}
        </main>
      </div>

      {/* Sign-In Modal */}
      {loginOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setLoginOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[#12161b] border border-[#2a3340] rounded-lg shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#232a33] flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f8fafc]">
                <LogIn className="w-4 h-4 text-[#f59e0b]" />
                Sign In to Korsak
              </div>
              <button
                type="button"
                onClick={() => setLoginOpen(false)}
                className="text-[#8e99a8] hover:text-[#f8fafc] cursor-pointer"
                aria-label="Close sign-in dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSignIn} className="p-5 flex flex-col gap-3.5">
              <div className="text-[11px] text-[#8e99a8]">
                Sign in with a local Korsak account or an LDAP directory account. Session tokens are stored only in browser memory.
              </div>
              {loginError && (
                <div className="px-3 py-2 rounded border border-[#ef4444]/40 bg-[#ef4444]/10 text-xs text-[#fca5a5]">
                  {loginError}
                </div>
              )}
              <label className="flex flex-col gap-1 text-xs">
                <span className="text-[#cbd5e1]">Username</span>
                <input
                  type="text"
                  autoComplete="username"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  required
                  className="px-3 py-2 rounded bg-[#0b0e11] border border-[#2a3340] text-[#f8fafc] focus:outline-none focus:border-[#f59e0b]"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="text-[#cbd5e1]">Password</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                  className="px-3 py-2 rounded bg-[#0b0e11] border border-[#2a3340] text-[#f8fafc] focus:outline-none focus:border-[#f59e0b]"
                />
              </label>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLoginOpen(false)}
                  className="px-3 py-1.5 text-xs rounded border border-[#2a3340] text-[#cbd5e1] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="px-4 py-1.5 text-xs font-semibold rounded bg-[#f59e0b] text-[#0b0e11] hover:bg-[#fbbf24] disabled:opacity-50 cursor-pointer"
                >
                  {loginBusy ? 'Signing in…' : 'Sign In'}
                </button>
              </div>
            </form>
          </div>
        </div>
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
