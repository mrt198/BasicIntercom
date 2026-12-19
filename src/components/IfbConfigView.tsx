import { useMemo, useState } from 'react';
import { Volume2, Plus } from 'lucide-react';
import {
  type IfbPriority,
  type IntercomChannel,
  type IntercomState,
  crosspointKey,
  getPortClass,
} from '../types/intercom';

interface IfbConfigViewProps {
  state: IntercomState;
  onConfigureIfb: (params: {
    channelId: string;
    defaultSourceId?: string;
    dimDb?: number;
    sourcePriorities?: Record<string, IfbPriority>;
  }) => void;
  onSetTalk: (sourceId: string, destId: string, active: boolean) => void;
  onCreateChannel: (channel: Omit<IntercomChannel, 'activeTalkerCount' | 'isTransmitting' | 'createdAt'>) => void;
}

const PRIORITY_OPTIONS: Array<{ value: IfbPriority; label: string; rule: string }> = [
  { value: 0, label: 'No Duck', rule: 'Does not duck other audio' },
  { value: 1, label: 'P1', rule: 'Ducks P2–P4 & default audio' },
  { value: 2, label: 'P2', rule: 'Ducks P3–P4 & default audio' },
  { value: 3, label: 'P3', rule: 'Ducks P4 & default audio' },
  { value: 4, label: 'P4', rule: 'Ducks default audio only' },
];

export function IfbConfigView({
  state,
  onConfigureIfb,
  onSetTalk,
  onCreateChannel,
}: IfbConfigViewProps) {
  const ifbChannels = useMemo(
    () => state.channels.filter((c) => c.type === 'ifb'),
    [state.channels]
  );

  // Allow choosing any output channel (IFB or 4-wire/panel port) to host an IFB
  const assignableHostChannels = useMemo(
    () => state.channels.filter((c) => c.type === 'ifb' || c.type === 'aes67' || c.type === 'panel'),
    [state.channels]
  );

  const [selectedIfbId, setSelectedIfbId] = useState<string>(
    ifbChannels[0]?.id || assignableHostChannels[0]?.id || ''
  );

  const selectedIfb =
    state.channels.find((c) => c.id === selectedIfbId) || ifbChannels[0] || assignableHostChannels[0];

  const [newIfbLabel, setNewIfbLabel] = useState('');

  if (!selectedIfb) {
    return (
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-8 text-center text-xs text-[#8e99a8]">
        No channels available. Add a 4-Wire or IFB channel first.
      </div>
    );
  }

  const defaultFeedId = selectedIfb.programSourceId || '';
  const dimDb = selectedIfb.ifbDimDb ?? -18;
  const defaultFeedXp = defaultFeedId
    ? state.crosspoints[crosspointKey(defaultFeedId, selectedIfb.id)]
    : undefined;
  const defaultFeedChannel = state.channels.find((c) => c.id === defaultFeedId);
  const defaultDimmedBy = defaultFeedXp?.dimmedBySourceId
    ? state.channels.find((c) => c.id === defaultFeedXp.dimmedBySourceId)
    : undefined;

  // Group selectable default audio sources: Ports, Group Buses, Partyline Buses
  const portSources = state.channels.filter(
    (c) => c.id !== selectedIfb.id && getPortClass(c) !== 'bus'
  );
  const groupSources = state.channels.filter(
    (c) => c.id !== selectedIfb.id && c.type === 'group'
  );
  const partylineSources = state.channels.filter(
    (c) => c.id !== selectedIfb.id && c.type === 'partyline'
  );

  // All other sources that can talk to this IFB channel
  const talkSources = state.channels.filter(
    (c) => c.id !== selectedIfb.id && c.id !== defaultFeedId
  );

  const handleSetPriority = (sourceId: string, priority: IfbPriority) => {
    onConfigureIfb({
      channelId: selectedIfb.id,
      sourcePriorities: { [sourceId]: priority },
    });
  };

  const handleCreateQuickIfb = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newIfbLabel.trim().toUpperCase();
    if (!clean) return;
    const id = `ifb-${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.floor(Math.random() * 90 + 10)}`;
    const defaultPgm = state.channels.find((c) => c.type === 'program')?.id || 'pgm-1';
    onCreateChannel({
      id,
      label: clean.slice(0, 10),
      name: `${clean} IFB Output`,
      type: 'ifb',
      portClass: 'four-wire',
      transport: 'aes67',
      description: '4-Wire IFB output with 4-level priority ducking.',
      programSourceId: defaultPgm,
      ifbDimDb: -18,
      ifbSourcePriorities: {},
      aes67Multicast: `239.69.2.${Math.min(250, 2 + ifbChannels.length)}`,
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 1,
      ptpDomain: 0,
      sapEnabled: true,
      sapIntervalSec: 30,
      ravennaEnabled: true,
      ravennaRtspPort: 8080,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      color: '#f43f5e',
    });
    setSelectedIfbId(id);
    setNewIfbLabel('');
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            IFB Configuration
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Assign an IFB channel, choose its default audio feed (port, group bus, or partyline bus), and set ducking priority levels 1–4 for each talking source.
          </p>
        </div>

        <form onSubmit={handleCreateQuickIfb} className="flex items-center gap-2 shrink-0">
          <input
            type="text"
            maxLength={10}
            placeholder="IFB-2"
            value={newIfbLabel}
            onChange={(e) => setNewIfbLabel(e.target.value)}
            className="w-[100px] bg-[#12161b] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa] uppercase focus:outline-none focus:border-[#f59e0b]"
          />
          <button
            type="submit"
            disabled={!newIfbLabel.trim()}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[#f59e0b] text-[#0b0e11] hover:bg-[#fbbf24] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New IFB
          </button>
        </form>
      </div>

      {/* Step 1: Channel, Default Audio Feed, and Ducking Depth */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 bg-[#12161b] border border-[#232a33] rounded-lg p-5">
        <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
          IFB Channel (Destination Output)
          <select
            value={selectedIfb.id}
            onChange={(e) => setSelectedIfbId(e.target.value)}
            className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2.5 text-xs font-mono text-[#f8fafc] focus:outline-none focus:border-[#f59e0b]"
          >
            <optgroup label="Active IFB Channels">
              {ifbChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} — {c.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Convert Other Port to IFB">
              {assignableHostChannels
                .filter((c) => c.type !== 'ifb')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} — {c.name} ({getPortClass(c) === 'panel-port' ? 'Panel' : '4-Wire'})
                  </option>
                ))}
            </optgroup>
          </select>
        </label>

        <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
          Default Audio Feed (When Nobody Ducks)
          <select
            value={defaultFeedId}
            onChange={(e) =>
              onConfigureIfb({
                channelId: selectedIfb.id,
                defaultSourceId: e.target.value,
              })
            }
            className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2.5 text-xs font-mono text-[#7dd3fc] focus:outline-none focus:border-[#38bdf8]"
          >
            <option value="">None (Silent when idle)</option>
            <optgroup label="Ports (4-Wire / Panel / Program)">
              {portSources.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} — {c.name}
                </option>
              ))}
            </optgroup>
            {groupSources.length > 0 && (
              <optgroup label="Group Buses (Point-to-Many)">
                {groupSources.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} — {c.name}
                  </option>
                ))}
              </optgroup>
            )}
            {partylineSources.length > 0 && (
              <optgroup label="Partyline Buses (Many-to-Many)">
                {partylineSources.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} — {c.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>

        <div className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
          <div className="flex items-center justify-between">
            <span>Ducking Level (Dim Depth)</span>
            <span className="font-mono font-semibold tabular-nums text-[#38bdf8]">
              {dimDb} dB
            </span>
          </div>
          <input
            type="range"
            min={-40}
            max={-3}
            step={1}
            value={dimDb}
            onChange={(e) =>
              onConfigureIfb({
                channelId: selectedIfb.id,
                dimDb: Number(e.target.value),
              })
            }
            className="console-slider console-slider-sky mt-2"
          />
          <div className="flex items-center justify-between text-[11px] mt-1">
            <span className="text-[#8e99a8]">
              Default: <span className="font-mono text-[#e6ecf2]">{defaultFeedChannel ? defaultFeedChannel.label : 'None'}</span>
            </span>
            <span className={`font-mono ${defaultFeedXp?.isDimmed ? 'text-[#38bdf8]' : 'text-[#86efac]'}`}>
              {defaultFeedChannel
                ? defaultFeedXp?.isDimmed
                  ? `Dimmed by ${defaultDimmedBy?.label || 'talker'} (${dimDb} dB)`
                  : 'Nominal (0 dB)'
                : 'Off'}
            </span>
          </div>
        </div>
      </div>

      {/* Step 2: Source Priority Table (0 = No Duck default, 1 = Highest .. 4 = Lowest) */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
            Source Ducking Priorities for {selectedIfb.label}
          </h3>
          <span className="text-xs text-[#8e99a8]">
            Default is No Duck. Priority 1 ducks levels 2–4 and the default audio feed.
          </span>
        </div>

        <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] font-medium text-[#8e99a8]">
                <th className="py-3 px-4">Source</th>
                <th className="py-3 px-4">Ducking Priority</th>
                <th className="py-3 px-4">Behavior</th>
                <th className="py-3 px-4">Live Status</th>
                <th className="py-3 px-4 text-right">Test Talk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {talkSources.map((src) => {
                const xp = state.crosspoints[crosspointKey(src.id, selectedIfb.id)];
                const priority: IfbPriority =
                  xp?.ifbPriority ?? selectedIfb.ifbSourcePriorities?.[src.id] ?? 0;
                const opt = PRIORITY_OPTIONS.find((o) => o.value === priority) || PRIORITY_OPTIONS[0];
                const isTalking = Boolean(xp?.active && !xp?.muted);
                const isDimmed = Boolean(xp?.isDimmed);
                const dimmedBy = xp?.dimmedBySourceId
                  ? state.channels.find((c) => c.id === xp.dimmedBySourceId)?.label
                  : undefined;

                return (
                  <tr
                    key={src.id}
                    className={
                      isTalking && !isDimmed
                        ? 'bg-[#2a1214]'
                        : isTalking && isDimmed
                        ? 'bg-[#0e2230]'
                        : 'hover:bg-[#161c23]'
                    }
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-semibold text-[#f8fafc]">{src.label}</div>
                      <div className="text-[11px] text-[#8e99a8]">{src.name}</div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="inline-flex items-center gap-1 p-1 bg-[#0b0e11] border border-[#232a33] rounded-md">
                        {PRIORITY_OPTIONS.map((p) => {
                          const active = priority === p.value;
                          return (
                            <button
                              key={p.value}
                              onClick={() => handleSetPriority(src.id, p.value)}
                              className={`px-2.5 py-1 rounded text-[11px] font-mono font-medium transition-colors whitespace-nowrap cursor-pointer ${
                                active
                                  ? p.value === 0
                                    ? 'bg-[#232a33] text-[#f8fafc]'
                                    : p.value === 1
                                    ? 'bg-[#f43f5e] text-white'
                                    : p.value === 2
                                    ? 'bg-[#f59e0b] text-[#0b0e11]'
                                    : p.value === 3
                                    ? 'bg-[#eab308] text-[#0b0e11]'
                                    : 'bg-[#38bdf8] text-[#0b0e11]'
                                  : 'text-[#8e99a8] hover:text-[#e6ecf2]'
                              }`}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </td>

                    <td className="py-3 px-4 text-[#94a3b8] whitespace-nowrap">
                      {opt.rule}
                    </td>

                    <td className="py-3 px-4 font-mono text-[11px] whitespace-nowrap">
                      {isTalking ? (
                        isDimmed ? (
                          <span className="text-[#7dd3fc]">
                            Dimmed by {dimmedBy} ({dimDb} dB)
                          </span>
                        ) : (
                          <span className="text-[#fca5a5]">Speaking (Full)</span>
                        )
                      ) : (
                        <span className="text-[#64748b]">Idle</span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => onSetTalk(src.id, selectedIfb.id, !isTalking)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded border text-[11px] font-semibold cursor-pointer transition-colors ${
                          isTalking
                            ? 'bg-[#ef4444] border-[#ef4444] text-white'
                            : 'bg-[#181d24] border-[#2b333e] text-[#cbd5e1] hover:border-[#f59e0b]'
                        }`}
                      >
                        <Volume2 className="w-3 h-3" />
                        {isTalking ? 'Stop' : 'Test Talk'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
