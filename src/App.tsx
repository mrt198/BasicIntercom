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
} from 'lucide-react';
import type { UiThemeId } from './types/intercom';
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
  | 'options'
  | 'docs';

const VALID_THEMES: UiThemeId[] = ['slate', 'obsidian', 'amber', 'daylight'];

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Grid3X3 }> = [
  { id: 'matrix', label: 'Crosspoint Matrix', icon: Grid3X3 },
  { id: 'panel', label: 'Virtual Panel', icon: Headphones },
  { id: 'panel-config', label: 'Panel Config', icon: SlidersHorizontal },
  { id: 'dsp', label: 'Source DSP', icon: AudioWaveform },
  { id: 'engine-health', label: 'Engine Health', icon: Activity },
  { id: 'channels', label: 'Channels & 4-Wire', icon: Layers },
  { id: 'ifb', label: 'IFB Config', icon: GitBranch },
  { id: 'aes67', label: 'AES67, SAP & Ravenna', icon: Radio },
  { id: 'routing', label: 'Network Routing', icon: ArrowLeftRight },
  { id: 'remote', label: 'Remote Access', icon: ShieldCheck },
  { id: 'controllers', label: 'Hardware & Code', icon: Cpu },
  { id: 'benchmark', label: 'System Test', icon: Gauge },
  { id: 'options', label: 'General Options', icon: Settings },
  { id: 'docs', label: 'Docs & README', icon: BookOpen },
];

export default function App() {
  const client = useIntercomClient();
  const [activeTab, setActiveTab] = useState<TabId>('matrix');
  const [addOpen, setAddOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [uiTheme, setUiTheme] = useState<UiThemeId>(() => {
    try {
      const saved = window.localStorage.getItem('korsak.uiTheme') as UiThemeId | null;
      return saved && VALID_THEMES.includes(saved) ? saved : 'slate';
    } catch {
      return 'slate';
    }
  });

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

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  const handleNavClick = (id: TabId) => {
    setActiveTab(id);
    setSidebarOpen(false);
  };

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
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[232px] shrink-0 bg-[#0e1216] border-r border-[#232a33] flex flex-col justify-between transition-transform duration-150 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col">
          <div className="h-[60px] px-5 border-b border-[#232a33] flex items-center justify-between">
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

          <nav className="p-3 flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium transition-colors text-left whitespace-nowrap cursor-pointer ${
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
        </div>

        {/* Live Engine Connection Summary (real WS state only) */}
        <div className="p-4 border-t border-[#232a33] text-[11px] flex flex-col gap-2">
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
                <span>Sample Clock</span>
                <span className="font-mono tabular-nums text-[#e6ecf2]">48 kHz</span>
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
        {/* Top Bar Contract: Breadcrumb + 1 primary action */}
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

          <button
            onClick={() => setAddOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#f59e0b] text-[#0b0e11] hover:bg-[#fbbf24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Channel
          </button>
        </header>

        <main className="flex-1 p-5 lg:p-7 max-w-[1600px] w-full mx-auto">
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
                  connectedAudioPeers={client.connectedAudioPeers}
                  detectedLocalProfile={client.detectedLocalProfile}
                  onOpenPanelConfig={() => setActiveTab('panel-config')}
                />
              )}

              {activeTab === 'panel-config' && (
                <PanelConfigView
                  state={client.state}
                  activePanelId={client.activePanelId}
                  setActivePanelId={client.setActivePanelId}
                  onSetPanelKey={client.setPanelKey}
                  onSetPanelLayout={client.setPanelLayout}
                  onSetPanelProfile={client.setPanelProfile}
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

              {activeTab === 'options' && (
                <GeneralOptionsView
                  uiTheme={uiTheme}
                  onChangeTheme={setUiTheme}
                  connected={client.connected}
                />
              )}

              {activeTab === 'docs' && <DocsView />}
            </div>
          )}
        </main>
      </div>

      {client.state && (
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
