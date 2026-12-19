import { useState } from 'react';
import { X } from 'lucide-react';
import type { ChannelType, IntercomChannel, TransportType } from '../types/intercom';

interface AddChannelModalProps {
  open: boolean;
  onClose: () => void;
  existingChannels: IntercomChannel[];
  onCreate: (channel: Omit<IntercomChannel, 'activeTalkerCount' | 'isTransmitting' | 'createdAt'>) => void;
}

const COLOR_MAP: Record<ChannelType, string> = {
  panel: '#f59e0b',
  aes67: '#38bdf8',
  partyline: '#22c55e',
  group: '#eab308',
  ifb: '#f43f5e',
  program: '#a78bfa',
};

export function AddChannelModal({ open, onClose, existingChannels, onCreate }: AddChannelModalProps) {
  const [type, setType] = useState<ChannelType>('aes67');
  const [label, setLabel] = useState('');
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<TransportType>('aes67');
  const [multicast, setMulticast] = useState(`239.69.1.${20 + existingChannels.length}`);
  const [ifbDimDb, setIfbDimDb] = useState(-18);
  const [sapEnabled, setSapEnabled] = useState(true);
  const [ravennaEnabled, setRavennaEnabled] = useState(true);
  const [programSourceId, setProgramSourceId] = useState(
    existingChannels.find((c) => c.type === 'program')?.id || 'pgm-1'
  );
  const [selectedMembers, setSelectedMembers] = useState<string[]>(['dir', 'prod']);

  if (!open) return null;

  const handleTypeChange = (next: ChannelType) => {
    setType(next);
    if (next === 'panel') setTransport('opus-webrtc');
    else if (next === 'aes67' || next === 'ifb' || next === 'program') setTransport('aes67');
    else setTransport('internal');
  };

  const toggleMember = (id: string) => {
    setSelectedMembers((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim().toUpperCase();
    const cleanName = name.trim();
    if (!cleanLabel || !cleanName) return;
    const id = `${cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.floor(Math.random() * 90 + 10)}`;

    onCreate({
      id,
      label: cleanLabel.slice(0, 10),
      name: cleanName,
      type,
      portClass: type === 'panel' ? 'panel-port' : type === 'partyline' || type === 'group' ? 'bus' : 'four-wire',
      transport,
      description:
        type === 'panel'
          ? 'Panel port (with control surface) added live via atomic graph swap.'
          : '4-Wire audio port (no control panel) added live via atomic graph swap.',
      memberIds: type === 'partyline' || type === 'group' ? selectedMembers : undefined,
      programSourceId: type === 'ifb' ? programSourceId : undefined,
      ifbDimDb: type === 'ifb' ? ifbDimDb : undefined,
      aes67Multicast: transport === 'aes67' ? multicast : undefined,
      aes67Port: transport === 'aes67' ? 5004 : undefined,
      aes67PtimeMs: transport === 'aes67' ? 1 : undefined,
      aes67Channels: type === 'program' ? 2 : 1,
      ptpDomain: 0,
      sapEnabled: transport === 'aes67' ? sapEnabled : false,
      sapIntervalSec: transport === 'aes67' ? 30 : undefined,
      ravennaEnabled: transport === 'aes67' ? ravennaEnabled : false,
      ravennaRtspPort: transport === 'aes67' ? 8080 : undefined,
      opusBitrateKbps: transport === 'opus-webrtc' ? 32 : undefined,
      opusFrameMs: transport === 'opus-webrtc' ? 20 : undefined,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      color: COLOR_MAP[type],
    });
    setLabel('');
    setName('');
    onClose();
  };

  const endpointOptions = existingChannels.filter((c) => c.type === 'panel' || c.type === 'aes67');
  const programOptions = existingChannels.filter((c) => c.type === 'program');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg bg-[#12161b] border border-[#2b333e] rounded-lg p-6">
        <div className="flex items-center justify-between border-b border-[#232a33] pb-4 mb-5">
          <div>
            <h2 className="font-display text-base font-semibold text-[#f3f6fa]">
              Add Channel Live
            </h2>
            <p className="text-xs text-[#8e99a8] mt-0.5">
              Commits atomically without interrupting active audio streams.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-[#8e99a8] hover:text-[#f3f6fa] rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
              Channel Topology
              <select
                value={type}
                onChange={(e) => handleTypeChange(e.target.value as ChannelType)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs text-[#e6ecf2]"
              >
                <option value="aes67">4-Wire Port — AES67 (No Control Panel)</option>
                <option value="panel">Panel Port — Virtual/Hardware Control (Opus)</option>
                <option value="partyline">Partyline / Conference Bus (Many-to-Many N-1)</option>
                <option value="group">Group Page Bus (Point-to-Many)</option>
                <option value="ifb">4-Wire IFB Output (Interruptible Foldback)</option>
                <option value="program">4-Wire Program Input (PGM)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
              Audio Transport
              <select
                value={transport}
                onChange={(e) => setTransport(e.target.value as TransportType)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs text-[#e6ecf2]"
              >
                <option value="aes67">AES67 (L24/48kHz RTP Multicast)</option>
                <option value="opus-webrtc">Opus (WebRTC / Virtual Panel)</option>
                <option value="usb-headset">USB Headset (Local Engine Host)</option>
                <option value="local-io">Local Mic & Speaker</option>
                <option value="internal">Internal DSP Bus</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-4">
            <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
              OLED Label
              <input
                type="text"
                maxLength={10}
                required
                placeholder="CAM-3"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa] uppercase focus:outline-none focus:border-[#f59e0b]"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
              Full Name
              <input
                type="text"
                required
                placeholder="Camera 3 (Steadicam)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
              />
            </label>
          </div>

          {transport === 'aes67' && (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
                AES67 Multicast Address (RTP Port 5004, L24/48kHz, 1ms ptime)
                <input
                  type="text"
                  value={multicast}
                  onChange={(e) => setMulticast(e.target.value)}
                  className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#7dd3fc] focus:outline-none focus:border-[#38bdf8]"
                />
              </label>
              <div className="flex flex-wrap items-center gap-5 text-xs text-[#cbd5e1]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sapEnabled}
                    onChange={(e) => setSapEnabled(e.target.checked)}
                    className="accent-[#38bdf8]"
                  />
                  SAP Announce (239.255.255.255:9875)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ravennaEnabled}
                    onChange={(e) => setRavennaEnabled(e.target.checked)}
                    className="accent-[#f59e0b]"
                  />
                  Ravenna Announce (mDNS / RTSP)
                </label>
              </div>
            </div>
          )}

          {(type === 'partyline' || type === 'group') && (
            <div className="flex flex-col gap-2">
              <div className="text-xs text-[#94a3b8]">
                {type === 'partyline' ? 'Conference Members (N-1 Mix-Minus)' : 'Group Destinations (Point-to-Many)'}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {endpointOptions.map((c) => {
                  const active = selectedMembers.includes(c.id);
                  return (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => toggleMember(c.id)}
                      className={`px-3 py-2 rounded border text-xs font-mono text-left cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#22c55e]/15 border-[#22c55e] text-[#86efac]'
                          : 'bg-[#0b0e11] border-[#232a33] text-[#94a3b8]'
                      }`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {type === 'ifb' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
                Program Feed (PGM)
                <select
                  value={programSourceId}
                  onChange={(e) => setProgramSourceId(e.target.value)}
                  className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#e6ecf2]"
                >
                  {programOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} — {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
                Interrupt Ducking ({ifbDimDb} dB)
                <input
                  type="range"
                  min={-36}
                  max={-6}
                  step={1}
                  value={ifbDimDb}
                  onChange={(e) => setIfbDimDb(Number(e.target.value))}
                  className="console-slider console-slider-sky mt-2"
                />
              </label>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#232a33]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs text-[#94a3b8] hover:text-[#e6ecf2] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-md bg-[#f59e0b] text-[#0b0e11] hover:bg-[#fbbf24] cursor-pointer"
            >
              Commit Channel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
