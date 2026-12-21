import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  type IntercomChannel,
  type IntercomState,
  MAX_GAIN_DB,
  MIN_GAIN_DB,
  formatGainDb,
} from '../types/intercom';

interface MeterbridgeViewProps {
  state: IntercomState;
  activePanelId: string;
  isAdmin: boolean;
  canAdjustGain: boolean;
  micActive: boolean;
  soloChannelId: string | null;
  onSetSoloChannel: (channelId: string | null) => void;
  liveInputDbfs: Record<string, number>;
  setMeteringEnabled: (enabled: boolean) => void;
  onUpdateChannel: (channelId: string, patch: Partial<IntercomChannel>) => void;
}

type MeterFilter = 'all' | 'panel' | 'four-wire' | 'bus';

const METER_SEGMENTS = 24;
const DB_FLOOR = -60;
const DB_CEIL = 0;
const SCALE_TICKS = [0, -6, -12, -24, -40, -60];

function clampDb(db: number): number {
  if (!Number.isFinite(db)) return DB_FLOOR;
  return Math.max(DB_FLOOR, Math.min(DB_CEIL, db));
}

function clampChannelGain(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, Math.round(db * 2) / 2));
}

function dbToNormalized(db: number): number {
  if (db <= DB_FLOOR) return 0;
  if (db >= DB_CEIL) return 1;
  return (db - DB_FLOOR) / (DB_CEIL - DB_FLOOR);
}

function formatDbfs(db: number): string {
  if (db <= DB_FLOOR + 0.4) return '-∞';
  return db.toFixed(1);
}

function segmentColorClass(segIndexFromBottom: number, lit: boolean): string {
  const ratio = (segIndexFromBottom + 1) / METER_SEGMENTS;
  if (!lit) {
    return 'bg-[#1a2028]';
  }
  if (ratio > 0.91) return 'bg-[#ef4444]'; // > -5.4 dBFS
  if (ratio > 0.78) return 'bg-[#eab308]'; // -13 to -5.4 dBFS
  return 'bg-[#22c55e]';
}

interface VerticalLedMeterProps {
  levelDb: number;
  peakDb: number;
  muted: boolean;
  showScale?: boolean;
}

function VerticalLedMeter({ levelDb, peakDb, muted, showScale = false }: VerticalLedMeterProps) {
  const norm = muted ? 0 : dbToNormalized(levelDb);
  const peakNorm = muted ? 0 : dbToNormalized(peakDb);
  const litCount = Math.round(norm * METER_SEGMENTS);
  const peakIndex = peakNorm > 0.02 ? Math.min(METER_SEGMENTS - 1, Math.floor(peakNorm * METER_SEGMENTS)) : -1;

  return (
    <div className="flex items-stretch justify-center gap-1.5 select-none">
      {showScale && (
        <div className="flex flex-col justify-between py-0.5 text-[9px] font-mono tabular-nums text-[#64748b] text-right w-6 shrink-0">
          {SCALE_TICKS.map((tick) => (
            <span key={tick} className="leading-none">
              {tick}
            </span>
          ))}
        </div>
      )}
      <div
        className="w-7 h-44 bg-[#0b0e11] border border-[#232a33] rounded-sm p-1 flex flex-col-reverse gap-[2px]"
        role="meter"
        aria-valuemin={DB_FLOOR}
        aria-valuemax={DB_CEIL}
        aria-valuenow={Math.round(muted ? DB_FLOOR : levelDb)}
      >
        {Array.from({ length: METER_SEGMENTS }, (_, idx) => {
          const isPeak = idx === peakIndex && peakIndex >= litCount;
          const lit = idx < litCount;
          const cls = isPeak
            ? idx / METER_SEGMENTS > 0.9
              ? 'bg-[#ef4444]'
              : 'bg-[#f59e0b]'
            : segmentColorClass(idx, lit);
          return <div key={idx} className={`w-full flex-1 rounded-[1px] transition-colors duration-75 ${cls}`} />;
        })}
      </div>
    </div>
  );
}

export function MeterbridgeView({
  state,
  activePanelId,
  isAdmin,
  canAdjustGain,
  micActive,
  soloChannelId,
  onSetSoloChannel,
  liveInputDbfs,
  setMeteringEnabled,
  onUpdateChannel,
}: MeterbridgeViewProps) {
  const [filter, setFilter] = useState<MeterFilter>('all');
  const [animPhase, setAnimPhase] = useState(0);
  const [peakMap, setPeakMap] = useState<Record<string, { db: number; ts: number }>>({});
  const peakRef = useRef<Record<string, { db: number; ts: number }>>({});

  // Enable Web Audio AnalyserNode sampling only while Meterbridge is mounted
  useEffect(() => {
    setMeteringEnabled(true);
    return () => {
      setMeteringEnabled(false);
      onSetSoloChannel(null);
    };
  }, [onSetSoloChannel, setMeteringEnabled]);

  // Lightweight envelope tick for non-WebRTC program / AES67 4-wire carriers (when active) and peak decay
  useEffect(() => {
    const id = window.setInterval(() => {
      setAnimPhase((p) => (p + 1) % 3600);
    }, 120);
    return () => window.clearInterval(id);
  }, []);

  const incomingChannels = useMemo(
    () =>
      state.channels.filter((c) => {
        if (c.type !== 'panel' && c.type !== 'aes67' && c.type !== 'program') return false;
        if (filter === 'panel') return c.type === 'panel';
        if (filter === 'four-wire') return c.type === 'aes67' || c.type === 'program';
        if (filter === 'bus') return false;
        return true;
      }),
    [filter, state.channels]
  );

  const outgoingChannels = useMemo(
    () =>
      state.channels.filter((c) => {
        if (c.type === 'program') return false;
        if (filter === 'panel') return c.type === 'panel';
        if (filter === 'four-wire') return c.type === 'aes67' || c.type === 'ifb';
        if (filter === 'bus') return c.type === 'partyline' || c.type === 'group';
        return true;
      }),
    [filter, state.channels]
  );

  // Compute calibrated incoming dBFS for every source channel
  const { incomingLevels, incomingSourceTags } = useMemo(() => {
    const levels: Record<string, number> = {};
    const tags: Record<string, string> = {};
    const t = animPhase * 0.25;

    for (let i = 0; i < state.channels.length; i++) {
      const ch = state.channels[i];
      if (ch.type !== 'panel' && ch.type !== 'aes67' && ch.type !== 'program') continue;

      if (ch.isMuted) {
        levels[ch.id] = DB_FLOOR;
        tags[ch.id] = 'MUTED';
        continue;
      }

      const hasBrowserStream = liveInputDbfs[ch.id] !== undefined;
      if (hasBrowserStream) {
        const rawDb = liveInputDbfs[ch.id];
        const postTrim = rawDb > DB_FLOOR + 0.5 ? clampDb(rawDb + (ch.inputGainDb || 0)) : DB_FLOOR;
        levels[ch.id] = postTrim;
        tags[ch.id] =
          postTrim > -54
            ? ch.id === activePanelId && micActive
              ? 'MIC LIVE'
              : ch.transport === 'aes67'
              ? 'AES67 LIVE'
              : 'WEBRTC'
            : ch.transport === 'aes67'
            ? 'AES67'
            : 'OPEN';
        continue;
      }

      if (ch.type === 'program') {
        const mod = Math.sin(t + i * 1.1) * 1.8 + Math.sin(t * 2.3 + i) * 0.9;
        levels[ch.id] = clampDb(-20 + mod + (ch.inputGainDb || 0));
        tags[ch.id] = 'PGM FEED';
        continue;
      }

      if (ch.isTransmitting) {
        const mod = Math.sin(t * 1.7 + i * 0.9) * 2.4 + Math.cos(t * 2.9 + i) * 1.1;
        levels[ch.id] = clampDb(-18 + mod + (ch.inputGainDb || 0));
        tags[ch.id] = ch.transport === 'aes67' ? 'AES67 RX' : 'TALK';
        continue;
      }

      levels[ch.id] = DB_FLOOR;
      tags[ch.id] = 'IDLE';
    }

    return { incomingLevels: levels, incomingSourceTags: tags };
  }, [activePanelId, animPhase, liveInputDbfs, micActive, state.channels]);

  // Compute real-time summed outgoing dBFS for every destination & bus
  const { outgoingLevels, outgoingMeta } = useMemo(() => {
    const levels: Record<string, number> = {};
    const meta: Record<string, { feeds: number; dimmed: boolean }> = {};
    const crosspoints = Object.values(state.crosspoints);

    // First compute internal bus (partyline / group) mixes from active incoming routes
    const busLevels: Record<string, { db: number; feeds: number }> = {};
    for (const bus of state.channels) {
      if (bus.type !== 'partyline' && bus.type !== 'group') continue;
      if (bus.isMuted) {
        busLevels[bus.id] = { db: DB_FLOOR, feeds: 0 };
        continue;
      }
      let energy = 0;
      let feeds = 0;
      for (const xp of crosspoints) {
        if (xp.destId !== bus.id || xp.muted || xp.gainDb <= MIN_GAIN_DB || !xp.active) continue;
        const srcDb = incomingLevels[xp.sourceId] ?? DB_FLOOR;
        if (srcDb > DB_FLOOR + 0.5) {
          energy += Math.pow(10, clampDb(srcDb + xp.gainDb) / 10);
          feeds += 1;
        } else {
          feeds += 1;
        }
      }
      const rawBusDb = energy > 0 ? clampDb(10 * Math.log10(energy)) : DB_FLOOR;
      const postOut = rawBusDb > DB_FLOOR + 0.5 ? clampDb(rawBusDb + (bus.outputGainDb || 0)) : DB_FLOOR;
      busLevels[bus.id] = { db: postOut, feeds };
    }

    for (const dest of state.channels) {
      if (dest.type === 'program') continue;
      if (dest.type === 'partyline' || dest.type === 'group') {
        const b = busLevels[dest.id] || { db: DB_FLOOR, feeds: 0 };
        levels[dest.id] = b.db;
        meta[dest.id] = { feeds: b.feeds, dimmed: false };
        continue;
      }

      if (dest.isMuted) {
        levels[dest.id] = DB_FLOOR;
        meta[dest.id] = { feeds: 0, dimmed: false };
        continue;
      }

      let energy = 0;
      let feeds = 0;
      let dimmed = false;

      // Direct routes into this destination (P2P, IFB interrupts, PGM feed)
      for (const xp of crosspoints) {
        if (xp.destId !== dest.id || xp.muted || xp.gainDb <= MIN_GAIN_DB) continue;
        if (!xp.active && xp.mode !== 'pgm') continue;
        const srcCh = state.channels.find((c) => c.id === xp.sourceId);
        if (!srcCh || srcCh.type === 'partyline' || srcCh.type === 'group') continue;
        if (xp.isDimmed) dimmed = true;
        feeds += 1;
        const srcDb = incomingLevels[xp.sourceId] ?? DB_FLOOR;
        if (srcDb > DB_FLOOR + 0.5) {
          const effDb = srcDb + xp.gainDb + (xp.isDimmed ? xp.dimDb : 0);
          energy += Math.pow(10, clampDb(effDb) / 10);
        }
      }

      // Indirect routes via partyline / group buses feeding this destination
      for (const xp of crosspoints) {
        if (xp.destId !== dest.id || xp.muted || xp.gainDb <= MIN_GAIN_DB || !xp.active) continue;
        const bus = state.channels.find((c) => c.id === xp.sourceId);
        if (!bus || (bus.type !== 'partyline' && bus.type !== 'group') || bus.isMuted) continue;
        if (xp.isDimmed) dimmed = true;
        const b = busLevels[bus.id];
        if (b && b.feeds > 0) {
          feeds += b.feeds;
          if (b.db > DB_FLOOR + 0.5) {
            const effDb = b.db + xp.gainDb + (xp.isDimmed ? xp.dimDb : 0);
            energy += Math.pow(10, clampDb(effDb) / 10);
          }
        }
      }

      const preOut = energy > 0 ? clampDb(10 * Math.log10(energy)) : DB_FLOOR;
      levels[dest.id] = preOut > DB_FLOOR + 0.5 ? clampDb(preOut + (dest.outputGainDb || 0)) : DB_FLOOR;
      meta[dest.id] = { feeds, dimmed };
    }

    return { outgoingLevels: levels, outgoingMeta: meta };
  }, [incomingLevels, state.channels, state.crosspoints]);

  // Update peak-hold indicators (1.8s hold, smooth decay)
  useEffect(() => {
    const now = Date.now();
    const next = { ...peakRef.current };
    let changed = false;

    const updateKey = (key: string, val: number) => {
      const cur = next[key];
      if (!cur || val >= cur.db) {
        if (!cur || Math.abs(cur.db - val) > 0.1 || val > DB_FLOOR + 0.5) {
          next[key] = { db: val, ts: now };
          changed = true;
        }
      } else if (now - cur.ts > 1800) {
        const decayed = Math.max(val, cur.db - 2.2);
        next[key] = { db: decayed, ts: cur.ts + 90 };
        changed = true;
      }
    };

    for (const [id, db] of Object.entries(incomingLevels)) {
      updateKey(`in:${id}`, db);
    }
    for (const [id, db] of Object.entries(outgoingLevels)) {
      updateKey(`out:${id}`, db);
    }

    if (changed) {
      peakRef.current = next;
      setPeakMap(next);
    }
  }, [incomingLevels, outgoingLevels]);

  const handleResetPeaks = () => {
    peakRef.current = {};
    setPeakMap({});
  };

  const soloChannel = useMemo(
    () => (soloChannelId ? state.channels.find((c) => c.id === soloChannelId) || null : null),
    [soloChannelId, state.channels]
  );

  const adjustInputGain = (ch: IntercomChannel, nextDb: number) => {
    if (!canAdjustGain) return;
    onUpdateChannel(ch.id, { inputGainDb: clampChannelGain(nextDb) });
  };

  const adjustOutputGain = (ch: IntercomChannel, nextDb: number) => {
    if (!canAdjustGain) return;
    onUpdateChannel(ch.id, { outputGainDb: clampChannelGain(nextDb) });
  };

  const getTransportLabel = (ch: IntercomChannel): string => {
    if (ch.type === 'program') return 'PGM';
    if (ch.type === 'ifb') return 'IFB';
    if (ch.type === 'partyline') return 'PL BUS';
    if (ch.type === 'group') return 'GRP BUS';
    if (ch.transport === 'aes67') return 'AES67';
    return 'WEBRTC';
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Page Header & Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#232a33] pb-5">
        <div>
          <h1 className="text-lg font-semibold text-[#f8fafc] tracking-tight">Audio Meterbridge</h1>
          <p className="text-xs text-[#8e99a8] mt-1">
            Calibrated dBFS monitoring of all incoming sources into the matrix and outgoing sends, with input trim balance and Admin Solo auditioning.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Group Filter Segmented Bar */}
          <div className="inline-flex items-center rounded-md border border-[#232a33] bg-[#0e1216] p-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'panel', label: 'Panels' },
                { id: 'four-wire', label: '4-Wire / IFB' },
                { id: 'bus', label: 'Buses' },
              ] as Array<{ id: MeterFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  filter === opt.id
                    ? 'bg-[#1a212a] text-[#f59e0b]'
                    : 'text-[#8e99a8] hover:text-[#e6ecf2]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleResetPeaks}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2a3340] bg-[#12161b] text-[#cbd5e1] hover:border-[#f59e0b]/60 hover:text-[#f8fafc] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Peaks
          </button>

          {!isAdmin && (
            <span className="flex items-center gap-1.5 text-[11px] text-[#8e99a8] px-2">
              <Lock className="w-3.5 h-3.5 text-[#64748b]" />
              Solo requires Admin
            </span>
          )}
        </div>
      </div>

      {/* Active Admin Solo Banner */}
      {isAdmin && soloChannel && (
        <div className="px-4 py-2.5 rounded-md border border-[#f59e0b]/60 bg-[#f59e0b]/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#f8fafc]">
            <Headphones className="w-4 h-4 text-[#f59e0b] shrink-0" />
            <span>
              Soloing incoming source <strong className="font-mono text-[#f59e0b]">{soloChannel.label}</strong> · {soloChannel.name}
              <span className="text-[#cbd5e1] ml-2">
                (Trim {formatGainDb(soloChannel.inputGainDb || 0)} dB — all other sources muted in monitor)
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => onSetSoloChannel(null)}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-[#f59e0b] text-[#0b0e11] hover:bg-[#fbbf24] transition-colors whitespace-nowrap cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Clear Solo
          </button>
        </div>
      )}

      {/* Section 1: Incoming Audio into Engine */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#f8fafc]">Incoming Audio to Engine</h2>
            <p className="text-[11px] text-[#8e99a8]">
              Pre-matrix input levels ({incomingChannels.length} {incomingChannels.length === 1 ? 'source' : 'sources'}) · Adjust input trim below each meter to balance levels
            </p>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-[#8e99a8]">dBFS · -60 to 0</span>
        </div>

        {incomingChannels.length === 0 ? (
          <div className="border border-[#232a33] bg-[#12161b] rounded-md py-10 text-center text-xs text-[#8e99a8]">
            No incoming sources match the current filter. Select <button type="button" onClick={() => setFilter('all')} className="text-[#f59e0b] underline cursor-pointer">All</button> to show all engine inputs.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-3">
            {incomingChannels.map((ch, idx) => {
              const levelDb = incomingLevels[ch.id] ?? DB_FLOOR;
              const peakDb = peakMap[`in:${ch.id}`]?.db ?? levelDb;
              const statusTag = incomingSourceTags[ch.id] || 'IDLE';
              const isSoloed = soloChannelId === ch.id;
              const inputGain = ch.inputGainDb || 0;

              return (
                <div
                  key={ch.id}
                  className={`border rounded-md bg-[#12161b] p-3 flex flex-col gap-3 transition-colors ${
                    isSoloed ? 'border-[#f59e0b]' : 'border-[#232a33]'
                  }`}
                >
                  {/* Channel Header */}
                  <div className="flex flex-col gap-0.5 border-b border-[#1e252e] pb-2 min-w-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-mono text-xs font-semibold text-[#f8fafc] truncate">
                        {ch.label}
                      </span>
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: ch.color }}
                        aria-hidden="true"
                      />
                    </div>
                    <div className="text-[11px] text-[#94a3b8] truncate" title={ch.name}>
                      {ch.name}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#64748b] pt-0.5">
                      <span>{getTransportLabel(ch)}</span>
                      <span
                        className={
                          statusTag === 'MUTED'
                            ? 'text-[#ef4444]'
                            : statusTag === 'IDLE' || statusTag === 'OPEN'
                            ? 'text-[#64748b]'
                            : 'text-[#86efac]'
                        }
                      >
                        {statusTag}
                      </span>
                    </div>
                  </div>

                  {/* Calibrated Vertical Meter */}
                  <div className="flex flex-col items-center gap-2">
                    <VerticalLedMeter
                      levelDb={levelDb}
                      peakDb={peakDb}
                      muted={ch.isMuted}
                      showScale={idx === 0}
                    />
                    <div className="w-full flex items-center justify-between text-[11px] font-mono tabular-nums bg-[#0b0e11] border border-[#1e252e] rounded px-2 py-1">
                      <span className={levelDb > -3 ? 'text-[#ef4444]' : levelDb > -12 ? 'text-[#eab308]' : 'text-[#e6ecf2]'}>
                        {ch.isMuted ? 'MUTE' : formatDbfs(levelDb)}
                      </span>
                      <span className="text-[10px] text-[#64748b]">
                        PK {formatDbfs(peakDb)}
                      </span>
                    </div>
                  </div>

                  {/* Input Gain Trim Control (Below Incoming Meter) */}
                  <div className="flex flex-col gap-1.5 pt-1 border-t border-[#1e252e]">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#8e99a8] uppercase tracking-wider">In Gain</span>
                      <button
                        type="button"
                        disabled={!canAdjustGain}
                        onClick={() => adjustInputGain(ch, 0)}
                        title="Reset input gain to 0.0 dB"
                        className="font-mono tabular-nums font-medium text-[#f59e0b] hover:underline disabled:opacity-50 cursor-pointer disabled:cursor-default"
                      >
                        {formatGainDb(inputGain)} dB
                      </button>
                    </div>

                    <input
                      type="range"
                      min={MIN_GAIN_DB}
                      max={MAX_GAIN_DB}
                      step={0.5}
                      value={inputGain}
                      disabled={!canAdjustGain}
                      onChange={(e) => adjustInputGain(ch, Number(e.target.value))}
                      aria-label={`${ch.label} incoming gain`}
                      className="w-full console-slider console-slider-amber disabled:opacity-40"
                    />

                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        disabled={!canAdjustGain || inputGain <= MIN_GAIN_DB}
                        onClick={() => adjustInputGain(ch, inputGain - 1)}
                        aria-label={`Decrease ${ch.label} input gain`}
                        className="flex items-center justify-center py-1 rounded border border-[#232a33] bg-[#0e1216] text-[#cbd5e1] hover:border-[#f59e0b]/60 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={!canAdjustGain}
                        onClick={() => adjustInputGain(ch, 0)}
                        className="py-1 rounded border border-[#232a33] bg-[#0e1216] text-[10px] font-mono text-[#94a3b8] hover:text-[#f8fafc] hover:border-[#f59e0b]/60 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        0dB
                      </button>
                      <button
                        type="button"
                        disabled={!canAdjustGain || inputGain >= MAX_GAIN_DB}
                        onClick={() => adjustInputGain(ch, inputGain + 1)}
                        aria-label={`Increase ${ch.label} input gain`}
                        className="flex items-center justify-center py-1 rounded border border-[#232a33] bg-[#0e1216] text-[#cbd5e1] hover:border-[#f59e0b]/60 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Mute & Admin-Only Solo Row */}
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <button
                        type="button"
                        disabled={!canAdjustGain}
                        onClick={() => onUpdateChannel(ch.id, { isMuted: !ch.isMuted })}
                        aria-pressed={ch.isMuted}
                        className={`flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-semibold border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          ch.isMuted
                            ? 'bg-[#ef4444] border-[#ef4444] text-white'
                            : 'bg-[#0e1216] border-[#232a33] text-[#cbd5e1] hover:border-[#ef4444]/60'
                        }`}
                      >
                        {ch.isMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                        Mute
                      </button>

                      {isAdmin ? (
                        <button
                          type="button"
                          onClick={() => onSetSoloChannel(isSoloed ? null : ch.id)}
                          aria-pressed={isSoloed}
                          title={isSoloed ? `Stop soloing ${ch.label}` : `Solo ${ch.label} to listen while balancing levels`}
                          className={`flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                            isSoloed
                              ? 'bg-[#f59e0b] border-[#f59e0b] text-[#0b0e11]'
                              : 'bg-[#0e1216] border-[#232a33] text-[#cbd5e1] hover:border-[#f59e0b]/70 hover:text-[#f59e0b]'
                          }`}
                        >
                          <Headphones className="w-3 h-3" />
                          Solo
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          title="Solo monitoring is restricted to Admin users"
                          aria-label="Solo monitoring restricted to Admin users"
                          className="flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-medium border border-[#1e252e] bg-[#0b0e11] text-[#64748b] opacity-60 cursor-not-allowed whitespace-nowrap"
                        >
                          <Lock className="w-3 h-3" />
                          Solo
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Outgoing Audio from Engine */}
      <section className="flex flex-col gap-3 pt-2 border-t border-[#232a33]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#f8fafc]">Outgoing Audio from Engine</h2>
            <p className="text-[11px] text-[#8e99a8]">
              Post-matrix output sends ({outgoingChannels.length} {outgoingChannels.length === 1 ? 'destination' : 'destinations'}) · Reflects live crosspoint mixes, IFB ducking, and output trim
            </p>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-[#8e99a8]">dBFS · -60 to 0</span>
        </div>

        {outgoingChannels.length === 0 ? (
          <div className="border border-[#232a33] bg-[#12161b] rounded-md py-10 text-center text-xs text-[#8e99a8]">
            No outgoing destinations match the current filter. Select <button type="button" onClick={() => setFilter('all')} className="text-[#f59e0b] underline cursor-pointer">All</button> to view all outputs.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-3">
            {outgoingChannels.map((ch, idx) => {
              const levelDb = outgoingLevels[ch.id] ?? DB_FLOOR;
              const peakDb = peakMap[`out:${ch.id}`]?.db ?? levelDb;
              const info = outgoingMeta[ch.id] || { feeds: 0, dimmed: false };
              const outputGain = ch.outputGainDb || 0;

              return (
                <div
                  key={ch.id}
                  className="border border-[#232a33] rounded-md bg-[#12161b] p-3 flex flex-col gap-3"
                >
                  {/* Destination Header */}
                  <div className="flex flex-col gap-0.5 border-b border-[#1e252e] pb-2 min-w-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-mono text-xs font-semibold text-[#f8fafc] truncate">
                        {ch.label}
                      </span>
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: ch.color }}
                        aria-hidden="true"
                      />
                    </div>
                    <div className="text-[11px] text-[#94a3b8] truncate" title={ch.name}>
                      {ch.name}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#64748b] pt-0.5">
                      <span>{getTransportLabel(ch)}</span>
                      <span
                        className={
                          ch.isMuted
                            ? 'text-[#ef4444]'
                            : info.dimmed
                            ? 'text-[#f59e0b]'
                            : info.feeds > 0
                            ? 'text-[#7dd3fc]'
                            : 'text-[#64748b]'
                        }
                      >
                        {ch.isMuted ? 'MUTED' : info.dimmed ? 'DIM' : `${info.feeds} IN`}
                      </span>
                    </div>
                  </div>

                  {/* Calibrated Output Meter */}
                  <div className="flex flex-col items-center gap-2">
                    <VerticalLedMeter
                      levelDb={levelDb}
                      peakDb={peakDb}
                      muted={ch.isMuted}
                      showScale={idx === 0}
                    />
                    <div className="w-full flex items-center justify-between text-[11px] font-mono tabular-nums bg-[#0b0e11] border border-[#1e252e] rounded px-2 py-1">
                      <span className={levelDb > -3 ? 'text-[#ef4444]' : levelDb > -12 ? 'text-[#eab308]' : 'text-[#e6ecf2]'}>
                        {ch.isMuted ? 'MUTE' : formatDbfs(levelDb)}
                      </span>
                      <span className="text-[10px] text-[#64748b]">
                        PK {formatDbfs(peakDb)}
                      </span>
                    </div>
                  </div>

                  {/* Output Trim Control */}
                  <div className="flex flex-col gap-1.5 pt-1 border-t border-[#1e252e]">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#8e99a8] uppercase tracking-wider">Out Gain</span>
                      <button
                        type="button"
                        disabled={!canAdjustGain}
                        onClick={() => adjustOutputGain(ch, 0)}
                        title="Reset output gain to 0.0 dB"
                        className="font-mono tabular-nums font-medium text-[#38bdf8] hover:underline disabled:opacity-50 cursor-pointer disabled:cursor-default"
                      >
                        {formatGainDb(outputGain)} dB
                      </button>
                    </div>

                    <input
                      type="range"
                      min={MIN_GAIN_DB}
                      max={MAX_GAIN_DB}
                      step={0.5}
                      value={outputGain}
                      disabled={!canAdjustGain}
                      onChange={(e) => adjustOutputGain(ch, Number(e.target.value))}
                      aria-label={`${ch.label} outgoing gain`}
                      className="w-full console-slider console-slider-sky disabled:opacity-40"
                    />

                    <button
                      type="button"
                      disabled={!canAdjustGain}
                      onClick={() => onUpdateChannel(ch.id, { isMuted: !ch.isMuted })}
                      aria-pressed={ch.isMuted}
                      className={`flex items-center justify-center gap-1 py-1.5 rounded text-[11px] font-semibold border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        ch.isMuted
                          ? 'bg-[#ef4444] border-[#ef4444] text-white'
                          : 'bg-[#0e1216] border-[#232a33] text-[#cbd5e1] hover:border-[#ef4444]/60'
                      }`}
                    >
                      {ch.isMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                      {ch.isMuted ? 'Muted' : 'Mute Out'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
