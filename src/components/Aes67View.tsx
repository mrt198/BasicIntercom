import { useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Check,
  Download,
  ExternalLink,
  Server,
  UploadCloud,
  Activity,
  Unplug,
  AlertTriangle,
  ArrowLeftRight,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  type Aes67DaemonConfig,
  type IntercomChannel,
  type IntercomState,
  type NmosServerConfig,
  generateRavennaAnnouncement,
  generateSapPacket,
  generateSdp,
} from '../types/intercom';

interface Aes67ViewProps {
  state: IntercomState;
  onUpdateChannel: (channelId: string, patch: Partial<IntercomChannel>) => void;
  onOpenRouting?: () => void;
}

type InspectorTab = 'sdp' | 'sap' | 'ravenna' | 'avahi' | 'nmos';

const DEFAULT_NMOS: NmosServerConfig = {
  enabled: false,
  registryUrl: '',
  queryUrl: '',
  nodeLabel: 'Korsak Intercom Core',
  apiVersion: 'v1.3',
  heartbeatIntervalSec: 5,
  autoRegister: false,
  nodeId: '',
  deviceId: '',
  lastRegisteredAt: null,
  lastHeartbeatAt: null,
  lastStatus: 'idle',
  lastError: null,
  registeredCount: 0,
};

export function Aes67View({ state, onUpdateChannel, onOpenRouting }: Aes67ViewProps) {
  const aesChannels = useMemo(
    () => state.channels.filter((c) => c.transport === 'aes67' || c.aes67Multicast),
    [state.channels]
  );

  const [selectedId, setSelectedId] = useState<string>(aesChannels[0]?.id || '');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('sdp');
  const [copied, setCopied] = useState(false);

  const [nmosConfig, setNmosConfig] = useState<NmosServerConfig>(DEFAULT_NMOS);
  const [nmosBundle, setNmosBundle] = useState<unknown>(null);
  const [nmosBusy, setNmosBusy] = useState(false);
  const [nmosMsg, setNmosMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const [daemonConfig, setDaemonConfig] = useState<Aes67DaemonConfig>({
    enabled: false,
    baseUrl: '',
    autoSyncFlows: false,
    lastStatus: 'idle',
    lastSyncAt: null,
    lastError: null,
    remoteSourceCount: 0,
    remoteSinkCount: 0,
  });
  const [daemonBusy, setDaemonBusy] = useState(false);
  const [daemonMsg, setDaemonMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const loadDaemon = async () => {
    try {
      const r = await fetch('/api/aes67-daemon/config');
      if (r.ok) {
        const d = await r.json();
        setDaemonConfig(d.config as Aes67DaemonConfig);
      }
    } catch {
      // keep existing UI state
    }
  };

  const saveDaemonConfig = async () => {
    setDaemonBusy(true);
    setDaemonMsg(null);
    try {
      const r = await fetch('/api/aes67-daemon/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: daemonConfig.baseUrl,
          enabled: Boolean(daemonConfig.baseUrl.trim()),
          autoSyncFlows: daemonConfig.autoSyncFlows,
        }),
      });
      const d = await r.json();
      if (!r.ok) {
        setDaemonMsg({ kind: 'error', text: d.error || 'Could not save daemon URL.' });
        return;
      }
      setDaemonConfig(d.config);
      setDaemonMsg({ kind: 'ok', text: 'aes67-linux-daemon endpoint saved.' });
    } catch {
      setDaemonMsg({ kind: 'error', text: 'Network error saving daemon config.' });
    } finally {
      setDaemonBusy(false);
    }
  };

  const checkDaemonStatus = async () => {
    setDaemonBusy(true);
    setDaemonMsg(null);
    try {
      await fetch('/api/aes67-daemon/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: daemonConfig.baseUrl,
          autoSyncFlows: daemonConfig.autoSyncFlows,
        }),
      });
      const r = await fetch('/api/aes67-daemon/status');
      const d = await r.json();
      if (d.config) setDaemonConfig(d.config);
      setDaemonMsg(
        r.ok
          ? {
              kind: 'ok',
              text: `Connected: ${d.config.remoteSourceCount} source(s) and ${d.config.remoteSinkCount} sink(s) reported by daemon.`,
            }
          : { kind: 'error', text: d.error || 'Could not reach aes67-linux-daemon.' }
      );
    } catch {
      setDaemonMsg({ kind: 'error', text: 'Network error contacting daemon.' });
    } finally {
      setDaemonBusy(false);
    }
  };

  const syncAllDaemonFlows = async () => {
    setDaemonBusy(true);
    setDaemonMsg(null);
    try {
      await fetch('/api/aes67-daemon/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: daemonConfig.baseUrl,
          enabled: true,
          autoSyncFlows: daemonConfig.autoSyncFlows,
        }),
      });
      const r = await fetch('/api/aes67-daemon/sync', { method: 'POST' });
      const d = await r.json();
      if (d.config) setDaemonConfig(d.config);
      setDaemonMsg(
        r.ok
          ? { kind: 'ok', text: `Synced ${d.pushedSources} source flow(s) and ${d.pushedSinks} sink receiver(s) to daemon.` }
          : { kind: 'error', text: d.error || 'Sync failed.' }
      );
    } catch {
      setDaemonMsg({ kind: 'error', text: 'Network error syncing flows to daemon.' });
    } finally {
      setDaemonBusy(false);
    }
  };

  const pushSingleDaemonSource = async (channelId: string, label: string) => {
    setDaemonBusy(true);
    setDaemonMsg(null);
    try {
      const r = await fetch(`/api/aes67-daemon/source/${encodeURIComponent(channelId)}`, { method: 'POST' });
      const d = await r.json();
      if (d.config) setDaemonConfig(d.config);
      setDaemonMsg(
        r.ok
          ? { kind: 'ok', text: `Created/updated daemon source #${d.sourceId} for ${label}.` }
          : { kind: 'error', text: d.error || `Failed pushing ${label}.` }
      );
    } catch {
      setDaemonMsg({ kind: 'error', text: `Network error pushing ${label}.` });
    } finally {
      setDaemonBusy(false);
    }
  };

  const deleteSingleDaemonSource = async (channelId: string, label: string) => {
    setDaemonBusy(true);
    setDaemonMsg(null);
    try {
      const r = await fetch(`/api/aes67-daemon/source/${encodeURIComponent(channelId)}`, { method: 'DELETE' });
      const d = await r.json();
      if (d.config) setDaemonConfig(d.config);
      setDaemonMsg(
        r.ok
          ? { kind: 'ok', text: `Deleted daemon source #${d.sourceId} (${label}).` }
          : { kind: 'error', text: d.error || `Failed deleting ${label}.` }
      );
    } catch {
      setDaemonMsg({ kind: 'error', text: `Network error deleting ${label}.` });
    } finally {
      setDaemonBusy(false);
    }
  };

  const loadNmos = async () => {
    try {
      const [cfgRes, resRes] = await Promise.all([
        fetch('/api/nmos/config'),
        fetch('/api/nmos/resources'),
      ]);
      if (cfgRes.ok) {
        const d = await cfgRes.json();
        setNmosConfig(d.config as NmosServerConfig);
      }
      if (resRes.ok) {
        const b = await resRes.json();
        setNmosBundle(b);
      }
    } catch {
      // keep existing UI state
    }
  };

  useEffect(() => {
    void loadNmos();
    void loadDaemon();
  }, [aesChannels.length]);

  const saveNmosConfig = async () => {
    setNmosBusy(true);
    setNmosMsg(null);
    try {
      const r = await fetch('/api/nmos/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: nmosConfig.enabled,
          registryUrl: nmosConfig.registryUrl,
          queryUrl: nmosConfig.queryUrl,
          nodeLabel: nmosConfig.nodeLabel,
          apiVersion: nmosConfig.apiVersion,
          heartbeatIntervalSec: nmosConfig.heartbeatIntervalSec,
          autoRegister: nmosConfig.autoRegister,
        }),
      });
      const d = await r.json();
      if (!r.ok) {
        setNmosMsg({ kind: 'error', text: d.error || 'Could not save NMOS configuration.' });
        return;
      }
      setNmosConfig(d.config);
      setNmosMsg({ kind: 'ok', text: 'NMOS registration settings saved.' });
      await loadNmos();
    } catch {
      setNmosMsg({ kind: 'error', text: 'Network error saving NMOS configuration.' });
    } finally {
      setNmosBusy(false);
    }
  };

  const handleNmosRegister = async () => {
    setNmosBusy(true);
    setNmosMsg(null);
    try {
      // Save latest form values first so users don't have to click twice
      await fetch('/api/nmos/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          registryUrl: nmosConfig.registryUrl,
          queryUrl: nmosConfig.queryUrl,
          nodeLabel: nmosConfig.nodeLabel,
          apiVersion: nmosConfig.apiVersion,
          heartbeatIntervalSec: nmosConfig.heartbeatIntervalSec,
          autoRegister: nmosConfig.autoRegister,
        }),
      });
      const r = await fetch('/api/nmos/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json();
      if (d.config) setNmosConfig(d.config);
      if (!r.ok) {
        setNmosMsg({ kind: 'error', text: d.error || 'NMOS registration failed.' });
        return;
      }
      setNmosMsg({
        kind: 'ok',
        text: `Registered ${d.succeeded}/${d.attempted} IS-04 resources (node, device, flows, senders, receivers).`,
      });
      await loadNmos();
    } catch {
      setNmosMsg({ kind: 'error', text: 'Unable to reach NMOS registration endpoint.' });
    } finally {
      setNmosBusy(false);
    }
  };

  const handleNmosHeartbeat = async () => {
    setNmosBusy(true);
    setNmosMsg(null);
    try {
      const r = await fetch('/api/nmos/heartbeat', { method: 'POST' });
      const d = await r.json();
      if (d.config) setNmosConfig(d.config);
      setNmosMsg(
        r.ok
          ? { kind: 'ok', text: 'NMOS node health heartbeat acknowledged.' }
          : { kind: 'error', text: d.error || 'Heartbeat failed.' }
      );
    } catch {
      setNmosMsg({ kind: 'error', text: 'Could not send heartbeat.' });
    } finally {
      setNmosBusy(false);
    }
  };

  const handleNmosDeregister = async () => {
    setNmosBusy(true);
    setNmosMsg(null);
    try {
      const r = await fetch('/api/nmos/register', { method: 'DELETE' });
      const d = await r.json();
      if (d.config) setNmosConfig(d.config);
      setNmosMsg(
        r.ok
          ? { kind: 'ok', text: 'Node deregistered from NMOS server.' }
          : { kind: 'error', text: d.error || 'Deregister failed.' }
      );
    } catch {
      setNmosMsg({ kind: 'error', text: 'Could not deregister node.' });
    } finally {
      setNmosBusy(false);
    }
  };

  const selectedChannel = aesChannels.find((c) => c.id === selectedId) || aesChannels[0];
  const sdpText = selectedChannel ? generateSdp(selectedChannel) : '';
  const sapInfo = selectedChannel ? generateSapPacket(selectedChannel) : null;
  const ravennaInfo = selectedChannel ? generateRavennaAnnouncement(selectedChannel) : null;

  const displayedContent =
    inspectorTab === 'nmos'
      ? JSON.stringify(nmosBundle || {}, null, 2)
      : !selectedChannel
      ? ''
      : inspectorTab === 'sdp'
      ? sdpText
      : inspectorTab === 'sap' && sapInfo
      ? JSON.stringify(
          {
            protocol: sapInfo.protocol,
            multicastGroup: `${sapInfo.multicastGroup}:${sapInfo.port}`,
            versionFlags: sapInfo.versionFlags,
            msgIdHash: sapInfo.msgIdHash,
            originatingSource: sapInfo.originatingSource,
            payloadType: sapInfo.payloadType,
            intervalSec: sapInfo.intervalSec,
            headerBytesHex: sapInfo.headerBytesHex,
            sdpBytes: sapInfo.sdpBytes,
            enabled: sapInfo.enabled,
          },
          null,
          2
        )
      : inspectorTab === 'ravenna' && ravennaInfo
      ? JSON.stringify(
          {
            protocol: ravennaInfo.protocol,
            mdnsMulticast: ravennaInfo.mdnsMulticast,
            instanceName: ravennaInfo.instanceName,
            serviceType: ravennaInfo.serviceType,
            subtype: ravennaInfo.subtype,
            rtspUrl: ravennaInfo.rtspUrl,
            enabled: ravennaInfo.enabled,
            txtRecords: ravennaInfo.txtRecords,
          },
          null,
          2
        )
      : ravennaInfo?.avahiServiceXml || '';

  const handleCopy = async () => {
    await navigator.clipboard.writeText(displayedContent);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleDownloadNmosJson = () => {
    const blob = new Blob([JSON.stringify(nmosBundle || {}, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'korsak-nmos-is04.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            AES67 Flows — SAP, Ravenna & NMOS Discovery
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Publish AES67 senders and receivers via RFC 2974 SAP, Ravenna mDNS / RTSP, and AMWA NMOS IS-04 registration for simple studio patching.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-col items-end gap-0.5 font-mono text-xs text-[#94a3b8] tabular-nums">
            <div>PTPv2 Domain {state.ptpGrandmaster.domain} · {state.ptpGrandmaster.syncState}</div>
            <div className="flex items-center gap-3 text-[11px]">
              <a
                href="/api/ravenna/sessions"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#f59e0b] hover:underline"
              >
                Ravenna JSON <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="/api/nmos/resources"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#38bdf8] hover:underline"
              >
                NMOS IS-04 JSON <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {onOpenRouting && (
            <button
              type="button"
              onClick={onOpenRouting}
              className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#12161b] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] whitespace-nowrap cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-[#f59e0b]" />
              Open Routing
            </button>
          )}
        </div>
      </div>

      {/* NMOS Registration Server Panel */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-[#f59e0b]" />
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              NMOS IS-04 Registration Server
            </h3>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-[#8e99a8]">
            <span>
              Status:{' '}
              <span
                className={
                  nmosConfig.lastStatus === 'registered'
                    ? 'text-[#22c55e]'
                    : nmosConfig.lastStatus === 'error'
                    ? 'text-[#ef4444]'
                    : 'text-[#cbd5e1]'
                }
              >
                {nmosConfig.lastStatus === 'registered'
                  ? `Registered (${nmosConfig.registeredCount})`
                  : nmosConfig.lastStatus === 'error'
                  ? 'Unreachable / Error'
                  : 'Idle'}
              </span>
            </span>
            {nmosConfig.lastRegisteredAt && (
              <span>Last: {new Date(nmosConfig.lastRegisteredAt).toLocaleTimeString()}</span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">Registration API URL</span>
            <input
              type="text"
              value={nmosConfig.registryUrl}
              onChange={(e) => setNmosConfig((p) => ({ ...p, registryUrl: e.target.value }))}
              placeholder="http://10.20.0.50:8010"
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">Query API URL (optional)</span>
            <input
              type="text"
              value={nmosConfig.queryUrl}
              onChange={(e) => setNmosConfig((p) => ({ ...p, queryUrl: e.target.value }))}
              placeholder="Defaults to Registration URL"
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">NMOS Node Label</span>
            <input
              type="text"
              value={nmosConfig.nodeLabel}
              onChange={(e) => setNmosConfig((p) => ({ ...p, nodeLabel: e.target.value }))}
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-xs">
              <span className="text-[#94a3b8]">API Version</span>
              <select
                value={nmosConfig.apiVersion}
                onChange={(e) => setNmosConfig((p) => ({ ...p, apiVersion: e.target.value === 'v1.2' ? 'v1.2' : 'v1.3' }))}
                className="px-2.5 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
              >
                <option value="v1.3">IS-04 v1.3</option>
                <option value="v1.2">IS-04 v1.2</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-xs">
              <span className="text-[#94a3b8]">Heartbeat (s)</span>
              <input
                type="number"
                min={2}
                max={60}
                value={nmosConfig.heartbeatIntervalSec}
                onChange={(e) => setNmosConfig((p) => ({ ...p, heartbeatIntervalSec: Math.round(Number(e.target.value) || 5) }))}
                className="px-2.5 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono tabular-nums text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#232a33]">
          <label className="flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
            <input
              type="checkbox"
              checked={nmosConfig.autoRegister}
              onChange={(e) => setNmosConfig((p) => ({ ...p, autoRegister: e.target.checked }))}
              className="accent-[#f59e0b] w-3.5 h-3.5 cursor-pointer"
            />
            Include newly created AES67 channels in NMOS registration automatically
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={nmosBusy}
              onClick={() => void saveNmosConfig()}
              className="px-3 py-1.5 rounded-md border border-[#2b333e] bg-[#0b0e11] text-xs text-[#e6ecf2] hover:border-[#f59e0b] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              Save Server
            </button>
            <button
              type="button"
              disabled={nmosBusy}
              onClick={() => void handleNmosHeartbeat()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#2b333e] bg-[#0b0e11] text-xs text-[#cbd5e1] hover:border-[#f59e0b] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              Heartbeat
            </button>
            <button
              type="button"
              disabled={nmosBusy}
              onClick={() => void handleNmosDeregister()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#2b333e] bg-[#0b0e11] text-xs text-[#cbd5e1] hover:text-[#fca5a5] hover:border-[#7f1d1d] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <Unplug className="w-3.5 h-3.5" />
              Deregister
            </button>
            <button
              type="button"
              disabled={nmosBusy}
              onClick={() => void handleNmosRegister()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Register Flows & Receivers
            </button>
          </div>
        </div>

        {nmosMsg && (
          <div
            className={`px-3.5 py-2.5 rounded-md border text-xs flex items-center gap-2 ${
              nmosMsg.kind === 'error'
                ? 'bg-[#2a1518] border-[#7f1d1d] text-[#fecaca]'
                : 'bg-[#112217] border-[#14532d] text-[#bbf7d0]'
            }`}
          >
            {nmosMsg.kind === 'error' ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#ef4444]" />
            ) : (
              <Check className="w-3.5 h-3.5 shrink-0 text-[#22c55e]" />
            )}
            <span>{nmosMsg.text}</span>
          </div>
        )}
      </section>

      {/* bondagit/aes67-linux-daemon Control Bridge */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-[#f59e0b]" />
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              aes67-linux-daemon Flow Control Bridge
            </h3>
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#8e99a8]">
            Status:{' '}
            <span
              className={
                daemonConfig.lastStatus === 'connected'
                  ? 'text-[#22c55e]'
                  : daemonConfig.lastStatus === 'error'
                  ? 'text-[#ef4444]'
                  : 'text-[#cbd5e1]'
              }
            >
              {daemonConfig.lastStatus === 'connected'
                ? `Connected (${daemonConfig.remoteSourceCount} TX / ${daemonConfig.remoteSinkCount} RX)`
                : daemonConfig.lastStatus === 'error'
                ? 'Unreachable / Error'
                : 'Idle'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">Daemon HTTP API URL (bondagit/aes67-linux-daemon)</span>
            <input
              type="text"
              value={daemonConfig.baseUrl}
              onChange={(e) => setDaemonConfig((p) => ({ ...p, baseUrl: e.target.value }))}
              placeholder="http://10.20.0.10:8080"
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={daemonBusy}
              onClick={() => void saveDaemonConfig()}
              className="px-3 py-2 rounded-md border border-[#2b333e] bg-[#0b0e11] text-xs text-[#e6ecf2] hover:border-[#f59e0b] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              Save URL
            </button>
            <button
              type="button"
              disabled={daemonBusy}
              onClick={() => void checkDaemonStatus()}
              className="px-3 py-2 rounded-md border border-[#2b333e] bg-[#0b0e11] text-xs text-[#cbd5e1] hover:border-[#f59e0b] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              Check Status
            </button>
            <button
              type="button"
              disabled={daemonBusy}
              onClick={() => void syncAllDaemonFlows()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              Sync All Flows
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
          <input
            type="checkbox"
            checked={daemonConfig.autoSyncFlows}
            onChange={(e) => setDaemonConfig((p) => ({ ...p, autoSyncFlows: e.target.checked }))}
            className="accent-[#f59e0b] w-3.5 h-3.5 cursor-pointer"
          />
          Auto-sync new/deleted AES67 flows via <span className="font-mono text-[#7dd3fc]">PUT/DELETE /api/source/&#123;id&#125;</span>
        </label>

        {daemonMsg && (
          <div
            className={`px-3.5 py-2.5 rounded-md border text-xs flex items-center gap-2 ${
              daemonMsg.kind === 'error'
                ? 'bg-[#2a1518] border-[#7f1d1d] text-[#fecaca]'
                : 'bg-[#112217] border-[#14532d] text-[#bbf7d0]'
            }`}
          >
            {daemonMsg.kind === 'error' ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#ef4444]" />
            ) : (
              <Check className="w-3.5 h-3.5 shrink-0 text-[#22c55e]" />
            )}
            <span>{daemonMsg.text}</span>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_1fr] gap-5 items-start">
        <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] text-[#8e99a8]">
                <th className="py-3 px-4">4-Wire Flow</th>
                <th className="py-3 px-4">Multicast IP:Port</th>
                <th className="py-3 px-4">Format</th>
                <th className="py-3 px-3 text-center">SAP</th>
                <th className="py-3 px-3 text-center">Ravenna</th>
                <th className="py-3 px-3 text-center">NMOS</th>
                <th className="py-3 px-3 text-center">Daemon</th>
                <th className="py-3 px-4 text-right">Files</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {aesChannels.map((ch) => {
                const sapOn = ch.sapEnabled !== false;
                const ravOn = ch.ravennaEnabled !== false;
                const nmosOn = ch.nmosEnabled !== false;
                return (
                  <tr
                    key={ch.id}
                    onClick={() => setSelectedId(ch.id)}
                    className={`cursor-pointer transition-colors ${
                      selectedChannel?.id === ch.id ? 'bg-[#1a222c]' : 'hover:bg-[#151b22]'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-[#f8fafc]">{ch.label}</div>
                      <div className="text-[11px] text-[#8e99a8]">{ch.name}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#7dd3fc] whitespace-nowrap">
                      {ch.aes67Multicast || '239.69.1.10'}:{ch.aes67Port || 5004}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#cbd5e1] whitespace-nowrap">
                      L24/48k/{ch.aes67Channels || 1} · {ch.aes67PtimeMs || 1}ms
                    </td>
                    <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => onUpdateChannel(ch.id, { sapEnabled: !sapOn })}
                        className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                          sapOn
                            ? 'bg-[#38bdf8]/15 border-[#38bdf8]/60 text-[#7dd3fc]'
                            : 'bg-[#0b0e11] border-[#2b333e] text-[#64748b]'
                        }`}
                      >
                        {sapOn ? 'On' : 'Off'}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => onUpdateChannel(ch.id, { ravennaEnabled: !ravOn })}
                        className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                          ravOn
                            ? 'bg-[#f59e0b]/15 border-[#f59e0b]/60 text-[#fde047]'
                            : 'bg-[#0b0e11] border-[#2b333e] text-[#64748b]'
                        }`}
                      >
                        {ravOn ? 'On' : 'Off'}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => onUpdateChannel(ch.id, { nmosEnabled: !nmosOn })}
                        className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                          nmosOn
                            ? 'bg-[#22c55e]/15 border-[#22c55e]/60 text-[#86efac]'
                            : 'bg-[#0b0e11] border-[#2b333e] text-[#64748b]'
                        }`}
                      >
                        {nmosOn ? 'On' : 'Off'}
                      </button>
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={daemonBusy}
                          onClick={() => void pushSingleDaemonSource(ch.id, ch.label)}
                          title="Create or update this flow on aes67-linux-daemon"
                          className="px-2 py-1 rounded text-[10px] font-mono border border-[#2b333e] bg-[#0b0e11] text-[#e6ecf2] hover:border-[#f59e0b] disabled:opacity-50 cursor-pointer"
                        >
                          Push
                        </button>
                        <button
                          type="button"
                          disabled={daemonBusy}
                          onClick={() => void deleteSingleDaemonSource(ch.id, ch.label)}
                          title="Delete this flow from aes67-linux-daemon"
                          className="p-1 rounded border border-[#2b333e] bg-[#0b0e11] text-[#8e99a8] hover:text-[#ef4444] hover:border-[#7f1d1d] disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <a
                        href={`/api/sdp/${ch.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#f59e0b] text-[11px] mr-3"
                      >
                        <Download className="w-3 h-3" />
                        .sdp
                      </a>
                      <a
                        href={`/api/ravenna/avahi/${ch.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#f59e0b] text-[11px]"
                      >
                        <Download className="w-3 h-3" />
                        .service
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Live SDP / SAP / Ravenna / NMOS Inspector */}
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#232a33] bg-[#0f1318]">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'sdp', label: 'SDP' },
                  { id: 'sap', label: 'SAP' },
                  { id: 'ravenna', label: 'Ravenna' },
                  { id: 'avahi', label: 'Avahi XML' },
                  { id: 'nmos', label: 'NMOS IS-04' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setInspectorTab(t.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    inspectorTab === t.id
                      ? 'bg-[#232a33] text-[#f8fafc]'
                      : 'text-[#8e99a8] hover:text-[#e6ecf2]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              {inspectorTab === 'nmos' && (
                <button
                  type="button"
                  onClick={handleDownloadNmosJson}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-[11px] text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  .json
                </button>
              )}
              <button
                onClick={() => void handleCopy()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-[11px] text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3 text-[#22c55e]" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <pre className="p-4 text-xs font-mono leading-relaxed text-[#7dd3fc] overflow-x-auto bg-[#0b0e11] max-h-[380px]">
            {displayedContent}
          </pre>
        </div>
      </div>

      {/* Discovery Protocol Reference Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa] mb-2">
            SAP Announcement (RFC 2974)
          </h3>
          <p className="text-xs text-[#94a3b8] leading-relaxed mb-3">
            Broadcasts <span className="font-mono text-[#7dd3fc]">application/sdp</span> to <span className="font-mono text-[#7dd3fc]">239.255.255.255:9875</span> so Dante Controller (AES67), Q-SYS, and PipeWire discover flows automatically.
          </p>
          <pre className="p-3 rounded bg-[#0b0e11] border border-[#232a33] text-[11px] font-mono text-[#cbd5e1] overflow-x-auto">
{`tcpdump -i eth0 -n udp port 9875 -X`}
          </pre>
        </div>

        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa] mb-2">
            Ravenna (mDNS / RTSP)
          </h3>
          <p className="text-xs text-[#94a3b8] leading-relaxed mb-3">
            Publishes <span className="font-mono text-[#fde047]">_ravenna_session._sub._rtsp._tcp.local</span> via Avahi for Riedel, Lawo, and Merging receivers.
          </p>
          <pre className="p-3 rounded bg-[#0b0e11] border border-[#232a33] text-[11px] font-mono text-[#cbd5e1] overflow-x-auto">
{`avahi-browse -rt _rtsp._tcp`}
          </pre>
        </div>

        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa] mb-2">
            AMWA NMOS IS-04 / IS-05
          </h3>
          <p className="text-xs text-[#94a3b8] leading-relaxed mb-3">
            Registers Node, Device, Sources, Flows, Senders, and Receivers with your studio registry so third-party broadcast controllers can patch intercom audio directly.
          </p>
          <pre className="p-3 rounded bg-[#0b0e11] border border-[#232a33] text-[11px] font-mono text-[#cbd5e1] overflow-x-auto">
{`POST /x-nmos/registration/v1.3/resource`}
          </pre>
        </div>
      </div>
    </div>
  );
}
