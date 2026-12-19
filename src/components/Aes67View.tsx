import { useMemo, useState } from 'react';
import { Copy, Check, Download, ExternalLink } from 'lucide-react';
import {
  type IntercomChannel,
  type IntercomState,
  generateRavennaAnnouncement,
  generateSapPacket,
  generateSdp,
} from '../types/intercom';

interface Aes67ViewProps {
  state: IntercomState;
  onUpdateChannel: (channelId: string, patch: Partial<IntercomChannel>) => void;
}

type InspectorTab = 'sdp' | 'sap' | 'ravenna' | 'avahi';

export function Aes67View({ state, onUpdateChannel }: Aes67ViewProps) {
  const aesChannels = useMemo(
    () => state.channels.filter((c) => c.transport === 'aes67' || c.aes67Multicast),
    [state.channels]
  );

  const [selectedId, setSelectedId] = useState<string>(aesChannels[0]?.id || '');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('sdp');
  const [copied, setCopied] = useState(false);

  const selectedChannel = aesChannels.find((c) => c.id === selectedId) || aesChannels[0];
  const sdpText = selectedChannel ? generateSdp(selectedChannel) : '';
  const sapInfo = selectedChannel ? generateSapPacket(selectedChannel) : null;
  const ravennaInfo = selectedChannel ? generateRavennaAnnouncement(selectedChannel) : null;

  const displayedContent = !selectedChannel
    ? ''
    : inspectorTab === 'sdp'
    ? sdpText
    : inspectorTab === 'sap' && sapInfo
    ? JSON.stringify(
        {
          protocol: sapInfo.protocol,
          multicastGroup: `${sapInfo.multicastGroup}:${sapInfo.port}`,
          versionFlags: sapInfo.versionFlags,
          msgIdHash: sapInfo.msgIdHash,
          originatingSource: sapInfo.originatingSource,
          payloadType: sapInfo.payloadType,
          intervalSec: sapInfo.intervalSec,
          headerBytesHex: sapInfo.headerBytesHex,
          sdpBytes: sapInfo.sdpBytes,
          enabled: sapInfo.enabled,
        },
        null,
        2
      )
    : inspectorTab === 'ravenna' && ravennaInfo
    ? JSON.stringify(
        {
          protocol: ravennaInfo.protocol,
          mdnsMulticast: ravennaInfo.mdnsMulticast,
          instanceName: ravennaInfo.instanceName,
          serviceType: ravennaInfo.serviceType,
          subtype: ravennaInfo.subtype,
          rtspUrl: ravennaInfo.rtspUrl,
          enabled: ravennaInfo.enabled,
          txtRecords: ravennaInfo.txtRecords,
        },
        null,
        2
      )
    : ravennaInfo?.avahiServiceXml || '';

  const handleCopy = async () => {
    await navigator.clipboard.writeText(displayedContent);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            AES67 Flows — SAP & Ravenna Discovery
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Every AES67 4-wire flow supports both RFC 2974 SAP announcements (for Dante/AES67 receivers) and Ravenna mDNS / DNS-SD + RTSP announcements (for Riedel, Lawo, and Merging devices).
          </p>
        </div>

        <div className="flex flex-col items-end gap-1 font-mono text-xs text-[#94a3b8] tabular-nums">
          <div>PTPv2 Domain {state.ptpGrandmaster.domain} · {state.ptpGrandmaster.syncState}</div>
          <a
            href="/api/ravenna/sessions"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-[#f59e0b] hover:underline"
          >
            Ravenna Directory JSON <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_1fr] gap-5 items-start">
        <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] text-[#8e99a8]">
                <th className="py-3 px-4">4-Wire Flow</th>
                <th className="py-3 px-4">Multicast IP:Port</th>
                <th className="py-3 px-4">Format</th>
                <th className="py-3 px-4 text-center">SAP</th>
                <th className="py-3 px-4 text-center">Ravenna</th>
                <th className="py-3 px-4 text-right">Files</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {aesChannels.map((ch) => {
                const sapOn = ch.sapEnabled !== false;
                const ravOn = ch.ravennaEnabled !== false;
                return (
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
                      L24/48k/{ch.aes67Channels || 1} · {ch.aes67PtimeMs || 1}ms
                    </td>
                    <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => onUpdateChannel(ch.id, { sapEnabled: !sapOn })}
                        className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                          sapOn
                            ? 'bg-[#38bdf8]/15 border-[#38bdf8]/60 text-[#7dd3fc]'
                            : 'bg-[#0b0e11] border-[#2b333e] text-[#64748b]'
                        }`}
                      >
                        {sapOn ? 'On' : 'Off'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => onUpdateChannel(ch.id, { ravennaEnabled: !ravOn })}
                        className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                          ravOn
                            ? 'bg-[#f59e0b]/15 border-[#f59e0b]/60 text-[#fde047]'
                            : 'bg-[#0b0e11] border-[#2b333e] text-[#64748b]'
                        }`}
                      >
                        {ravOn ? 'On' : 'Off'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <a
                        href={`/api/sdp/${ch.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#f59e0b] text-[11px] mr-3"
                      >
                        <Download className="w-3 h-3" />
                        .sdp
                      </a>
                      <a
                        href={`/api/ravenna/avahi/${ch.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#f59e0b] text-[11px]"
                      >
                        <Download className="w-3 h-3" />
                        .service
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Live SDP / SAP / Ravenna Inspector */}
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#232a33] bg-[#0f1318]">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'sdp', label: 'SDP' },
                  { id: 'sap', label: 'SAP (RFC 2974)' },
                  { id: 'ravenna', label: 'Ravenna' },
                  { id: 'avahi', label: 'Avahi XML' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setInspectorTab(t.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    inspectorTab === t.id
                      ? 'bg-[#232a33] text-[#f8fafc]'
                      : 'text-[#8e99a8] hover:text-[#e6ecf2]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {selectedChannel && (
              <button
                onClick={() => void handleCopy()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-[11px] text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
              >
                {copied ? <Check className="w-3 h-3 text-[#22c55e]" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            )}
          </div>
          <pre className="p-4 text-xs font-mono leading-relaxed text-[#7dd3fc] overflow-x-auto bg-[#0b0e11] max-h-[380px]">
            {displayedContent}
          </pre>
        </div>
      </div>

      {/* Discovery Protocol Reference Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa] mb-2">
            SAP Announcement (RFC 2974)
          </h3>
          <p className="text-xs text-[#94a3b8] leading-relaxed mb-3">
            Broadcasts an uncompressed <span className="font-mono text-[#7dd3fc]">application/sdp</span> packet to multicast <span className="font-mono text-[#7dd3fc]">239.255.255.255:9875</span> every 30 s so Dante Controller (AES67 mode), Q-SYS, and PipeWire automatically discover all active flows.
          </p>
          <pre className="p-3 rounded bg-[#0b0e11] border border-[#232a33] text-[11px] font-mono text-[#cbd5e1] overflow-x-auto">
{`# Verify live SAP packets on Linux:
tcpdump -i eth0 -n udp port 9875 -X`}
          </pre>
        </div>

        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5">
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa] mb-2">
            Ravenna Announcement (mDNS / DNS-SD + RTSP)
          </h3>
          <p className="text-xs text-[#94a3b8] leading-relaxed mb-3">
            Publishes <span className="font-mono text-[#fde047]">_ravenna_session._sub._rtsp._tcp.local</span> via Avahi/mDNS (<span className="font-mono text-[#fde047]">224.0.0.251:5353</span>) pointing to <span className="font-mono text-[#fde047]">rtsp://host:8080/by-name/&lt;label&gt;</span> for Riedel Bolero, Lawo, and Merging receivers.
          </p>
          <pre className="p-3 rounded bg-[#0b0e11] border border-[#232a33] text-[11px] font-mono text-[#cbd5e1] overflow-x-auto">
{`# Browse live Ravenna sessions on Linux:
avahi-browse -rt _rtsp._tcp`}
          </pre>
        </div>
      </div>
    </div>
  );
}
