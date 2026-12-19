import { Trash2, Plus, RotateCcw } from 'lucide-react';
import type { IntercomState } from '../types/intercom';

interface ChannelsViewProps {
  state: IntercomState;
  onDeleteChannel: (channelId: string) => void;
  onOpenAddChannel: () => void;
  onResetPreset: () => void;
}

export function ChannelsView({
  state,
  onDeleteChannel,
  onOpenAddChannel,
  onResetPreset,
}: ChannelsViewProps) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Dynamic Channels & Topology
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Add or remove point-to-point, group, partyline (N-1 mix-minus), and IFB buses live without interrupting active audio.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={onResetPreset}
            className="flex items-center gap-1.5 px-3 py-2 text-xs text-[#cbd5e1] bg-[#12161b] border border-[#2b333e] hover:border-[#4b5563] rounded-md cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default
          </button>
          <button
            onClick={onOpenAddChannel}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#f59e0b] text-[#0b0e11] hover:bg-[#fbbf24] rounded-md cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Channel
          </button>
        </div>
      </div>

      <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] font-medium text-[#8e99a8]">
              <th className="py-3 px-4">Label</th>
              <th className="py-3 px-4">Channel Name</th>
              <th className="py-3 px-4">Topology</th>
              <th className="py-3 px-4">Transport</th>
              <th className="py-3 px-4">Routing Detail</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1e252e] text-xs">
            {state.channels.map((ch) => (
              <tr key={ch.id} className="hover:bg-[#161c23] transition-colors">
                <td className="py-3 px-4 font-mono font-semibold text-[#f8fafc] whitespace-nowrap">
                  {ch.label}
                </td>
                <td className="py-3 px-4 text-[#e6ecf2]">
                  {ch.name}
                </td>
                <td className="py-3 px-4 text-[#94a3b8] capitalize whitespace-nowrap">
                  {ch.type === 'partyline'
                    ? 'Many-to-Many (Partyline)'
                    : ch.type === 'group'
                    ? 'Point-to-Many (Group)'
                    : ch.type === 'ifb'
                    ? 'IFB (Duckable)'
                    : ch.type === 'panel'
                    ? 'P2P Virtual Panel'
                    : ch.type === 'program'
                    ? 'Program Audio'
                    : 'AES67 Client'}
                </td>
                <td className="py-3 px-4 font-mono text-[11px] text-[#7dd3fc] whitespace-nowrap">
                  {ch.transport === 'aes67'
                    ? ch.aes67Multicast || '239.69.1.x'
                    : ch.transport === 'opus-webrtc'
                    ? `Opus ${ch.opusBitrateKbps || 32} kbps`
                    : ch.transport}
                </td>
                <td className="py-3 px-4 text-[#8e99a8] text-[11px]">
                  {ch.type === 'partyline' || ch.type === 'group'
                    ? `Members: ${(ch.memberIds || []).join(', ').toUpperCase() || 'None'}`
                    : ch.type === 'ifb'
                    ? `Feed: ${(ch.programSourceId || 'pgm-1').toUpperCase()} · Dim: ${ch.ifbDimDb ?? -18} dB`
                    : ch.description}
                </td>
                <td className="py-3 px-4 text-right">
                  <button
                    onClick={() => onDeleteChannel(ch.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] text-[#94a3b8] hover:text-[#fca5a5] border border-transparent hover:border-[#ef4444]/40 rounded cursor-pointer transition-colors"
                    title={`Remove ${ch.label}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Atomic RCU Swap History */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#e6ecf2]">
            Atomic Graph Swap Log
          </h3>
          <span className="font-mono text-xs text-[#8e99a8] tabular-nums">
            Graph Revision v{state.graphVersion} · 0 Audio Dropouts
          </span>
        </div>

        <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] text-[#8e99a8]">
                <th className="py-2.5 px-4">Rev</th>
                <th className="py-2.5 px-4">Time</th>
                <th className="py-2.5 px-4">Operation</th>
                <th className="py-2.5 px-4 text-right">Dropped Samples</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {state.swapLog.slice(0, 12).map((ev) => (
                <tr key={`${ev.version}-${ev.timestamp}`}>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#22c55e]">v{ev.version}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#8e99a8]">
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </td>
                  <td className="py-2.5 px-4 text-[#cbd5e1]">{ev.summary}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-[#86efac]">
                    {ev.audioDropoutSamples}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
