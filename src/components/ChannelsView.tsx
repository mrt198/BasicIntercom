import { useState } from 'react';
import { Trash2, Plus, RotateCcw } from 'lucide-react';
import {
  type IntercomChannel,
  type IntercomState,
  getPortClass,
} from '../types/intercom';

interface ChannelsViewProps {
  state: IntercomState;
  onCreateChannel: (channel: Omit<IntercomChannel, 'activeTalkerCount' | 'isTransmitting' | 'createdAt'>) => void;
  onDeleteChannel: (channelId: string) => void;
  onOpenAddChannel: () => void;
  onResetPreset: () => void;
}

export function ChannelsView({
  state,
  onCreateChannel,
  onDeleteChannel,
  onOpenAddChannel,
  onResetPreset,
}: ChannelsViewProps) {
  const [fwLabel, setFwLabel] = useState('');
  const [fwName, setFwName] = useState('');
  const [fwTransport, setFwTransport] = useState<'aes67' | 'local-io' | 'usb-headset'>('aes67');

  const panelPorts = state.channels.filter((c) => getPortClass(c) === 'panel-port');
  const fourWirePorts = state.channels.filter((c) => getPortClass(c) === 'four-wire');
  const buses = state.channels.filter((c) => getPortClass(c) === 'bus');

  const handleQuickAddFourWire = (e: React.FormEvent) => {
    e.preventDefault();
    const label = fwLabel.trim().toUpperCase();
    if (!label) return;
    const id = `4w-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.floor(Math.random() * 90 + 10)}`;
    const nextOctet = 30 + fourWirePorts.length;
    onCreateChannel({
      id,
      label: label.slice(0, 10),
      name: fwName.trim() || `${label} 4-Wire Audio Port`,
      type: 'aes67',
      portClass: 'four-wire',
      transport: fwTransport,
      description: '4-Wire audio-only port (no control panel). Added dynamically without interrupting audio.',
      aes67Multicast: fwTransport === 'aes67' ? `239.69.1.${nextOctet}` : undefined,
      aes67Port: fwTransport === 'aes67' ? 5004 : undefined,
      aes67PtimeMs: fwTransport === 'aes67' ? 1 : undefined,
      aes67Channels: 1,
      ptpDomain: 0,
      sapEnabled: fwTransport === 'aes67',
      sapIntervalSec: 30,
      ravennaEnabled: fwTransport === 'aes67',
      ravennaRtspPort: 8080,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      color: '#38bdf8',
    });
    setFwLabel('');
    setFwName('');
  };

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Panel Ports, 4-Wire Ports & Routing Buses
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Panel ports carry an interactive keypanel or hardware controller; 4-wire ports are pure bidirectional audio I/O (beltpacks, radio gateways, OB tie-lines, program feeds, IFBs) with no control panel.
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
            Add Any Channel
          </button>
        </div>
      </div>

      {/* Quick Add 4-Wire Port Bar */}
      <form
        onSubmit={handleQuickAddFourWire}
        className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-wrap items-end gap-3"
      >
        <div className="flex-1 min-w-[200px]">
          <div className="font-display text-xs font-semibold text-[#f3f6fa]">
            Quick Add 4-Wire Port (No Control Panel)
          </div>
          <div className="text-[11px] text-[#8e99a8] mt-0.5">
            Instantly provisions an audio-only port with AES67, SAP, and Ravenna announcements — zero audio dropout.
          </div>
        </div>

        <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
          Label
          <input
            type="text"
            maxLength={10}
            placeholder="RADIO-1"
            value={fwLabel}
            onChange={(e) => setFwLabel(e.target.value)}
            required
            className="w-[116px] bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-2 text-xs font-mono text-[#f3f6fa] uppercase focus:outline-none focus:border-[#38bdf8]"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
          Description
          <input
            type="text"
            placeholder="UHF Radio Gateway"
            value={fwName}
            onChange={(e) => setFwName(e.target.value)}
            className="w-[190px] bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-2 text-xs text-[#f3f6fa] focus:outline-none focus:border-[#38bdf8]"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
          Transport
          <select
            value={fwTransport}
            onChange={(e) => setFwTransport(e.target.value as 'aes67' | 'local-io' | 'usb-headset')}
            className="bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-2 text-xs text-[#e6ecf2]"
          >
            <option value="aes67">AES67 (SAP + Ravenna)</option>
            <option value="usb-headset">USB Audio Interface</option>
            <option value="local-io">Local Analog I/O</option>
          </select>
        </label>

        <button
          type="submit"
          className="px-4 py-2 text-xs font-semibold rounded-md bg-[#38bdf8] text-[#0b0e11] hover:bg-[#7dd3fc] transition-colors cursor-pointer whitespace-nowrap"
        >
          Add 4-Wire
        </button>
      </form>

      {/* Section 1: 4-Wire Ports */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#7dd3fc]">
            4-Wire Audio Ports (No Control Panel)
          </h3>
          <span className="font-mono text-xs tabular-nums text-[#8e99a8]">
            {fourWirePorts.length} ports
          </span>
        </div>
        <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] font-medium text-[#8e99a8]">
                <th className="py-2.5 px-4">Label</th>
                <th className="py-2.5 px-4">Name</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Multicast / I/O</th>
                <th className="py-2.5 px-4">Discovery</th>
                <th className="py-2.5 px-4 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {fourWirePorts.map((ch) => (
                <tr key={ch.id} className="hover:bg-[#161c23]">
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#f8fafc] whitespace-nowrap">{ch.label}</td>
                  <td className="py-2.5 px-4 text-[#e6ecf2]">{ch.name}</td>
                  <td className="py-2.5 px-4 text-[#94a3b8] capitalize whitespace-nowrap">
                    {ch.type === 'ifb' ? `IFB (${ch.ifbDimDb ?? -18} dB dim)` : ch.type === 'program' ? 'Program Input' : 'Bidirectional 4-Wire'}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#7dd3fc] whitespace-nowrap">
                    {ch.transport === 'aes67' ? `${ch.aes67Multicast}:${ch.aes67Port || 5004}` : ch.transport}
                  </td>
                  <td className="py-2.5 px-4 text-[11px] text-[#8e99a8] whitespace-nowrap">
                    {ch.transport === 'aes67'
                      ? `${ch.sapEnabled !== false ? 'SAP' : ''}${ch.sapEnabled !== false && ch.ravennaEnabled !== false ? ' · ' : ''}${ch.ravennaEnabled !== false ? 'Ravenna' : ''}`
                      : 'Direct host I/O'}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      onClick={() => onDeleteChannel(ch.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-[#94a3b8] hover:text-[#fca5a5] rounded cursor-pointer"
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
      </div>

      {/* Section 2: Panel Ports */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#f59e0b]">
            Panel Ports (With Control Surface)
          </h3>
          <span className="font-mono text-xs tabular-nums text-[#8e99a8]">
            {panelPorts.length} panels
          </span>
        </div>
        <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] font-medium text-[#8e99a8]">
                <th className="py-2.5 px-4">Label</th>
                <th className="py-2.5 px-4">Station Name</th>
                <th className="py-2.5 px-4">Transport</th>
                <th className="py-2.5 px-4">Configured Keys</th>
                <th className="py-2.5 px-4 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {panelPorts.map((ch) => (
                <tr key={ch.id} className="hover:bg-[#161c23]">
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#f8fafc] whitespace-nowrap">{ch.label}</td>
                  <td className="py-2.5 px-4 text-[#e6ecf2]">{ch.name}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#fde047] whitespace-nowrap">
                    {ch.hardwareAudio
                      ? `AES67 TX ${ch.hardwareAudio.aes67TxMulticast} / RX ${ch.hardwareAudio.aes67RxMulticast} (${ch.hardwareAudio.devicePreset})`
                      : ch.transport === 'opus-webrtc'
                      ? `Opus ${ch.opusBitrateKbps || 32} kbps`
                      : ch.transport}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#94a3b8] tabular-nums">
                    {(state.panelLayouts[ch.id] || []).length} assigned keys
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      onClick={() => onDeleteChannel(ch.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-[#94a3b8] hover:text-[#fca5a5] rounded cursor-pointer"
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
      </div>

      {/* Section 3: Internal Buses (Partyline & Group) */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-[#86efac]">
            Routing Buses (Partyline & Group)
          </h3>
          <span className="font-mono text-xs tabular-nums text-[#8e99a8]">
            {buses.length} buses
          </span>
        </div>
        <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] font-medium text-[#8e99a8]">
                <th className="py-2.5 px-4">Label</th>
                <th className="py-2.5 px-4">Name</th>
                <th className="py-2.5 px-4">Topology</th>
                <th className="py-2.5 px-4">Members</th>
                <th className="py-2.5 px-4 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {buses.map((ch) => (
                <tr key={ch.id} className="hover:bg-[#161c23]">
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#f8fafc] whitespace-nowrap">{ch.label}</td>
                  <td className="py-2.5 px-4 text-[#e6ecf2]">{ch.name}</td>
                  <td className="py-2.5 px-4 text-[#94a3b8] whitespace-nowrap">
                    {ch.type === 'partyline' ? 'Many-to-Many (N-1 Mix-Minus)' : 'Point-to-Many (Group Page)'}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-[#8e99a8]">
                    {(ch.memberIds || []).join(', ').toUpperCase() || 'None'}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      onClick={() => onDeleteChannel(ch.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] text-[#94a3b8] hover:text-[#fca5a5] rounded cursor-pointer"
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
      </div>

      {/* Atomic Swap Log */}
      <div className="flex flex-col gap-2.5">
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
              {state.swapLog.slice(0, 10).map((ev) => (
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
