import { useMemo, useState } from 'react';
import { Volume2, VolumeX, Sliders, Radio, Trash2 } from 'lucide-react';
import {
  type Crosspoint,
  type CrosspointMode,
  type IntercomChannel,
  type IntercomState,
  crosspointKey,
  formatGainDb,
  getPortClass,
  MIN_GAIN_DB,
  MAX_GAIN_DB,
} from '../types/intercom';
import { audioEngine } from '../utils/audioUtils';

interface CrosspointMatrixProps {
  state: IntercomState;
  onSetCrosspoint: (params: {
    sourceId: string;
    destId: string;
    gainDb?: number;
    muted?: boolean;
    mode?: CrosspointMode;
    dimDb?: number;
  }) => void;
  onClearCrosspoint: (sourceId: string, destId: string) => void;
  onSetTalk: (sourceId: string, destId: string, active: boolean) => void;
  onOpenAddChannel: () => void;
}

const MODE_OPTIONS: Array<{ value: 'all' | 'panel-port' | 'four-wire' | 'partyline' | 'group' | 'ifb'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'panel-port', label: 'Panel Ports' },
  { value: 'four-wire', label: '4-Wire Ports' },
  { value: 'partyline', label: 'Partyline' },
  { value: 'group', label: 'Groups' },
  { value: 'ifb', label: 'IFBs' },
];

export function CrosspointMatrix({
  state,
  onSetCrosspoint,
  onClearCrosspoint,
  onSetTalk,
  onOpenAddChannel,
}: CrosspointMatrixProps) {
  const [filter, setFilter] = useState<'all' | 'panel-port' | 'four-wire' | 'partyline' | 'group' | 'ifb'>('all');
  const [levelMode, setLevelMode] = useState(false);
  const [selectedCell, setSelectedCell] = useState<{ sourceId: string; destId: string } | null>({
    sourceId: 'dir',
    destId: 'ifb-1',
  });

  const visibleChannels = useMemo(() => {
    if (filter === 'all') return state.channels;
    if (filter === 'panel-port') return state.channels.filter((c) => getPortClass(c) === 'panel-port');
    if (filter === 'four-wire') return state.channels.filter((c) => getPortClass(c) === 'four-wire');
    return state.channels.filter((c) => c.type === filter || c.type === 'program');
  }, [filter, state.channels]);

  const selectedXp: Crosspoint | null = selectedCell
    ? state.crosspoints[crosspointKey(selectedCell.sourceId, selectedCell.destId)] || null
    : null;
  const selectedSource: IntercomChannel | undefined = selectedCell
    ? state.channels.find((c) => c.id === selectedCell.sourceId)
    : undefined;
  const selectedDest: IntercomChannel | undefined = selectedCell
    ? state.channels.find((c) => c.id === selectedCell.destId)
    : undefined;

  const handleCellClick = (src: IntercomChannel, dst: IntercomChannel) => {
    if (src.id === dst.id) return;
    const key = crosspointKey(src.id, dst.id);
    const existing = state.crosspoints[key];
    setSelectedCell({ sourceId: src.id, destId: dst.id });

    if (levelMode) {
      if (!existing) {
        onSetCrosspoint({ sourceId: src.id, destId: dst.id, gainDb: 0, muted: false });
      }
      return;
    }

    if (!existing) {
      onSetCrosspoint({ sourceId: src.id, destId: dst.id, gainDb: 0, muted: false });
    } else {
      onSetCrosspoint({ sourceId: src.id, destId: dst.id, muted: !existing.muted });
    }
  };

  const handleCellWheel = (e: React.WheelEvent, src: IntercomChannel, dst: IntercomChannel) => {
    if (!levelMode || src.id === dst.id) return;
    e.preventDefault();
    const existing = state.crosspoints[crosspointKey(src.id, dst.id)];
    const current = existing ? existing.gainDb : 0;
    const delta = e.deltaY < 0 ? 1.5 : -1.5;
    const next = Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, current + delta));
    onSetCrosspoint({ sourceId: src.id, destId: dst.id, gainDb: next, muted: next <= MIN_GAIN_DB });
    audioEngine.playDetentClick(next);
  };

  const modeSummary = (xp: Crosspoint) => {
    if (xp.mode === 'ifb') return 'IFB INT';
    if (xp.mode === 'pgm') return xp.isDimmed ? 'PGM DIM' : 'PGM';
    if (xp.mode === 'partyline') return 'PL N-1';
    if (xp.mode === 'group') return 'GRP';
    return 'P2P';
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div className="flex items-center gap-1 p-1 bg-[#12161b] border border-[#232a33] rounded-md overflow-x-auto">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setFilter(opt.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === opt.value
                  ? 'bg-[#232a33] text-[#f3f6fa]'
                  : 'text-[#8e99a8] hover:text-[#e6ecf2]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => setLevelMode((v) => !v)}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              levelMode
                ? 'bg-[#eab308]/15 border-[#eab308] text-[#fde047]'
                : 'bg-[#12161b] border-[#2b333e] text-[#cbd5e1] hover:border-[#4b5563]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            {levelMode ? 'Level Mode Active' : 'Level Mode'}
          </button>

          <button
            onClick={onOpenAddChannel}
            className="px-3.5 py-2 text-xs font-semibold rounded-md bg-[#f59e0b] text-[#0b0e11] hover:bg-[#fbbf24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Add Channel
          </button>
        </div>
      </div>

      {/* Helpful inline instruction line (zero pills) */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#8e99a8]">
        <div className="flex flex-wrap items-center gap-2">
          <span>Rows: Sources (Talkers)</span>
          <span aria-hidden="true">·</span>
          <span>Columns: Destinations (Listeners / Buses)</span>
          <span aria-hidden="true">·</span>
          <span>{levelMode ? 'Scroll or drag slider to adjust dB gain' : 'Click any cell to route or mute'}</span>
        </div>
        <div className="flex items-center gap-4 font-mono tabular-nums text-[11px]">
          <span className="text-[#22c55e]">Routed</span>
          <span className="text-[#ef4444]">Talk Active</span>
          <span className="text-[#38bdf8]">IFB Dimmed</span>
          <span className="text-[#eab308]">Level Edit</span>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-5 items-start">
        {/* Main Matrix Grid */}
        <div className="overflow-auto bg-[#12161b] border border-[#232a33] rounded-lg max-h-[640px]">
          <table className="border-collapse w-max min-w-full">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-30 bg-[#0f1318] border-b border-r border-[#232a33] px-3 py-2.5 text-left text-[11px] font-medium text-[#8e99a8] min-w-[144px]">
                  SRC ↓ / DST →
                </th>
                {visibleChannels.map((dst) => (
                  <th
                    key={dst.id}
                    className="sticky top-0 z-20 bg-[#0f1318] border-b border-r border-[#232a33] px-2 py-2.5 text-center min-w-[82px]"
                  >
                    <div className="font-mono text-[11px] font-semibold text-[#e6ecf2] whitespace-nowrap">
                      {dst.label}
                    </div>
                    <div className="text-[10px] text-[#7a8696] font-normal whitespace-nowrap">
                      {getPortClass(dst) === 'panel-port'
                        ? 'Panel Port'
                        : getPortClass(dst) === 'four-wire'
                        ? '4-Wire'
                        : dst.type === 'partyline'
                        ? 'Partyline'
                        : 'Group'}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleChannels.map((src) => (
                <tr key={src.id} className="group">
                  <th className="sticky left-0 z-10 bg-[#0f1318] group-hover:bg-[#151a21] border-b border-r border-[#232a33] px-3 py-2 text-left">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[#f3f6fa] whitespace-nowrap">
                        {src.label}
                      </span>
                      <span className={`text-[10px] whitespace-nowrap ${
                        getPortClass(src) === 'panel-port' ? 'text-[#f59e0b]' : getPortClass(src) === 'four-wire' ? 'text-[#38bdf8]' : 'text-[#86efac]'
                      }`}>
                        {getPortClass(src) === 'panel-port' ? 'Panel' : getPortClass(src) === 'four-wire' ? '4-Wire' : 'Bus'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#8e99a8] font-normal truncate max-w-[130px]">
                      {src.name}
                    </div>
                  </th>

                  {visibleChannels.map((dst) => {
                    const isSelf = src.id === dst.id;
                    const key = crosspointKey(src.id, dst.id);
                    const xp = state.crosspoints[key];
                    const isSelected = selectedCell?.sourceId === src.id && selectedCell?.destId === dst.id;

                    if (isSelf) {
                      return (
                        <td
                          key={dst.id}
                          className="border-b border-r border-[#1c222a] bg-[#0b0e11] text-center text-[10px] font-mono text-[#414c59] select-none"
                          title="Self-route blocked (N-1 mix-minus prevents acoustic feedback)"
                        >
                          N-1
                        </td>
                      );
                    }

                    const bgClass = !xp
                      ? 'bg-[#12161b] hover:bg-[#1a2028]'
                      : xp.muted
                      ? 'bg-[#161a20] hover:bg-[#1f252d]'
                      : xp.isDimmed
                      ? 'bg-[#0c2d42] hover:bg-[#0f3954]'
                      : xp.active && xp.mode !== 'pgm'
                      ? 'bg-[#451515] hover:bg-[#591b1b]'
                      : levelMode
                      ? 'bg-[#362908] hover:bg-[#47360b]'
                      : xp.mode === 'ifb'
                      ? 'bg-[#2e1620] hover:bg-[#3d1d2b]'
                      : 'bg-[#10291b] hover:bg-[#153624]';

                    const levelPct = xp ? Math.max(0, Math.min(100, ((xp.gainDb - MIN_GAIN_DB) / (MAX_GAIN_DB - MIN_GAIN_DB)) * 100)) : 0;

                    return (
                      <td
                        key={dst.id}
                        onClick={() => handleCellClick(src, dst)}
                        onWheel={(e) => handleCellWheel(e, src, dst)}
                        className={`relative border-b border-r border-[#232a33] p-0 cursor-pointer transition-colors select-none ${bgClass} ${
                          isSelected ? 'ring-1 ring-inset ring-[#f59e0b]' : ''
                        }`}
                      >
                        <div className="h-[52px] px-1.5 py-1 flex flex-col items-center justify-center gap-0.5">
                          {xp ? (
                            <>
                              <span
                                className={`font-mono text-[11px] font-semibold tabular-nums leading-none ${
                                  xp.muted
                                    ? 'text-[#6c7787]'
                                    : xp.isDimmed
                                    ? 'text-[#7dd3fc]'
                                    : xp.active && xp.mode !== 'pgm'
                                    ? 'text-[#fca5a5]'
                                    : levelMode
                                    ? 'text-[#fde047]'
                                    : 'text-[#86efac]'
                                }`}
                              >
                                {formatGainDb(xp.gainDb, xp.muted)}
                              </span>
                              <span className="text-[9px] font-mono text-[#94a3b8] tracking-tight leading-none">
                                {xp.muted ? 'MUTE' : modeSummary(xp)}
                              </span>
                              {/* Subtle variable-level meter strip */}
                              <div className="w-full h-[3px] bg-[#0b0e11]/70 rounded-sm overflow-hidden mt-0.5">
                                <div
                                  className={`h-full ${
                                    xp.muted
                                      ? 'bg-[#475569]'
                                      : xp.isDimmed
                                      ? 'bg-[#38bdf8]'
                                      : xp.active && xp.mode !== 'pgm'
                                      ? 'bg-[#ef4444]'
                                      : levelMode
                                      ? 'bg-[#eab308]'
                                      : 'bg-[#22c55e]'
                                  }`}
                                  style={{ width: `${xp.muted ? 0 : levelPct}%` }}
                                />
                              </div>
                            </>
                          ) : (
                            <span className="text-[10px] text-[#353f4d] font-mono">—</span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Crosspoint Inspector Panel */}
        <aside className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-5">
          <div className="border-b border-[#232a33] pb-3">
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              Crosspoint Inspector
            </h3>
            {selectedSource && selectedDest ? (
              <p className="text-xs text-[#8e99a8] mt-1 font-mono">
                {selectedSource.label} → {selectedDest.label}
              </p>
            ) : (
              <p className="text-xs text-[#8e99a8] mt-1">Select any matrix intersection</p>
            )}
          </div>

          {selectedSource && selectedDest ? (
            <>
              <div className="text-xs text-[#94a3b8] leading-relaxed">
                <div className="text-[#e6ecf2] font-medium">{selectedSource.name}</div>
                <div>feeding {selectedDest.name}</div>
              </div>

              {selectedXp ? (
                <div className="flex flex-col gap-4">
                  {/* Variable Level Gain */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#94a3b8]">Crosspoint Level</span>
                      <span className="font-mono font-semibold tabular-nums text-[#fde047]">
                        {formatGainDb(selectedXp.gainDb, selectedXp.muted)} dB
                      </span>
                    </div>
                    <input
                      type="range"
                      min={MIN_GAIN_DB}
                      max={MAX_GAIN_DB}
                      step={0.5}
                      value={selectedXp.gainDb}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        onSetCrosspoint({
                          sourceId: selectedSource.id,
                          destId: selectedDest.id,
                          gainDb: v,
                          muted: v <= MIN_GAIN_DB,
                        });
                      }}
                      className="console-slider console-slider-amber w-full"
                    />
                    <div className="flex justify-between font-mono text-[10px] text-[#64748b] tabular-nums">
                      <span>-∞</span>
                      <span>-18</span>
                      <span>0 dB</span>
                      <span>+12</span>
                    </div>
                  </div>

                  {/* Routing Topology Mode */}
                  <div className="flex flex-col gap-2">
                    <label className="text-xs text-[#94a3b8]">Route Mode</label>
                    <select
                      value={selectedXp.mode}
                      onChange={(e) =>
                        onSetCrosspoint({
                          sourceId: selectedSource.id,
                          destId: selectedDest.id,
                          mode: e.target.value as CrosspointMode,
                        })
                      }
                      className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs text-[#e6ecf2] focus:outline-none focus:border-[#f59e0b]"
                    >
                      <option value="p2p">Point-to-Point (Direct)</option>
                      <option value="group">Point-to-Many (Group)</option>
                      <option value="partyline">Many-to-Many (Partyline N-1)</option>
                      <option value="ifb">IFB Interrupt (Ducks PGM)</option>
                      <option value="pgm">Program Feed (Duckable)</option>
                    </select>
                  </div>

                  {/* IFB Dim Depth */}
                  {(selectedXp.mode === 'ifb' || selectedXp.mode === 'pgm') && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#94a3b8]">IFB Ducking (Dim)</span>
                        <span className="font-mono tabular-nums text-[#38bdf8]">
                          {selectedXp.dimDb.toFixed(1)} dB
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-40}
                        max={-3}
                        step={1}
                        value={selectedXp.dimDb}
                        onChange={(e) =>
                          onSetCrosspoint({
                            sourceId: selectedSource.id,
                            destId: selectedDest.id,
                            dimDb: parseFloat(e.target.value),
                          })
                        }
                        className="console-slider console-slider-sky w-full"
                      />
                    </div>
                  )}

                  {/* Quick Actions */}
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <button
                      onClick={() =>
                        onSetCrosspoint({
                          sourceId: selectedSource.id,
                          destId: selectedDest.id,
                          muted: !selectedXp.muted,
                        })
                      }
                      className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                        selectedXp.muted
                          ? 'bg-[#22c55e]/15 border-[#22c55e] text-[#86efac]'
                          : 'bg-[#0b0e11] border-[#2b333e] text-[#cbd5e1] hover:border-[#4b5563]'
                      }`}
                    >
                      {selectedXp.muted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                      {selectedXp.muted ? 'Unmute' : 'Mute'}
                    </button>

                    <button
                      onMouseDown={() => onSetTalk(selectedSource.id, selectedDest.id, true)}
                      onMouseUp={() => onSetTalk(selectedSource.id, selectedDest.id, false)}
                      onMouseLeave={() => {
                        if (selectedXp.active && selectedXp.mode !== 'pgm') {
                          onSetTalk(selectedSource.id, selectedDest.id, false);
                        }
                      }}
                      className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                        selectedXp.active && selectedXp.mode !== 'pgm'
                          ? 'bg-[#ef4444] border-[#ef4444] text-white'
                          : 'bg-[#181d24] border-[#f59e0b]/60 text-[#fde68a] hover:bg-[#f59e0b]/15'
                      }`}
                    >
                      <Radio className="w-3.5 h-3.5" />
                      Hold Talk
                    </button>
                  </div>

                  <button
                    onClick={() => onClearCrosspoint(selectedSource.id, selectedDest.id)}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs text-[#94a3b8] hover:text-[#fca5a5] border border-[#232a33] hover:border-[#ef4444]/50 rounded-md transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove Route
                  </button>
                </div>
              ) : (
                <button
                  onClick={() =>
                    onSetCrosspoint({
                      sourceId: selectedSource.id,
                      destId: selectedDest.id,
                      gainDb: 0,
                      muted: false,
                    })
                  }
                  className="px-4 py-2.5 text-xs font-semibold rounded-md bg-[#22c55e] text-[#0b0e11] hover:bg-[#4ade80] transition-colors cursor-pointer"
                >
                  Create Crosspoint (0.0 dB)
                </button>
              )}
            </>
          ) : null}

          {/* Recent Zero-Dropout Atomic Swaps */}
          <div className="border-t border-[#232a33] pt-4">
            <div className="flex items-center justify-between text-[11px] text-[#8e99a8] mb-2">
              <span>Live Graph Updates</span>
              <span className="font-mono tabular-nums text-[#cbd5e1]">v{state.graphVersion}</span>
            </div>
            <div className="flex flex-col gap-2 max-h-[160px] overflow-y-auto">
              {state.swapLog.slice(0, 5).map((ev) => (
                <div key={`${ev.version}-${ev.timestamp}`} className="text-[11px] leading-snug text-[#94a3b8]">
                  <span className="font-mono text-[#22c55e] mr-1.5">v{ev.version}</span>
                  <span>{ev.summary}</span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
