import { useEffect, useMemo, useState } from 'react';
import {
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  Pause,
  Play,
  Mic,
  MicOff,
  Plus,
  Trash2,
  Delete,
  Radio,
  Save,
  RefreshCw,
} from 'lucide-react';
import type { IntercomState, SipAccountConfig, SipState } from '../types/intercom';

interface SipTelephoneViewProps {
  state: IntercomState;
  sipState: SipState | null;
  onSipStateChange: (sip: SipState) => void;
  authToken: string | null;
  canConfigure: boolean;
}

const DIAL_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function SipTelephoneView({
  state,
  sipState,
  onSipStateChange,
  authToken,
  canConfigure,
}: SipTelephoneViewProps) {
  const [dialInput, setDialInput] = useState('');
  const [bridgeChannelId, setBridgeChannelId] = useState('dir');
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Speed dial add form
  const [sdLabel, setSdLabel] = useState('');
  const [sdNumber, setSdNumber] = useState('');

  // Account form state
  const [accDraft, setAccDraft] = useState<Partial<SipAccountConfig> & { password?: string }>({});

  const headers = useMemo(() => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  }, [authToken]);

  useEffect(() => {
    let active = true;
    fetch('/api/sip/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: SipState | null) => {
        if (!active || !data) return;
        onSipStateChange(data);
        setBridgeChannelId(data.account.defaultBridgeChannelId || 'dir');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [onSipStateChange]);

  useEffect(() => {
    if (sipState?.account) {
      setAccDraft((prev) => ({
        enabled: prev.enabled ?? sipState.account.enabled,
        serverHost: prev.serverHost ?? sipState.account.serverHost,
        serverPort: prev.serverPort ?? sipState.account.serverPort,
        transport: prev.transport ?? sipState.account.transport,
        username: prev.username ?? sipState.account.username,
        authId: prev.authId ?? sipState.account.authId,
        displayName: prev.displayName ?? sipState.account.displayName,
        domain: prev.domain ?? sipState.account.domain,
        outboundProxy: prev.outboundProxy ?? sipState.account.outboundProxy,
        codecPreference: prev.codecPreference ?? sipState.account.codecPreference,
        autoAnswer: prev.autoAnswer ?? sipState.account.autoAnswer,
        defaultBridgeChannelId: prev.defaultBridgeChannelId ?? sipState.account.defaultBridgeChannelId,
        password: prev.password ?? '',
      }));
    }
  }, [sipState?.account]);

  useEffect(() => {
    if (!sipState?.activeCalls?.length) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [sipState?.activeCalls?.length]);

  const activeCalls = sipState?.activeCalls || [];
  const activeCall =
    activeCalls.find((c) => c.id === selectedCallId) ||
    activeCalls.find((c) => c.status === 'active') ||
    activeCalls[0] ||
    null;

  const flash = (msg: string, isErr = false) => {
    if (isErr) {
      setError(msg);
      setNotice(null);
    } else {
      setNotice(msg);
      setError(null);
    }
    window.setTimeout(() => {
      setNotice(null);
      setError(null);
    }, 3500);
  };

  const apiCall = async (url: string, method: string, body?: unknown) => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) {
        flash(data?.error || 'Request failed', true);
        return null;
      }
      if (data?.sip) onSipStateChange(data.sip);
      else if (data?.account) onSipStateChange(data);
      return data;
    } catch {
      flash('Network error contacting intercom engine.', true);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleDialKey = async (digit: string) => {
    if (activeCall && activeCall.status === 'active') {
      await apiCall('/api/sip/dtmf', 'POST', { callId: activeCall.id, digit });
      return;
    }
    setDialInput((prev) => (prev + digit).slice(0, 32));
  };

  const handlePlaceCall = async (overrideNumber?: string, overrideBridge?: string) => {
    const num = (overrideNumber ?? dialInput).trim();
    if (!num) return;
    const data = await apiCall('/api/sip/call', 'POST', {
      number: num,
      bridgeChannelId: overrideBridge || bridgeChannelId,
    });
    if (data?.call?.id) {
      setSelectedCallId(data.call.id);
      if (!overrideNumber) setDialInput('');
    }
  };

  const handleSimulateInbound = async () => {
    const num = dialInput.trim() || '+44 20 7946 0192';
    const data = await apiCall('/api/sip/call', 'POST', {
      number: num,
      name: 'Incoming Caller',
      direction: 'inbound',
      bridgeChannelId,
    });
    if (data?.call?.id) setSelectedCallId(data.call.id);
  };

  const handleSaveAccount = async () => {
    const res = await apiCall('/api/sip/config', 'PUT', accDraft);
    if (res) {
      setAccDraft((prev) => ({ ...prev, password: '' }));
      flash('SIP trunk settings saved.');
    }
  };

  const handleRegister = async () => {
    const res = await apiCall('/api/sip/register', 'POST', {});
    if (res?.account?.registered) flash('SIP account registered.');
    else if (res?.account?.lastError) flash(res.account.lastError);
  };

  const handleAddSpeedDial = async () => {
    if (!sdLabel.trim() || !sdNumber.trim()) return;
    const res = await apiCall('/api/sip/speed-dial', 'POST', {
      label: sdLabel.trim(),
      number: sdNumber.trim(),
      bridgeChannelId,
    });
    if (res) {
      setSdLabel('');
      setSdNumber('');
      flash('Speed dial added.');
    }
  };

  const statusText = sipState?.account.registered
    ? 'Registered'
    : sipState?.account.registrationStatus === 'console-ready'
    ? 'Console Ready (No Trunk Host)'
    : sipState?.account.registrationStatus === 'disabled'
    ? 'Disabled'
    : 'Unregistered';

  const statusColor = sipState?.account.registered
    ? 'text-[#22c55e]'
    : sipState?.account.registrationStatus === 'console-ready'
    ? 'text-[#f59e0b]'
    : 'text-[#94a3b8]';

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232a33] pb-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[#f8fafc] tracking-tight">SIP Telephone</h1>
          <p className="text-xs text-[#8e99a8] mt-0.5">
            Place and receive SIP telephone calls, send DTMF tones, and bridge callers into any intercom channel, bus, or 4-wire.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="text-[#8e99a8]">Status:</span>
          <span className={`font-mono font-semibold ${statusColor}`}>{statusText}</span>
          <button
            type="button"
            onClick={handleSimulateInbound}
            disabled={busy}
            className="px-3 py-1.5 rounded border border-[#2a3340] bg-[#131920] text-[#cbd5e1] hover:border-[#38bdf8]/60 hover:text-white cursor-pointer whitespace-nowrap"
          >
            Test Inbound Ring
          </button>
        </div>
      </div>

      {(notice || error) && (
        <div
          className={`px-3.5 py-2 rounded border text-xs ${
            error
              ? 'border-[#ef4444]/40 bg-[#ef4444]/10 text-[#fca5a5]'
              : 'border-[#22c55e]/40 bg-[#22c55e]/10 text-[#86efac]'
          }`}
        >
          {error || notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left column: Dialpad + Speed Dials */}
        <section className="lg:col-span-4 bg-[#11161d] border border-[#232a33] rounded-md p-4 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cbd5e1]">
              {activeCall && activeCall.status === 'active' ? `DTMF · Line ${activeCall.line}` : 'Dialpad'}
            </h2>
            <Phone className="w-3.5 h-3.5 text-[#38bdf8]" />
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={dialInput}
                onChange={(e) => setDialInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handlePlaceCall();
                }}
                placeholder="Extension or phone number…"
                className="flex-1 bg-[#0b0e11] border border-[#2a3340] rounded px-3 py-2 text-sm font-mono text-[#f8fafc] focus:outline-none focus:border-[#38bdf8]"
              />
              <button
                type="button"
                onClick={() => setDialInput((p) => p.slice(0, -1))}
                className="p-2 rounded border border-[#2a3340] bg-[#131920] text-[#94a3b8] hover:text-white cursor-pointer"
                title="Backspace"
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <span className="text-[#8e99a8] shrink-0">Bridge To:</span>
              <select
                value={bridgeChannelId}
                onChange={(e) => setBridgeChannelId(e.target.value)}
                className="flex-1 bg-[#0b0e11] border border-[#2a3340] rounded px-2 py-1 text-xs text-[#e6ecf2]"
              >
                {state.channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.label} — {ch.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {DIAL_KEYS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => void handleDialKey(k)}
                className="h-11 rounded border border-[#2a3340] bg-[#161c24] hover:bg-[#1e2733] hover:border-[#38bdf8]/60 text-base font-mono font-semibold text-[#f8fafc] transition-colors cursor-pointer"
              >
                {k}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy || !dialInput.trim()}
              onClick={() => void handlePlaceCall()}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded bg-[#22c55e] hover:bg-[#16a34a] disabled:opacity-40 text-[#0b0e11] text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Call
            </button>
            <button
              type="button"
              disabled={busy || activeCalls.length === 0}
              onClick={() => void apiCall('/api/sip/hangup', 'POST', { callId: activeCall?.id })}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded bg-[#ef4444] hover:bg-[#dc2626] disabled:opacity-40 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              Hang Up
            </button>
          </div>

          <div className="pt-3 border-t border-[#232a33] flex flex-col gap-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94a3b8]">Speed Dials</div>
            <div className="flex flex-col gap-1.5">
              {(sipState?.speedDials || []).map((sd) => (
                <div
                  key={sd.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0b0e11] border border-[#232a33]"
                >
                  <button
                    type="button"
                    onClick={() => void handlePlaceCall(sd.number, sd.bridgeChannelId)}
                    className="flex-1 text-left flex items-center justify-between gap-2 cursor-pointer hover:text-[#38bdf8]"
                  >
                    <span className="text-xs font-medium text-[#e6ecf2]">{sd.label}</span>
                    <span className="text-[11px] font-mono text-[#7dd3fc]">{sd.number}</span>
                  </button>
                  {canConfigure && (
                    <button
                      type="button"
                      onClick={() => void apiCall(`/api/sip/speed-dial/${encodeURIComponent(sd.id)}`, 'DELETE')}
                      className="p-1 text-[#64748b] hover:text-[#ef4444] cursor-pointer"
                      title="Delete speed dial"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {canConfigure && (
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  type="text"
                  value={sdLabel}
                  onChange={(e) => setSdLabel(e.target.value)}
                  placeholder="Label"
                  className="w-24 bg-[#0b0e11] border border-[#2a3340] rounded px-2 py-1 text-xs text-[#e6ecf2]"
                />
                <input
                  type="text"
                  value={sdNumber}
                  onChange={(e) => setSdNumber(e.target.value)}
                  placeholder="Number"
                  className="flex-1 bg-[#0b0e11] border border-[#2a3340] rounded px-2 py-1 text-xs font-mono text-[#e6ecf2]"
                />
                <button
                  type="button"
                  onClick={() => void handleAddSpeedDial()}
                  className="p-1.5 rounded border border-[#2a3340] bg-[#161c24] hover:border-[#38bdf8] text-[#cbd5e1] cursor-pointer"
                  title="Add speed dial"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Right column: Active Lines + Call Log */}
        <div className="lg:col-span-8 flex flex-col gap-5">
          <section className="bg-[#11161d] border border-[#232a33] rounded-md p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cbd5e1]">
                Active Lines ({activeCalls.length})
              </h2>
              <Radio className="w-3.5 h-3.5 text-[#f59e0b]" />
            </div>

            {activeCalls.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#64748b] border border-dashed border-[#232a33] rounded">
                No active calls. Use the dialpad, a speed dial, or a panel SIP Dial key to place a call.
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {activeCalls.map((call) => {
                  const elapsedSec = call.answeredAt ? Math.max(0, Math.floor((nowMs - call.answeredAt) / 1000)) : 0;
                  const selected = call.id === activeCall?.id;
                  return (
                    <div
                      key={call.id}
                      onClick={() => setSelectedCallId(call.id)}
                      className={`p-3 rounded border flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors ${
                        call.status === 'ringing'
                          ? 'border-[#f59e0b] bg-[#f59e0b]/10'
                          : selected
                          ? 'border-[#38bdf8]/70 bg-[#15202b]'
                          : 'border-[#232a33] bg-[#0b0e11]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-[#7dd3fc]">LINE {call.line}</span>
                          {call.direction === 'inbound' ? (
                            <PhoneIncoming className="w-3.5 h-3.5 text-[#f59e0b]" />
                          ) : (
                            <PhoneOutgoing className="w-3.5 h-3.5 text-[#22c55e]" />
                          )}
                          <span className="text-sm font-semibold text-[#f8fafc] font-mono">{call.remoteNumber}</span>
                          <span className="text-[11px] text-[#94a3b8] uppercase font-mono">{call.status}</span>
                          {call.status === 'active' && (
                            <span className="text-[11px] font-mono tabular-nums text-[#86efac]">
                              {formatDuration(elapsedSec)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 mt-1 text-[11px] text-[#8e99a8]">
                          <span>Bridge:</span>
                          <select
                            value={call.bridgeChannelId}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              void apiCall('/api/sip/bridge', 'POST', {
                                callId: call.id,
                                bridgeChannelId: e.target.value,
                              })
                            }
                            className="bg-[#0b0e11] border border-[#2a3340] rounded px-1.5 py-0.5 text-[11px] text-[#e6ecf2]"
                          >
                            {state.channels.map((ch) => (
                              <option key={ch.id} value={ch.id}>
                                {ch.label}
                              </option>
                            ))}
                          </select>
                          {call.dtmfHistory && (
                            <span className="font-mono text-[#cbd5e1]">DTMF: {call.dtmfHistory}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {call.status === 'ringing' && (
                          <button
                            type="button"
                            onClick={() => void apiCall('/api/sip/answer', 'POST', { callId: call.id })}
                            className="px-2.5 py-1.5 rounded bg-[#22c55e] text-[#0b0e11] text-[11px] font-bold cursor-pointer"
                          >
                            Answer
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void apiCall('/api/sip/hold', 'POST', { callId: call.id })}
                          className={`p-1.5 rounded border text-xs cursor-pointer ${
                            call.status === 'held'
                              ? 'border-[#f59e0b] bg-[#f59e0b]/20 text-[#fbbf24]'
                              : 'border-[#2a3340] bg-[#161c24] text-[#cbd5e1]'
                          }`}
                          title={call.status === 'held' ? 'Resume' : 'Hold'}
                        >
                          {call.status === 'held' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void apiCall('/api/sip/mute', 'POST', { callId: call.id })}
                          className={`p-1.5 rounded border text-xs cursor-pointer ${
                            call.muted
                              ? 'border-[#ef4444] bg-[#ef4444]/20 text-[#fca5a5]'
                              : 'border-[#2a3340] bg-[#161c24] text-[#cbd5e1]'
                          }`}
                          title={call.muted ? 'Unmute' : 'Mute'}
                        >
                          {call.muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void apiCall('/api/sip/hangup', 'POST', { callId: call.id })}
                          className="p-1.5 rounded border border-[#ef4444]/60 bg-[#ef4444]/15 text-[#fca5a5] hover:bg-[#ef4444] hover:text-white cursor-pointer"
                          title="Hang up"
                        >
                          <PhoneOff className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Call History */}
          <section className="bg-[#11161d] border border-[#232a33] rounded-md p-4 flex flex-col gap-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cbd5e1]">Call History</h2>
            {(!sipState?.callLog || sipState.callLog.length === 0) ? (
              <div className="text-xs text-[#64748b]">No calls logged yet in this session.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#232a33] text-[#8e99a8] text-left">
                      <th className="py-1.5 pr-3 font-medium">Dir</th>
                      <th className="py-1.5 pr-3 font-medium">Number</th>
                      <th className="py-1.5 pr-3 font-medium">Bridge</th>
                      <th className="py-1.5 pr-3 font-medium">Status</th>
                      <th className="py-1.5 pr-3 font-medium">Duration</th>
                      <th className="py-1.5 font-medium text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sipState.callLog.slice(0, 15).map((entry) => (
                      <tr key={entry.id} className="border-b border-[#1c232b] text-[#e6ecf2]">
                        <td className="py-1.5 pr-3">
                          {entry.status === 'missed' ? (
                            <PhoneMissed className="w-3.5 h-3.5 text-[#ef4444]" />
                          ) : entry.direction === 'inbound' ? (
                            <PhoneIncoming className="w-3.5 h-3.5 text-[#f59e0b]" />
                          ) : (
                            <PhoneOutgoing className="w-3.5 h-3.5 text-[#22c55e]" />
                          )}
                        </td>
                        <td className="py-1.5 pr-3 font-mono">{entry.remoteNumber}</td>
                        <td className="py-1.5 pr-3 text-[#94a3b8] font-mono">{entry.bridgeChannelId || '—'}</td>
                        <td className="py-1.5 pr-3 capitalize text-[#cbd5e1]">{entry.status}</td>
                        <td className="py-1.5 pr-3 font-mono tabular-nums">{formatDuration(entry.durationSec)}</td>
                        <td className="py-1.5 text-right font-mono text-[#8e99a8]">
                          {new Date(entry.timestamp).toLocaleTimeString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* SIP Trunk & Account Configuration */}
      <section className="bg-[#11161d] border border-[#232a33] rounded-md p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cbd5e1]">
              SIP Trunk / PBX Account Configuration
            </h2>
            <p className="text-[11px] text-[#8e99a8] mt-0.5">
              Connect to Asterisk, FreeSWITCH, 3CX, or a broadcast SIP gateway. When no server host is set, calls run in standalone console signaling mode.
            </p>
          </div>
          {canConfigure && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveAccount()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                Save Trunk
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRegister()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#2a3340] bg-[#161c24] text-[#e6ecf2] text-xs font-medium hover:border-[#38bdf8] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Register
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-[#8e99a8]">SIP Server Host</span>
            <input
              type="text"
              disabled={!canConfigure}
              value={accDraft.serverHost || ''}
              onChange={(e) => setAccDraft((p) => ({ ...p, serverHost: e.target.value }))}
              placeholder="pbx.studio.local"
              className="bg-[#0b0e11] border border-[#2a3340] rounded px-2.5 py-1.5 font-mono text-[#e6ecf2]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#8e99a8]">Port / Transport</span>
            <div className="flex gap-1.5">
              <input
                type="number"
                disabled={!canConfigure}
                value={accDraft.serverPort ?? 5060}
                onChange={(e) => setAccDraft((p) => ({ ...p, serverPort: Number(e.target.value) }))}
                className="w-20 bg-[#0b0e11] border border-[#2a3340] rounded px-2 py-1.5 font-mono text-[#e6ecf2]"
              />
              <select
                disabled={!canConfigure}
                value={accDraft.transport || 'udp'}
                onChange={(e) => setAccDraft((p) => ({ ...p, transport: e.target.value as 'udp' | 'tcp' | 'tls' }))}
                className="flex-1 bg-[#0b0e11] border border-[#2a3340] rounded px-2 py-1.5 text-[#e6ecf2] uppercase"
              >
                <option value="udp">UDP</option>
                <option value="tcp">TCP</option>
                <option value="tls">TLS</option>
              </select>
            </div>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#8e99a8]">Extension / Username</span>
            <input
              type="text"
              disabled={!canConfigure}
              value={accDraft.username || ''}
              onChange={(e) => setAccDraft((p) => ({ ...p, username: e.target.value }))}
              placeholder="201"
              className="bg-[#0b0e11] border border-[#2a3340] rounded px-2.5 py-1.5 font-mono text-[#e6ecf2]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#8e99a8]">Password {sipState?.account.passwordSet ? '(set)' : ''}</span>
            <input
              type="password"
              disabled={!canConfigure}
              value={accDraft.password || ''}
              onChange={(e) => setAccDraft((p) => ({ ...p, password: e.target.value }))}
              placeholder={sipState?.account.passwordSet ? '••••••••' : 'Enter SIP secret'}
              className="bg-[#0b0e11] border border-[#2a3340] rounded px-2.5 py-1.5 text-[#e6ecf2]"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#8e99a8]">Preferred Codec</span>
            <select
              disabled={!canConfigure}
              value={accDraft.codecPreference || 'G722/16000'}
              onChange={(e) =>
                setAccDraft((p) => ({
                  ...p,
                  codecPreference: e.target.value as SipAccountConfig['codecPreference'],
                }))
              }
              className="bg-[#0b0e11] border border-[#2a3340] rounded px-2.5 py-1.5 text-[#e6ecf2]"
            >
              <option value="G722/16000">G.722 Wideband (16 kHz)</option>
              <option value="opus/48000">Opus (48 kHz)</option>
              <option value="PCMA/8000">G.711 A-law (PCMA)</option>
              <option value="PCMU/8000">G.711 µ-law (PCMU)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#8e99a8]">Default Bridge Channel</span>
            <select
              disabled={!canConfigure}
              value={accDraft.defaultBridgeChannelId || 'dir'}
              onChange={(e) => setAccDraft((p) => ({ ...p, defaultBridgeChannelId: e.target.value }))}
              className="bg-[#0b0e11] border border-[#2a3340] rounded px-2.5 py-1.5 text-[#e6ecf2]"
            >
              {state.channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.label} — {ch.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[#8e99a8]">Display Name</span>
            <input
              type="text"
              disabled={!canConfigure}
              value={accDraft.displayName || ''}
              onChange={(e) => setAccDraft((p) => ({ ...p, displayName: e.target.value }))}
              className="bg-[#0b0e11] border border-[#2a3340] rounded px-2.5 py-1.5 text-[#e6ecf2]"
            />
          </label>
          <label className="flex items-center gap-2 pt-5 text-xs text-[#cbd5e1] cursor-pointer">
            <input
              type="checkbox"
              disabled={!canConfigure}
              checked={Boolean(accDraft.autoAnswer)}
              onChange={(e) => setAccDraft((p) => ({ ...p, autoAnswer: e.target.checked }))}
              className="accent-[#f59e0b]"
            />
            Auto-answer inbound calls
          </label>
        </div>
      </section>
    </div>
  );
}
