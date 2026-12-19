import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unplug,
  AlertTriangle,
  X,
} from 'lucide-react';
import type {
  DiscoveredNetworkFlow,
  IntercomState,
  NetworkFlowProtocol,
} from '../types/intercom';

interface NetworkRoutingViewProps {
  state: IntercomState;
}

interface NmosQueryStatus {
  queried: boolean;
  ok: boolean;
  error?: string;
  remoteCount: number;
}

interface Is05PatchPreview {
  receiverId: string;
  endpoint: string;
  body: Record<string, unknown>;
}

const PROTOCOL_STYLE: Record<NetworkFlowProtocol, string> = {
  sap: 'bg-[#38bdf8]/15 border-[#38bdf8]/50 text-[#7dd3fc]',
  ravenna: 'bg-[#f59e0b]/15 border-[#f59e0b]/50 text-[#fde047]',
  nmos: 'bg-[#22c55e]/15 border-[#22c55e]/50 text-[#86efac]',
};

export function NetworkRoutingView({ state }: NetworkRoutingViewProps) {
  const [flows, setFlows] = useState<DiscoveredNetworkFlow[]>([]);
  const [queryStatus, setQueryStatus] = useState<NmosQueryStatus | null>(null);
  const [lastIs05, setLastIs05] = useState<Is05PatchPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [protocolFilter, setProtocolFilter] = useState<'all' | NetworkFlowProtocol>('all');
  const [search, setSearch] = useState('');
  const [selectedFlowId, setSelectedFlowId] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [copiedIs05, setCopiedIs05] = useState(false);

  // Manual SDP / External flow drawer
  const [importOpen, setImportOpen] = useState(false);
  const [manualLabel, setManualLabel] = useState('');
  const [manualProto, setManualProto] = useState<NetworkFlowProtocol>('sap');
  const [manualMulticast, setManualMulticast] = useState('239.69.10.20');
  const [manualPort, setManualPort] = useState('5004');
  const [manualOrigin, setManualOrigin] = useState('');
  const [manualSdp, setManualSdp] = useState('');

  const scanFlows = useCallback(async (quiet = false) => {
    if (!quiet) setScanning(true);
    try {
      const r = await fetch('/api/routing/flows');
      if (!r.ok) throw new Error('Could not scan network flows');
      const data = await r.json();
      setFlows(data.flows || []);
      setQueryStatus(data.nmosQueryStatus || null);
      if (data.lastIs05Patch) setLastIs05(data.lastIs05Patch);
    } catch {
      setStatusMsg({ kind: 'error', text: 'Failed to refresh discovered network flows.' });
    } finally {
      setLoading(false);
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void scanFlows(true);
  }, [scanFlows, state.channels.length]);

  const counts = useMemo(() => {
    let sap = 0;
    let ravenna = 0;
    let nmos = 0;
    for (const f of flows) {
      if (f.protocol === 'sap') sap += 1;
      else if (f.protocol === 'ravenna') ravenna += 1;
      else nmos += 1;
    }
    const patched = state.channels.filter((c) => Boolean(c.patchedInputFlowId)).length;
    return { total: flows.length, sap, ravenna, nmos, patched };
  }, [flows, state.channels]);

  const filteredFlows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return flows.filter((f) => {
      if (protocolFilter !== 'all' && f.protocol !== protocolFilter) return false;
      if (!q) return true;
      return (
        f.label.toLowerCase().includes(q) ||
        f.multicastIp.toLowerCase().includes(q) ||
        f.origin.toLowerCase().includes(q) ||
        f.protocol.toLowerCase().includes(q)
      );
    });
  }, [flows, protocolFilter, search]);

  const selectedFlow = useMemo(
    () => flows.find((f) => f.id === selectedFlowId) || null,
    [flows, selectedFlowId]
  );

  const handlePatch = async (destChannelId: string) => {
    if (!selectedFlow) return;
    setStatusMsg(null);
    try {
      const r = await fetch('/api/routing/patch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destChannelId,
          flowId: selectedFlow.id,
          flowLabel: selectedFlow.label,
          protocol: selectedFlow.protocol,
          multicastIp: selectedFlow.multicastIp,
          rtpPort: selectedFlow.rtpPort,
          nmosSenderId: selectedFlow.nmosSenderId,
          sdp: selectedFlow.sdp,
        }),
      });
      const d = await r.json();
      if (!r.ok) {
        setStatusMsg({ kind: 'error', text: d.error || 'Could not patch selected flow.' });
        return;
      }
      if (d.is05Patch) setLastIs05(d.is05Patch);
      const destLabel = state.channels.find((c) => c.id === destChannelId)?.label || destChannelId;
      setStatusMsg({
        kind: 'ok',
        text: `Patched ${selectedFlow.label} (${selectedFlow.protocol.toUpperCase()}) → ${destLabel} input.`,
      });
    } catch {
      setStatusMsg({ kind: 'error', text: 'Network error while patching input.' });
    }
  };

  const handleUnpatch = async (destChannelId: string) => {
    setStatusMsg(null);
    try {
      const r = await fetch('/api/routing/unpatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ destChannelId }),
      });
      const d = await r.json();
      if (!r.ok) {
        setStatusMsg({ kind: 'error', text: d.error || 'Could not unpatch input.' });
        return;
      }
      if (d.is05Patch) setLastIs05(d.is05Patch);
      const destLabel = state.channels.find((c) => c.id === destChannelId)?.label || destChannelId;
      setStatusMsg({ kind: 'ok', text: `Cleared network input patch on ${destLabel}.` });
    } catch {
      setStatusMsg({ kind: 'error', text: 'Network error while clearing patch.' });
    }
  };

  const handleAddManualFlow = async () => {
    setStatusMsg(null);
    try {
      const r = await fetch('/api/routing/manual-flow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: manualLabel,
          protocol: manualProto,
          multicastIp: manualSdp.trim() ? undefined : manualMulticast,
          rtpPort: manualSdp.trim() ? undefined : Number(manualPort) || 5004,
          origin: manualOrigin,
          sdp: manualSdp,
        }),
      });
      const d = await r.json();
      if (!r.ok) {
        setStatusMsg({ kind: 'error', text: d.error || 'Could not add external flow.' });
        return;
      }
      setManualLabel('');
      setManualOrigin('');
      setManualSdp('');
      setImportOpen(false);
      await scanFlows(true);
      setSelectedFlowId(d.flow.id);
      setStatusMsg({ kind: 'ok', text: `Imported external flow "${d.flow.label}".` });
    } catch {
      setStatusMsg({ kind: 'error', text: 'Network error adding external flow.' });
    }
  };

  const handleDeleteManualFlow = async (flowId: string) => {
    try {
      const r = await fetch(`/api/routing/manual-flow/${encodeURIComponent(flowId)}`, { method: 'DELETE' });
      if (r.ok) {
        if (selectedFlowId === flowId) setSelectedFlowId('');
        await scanFlows(true);
      }
    } catch {
      // ignore
    }
  };

  const handleCopyIs05 = async () => {
    if (!lastIs05) return;
    await navigator.clipboard.writeText(JSON.stringify(lastIs05, null, 2));
    setCopiedIs05(true);
    window.setTimeout(() => setCopiedIs05(false), 1600);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Network Audio Routing
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Browse flows discovered via SAP, Ravenna, and NMOS IS-04 and patch them straight into any intercom channel input.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#12161b] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] whitespace-nowrap cursor-pointer"
          >
            {importOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            Import Flow / SDP
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={() => void scanFlows(false)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Scanning…' : 'Scan Flows'}
          </button>
        </div>
      </div>

      {/* Inline counts + NMOS query status */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-[#94a3b8]">
          <span>SAP <strong className="text-[#7dd3fc]">{counts.sap}</strong></span>
          <span>Ravenna <strong className="text-[#fde047]">{counts.ravenna}</strong></span>
          <span>NMOS <strong className="text-[#86efac]">{counts.nmos}</strong></span>
          <span>Patched Inputs <strong className="text-[#f8fafc]">{counts.patched}</strong></span>
        </div>

        {queryStatus?.queried && (
          <div className={`text-[11px] font-mono ${queryStatus.ok ? 'text-[#86efac]' : 'text-[#fde68a]'}`}>
            {queryStatus.ok
              ? `NMOS Query live: ${queryStatus.remoteCount} remote sender(s)`
              : `NMOS Query: ${queryStatus.error || 'Unreachable'} (showing local & imported flows)`}
          </div>
        )}
      </div>

      {/* Status Banner */}
      {statusMsg && (
        <div
          className={`px-4 py-2.5 rounded-md border text-xs flex items-center gap-2 ${
            statusMsg.kind === 'error'
              ? 'bg-[#2a1518] border-[#7f1d1d] text-[#fecaca]'
              : 'bg-[#112217] border-[#14532d] text-[#bbf7d0]'
          }`}
        >
          {statusMsg.kind === 'error' ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#ef4444]" />
          ) : (
            <Check className="w-3.5 h-3.5 shrink-0 text-[#22c55e]" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Import External Flow / SDP Drawer */}
      {importOpen && (
        <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
            Import External SAP, Ravenna, or NMOS Flow
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[#94a3b8]">Flow Label</span>
              <input
                type="text"
                value={manualLabel}
                onChange={(e) => setManualLabel(e.target.value)}
                placeholder="Stagebox A Ch1"
                className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[#94a3b8]">Protocol</span>
              <select
                value={manualProto}
                onChange={(e) => setManualProto(e.target.value as NetworkFlowProtocol)}
                className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
              >
                <option value="sap">SAP (RFC 2974)</option>
                <option value="ravenna">Ravenna (mDNS / RTSP)</option>
                <option value="nmos">NMOS (IS-04)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[#94a3b8]">Multicast IP</span>
              <input
                type="text"
                value={manualMulticast}
                onChange={(e) => setManualMulticast(e.target.value)}
                placeholder="239.69.10.20"
                className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[#94a3b8]">RTP Port</span>
              <input
                type="number"
                min={1024}
                max={65535}
                value={manualPort}
                onChange={(e) => setManualPort(e.target.value)}
                className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono tabular-nums text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-[#94a3b8]">Paste SDP (optional — automatically parses label, multicast IP, port & format)</span>
            <textarea
              rows={3}
              value={manualSdp}
              onChange={(e) => setManualSdp(e.target.value)}
              placeholder="v=0&#10;s=Stagebox A Ch1&#10;c=IN IP4 239.69.10.20/32&#10;m=audio 5004 RTP/AVP 97"
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[11px] text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="px-3 py-1.5 rounded-md border border-[#2b333e] text-xs text-[#cbd5e1] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleAddManualFlow()}
              className="px-3.5 py-1.5 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] cursor-pointer"
            >
              Add Flow to Router
            </button>
          </div>
        </section>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#12161b] border border-[#232a33] rounded-md">
          {(
            [
              { id: 'all', label: `All (${counts.total})` },
              { id: 'sap', label: `SAP (${counts.sap})` },
              { id: 'ravenna', label: `Ravenna (${counts.ravenna})` },
              { id: 'nmos', label: `NMOS (${counts.nmos})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setProtocolFilter(tab.id)}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                protocolFilter === tab.id
                  ? 'bg-[#1a212a] text-[#f8fafc]'
                  : 'text-[#8e99a8] hover:text-[#e6ecf2]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <label className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-[#64748b] absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter flows or multicast…"
            className="pl-8 pr-3 py-1.5 w-64 rounded-md bg-[#12161b] border border-[#232a33] text-xs text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
          />
        </label>
      </div>

      {/* Two-Column Patch Bay */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.05fr_1.15fr] gap-5 items-start">
        {/* Left: Discovered Network Flows */}
        <section className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#232a33] bg-[#0f1318] flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              Discovered Flows (Sources)
            </h3>
            <span className="text-[11px] text-[#8e99a8]">
              {selectedFlow ? `Selected: ${selectedFlow.label}` : 'Select a flow to patch'}
            </span>
          </div>

          {loading ? (
            <div className="p-6 text-xs text-[#8e99a8]">Scanning SAP, Ravenna, and NMOS flows…</div>
          ) : filteredFlows.length === 0 ? (
            <div className="p-6 text-xs text-[#8e99a8]">No matching flows found.</div>
          ) : (
            <div className="divide-y divide-[#1e252e] max-h-[540px] overflow-y-auto">
              {filteredFlows.map((flow) => {
                const selected = flow.id === selectedFlowId;
                return (
                  <div
                    key={flow.id}
                    onClick={() => setSelectedFlowId(flow.id)}
                    className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      selected ? 'bg-[#1a222c]' : 'hover:bg-[#151b22]'
                    }`}
                  >
                    <div className="min-w-0 flex flex-col gap-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded border font-mono text-[10px] uppercase shrink-0 ${PROTOCOL_STYLE[flow.protocol]}`}
                        >
                          {flow.protocol}
                        </span>
                        <span className="text-xs font-semibold text-[#f8fafc] truncate">
                          {flow.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#8e99a8]">
                        <span className="text-[#7dd3fc]">{flow.multicastIp}:{flow.rtpPort}</span>
                        <span>{flow.format}</span>
                        <span className="font-sans text-[#64748b] truncate">{flow.origin}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {flow.sourceKind === 'manual' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteManualFlow(flow.id);
                          }}
                          title="Remove imported flow"
                          className="p-1.5 rounded text-[#64748b] hover:text-[#ef4444] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <span
                        className={`text-[11px] font-mono px-2 py-1 rounded border ${
                          selected
                            ? 'border-[#f59e0b] text-[#fde047] bg-[#f59e0b]/10'
                            : 'border-[#2b333e] text-[#64748b]'
                        }`}
                      >
                        {selected ? 'Selected' : 'Select'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Channel Input Receivers */}
        <section className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#232a33] bg-[#0f1318] flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              Channel Inputs (Receivers)
            </h3>
            <span className="text-[11px] text-[#8e99a8]">
              {state.channels.length} channels
            </span>
          </div>

          <div className="divide-y divide-[#1e252e] max-h-[540px] overflow-y-auto">
            {state.channels.map((ch) => {
              const hasPatch = Boolean(ch.patchedInputFlowId);
              const isSamePatch = selectedFlow && ch.patchedInputFlowId === selectedFlow.id;
              return (
                <div
                  key={ch.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#151b22] transition-colors"
                >
                  <div className="min-w-0 flex flex-col gap-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#f8fafc]">{ch.label}</span>
                      <span className="text-xs text-[#94a3b8] truncate">{ch.name}</span>
                    </div>
                    {hasPatch ? (
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {ch.patchedInputProtocol && (
                          <span
                            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] uppercase ${PROTOCOL_STYLE[ch.patchedInputProtocol]}`}
                          >
                            {ch.patchedInputProtocol}
                          </span>
                        )}
                        <span className="text-[#e6ecf2]">{ch.patchedInputLabel}</span>
                        {ch.patchedInputMulticast && (
                          <span className="font-mono tabular-nums text-[#7dd3fc]">
                            {ch.patchedInputMulticast}:{ch.patchedInputPort || 5004}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[11px] text-[#64748b]">No network input patched</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {hasPatch && (
                      <button
                        type="button"
                        onClick={() => void handleUnpatch(ch.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#2b333e] bg-[#0b0e11] text-[11px] text-[#cbd5e1] hover:text-[#fca5a5] hover:border-[#7f1d1d] whitespace-nowrap cursor-pointer"
                      >
                        <Unplug className="w-3 h-3" />
                        Unpatch
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!selectedFlow || Boolean(isSamePatch)}
                      onClick={() => void handlePatch(ch.id)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded text-[11px] font-semibold bg-[#f59e0b] text-[#0b0e11] hover:bg-[#fbbf24] disabled:bg-[#1e252e] disabled:text-[#64748b] disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                    >
                      <ArrowRight className="w-3 h-3" />
                      {isSamePatch ? 'Patched' : 'Patch Input'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Latest NMOS IS-05 Patch Command Preview */}
      {lastIs05 && (
        <section className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#232a33] bg-[#0f1318] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-display text-xs font-semibold text-[#f3f6fa]">
                Latest AMWA IS-05 Connection Payload
              </div>
              <div className="font-mono text-[11px] text-[#8e99a8] truncate">
                PATCH {lastIs05.endpoint}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyIs05()}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-[11px] text-[#e6ecf2] hover:border-[#f59e0b] shrink-0 cursor-pointer"
            >
              {copiedIs05 ? <Check className="w-3 h-3 text-[#22c55e]" /> : <Copy className="w-3 h-3" />}
              {copiedIs05 ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <pre className="p-4 text-[11px] font-mono leading-relaxed text-[#7dd3fc] bg-[#0b0e11] overflow-x-auto max-h-[220px]">
            {JSON.stringify(lastIs05.body, null, 2)}
          </pre>
        </section>
      )}
    </div>
  );
}
