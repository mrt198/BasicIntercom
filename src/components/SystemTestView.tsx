import { useState } from 'react';
import { Play, Download, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { BenchmarkResult } from '../types/intercom';

export function SystemTestView() {
  const [matrixSize, setMatrixSize] = useState(64);
  const [iterations, setIterations] = useState(600);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BenchmarkResult | null>(null);

  const runBenchmark = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matrixSize, iterations }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as BenchmarkResult;
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run benchmark');
    } finally {
      setRunning(false);
    }
  };

  // Build SVG polyline points for real measured block execution times
  const renderJitterChart = (data: BenchmarkResult) => {
    const vals = data.blockTimeHistoryUs;
    if (vals.length === 0) return null;
    const width = 760;
    const height = 180;
    const padX = 44;
    const padY = 18;
    const maxVal = Math.max(1100, ...vals) * 1.08;
    const xStep = (width - padX * 2) / Math.max(1, vals.length - 1);

    const points = vals
      .map((v, i) => {
        const x = padX + i * xStep;
        const y = height - padY - (v / maxVal) * (height - padY * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    const budgetY = height - padY - (1000 / maxVal) * (height - padY * 2);

    return (
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[180px] bg-[#0b0e11] border border-[#232a33] rounded-md">
        {/* Hard 1 ms AES67 deadline */}
        <line
          x1={padX}
          x2={width - padX}
          y1={budgetY}
          y2={budgetY}
          stroke="#ef4444"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <text x={padX + 4} y={Math.max(12, budgetY - 4)} fill="#fca5a5" fontSize="10" fontFamily="JetBrains Mono">
          1000 µs (1 ms AES67 RT Deadline)
        </text>

        {/* Zero baseline */}
        <line x1={padX} x2={width - padX} y1={height - padY} y2={height - padY} stroke="#232a33" strokeWidth="1" />
        <text x={8} y={height - padY + 3} fill="#64748b" fontSize="10" fontFamily="JetBrains Mono">
          0 µs
        </text>
        <text x={8} y={padY + 6} fill="#64748b" fontSize="10" fontFamily="JetBrains Mono">
          {Math.round(maxVal)}
        </text>

        <polyline fill="none" stroke="#38bdf8" strokeWidth="1.75" points={points} />
      </svg>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Linux System Capacity & Jitter Test
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Runs a real 48 kHz / 48-sample (1 ms) Float32 crosspoint DSP benchmark directly on this host machine to measure scheduling jitter and recommend maximum 4-Wire AES67 and Opus panel counts.
          </p>
        </div>

        <a
          href="/api/download/system-bench/korsak_bench.py"
          className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#12161b] border border-[#2b333e] text-[#cbd5e1] hover:border-[#f59e0b] rounded-md whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          Download Linux CLI Bench
        </a>
      </div>

      {/* Controls */}
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
            Test Matrix Size
            <select
              value={matrixSize}
              onChange={(e) => setMatrixSize(Number(e.target.value))}
              className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa]"
            >
              <option value={32}>32 × 32 (Small Studio)</option>
              <option value={64}>64 × 64 (Standard Gallery)</option>
              <option value={128}>128 × 128 (Large OB / Core)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
            DSP Blocks (1 ms each)
            <select
              value={iterations}
              onChange={(e) => setIterations(Number(e.target.value))}
              className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa]"
            >
              <option value={300}>300 blocks (Quick)</option>
              <option value={600}>600 blocks (Standard)</option>
              <option value={1500}>1500 blocks (Thorough)</option>
            </select>
          </label>
        </div>

        <button
          onClick={() => void runBenchmark()}
          disabled={running}
          className="flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {running ? 'Running Host Test…' : 'Run System Test'}
        </button>
      </div>

      {error && (
        <div className="p-4 bg-[#3b121c] border border-[#f43f5e]/60 rounded-lg text-xs text-[#fecdd3]">
          Benchmark error: {error}
        </div>
      )}

      {!result && !running && (
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-12 text-center flex flex-col items-center gap-3">
          <div className="font-display text-sm font-semibold text-[#e6ecf2]">
            No benchmark run yet
          </div>
          <p className="text-xs text-[#8e99a8] max-w-md leading-relaxed">
            Click <span className="text-[#f3f6fa] font-medium">Run System Test</span> to execute a real Float32 crosspoint benchmark on the server host, or download <span className="font-mono text-[#7dd3fc]">korsak_bench.py</span> / <span className="font-mono text-[#7dd3fc]">korsak_bench.cpp</span> to test a target rack PC or Raspberry Pi.
          </p>
        </div>
      )}

      {result && (
        <>
          {/* Recommended Capacity Headline Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-b border-[#232a33] pb-5">
            <div>
              <div className="text-[11px] text-[#8e99a8]">Max 4-Wire AES67 Ports</div>
              <div className="font-mono text-2xl font-semibold tabular-nums text-[#7dd3fc] mt-0.5">
                {result.recommendations.maxAes67FourWireChannels}
              </div>
              <div className="text-[11px] text-[#64748b] mt-0.5">{result.recommendations.tierLabel}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#8e99a8]">Max Opus Virtual Panels</div>
              <div className="font-mono text-2xl font-semibold tabular-nums text-[#fde047] mt-0.5">
                {result.recommendations.maxOpusVirtualPanels}
              </div>
              <div className="text-[11px] text-[#64748b] mt-0.5">Using {Math.max(1, result.host.cpuCores - 1)} worker cores</div>
            </div>
            <div>
              <div className="text-[11px] text-[#8e99a8]">Max Active Crosspoints</div>
              <div className="font-mono text-2xl font-semibold tabular-nums text-[#86efac] mt-0.5">
                {result.recommendations.maxActiveCrosspoints}
              </div>
              <div className="text-[11px] text-[#64748b] mt-0.5">{result.measurements.macOpsPerSecMillions} M MAC/s measured</div>
            </div>
            <div>
              <div className="text-[11px] text-[#8e99a8]">Recommended ptime</div>
              <div className="font-mono text-2xl font-semibold tabular-nums text-[#f8fafc] mt-0.5">
                {result.recommendations.recommendedPtimeMs} ms
              </div>
              <div className="text-[11px] text-[#64748b] mt-0.5">RT headroom {result.measurements.cpuHeadroomPct}%</div>
            </div>
          </div>

          <div className="text-xs text-[#cbd5e1] bg-[#12161b] border border-[#232a33] rounded-lg px-4 py-3 flex items-start gap-2.5">
            {result.recommendations.rtKernelSuggested ? (
              <AlertTriangle className="w-4 h-4 text-[#f59e0b] shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#22c55e] shrink-0 mt-0.5" />
            )}
            <div>
              <span className="font-medium text-[#f8fafc]">{result.recommendations.maxMixedChannelsNote}</span>{' '}
              <span className="text-[#94a3b8]">
                {result.recommendations.rtKernelSuggested
                  ? 'Standard non-RT kernel detected — for guaranteed sub-millisecond AES67 ptime under heavy load, install linux-image-rt-amd64 / PREEMPT_RT and pin the audio thread with chrt -f 90.'
                  : 'Real-time kernel headroom looks solid for sub-millisecond AES67 operation.'}
              </span>
            </div>
          </div>

          {/* Jitter Chart */}
          <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                Measured DSP Block Execution Time ({result.parameters.matrixSizeTested}×{result.parameters.matrixSizeTested}, {result.parameters.activeCrosspointsTested} active crosspoints)
              </h3>
              <div className="font-mono text-xs tabular-nums text-[#94a3b8] flex flex-wrap gap-4">
                <span>avg <strong className="text-[#e6ecf2]">{result.measurements.avgBlockUs} µs</strong></span>
                <span>p95 <strong className="text-[#e6ecf2]">{result.measurements.p95BlockUs} µs</strong></span>
                <span>p99 <strong className="text-[#fde047]">{result.measurements.p99BlockUs} µs</strong></span>
                <span>max <strong className="text-[#fca5a5]">{result.measurements.maxBlockUs} µs</strong></span>
                <span>jitter <strong className="text-[#7dd3fc]">{result.measurements.jitterUs} µs</strong></span>
              </div>
            </div>
            {renderJitterChart(result)}
          </div>

          {/* Host Machine Specs */}
          <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] text-[#8e99a8]">
                  <th className="py-2.5 px-4">Host Property</th>
                  <th className="py-2.5 px-4">Measured Value</th>
                  <th className="py-2.5 px-4">Engine Tuning Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1e252e]">
                <tr>
                  <td className="py-2.5 px-4 text-[#94a3b8]">CPU Model</td>
                  <td className="py-2.5 px-4 font-mono text-[#e6ecf2]">{result.host.cpuModel}</td>
                  <td className="py-2.5 px-4 text-[#8e99a8]">Dedicated core recommended for RT crosspoint loop</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-[#94a3b8]">Logical Cores</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#e6ecf2]">{result.host.cpuCores}</td>
                  <td className="py-2.5 px-4 text-[#8e99a8]">Isolate 1 core with isolcpus for audio thread</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-[#94a3b8]">Memory (Free / Total)</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#e6ecf2]">
                    {result.host.freeMemGb} GB / {result.host.totalMemGb} GB
                  </td>
                  <td className="py-2.5 px-4 text-[#8e99a8]">Use mlockall(MCL_CURRENT | MCL_FUTURE) in C++ engine</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 text-[#94a3b8]">OS / Kernel</td>
                  <td className="py-2.5 px-4 font-mono text-[#e6ecf2]">
                    {result.host.platform} {result.host.arch} · {result.host.release}
                  </td>
                  <td className="py-2.5 px-4 text-[#8e99a8]">Load avg (1m): {result.host.loadAvg1m}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Standalone Target Machine Commands */}
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
            Test a Dedicated Target Linux Server or Raspberry Pi
          </h3>
          <div className="flex items-center gap-3 text-xs">
            <a
              href="/api/download/system-bench/korsak_bench.py"
              className="text-[#7dd3fc] hover:underline font-mono"
            >
              korsak_bench.py
            </a>
            <a
              href="/api/download/system-bench/korsak_bench.cpp"
              className="text-[#fde047] hover:underline font-mono"
            >
              korsak_bench.cpp
            </a>
          </div>
        </div>
        <pre className="p-3 rounded bg-[#0b0e11] border border-[#232a33] text-[11px] font-mono text-[#cbd5e1] overflow-x-auto">
{`# Quick Python system test (zero dependencies):
python3 korsak_bench.py --channels 64 --blocks 2000

# Native C++20 PREEMPT_RT test (exact engine math):
g++ -O3 -std=c++20 -march=native korsak_bench.cpp -o korsak-bench -pthread
sudo chrt -f 90 ./korsak-bench --channels 128 --blocks 5000`}
        </pre>
      </div>
    </div>
  );
}
