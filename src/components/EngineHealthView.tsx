import { useMemo, useState } from 'react';
import { Trash2, Download, Zap, Bug } from 'lucide-react';
import type { EngineHealthSnapshot, EngineLogEntry } from '../types/intercom';

interface EngineHealthViewProps {
  engineHealth: EngineHealthSnapshot | null;
  overloadLog: EngineLogEntry[];
  debugLog: EngineLogEntry[];
  debugLoggingEnabled: boolean;
  onSetDebugLogging: (enabled: boolean) => void;
  onClearLogs: (kind: 'overload' | 'debug' | 'all') => void;
}

function formatTs(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function EngineHealthView({
  engineHealth,
  overloadLog,
  debugLog,
  debugLoggingEnabled,
  onSetDebugLogging,
  onClearLogs,
}: EngineHealthViewProps) {
  const [stressRunning, setStressRunning] = useState(false);
  const [stressError, setStressError] = useState<string | null>(null);
  const [debugFilter, setDebugFilter] = useState<'all' | 'overload' | 'warning' | 'debug' | 'info'>('all');

  const handleRunStressTest = async () => {
    setStressRunning(true);
    setStressError(null);
    try {
      const res = await fetch('/api/engine/stress', { method: 'POST' });
      if (!res.ok) setStressError('Could not run overload verification burst.');
    } catch {
      setStressError('Network error while triggering stress test.');
    } finally {
      setStressRunning(false);
    }
  };

  const handleDownloadLog = (entries: EngineLogEntry[], filename: string) => {
    const text = entries
      .map(
        (e) =>
          `${new Date(e.timestamp).toISOString()} [${e.level.toUpperCase()}] (${e.source}) ${e.message}`
      )
      .join('\n');
    const blob = new Blob([text || 'No log entries recorded.\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredDebug = useMemo(() => {
    if (debugFilter === 'all') return debugLog;
    return debugLog.filter((l) => l.level === debugFilter);
  }, [debugFilter, debugLog]);

  const history = engineHealth?.history || [];
  const deadlineMaxUs = useMemo(() => {
    const peak = Math.max(1200, ...history.map((h) => h.peakUs));
    return Math.ceil(peak / 250) * 250;
  }, [history]);

  const chartSvg = useMemo(() => {
    const W = 720;
    const H = 180;
    const padL = 44;
    const padR = 12;
    const padT = 14;
    const padB = 22;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const usToY = (us: number) => padT + innerH - (Math.min(deadlineMaxUs, Math.max(0, us)) / deadlineMaxUs) * innerH;
    const deadlineY = usToY(1000);
    const warnY = usToY(750);

    const avgPts = history
      .map((pt, i) => {
        const x = padL + (history.length <= 1 ? innerW : (i / (history.length - 1)) * innerW);
        return `${x.toFixed(1)},${usToY(pt.blockUs).toFixed(1)}`;
      })
      .join(' ');

    const peakPts = history
      .map((pt, i) => {
        const x = padL + (history.length <= 1 ? innerW : (i / (history.length - 1)) * innerW);
        return `${x.toFixed(1)},${usToY(pt.peakUs).toFixed(1)}`;
      })
      .join(' ');

    return { W, H, padL, padR, padT, innerW, innerH, usToY, deadlineY, warnY, avgPts, peakPts };
  }, [deadlineMaxUs, history]);

  const cpuPct = engineHealth?.cpuUsagePct ?? 0;
  const peakUs = engineHealth?.blockTimePeakUs ?? 0;
  const avgUs = engineHealth?.blockTimeAvgUs ?? 0;
  const deadlinePct = Math.min(100, (peakUs / 1000) * 100);
  const status = engineHealth?.deadlineStatus ?? 'on-time';

  const statusColor =
    status === 'overload' ? 'text-[#ef4444]' : status === 'warning' ? 'text-[#eab308]' : 'text-[#22c55e]';
  const statusBarColor =
    status === 'overload' ? 'bg-[#ef4444]' : status === 'warning' ? 'bg-[#eab308]' : 'bg-[#22c55e]';
  const statusLabel =
    status === 'overload' ? 'Deadline Exceeded' : status === 'warning' ? 'Approaching Ceiling' : 'Processing On Time';

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Engine Health, CPU & Deadline Monitoring
          </h2>
          <p className="text-xs text-[#8e99a8] mt-0.5">
            Live host CPU load and 1 ms (1000 µs @ 48 kHz) audio block timing to verify processing finishes on time without spikes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={stressRunning}
            onClick={() => void handleRunStressTest()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#12161b] border border-[#2b333e] text-xs font-medium text-[#f3f6fa] hover:border-[#f59e0b] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Zap className="w-3.5 h-3.5 text-[#f59e0b]" />
            {stressRunning ? 'Running Burst…' : 'Test Overload Burst'}
          </button>

          <button
            type="button"
            onClick={() => onSetDebugLogging(!debugLoggingEnabled)}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-md border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              debugLoggingEnabled
                ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#7dd3fc]'
                : 'bg-[#12161b] border-[#2b333e] text-[#cbd5e1] hover:border-[#4b5563]'
            }`}
          >
            <Bug className="w-3.5 h-3.5" />
            {debugLoggingEnabled ? 'Debug Logging On' : 'Enable Debug Logging'}
          </button>
        </div>
      </div>

      {stressError && (
        <div className="text-xs text-[#fca5a5] bg-[#361113] border border-[#ef4444]/60 rounded-md px-4 py-2.5">
          {stressError}
        </div>
      )}

      {/* Primary Meters: Host CPU + Real-Time Audio Deadline Meter */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* CPU Meter */}
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs text-[#8e99a8]">Host CPU Utilization</div>
              <div className="font-mono text-3xl font-semibold tabular-nums text-[#f8fafc] mt-0.5">
                {cpuPct.toFixed(1)}%
              </div>
            </div>
            <div className="text-right text-[11px] font-mono text-[#94a3b8]">
              <div>Mem {engineHealth?.memUsedPct.toFixed(1) ?? '—'}%</div>
              <div>{engineHealth?.activeDspChannels ?? 0} DSP · {engineHealth?.activeAecChannels ?? 0} AEC</div>
            </div>
          </div>

          <div className="w-full h-3.5 bg-[#0b0e11] border border-[#232a33] rounded-sm overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                cpuPct > 85 ? 'bg-[#ef4444]' : cpuPct > 65 ? 'bg-[#eab308]' : 'bg-[#22c55e]'
              }`}
              style={{ width: `${Math.min(100, cpuPct)}%` }}
            />
          </div>

          <div className="flex justify-between text-[10px] font-mono text-[#64748b] tabular-nums">
            <span>0%</span>
            <span>50%</span>
            <span>75% warn</span>
            <span>100%</span>
          </div>
        </div>

        {/* Audio Block Deadline & Spike Meter */}
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs text-[#8e99a8]">Audio Block Deadline (1 ms @ 48 kHz)</div>
              <div className={`font-mono text-3xl font-semibold tabular-nums mt-0.5 ${statusColor}`}>
                {peakUs.toFixed(0)} <span className="text-base text-[#8e99a8] font-normal">/ 1000 µs</span>
              </div>
            </div>
            <div className="text-right">
              <div className={`text-xs font-semibold ${statusColor}`}>{statusLabel}</div>
              <div className="text-[11px] font-mono text-[#94a3b8] tabular-nums mt-0.5">
                Avg {avgUs.toFixed(1)} µs · Jitter {engineHealth?.schedulingJitterUs ?? 0} µs
              </div>
            </div>
          </div>

          {/* Segmented deadline meter with 750 µs marker */}
          <div className="relative w-full h-3.5 bg-[#0b0e11] border border-[#232a33] rounded-sm overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${statusBarColor}`}
              style={{ width: `${deadlinePct}%` }}
            />
            <div
              className="absolute top-0 bottom-0 w-px bg-[#eab308]/80"
              style={{ left: '75%' }}
              title="750 µs warning threshold"
            />
          </div>

          <div className="flex justify-between text-[10px] font-mono text-[#64748b] tabular-nums">
            <span>0 µs</span>
            <span>500 µs</span>
            <span>750 µs warn</span>
            <span>1000 µs deadline</span>
          </div>
        </div>
      </div>

      {/* Live Processing Time & Spike History Chart */}
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              Real-Time Processing History & Spike Monitor
            </h3>
            <p className="text-[11px] text-[#8e99a8]">
              Last 40 seconds · Peak block time (amber) and average (sky) against the 1000 µs real-time audio deadline.
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] font-mono text-[#94a3b8]">
            <span>Peak <strong className="text-[#f59e0b]">—</strong></span>
            <span>Avg <strong className="text-[#38bdf8]">—</strong></span>
            <span>Deadline <strong className="text-[#ef4444]">- -</strong></span>
          </div>
        </div>

        <svg viewBox={`0 0 ${chartSvg.W} ${chartSvg.H}`} className="w-full h-[180px] block bg-[#0b0e11] rounded border border-[#1d232b]">
          {[0, 500, 1000].map((v) => {
            const y = chartSvg.usToY(v);
            return (
              <g key={v}>
                <line
                  x1={chartSvg.padL}
                  y1={y}
                  x2={chartSvg.W - chartSvg.padR}
                  y2={y}
                  stroke={v === 1000 ? '#ef4444' : '#1b222c'}
                  strokeWidth={v === 1000 ? 1.2 : 1}
                  strokeDasharray={v === 1000 ? '5 4' : undefined}
                />
                <text x={chartSvg.padL - 6} y={y + 3} textAnchor="end" fill={v === 1000 ? '#fca5a5' : '#64748b'} fontSize="9" fontFamily="JetBrains Mono, monospace">
                  {v}
                </text>
              </g>
            );
          })}

          {history.length > 1 && (
            <>
              <polyline fill="none" stroke="#38bdf8" strokeWidth="1.5" points={chartSvg.avgPts} />
              <polyline fill="none" stroke="#f59e0b" strokeWidth="2" points={chartSvg.peakPts} />
            </>
          )}

          {history.map((pt, i) => {
            if (!pt.overload) return null;
            const x = chartSvg.padL + (history.length <= 1 ? chartSvg.innerW : (i / (history.length - 1)) * chartSvg.innerW);
            const y = chartSvg.usToY(pt.peakUs);
            return <circle key={pt.t} cx={x} cy={y} r="3.5" fill="#ef4444" stroke="#0b0e11" strokeWidth="1" />;
          })}
        </svg>
      </div>

      {/* Processing Overload Log & Optional Debug Log */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        {/* Overload Log */}
        <section className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden flex flex-col">
          <div className="p-4 border-b border-[#232a33] flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                Processing Overload Log
              </h3>
              <p className="text-[11px] text-[#8e99a8] mt-0.5">
                {overloadLog.length === 0
                  ? 'No deadline misses or warnings recorded.'
                  : `${overloadLog.length} recorded warning / overload ${overloadLog.length === 1 ? 'event' : 'events'}.`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadLog(overloadLog, 'korsak-overload.log')}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Save
              </button>
              <button
                type="button"
                onClick={() => onClearLogs('overload')}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#cbd5e1] hover:border-[#ef4444]/60 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-[300px] overflow-y-auto divide-y divide-[#1d242d]">
            {overloadLog.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748b]">
                Audio processing is staying comfortably within the 1000 µs block budget. Use “Test Overload Burst” above to verify spike capture.
              </div>
            ) : (
              overloadLog.map((e) => (
                <div key={e.id} className="px-4 py-2.5 text-xs flex items-start justify-between gap-3 hover:bg-[#161c23]">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`font-mono text-[10px] font-semibold ${e.level === 'overload' ? 'text-[#ef4444]' : 'text-[#eab308]'}`}>
                        {e.level.toUpperCase()}
                      </span>
                      <span className="font-mono text-[10px] text-[#64748b]">{formatTs(e.timestamp)}</span>
                      <span className="font-mono text-[10px] text-[#94a3b8]">{e.source}</span>
                    </div>
                    <div className="text-[#e6ecf2] mt-0.5">{e.message}</div>
                  </div>
                  {e.blockTimeUs !== undefined && (
                    <span className="font-mono text-[11px] tabular-nums text-[#fca5a5] shrink-0">
                      {e.blockTimeUs} µs
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        {/* Optional Debug Log */}
        <section className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden flex flex-col">
          <div className="p-4 border-b border-[#232a33] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                Debug Log Stream
              </h3>
              <p className="text-[11px] text-[#8e99a8] mt-0.5">
                {debugLoggingEnabled
                  ? 'Capturing DSP edits, crosspoint swaps, and 1 Hz timing ticks.'
                  : 'Paused — toggle Debug Logging On to record verbose engine diagnostics.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={debugFilter}
                onChange={(e) => setDebugFilter(e.target.value as typeof debugFilter)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-2 py-1 text-[11px] text-[#cbd5e1]"
              >
                <option value="all">All Levels</option>
                <option value="overload">Overload</option>
                <option value="warning">Warning</option>
                <option value="debug">Debug</option>
                <option value="info">Info</option>
              </select>
              <button
                type="button"
                onClick={() => handleDownloadLog(debugLog, 'korsak-debug.log')}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Save
              </button>
              <button
                type="button"
                onClick={() => onClearLogs('debug')}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#cbd5e1] hover:border-[#ef4444]/60 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-[300px] overflow-y-auto bg-[#0b0e11] divide-y divide-[#171d25] font-mono text-[11px]">
            {filteredDebug.length === 0 ? (
              <div className="p-6 text-center text-[#64748b] font-sans text-xs">
                No matching log entries yet.
              </div>
            ) : (
              filteredDebug.map((e) => (
                <div key={e.id} className="px-3.5 py-2 flex items-start gap-2.5">
                  <span className="text-[#64748b] shrink-0 tabular-nums">{formatTs(e.timestamp)}</span>
                  <span
                    className={`shrink-0 w-[62px] font-semibold ${
                      e.level === 'overload'
                        ? 'text-[#ef4444]'
                        : e.level === 'warning'
                        ? 'text-[#eab308]'
                        : e.level === 'info'
                        ? 'text-[#7dd3fc]'
                        : 'text-[#86efac]'
                    }`}
                  >
                    {e.level.toUpperCase()}
                  </span>
                  <span className="text-[#94a3b8] shrink-0">[{e.source}]</span>
                  <span className="text-[#dbe4ee] break-words min-w-0">{e.message}</span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
