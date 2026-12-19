import { useMemo, useState } from 'react';
import { Copy, Check, Download } from 'lucide-react';
import { type IntercomState, generateSdp } from '../types/intercom';

interface Aes67ViewProps {
  state: IntercomState;
}

export function Aes67View({ state }: Aes67ViewProps) {
  const aesChannels = useMemo(
    () => state.channels.filter((c) => c.transport === 'aes67' || c.aes67Multicast),
    [state.channels]
  );

  const [selectedId, setSelectedId] = useState<string>(aesChannels[0]?.id || '');
  const [copied, setCopied] = useState(false);

  const selectedChannel = aesChannels.find((c) => c.id === selectedId) || aesChannels[0];
  const sdpText = selectedChannel ? generateSdp(selectedChannel) : '';

  const handleCopy = async () => {
    await navigator.clipboard.writeText(sdpText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            AES67 Streams & SDP Descriptors
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Any AES67-compliant sender or receiver (Dante, Ravenna, Riedel Bolero, Q-SYS, PipeWire, GStreamer) can subscribe directly using these RFC 4566 SDP files.
          </p>
        </div>

        <div className="text-right font-mono text-xs text-[#94a3b8] tabular-nums">
          <div>PTPv2 Domain {state.ptpGrandmaster.domain} · {state.ptpGrandmaster.syncState}</div>
          <div className="text-[11px] text-[#64748b]">GM {state.ptpGrandmaster.clockId}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1.2fr_1fr] gap-5 items-start">
        <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] text-[#8e99a8]">
                <th className="py-3 px-4">Stream</th>
                <th className="py-3 px-4">Multicast IP:Port</th>
                <th className="py-3 px-4">Format</th>
                <th className="py-3 px-4">Ptime</th>
                <th className="py-3 px-4 text-right">SDP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {aesChannels.map((ch) => (
                <tr
                  key={ch.id}
                  onClick={() => setSelectedId(ch.id)}
                  className={`cursor-pointer transition-colors ${
                    selectedChannel?.id === ch.id ? 'bg-[#1a222c]' : 'hover:bg-[#151b22]'
                  }`}
                >
                  <td className="py-3 px-4">
                    <div className="font-mono font-semibold text-[#f8fafc]">{ch.label}</div>
                    <div className="text-[11px] text-[#8e99a8]">{ch.name}</div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-[#7dd3fc] whitespace-nowrap">
                    {ch.aes67Multicast || '239.69.1.10'}:{ch.aes67Port || 5004}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#cbd5e1] whitespace-nowrap">
                    L24/48000/{ch.aes67Channels || 1}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-[#94a3b8]">
                    {ch.aes67PtimeMs || 1} ms
                  </td>
                  <td className="py-3 px-4 text-right">
                    <a
                      href={`/api/sdp/${ch.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#f59e0b] text-[11px]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      .sdp
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Live SDP Inspector */}
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#232a33] bg-[#0f1318]">
            <div>
              <div className="font-mono text-xs font-semibold text-[#f3f6fa]">
                {selectedChannel ? `${selectedChannel.id}.sdp` : 'No stream selected'}
              </div>
              <div className="text-[11px] text-[#8e99a8]">RFC 4566 AES67 Session Description</div>
            </div>
            {selectedChannel && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void handleCopy()}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-[11px] text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3 text-[#22c55e]" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <a
                  href={`/api/sdp/${selectedChannel.id}`}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#f59e0b] text-[#0b0e11] text-[11px] font-semibold hover:bg-[#fbbf24]"
                >
                  <Download className="w-3 h-3" />
                  Download
                </a>
              </div>
            )}
          </div>
          <pre className="p-4 text-xs font-mono leading-relaxed text-[#7dd3fc] overflow-x-auto bg-[#0b0e11]">
            {sdpText}
          </pre>
        </div>
      </div>

      {/* Linux PipeWire / GStreamer Quick Recipes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa] mb-2">
            Linux GStreamer AES67 Receiver Test
          </h3>
          <p className="text-xs text-[#8e99a8] mb-3">
            Listen to any live AES67 multicast stream from a Linux terminal into your local speakers or USB headset:
          </p>
          <pre className="p-3 rounded bg-[#0b0e11] border border-[#232a33] text-[11px] font-mono text-[#cbd5e1] overflow-x-auto">
{`gst-launch-1.0 udpsrc multicast-group=${selectedChannel?.aes67Multicast || '239.69.1.11'} port=5004 \\
  caps="application/x-rtp,media=audio,clock-rate=48000,encoding-name=L24,payload=97" \\
  ! rtpL24depay ! audioconvert ! autoaudiosink sync=false`}
          </pre>
        </div>

        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa] mb-2">
            Opus vs AES67 Transport Boundary
          </h3>
          <p className="text-xs text-[#94a3b8] leading-relaxed">
            Fixed broadcast studios, OB trucks, and Riedel/Dante beltpacks stay on uncompressed AES67 (<span className="font-mono text-[#7dd3fc]">L24/48kHz, 1 ms ptime, PTPv2</span>). Virtual panels on PC, Mac, Linux, iOS, and Android connect via the engine's WebRTC/WebSocket gateway using <span className="font-mono text-[#fde047]">Opus (16–64 kbps, 20 ms, in-band FEC)</span> so mobile Wi-Fi and remote crews keep clean, low-latency audio without multicast routing.
          </p>
        </div>
      </div>
    </div>
  );
}
