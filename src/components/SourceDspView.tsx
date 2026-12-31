import { useMemo, useState } from 'react';
import { RotateCcw, Copy, Check, Power } from 'lucide-react';
import {
  type EngineHealthSnapshot,
  type IntercomChannel,
  type IntercomState,
  type SourceDspConfig,
  createDefaultSourceDsp,
  isFourWire,
  isPanelPort,
} from '../types/intercom';

interface SourceDspViewProps {
  state: IntercomState;
  engineHealth: EngineHealthSnapshot | null;
  onSetSourceDsp: (channelId: string, dsp: SourceDspConfig) => void;
  onResetSourceDsp: (channelId: string) => void;
  onOpenEngineHealth: () => void;
}

/**
 * Computes approximate magnitude response (dB) at frequency f (Hz)
 * for HPF, LPF, and 4-band Parametric EQ to render an accurate real-time SVG curve.
 */
function computeDspResponseDb(dsp: SourceDspConfig, freqHz: number): number {
  let db = 0;

  if (dsp.hpf.enabled) {
    const order = dsp.hpf.slopeDbOct === 24 ? 4 : 2;
    const ratio = dsp.hpf.freqHz / Math.max(1, freqHz);
    const mag = 1 / Math.sqrt(1 + Math.pow(ratio, 2 * order));
    db += 20 * Math.log10(Math.max(0.01, mag));
  }

  if (dsp.lpf.enabled) {
    const order = dsp.lpf.slopeDbOct === 24 ? 4 : 2;
    const ratio = freqHz / Math.max(1, dsp.lpf.freqHz);
    const mag = 1 / Math.sqrt(1 + Math.pow(ratio, 2 * order));
    db += 20 * Math.log10(Math.max(0.01, mag));
  }

  if (dsp.eq.enabled) {
    const logF = Math.log10(Math.max(1, freqHz));
    for (const band of dsp.eq.bands) {
      if (Math.abs(band.gainDb) < 0.05) continue;
      const logB = Math.log10(Math.max(1, band.freqHz));
      if (band.type === 'lowshelf') {
        const slope = 4.2;
        const w = 1 / (1 + Math.exp((logF - logB) * slope));
        db += band.gainDb * w;
      } else if (band.type === 'highshelf') {
        const slope = 4.2;
        const w = 1 / (1 + Math.exp(-(logF - logB) * slope));
        db += band.gainDb * w;
      } else {
        const bw = 0.45 / Math.max(0.3, Math.sqrt(band.q));
        const d = (logF - logB) / bw;
        db += band.gainDb * Math.exp(-d * d * 1.4);
      }
    }
  }

  return Math.max(-24, Math.min(18, db));
}

function summarizeActiveStages(ch: IntercomChannel): string {
  const d = ch.dsp;
  if (!d) return 'Flat · Off';
  const active: string[] = [];
  if (d.hpf.enabled) active.push('HPF');
  if (d.lpf.enabled) active.push('LPF');
  if (d.eq.enabled) active.push('EQ');
  if (d.compressor.enabled) active.push('Comp');
  if (d.gate?.enabled) active.push('Gate');
  if (d.limiter.enabled) active.push('Lim');
  if (d.aec.enabled) active.push('AEC');
  return active.length > 0 ? active.join(' · ') : 'Flat · Off';
}

export function SourceDspView({
  state,
  engineHealth,
  onSetSourceDsp,
  onResetSourceDsp,
  onOpenEngineHealth,
}: SourceDspViewProps) {
  const sourceChannels = useMemo(
    () => state.channels.filter((c) => c.type !== 'group' && c.type !== 'partyline'),
    [state.channels]
  );

  const [selectedChannelId, setSelectedChannelId] = useState<string>(sourceChannels[0]?.id || 'dir');
  const [copyTargetId, setCopyTargetId] = useState<string>('');
  const [copiedFlash, setCopiedFlash] = useState(false);

  const channel = sourceChannels.find((c) => c.id === selectedChannelId) || sourceChannels[0];
  const baseDefaultDsp = useMemo(() => createDefaultSourceDsp(), []);
  const dsp: SourceDspConfig = useMemo(() => {
    const raw = channel?.dsp;
    if (!raw) return baseDefaultDsp;
    return raw.gate ? raw : { ...raw, gate: baseDefaultDsp.gate };
  }, [channel?.dsp, baseDefaultDsp]);
  const gateCfg = dsp.gate || baseDefaultDsp.gate!;

  const updateDsp = (next: SourceDspConfig) => {
    if (!channel) return;
    onSetSourceDsp(channel.id, next);
  };

  const handleCopyToChannel = () => {
    if (!copyTargetId) return;
    onSetSourceDsp(copyTargetId, structuredClone(dsp));
    setCopiedFlash(true);
    setCopyTargetId('');
    window.setTimeout(() => setCopiedFlash(false), 1400);
  };

  // Precompute inline SVG frequency response path (log 20 Hz - 20 kHz)
  const curveSvg = useMemo(() => {
    const W = 720;
    const H = 170;
    const padL = 38;
    const padR = 14;
    const padT = 14;
    const padB = 24;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const minLog = Math.log10(20);
    const maxLog = Math.log10(20000);
    const dbToY = (db: number) => padT + ((18 - Math.max(-24, Math.min(18, db))) / 42) * innerH;
    const fToX = (f: number) => padL + ((Math.log10(f) - minLog) / (maxLog - minLog)) * innerW;

    const points: string[] = [];
    const steps = 120;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const f = Math.pow(10, minLog + t * (maxLog - minLog));
      const y = dbToY(computeDspResponseDb(dsp, f));
      const x = padL + t * innerW;
      points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }

    const zeroY = dbToY(0);
    const areaPath = `M ${padL},${zeroY} L ${points.map((p) => p.replace(',', ' ')).join(' L ')} L ${padL + innerW},${zeroY} Z`;

    return { W, H, padL, padR, padT, innerW, innerH, zeroY, points: points.join(' '), areaPath, dbToY, fToX };
  }, [dsp]);

  if (!channel) return null;

  const groupedSources = {
    panels: sourceChannels.filter((c) => isPanelPort(c)),
    fourWires: sourceChannels.filter((c) => isFourWire(c) && c.type !== 'ifb' && c.type !== 'program'),
    feeds: sourceChannels.filter((c) => c.type === 'program' || c.type === 'ifb'),
  };

  const eqFlat = dsp.eq.bands.every((b) => Math.abs(b.gainDb) < 0.05);
  const anyActive =
    dsp.hpf.enabled || dsp.lpf.enabled || dsp.eq.enabled || dsp.compressor.enabled || gateCfg.enabled || dsp.limiter.enabled || dsp.aec.enabled;

  const statusTone =
    engineHealth?.deadlineStatus === 'overload'
      ? 'text-[#ef4444]'
      : engineHealth?.deadlineStatus === 'warning'
      ? 'text-[#eab308]'
      : 'text-[#86efac]';

  const stageBtnClass = (enabled: boolean, accent = 'amber') =>
    `flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
      enabled
        ? accent === 'sky'
          ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#7dd3fc]'
          : accent === 'rose'
          ? 'bg-[#f43f5e]/15 border-[#f43f5e] text-[#fda4af]'
          : 'bg-[#f59e0b]/15 border-[#f59e0b] text-[#fde047]'
        : 'bg-[#0b0e11] border-[#2b333e] text-[#8e99a8] hover:text-[#e6ecf2]'
    }`;

  return (
    <div className="flex flex-col gap-6">
      {/* Header + Live CPU / Deadline Quick Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Per-Source DSP & Echo Cancellation
          </h2>
          <p className="text-xs text-[#8e99a8] mt-0.5">
            Every incoming source starts flat with HPF, LPF, EQ, Noise Gate, Compressor, Limiter, and AEC bypassed. Enable only what each mic or 4-wire needs.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenEngineHealth}
          className="bg-[#12161b] border border-[#232a33] hover:border-[#4b5563] rounded-md px-3.5 py-2 flex items-center gap-4 text-xs cursor-pointer transition-colors"
        >
          <div className="text-left">
            <div className="text-[10px] text-[#8e99a8]">CPU</div>
            <div className="font-mono font-semibold tabular-nums text-[#f3f6fa]">
              {engineHealth ? `${engineHealth.cpuUsagePct.toFixed(1)}%` : '—'}
            </div>
          </div>
          <div className="h-6 w-px bg-[#232a33]" />
          <div className="text-left">
            <div className="text-[10px] text-[#8e99a8]">1 ms Block</div>
            <div className={`font-mono font-semibold tabular-nums ${statusTone}`}>
              {engineHealth ? `${engineHealth.blockTimePeakUs.toFixed(0)} / 1000 µs` : '—'}
            </div>
          </div>
          <div className="h-6 w-px bg-[#232a33]" />
          <div className="text-left">
            <div className="text-[10px] text-[#8e99a8]">Overloads</div>
            <div className={`font-mono font-semibold tabular-nums ${(engineHealth?.overloadCount || 0) > 0 ? 'text-[#ef4444]' : 'text-[#e6ecf2]'}`}>
              {engineHealth?.overloadCount ?? 0}
            </div>
          </div>
        </button>
      </div>

      {/* Main Split: Source List + DSP Strip */}
      <div className="grid grid-cols-1 xl:grid-cols-[240px_1fr] gap-5 items-start">
        {/* Source Channel Selector */}
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-2.5 flex flex-col gap-3">
          {([
            ['Panel Ports', groupedSources.panels],
            ['4-Wire Ports', groupedSources.fourWires],
            ['Program & IFB', groupedSources.feeds],
          ] as Array<[string, IntercomChannel[]]>).map(([groupLabel, items]) => {
            if (items.length === 0) return null;
            return (
              <div key={groupLabel} className="flex flex-col gap-1">
                <div className="px-2 text-[10px] font-medium text-[#64748b]">{groupLabel}</div>
                {items.map((c) => {
                  const active = c.id === channel.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedChannelId(c.id)}
                      className={`text-left px-2.5 py-2 rounded-md transition-colors cursor-pointer ${
                        active ? 'bg-[#232a33] text-[#f8fafc]' : 'text-[#94a3b8] hover:bg-[#171d24] hover:text-[#e6ecf2]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold truncate">{c.label}</span>
                        <span className="text-[10px] text-[#64748b] truncate max-w-[100px]">{c.transport === 'aes67' ? 'AES67' : 'Opus'}</span>
                      </div>
                      <div className="text-[10px] font-mono text-[#7a8696] mt-0.5 truncate">
                        {summarizeActiveStages(c)}
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Selected Source DSP Console */}
        <div className="flex flex-col gap-5 min-w-0">
          {/* Source Actions Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-base font-bold text-[#f8fafc]">{channel.label}</span>
                <span className="text-sm text-[#94a3b8]">{channel.name}</span>
              </div>
              <div className="text-xs text-[#64748b] mt-0.5">
                {anyActive ? `Active stages: ${summarizeActiveStages(channel)}` : 'All DSP stages bypassed · EQ flat (0.0 dB)'}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <select
                  value={copyTargetId}
                  onChange={(e) => setCopyTargetId(e.target.value)}
                  className="bg-[#12161b] border border-[#2b333e] rounded px-2.5 py-1.5 text-xs text-[#cbd5e1]"
                >
                  <option value="">Copy DSP to…</option>
                  {sourceChannels
                    .filter((c) => c.id !== channel.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!copyTargetId}
                  onClick={handleCopyToChannel}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] disabled:opacity-40 cursor-pointer"
                >
                  {copiedFlash ? <Check className="w-3.5 h-3.5 text-[#22c55e]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedFlash ? 'Copied' : 'Copy'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => onResetSourceDsp(channel.id)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#12161b] border border-[#2b333e] text-xs text-[#cbd5e1] hover:border-[#4b5563] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Bypass All / Flat
              </button>
            </div>
          </div>

          {/* Live SVG Frequency Response Graph */}
          <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4">
            <div className="flex items-center justify-between text-[11px] text-[#8e99a8] mb-2">
              <span>Composite Filter & Parametric EQ Curve</span>
              <span className="font-mono">
                {dsp.hpf.enabled ? `HPF ${dsp.hpf.freqHz} Hz` : 'HPF Off'} ·{' '}
                {dsp.eq.enabled ? (eqFlat ? 'EQ On (Flat)' : 'EQ Active') : 'EQ Off'} ·{' '}
                {dsp.lpf.enabled ? `LPF ${dsp.lpf.freqHz} Hz` : 'LPF Off'}
              </span>
            </div>
            <svg viewBox={`0 0 ${curveSvg.W} ${curveSvg.H}`} className="w-full h-[170px] block bg-[#0b0e11] rounded border border-[#1d232b]">
              {/* Horizontal dB grid */}
              {[-18, -12, -6, 0, 6, 12].map((db) => {
                const y = curveSvg.dbToY(db);
                return (
                  <g key={db}>
                    <line
                      x1={curveSvg.padL}
                      y1={y}
                      x2={curveSvg.W - curveSvg.padR}
                      y2={y}
                      stroke={db === 0 ? '#334155' : '#1b222c'}
                      strokeWidth={db === 0 ? 1.2 : 1}
                    />
                    <text x={curveSvg.padL - 6} y={y + 3} textAnchor="end" fill="#64748b" fontSize="9" fontFamily="JetBrains Mono, monospace">
                      {db > 0 ? `+${db}` : db}
                    </text>
                  </g>
                );
              })}

              {/* Vertical frequency grid */}
              {[50, 100, 250, 500, 1000, 2500, 5000, 10000, 20000].map((f) => {
                const x = curveSvg.fToX(f);
                return (
                  <g key={f}>
                    <line x1={x} y1={curveSvg.padT} x2={x} y2={curveSvg.H - 24} stroke="#171d26" strokeWidth="1" />
                    <text x={x} y={curveSvg.H - 8} textAnchor="middle" fill="#64748b" fontSize="9" fontFamily="JetBrains Mono, monospace">
                      {f >= 1000 ? `${f / 1000}k` : f}
                    </text>
                  </g>
                );
              })}

              {/* Response area & line */}
              <path d={curveSvg.areaPath} fill={dsp.hpf.enabled || dsp.lpf.enabled || dsp.eq.enabled ? 'rgba(245, 158, 11, 0.14)' : 'rgba(100, 116, 139, 0.08)'} />
              <polyline
                fill="none"
                stroke={dsp.hpf.enabled || dsp.lpf.enabled || dsp.eq.enabled ? '#f59e0b' : '#64748b'}
                strokeWidth="2"
                points={curveSvg.points}
              />

              {/* EQ Band Markers */}
              {dsp.eq.bands.map((b) => (
                <circle
                  key={b.id}
                  cx={curveSvg.fToX(b.freqHz)}
                  cy={curveSvg.dbToY(dsp.eq.enabled ? b.gainDb : 0)}
                  r="4"
                  fill={dsp.eq.enabled ? '#fde047' : '#475569'}
                  stroke="#0b0e11"
                  strokeWidth="1.5"
                />
              ))}
            </svg>
          </div>

          {/* Filters Row: HPF & LPF */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* HPF */}
            <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">High-Pass Filter (HPF)</h3>
                  <p className="text-[11px] text-[#8e99a8]">Cut low-end rumble, mic bumps, and AC hum</p>
                </div>
                <button
                  type="button"
                  onClick={() => updateDsp({ ...dsp, hpf: { ...dsp.hpf, enabled: !dsp.hpf.enabled } })}
                  className={stageBtnClass(dsp.hpf.enabled)}
                >
                  <Power className="w-3.5 h-3.5" />
                  {dsp.hpf.enabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#94a3b8]">Cutoff Frequency</span>
                  <span className="font-mono tabular-nums text-[#f3f6fa]">{dsp.hpf.freqHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={400}
                  step={5}
                  value={dsp.hpf.freqHz}
                  onChange={(e) => updateDsp({ ...dsp, hpf: { ...dsp.hpf, freqHz: Number(e.target.value) } })}
                  className="console-slider console-slider-amber w-full"
                />
              </div>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-[#94a3b8]">Slope</span>
                <div className="flex items-center gap-1 p-0.5 bg-[#0b0e11] border border-[#232a33] rounded">
                  {([12, 24] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => updateDsp({ ...dsp, hpf: { ...dsp.hpf, slopeDbOct: s } })}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer ${
                        dsp.hpf.slopeDbOct === s ? 'bg-[#232a33] text-[#f8fafc]' : 'text-[#8e99a8]'
                      }`}
                    >
                      {s} dB/oct
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* LPF */}
            <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">Low-Pass Filter (LPF)</h3>
                  <p className="text-[11px] text-[#8e99a8]">Roll off hiss, harsh sibilance, or RF hash</p>
                </div>
                <button
                  type="button"
                  onClick={() => updateDsp({ ...dsp, lpf: { ...dsp.lpf, enabled: !dsp.lpf.enabled } })}
                  className={stageBtnClass(dsp.lpf.enabled)}
                >
                  <Power className="w-3.5 h-3.5" />
                  {dsp.lpf.enabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#94a3b8]">Cutoff Frequency</span>
                  <span className="font-mono tabular-nums text-[#f3f6fa]">
                    {dsp.lpf.freqHz >= 1000 ? `${(dsp.lpf.freqHz / 1000).toFixed(1)} kHz` : `${dsp.lpf.freqHz} Hz`}
                  </span>
                </div>
                <input
                  type="range"
                  min={2000}
                  max={20000}
                  step={200}
                  value={dsp.lpf.freqHz}
                  onChange={(e) => updateDsp({ ...dsp, lpf: { ...dsp.lpf, freqHz: Number(e.target.value) } })}
                  className="console-slider console-slider-amber w-full"
                />
              </div>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-[#94a3b8]">Slope</span>
                <div className="flex items-center gap-1 p-0.5 bg-[#0b0e11] border border-[#232a33] rounded">
                  {([12, 24] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => updateDsp({ ...dsp, lpf: { ...dsp.lpf, slopeDbOct: s } })}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer ${
                        dsp.lpf.slopeDbOct === s ? 'bg-[#232a33] text-[#f8fafc]' : 'text-[#8e99a8]'
                      }`}
                    >
                      {s} dB/oct
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 4-Band Parametric EQ */}
          <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">4-Band Parametric EQ</h3>
                <p className="text-[11px] text-[#8e99a8]">Starts bypassed and flat at 0.0 dB across all four bands</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateDsp({
                      ...dsp,
                      eq: {
                        ...dsp.eq,
                        bands: dsp.eq.bands.map((b) => ({ ...b, gainDb: 0 })),
                      },
                    })
                  }
                  className="px-3 py-1.5 rounded bg-[#0b0e11] border border-[#2b333e] text-xs text-[#cbd5e1] hover:border-[#4b5563] cursor-pointer"
                >
                  Flatten EQ
                </button>
                <button
                  type="button"
                  onClick={() => updateDsp({ ...dsp, eq: { ...dsp.eq, enabled: !dsp.eq.enabled } })}
                  className={stageBtnClass(dsp.eq.enabled)}
                >
                  <Power className="w-3.5 h-3.5" />
                  {dsp.eq.enabled ? 'On' : 'Off'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {dsp.eq.bands.map((band, idx) => {
                const patchBand = (patch: Partial<typeof band>) => {
                  const bands = dsp.eq.bands.map((b, i) => (i === idx ? { ...b, ...patch } : b));
                  updateDsp({ ...dsp, eq: { ...dsp.eq, bands } });
                };
                return (
                  <div key={band.id} className="bg-[#0b0e11] border border-[#232a33] rounded-md p-3 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#e6ecf2]">{band.label}</span>
                      <span className="font-mono text-[11px] tabular-nums text-[#fde047]">
                        {band.gainDb > 0 ? `+${band.gainDb.toFixed(1)}` : band.gainDb.toFixed(1)} dB
                      </span>
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between text-[10px] text-[#8e99a8]">
                        <span>Gain</span>
                        <span>±15 dB</span>
                      </div>
                      <input
                        type="range"
                        min={-15}
                        max={15}
                        step={0.5}
                        value={band.gainDb}
                        onChange={(e) => patchBand({ gainDb: Number(e.target.value) })}
                        className="console-slider console-slider-amber w-full"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between text-[10px] text-[#8e99a8]">
                        <span>Freq</span>
                        <span className="font-mono tabular-nums text-[#cbd5e1]">
                          {band.freqHz >= 1000 ? `${(band.freqHz / 1000).toFixed(1)}k` : `${band.freqHz}`} Hz
                        </span>
                      </div>
                      <input
                        type="range"
                        min={idx === 0 ? 40 : idx === 1 ? 150 : idx === 2 ? 700 : 2500}
                        max={idx === 0 ? 500 : idx === 1 ? 2500 : idx === 2 ? 8000 : 16000}
                        step={idx >= 2 ? 50 : 10}
                        value={band.freqHz}
                        onChange={(e) => patchBand({ freqHz: Number(e.target.value) })}
                        className="console-slider w-full"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex justify-between text-[10px] text-[#8e99a8]">
                        <span>Q</span>
                        <span className="font-mono tabular-nums text-[#cbd5e1]">{band.q.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={8}
                        step={0.1}
                        value={band.q}
                        onChange={(e) => patchBand({ q: Number(e.target.value) })}
                        className="console-slider w-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Dynamics & Optional AEC Row */}
          <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-4">
            {/* Noise Gate */}
            <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">Noise Gate</h3>
                  <p className="text-[11px] text-[#8e99a8]">Suppress background hum &amp; open mic bleed</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateDsp({
                      ...dsp,
                      gate: { ...gateCfg, enabled: !gateCfg.enabled },
                    })
                  }
                  className={stageBtnClass(gateCfg.enabled, 'amber')}
                >
                  <Power className="w-3.5 h-3.5" />
                  {gateCfg.enabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex flex-col gap-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#94a3b8]">Threshold</span>
                  <span className="font-mono tabular-nums text-[#fde047]">{gateCfg.thresholdDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-72}
                  max={-6}
                  step={1}
                  value={gateCfg.thresholdDb}
                  onChange={(e) =>
                    updateDsp({ ...dsp, gate: { ...gateCfg, thresholdDb: Number(e.target.value) } })
                  }
                  className="console-slider console-slider-amber w-full"
                />
                <div className="flex justify-between">
                  <span className="text-[#94a3b8]">Range (Attenuation)</span>
                  <span className="font-mono tabular-nums">{gateCfg.rangeDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-60}
                  max={0}
                  step={1}
                  value={gateCfg.rangeDb}
                  onChange={(e) =>
                    updateDsp({ ...dsp, gate: { ...gateCfg, rangeDb: Number(e.target.value) } })
                  }
                  className="console-slider w-full"
                />
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                    Atk ({gateCfg.attackMs}ms)
                    <input
                      type="range"
                      min={0.5}
                      max={50}
                      step={0.5}
                      value={gateCfg.attackMs}
                      onChange={(e) =>
                        updateDsp({ ...dsp, gate: { ...gateCfg, attackMs: Number(e.target.value) } })
                      }
                      className="console-slider w-full"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                    Hold ({gateCfg.holdMs}ms)
                    <input
                      type="range"
                      min={10}
                      max={500}
                      step={10}
                      value={gateCfg.holdMs}
                      onChange={(e) =>
                        updateDsp({ ...dsp, gate: { ...gateCfg, holdMs: Number(e.target.value) } })
                      }
                      className="console-slider w-full"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                    Rel ({gateCfg.releaseMs}ms)
                    <input
                      type="range"
                      min={20}
                      max={1000}
                      step={10}
                      value={gateCfg.releaseMs}
                      onChange={(e) =>
                        updateDsp({ ...dsp, gate: { ...gateCfg, releaseMs: Number(e.target.value) } })
                      }
                      className="console-slider w-full"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#1e252e]">
                  <button
                    type="button"
                    onClick={() =>
                      updateDsp({
                        ...dsp,
                        gate: { enabled: true, thresholdDb: -38, rangeDb: -36, attackMs: 3, holdMs: 90, releaseMs: 140 },
                      })
                    }
                    className="px-2 py-1 rounded bg-[#0b0e11] border border-[#2b333e] text-[10px] text-[#cbd5e1] hover:border-[#f59e0b] cursor-pointer"
                  >
                    Headset Mic
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateDsp({
                        ...dsp,
                        gate: { enabled: true, thresholdDb: -32, rangeDb: -48, attackMs: 4, holdMs: 120, releaseMs: 220 },
                      })
                    }
                    className="px-2 py-1 rounded bg-[#0b0e11] border border-[#2b333e] text-[10px] text-[#cbd5e1] hover:border-[#f59e0b] cursor-pointer"
                  >
                    Loud Booth
                  </button>
                </div>
              </div>
              <div className="text-[11px] text-[#64748b] mt-auto pt-2 border-t border-[#1e252e]">
                Keeps idle headsets, open talkback mics, and noisy 4-wire lines quiet between speech bursts.
              </div>
            </div>

            {/* Compressor */}
            <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">Compressor</h3>
                  <p className="text-[11px] text-[#8e99a8]">Even out loud and quiet talkers</p>
                </div>
                <button
                  type="button"
                  onClick={() => updateDsp({ ...dsp, compressor: { ...dsp.compressor, enabled: !dsp.compressor.enabled } })}
                  className={stageBtnClass(dsp.compressor.enabled)}
                >
                  <Power className="w-3.5 h-3.5" />
                  {dsp.compressor.enabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex flex-col gap-2 text-xs">
                <div className="flex justify-between"><span className="text-[#94a3b8]">Threshold</span><span className="font-mono tabular-nums">{dsp.compressor.thresholdDb} dB</span></div>
                <input type="range" min={-48} max={0} step={1} value={dsp.compressor.thresholdDb} onChange={(e) => updateDsp({ ...dsp, compressor: { ...dsp.compressor, thresholdDb: Number(e.target.value) } })} className="console-slider console-slider-amber w-full" />
                <div className="flex justify-between"><span className="text-[#94a3b8]">Ratio</span><span className="font-mono tabular-nums">{dsp.compressor.ratio}:1</span></div>
                <input type="range" min={1.5} max={20} step={0.5} value={dsp.compressor.ratio} onChange={(e) => updateDsp({ ...dsp, compressor: { ...dsp.compressor, ratio: Number(e.target.value) } })} className="console-slider w-full" />
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                    Attack ({dsp.compressor.attackMs} ms)
                    <input type="range" min={1} max={100} step={1} value={dsp.compressor.attackMs} onChange={(e) => updateDsp({ ...dsp, compressor: { ...dsp.compressor, attackMs: Number(e.target.value) } })} className="console-slider w-full" />
                  </label>
                  <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                    Release ({dsp.compressor.releaseMs} ms)
                    <input type="range" min={20} max={500} step={10} value={dsp.compressor.releaseMs} onChange={(e) => updateDsp({ ...dsp, compressor: { ...dsp.compressor, releaseMs: Number(e.target.value) } })} className="console-slider w-full" />
                  </label>
                </div>
                <div className="flex justify-between pt-1"><span className="text-[#94a3b8]">Makeup Gain</span><span className="font-mono tabular-nums">+{dsp.compressor.makeupGainDb} dB</span></div>
                <input type="range" min={0} max={18} step={0.5} value={dsp.compressor.makeupGainDb} onChange={(e) => updateDsp({ ...dsp, compressor: { ...dsp.compressor, makeupGainDb: Number(e.target.value) } })} className="console-slider w-full" />
              </div>
            </div>

            {/* Limiter */}
            <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">Peak Limiter</h3>
                  <p className="text-[11px] text-[#8e99a8]">Hard ceiling protection for headsets</p>
                </div>
                <button
                  type="button"
                  onClick={() => updateDsp({ ...dsp, limiter: { ...dsp.limiter, enabled: !dsp.limiter.enabled } })}
                  className={stageBtnClass(dsp.limiter.enabled, 'rose')}
                >
                  <Power className="w-3.5 h-3.5" />
                  {dsp.limiter.enabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex flex-col gap-2 text-xs">
                <div className="flex justify-between"><span className="text-[#94a3b8]">Ceiling</span><span className="font-mono tabular-nums">{dsp.limiter.ceilingDb.toFixed(1)} dBFS</span></div>
                <input type="range" min={-12} max={0} step={0.5} value={dsp.limiter.ceilingDb} onChange={(e) => updateDsp({ ...dsp, limiter: { ...dsp.limiter, ceilingDb: Number(e.target.value) } })} className="console-slider console-slider-amber w-full" />
                <div className="flex justify-between pt-1"><span className="text-[#94a3b8]">Release</span><span className="font-mono tabular-nums">{dsp.limiter.releaseMs} ms</span></div>
                <input type="range" min={10} max={250} step={5} value={dsp.limiter.releaseMs} onChange={(e) => updateDsp({ ...dsp, limiter: { ...dsp.limiter, releaseMs: Number(e.target.value) } })} className="console-slider w-full" />
              </div>
              <div className="text-[11px] text-[#64748b] mt-auto pt-2 border-t border-[#1e252e]">
                Prevents shouting or RF pops from clipping partyline buses or damaging presenter earpieces.
              </div>
            </div>

            {/* Optional Automatic Echo Cancellation */}
            <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">Echo Cancellation (AEC)</h3>
                  <p className="text-[11px] text-[#8e99a8]">Optional feedback & loop suppression</p>
                </div>
                <button
                  type="button"
                  onClick={() => updateDsp({ ...dsp, aec: { ...dsp.aec, enabled: !dsp.aec.enabled } })}
                  className={stageBtnClass(dsp.aec.enabled, 'sky')}
                >
                  <Power className="w-3.5 h-3.5" />
                  {dsp.aec.enabled ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex flex-col gap-2.5 text-xs">
                <label className="flex flex-col gap-1 text-[#94a3b8]">
                  Reference Feed to Cancel
                  <select
                    value={dsp.aec.referenceSourceId || ''}
                    onChange={(e) => updateDsp({ ...dsp, aec: { ...dsp.aec, referenceSourceId: e.target.value } })}
                    className="bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-1.5 text-xs font-mono text-[#f3f6fa]"
                  >
                    <option value="">Auto (Return Mix-Minus)</option>
                    {state.channels
                      .filter((c) => c.id !== channel.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>{c.label} — {c.name}</option>
                      ))}
                  </select>
                </label>

                <div className="flex items-center justify-between">
                  <span className="text-[#94a3b8]">Tail Length</span>
                  <div className="flex items-center gap-1 p-0.5 bg-[#0b0e11] border border-[#232a33] rounded">
                    {([64, 128, 256] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => updateDsp({ ...dsp, aec: { ...dsp.aec, tailLengthMs: t } })}
                        className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer ${
                          dsp.aec.tailLengthMs === t ? 'bg-[#232a33] text-[#7dd3fc]' : 'text-[#8e99a8]'
                        }`}
                      >
                        {t}ms
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex justify-between"><span className="text-[#94a3b8]">Suppression</span><span className="font-mono tabular-nums">{dsp.aec.suppressionDb} dB</span></div>
                <input type="range" min={-36} max={-6} step={1} value={dsp.aec.suppressionDb} onChange={(e) => updateDsp({ ...dsp, aec: { ...dsp.aec, suppressionDb: Number(e.target.value) } })} className="console-slider w-full" />
              </div>
              <div className="text-[11px] text-[#64748b] mt-auto pt-2 border-t border-[#1e252e]">
                Useful for speaker-and-mic panels or 4-wire tie lines to prevent acoustic loops.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
