export type ChannelType = 'panel' | 'partyline' | 'group' | 'ifb' | 'aes67' | 'program';
export type PortClass = 'panel-port' | 'four-wire' | 'bus';
export type TransportType = 'opus-webrtc' | 'aes67' | 'usb-headset' | 'local-io' | 'internal';
export type CrosspointMode = 'p2p' | 'group' | 'partyline' | 'ifb' | 'pgm';
export type PanelKeyMode = 'momentary' | 'latch' | 'both' | 'listen-only';

export type EqBandType = 'lowshelf' | 'peaking' | 'highshelf';

export interface EqBand {
  id: string;
  label: string;
  type: EqBandType;
  freqHz: number;
  gainDb: number; // -15 to +15 (0 = flat)
  q: number;      // 0.3 to 8.0
}

export interface SourceDspConfig {
  hpf: {
    enabled: boolean;
    freqHz: number;       // 20 to 400
    slopeDbOct: 12 | 24;
  };
  lpf: {
    enabled: boolean;
    freqHz: number;       // 2000 to 20000
    slopeDbOct: 12 | 24;
  };
  eq: {
    enabled: boolean;
    bands: EqBand[];
  };
  compressor: {
    enabled: boolean;
    thresholdDb: number;  // -48 to 0
    ratio: number;        // 1.5 to 20
    attackMs: number;     // 1 to 100
    releaseMs: number;    // 20 to 500
    makeupGainDb: number; // 0 to 18
  };
  limiter: {
    enabled: boolean;
    ceilingDb: number;    // -12 to 0
    releaseMs: number;    // 10 to 250
  };
  aec: {
    enabled: boolean;
    tailLengthMs: 64 | 128 | 256;
    suppressionDb: number; // -36 to -6
    referenceSourceId?: string;
  };
}

export function createDefaultSourceDsp(): SourceDspConfig {
  return {
    hpf: {
      enabled: false,
      freqHz: 80,
      slopeDbOct: 12,
    },
    lpf: {
      enabled: false,
      freqHz: 12000,
      slopeDbOct: 12,
    },
    eq: {
      enabled: false,
      bands: [
        { id: 'b1', label: 'Low', type: 'lowshelf', freqHz: 120, gainDb: 0, q: 0.7 },
        { id: 'b2', label: 'Low-Mid', type: 'peaking', freqHz: 500, gainDb: 0, q: 1.2 },
        { id: 'b3', label: 'High-Mid', type: 'peaking', freqHz: 2500, gainDb: 0, q: 1.4 },
        { id: 'b4', label: 'High', type: 'highshelf', freqHz: 6500, gainDb: 0, q: 0.7 },
      ],
    },
    compressor: {
      enabled: false,
      thresholdDb: -18,
      ratio: 3,
      attackMs: 10,
      releaseMs: 120,
      makeupGainDb: 0,
    },
    limiter: {
      enabled: false,
      ceilingDb: -1,
      releaseMs: 50,
    },
    aec: {
      enabled: false,
      tailLengthMs: 128,
      suppressionDb: -18,
      referenceSourceId: '',
    },
  };
}

export interface EngineTelemetryPoint {
  t: number;
  cpuPct: number;
  blockUs: number;
  peakUs: number;
  jitterUs: number;
  overload: boolean;
}

export interface EngineHealthSnapshot {
  timestamp: number;
  cpuUsagePct: number;
  audioThreadLoadPct: number;
  blockTimeAvgUs: number;
  blockTimePeakUs: number;
  blockBudgetUs: 1000;
  schedulingJitterUs: number;
  deadlineStatus: 'on-time' | 'warning' | 'overload';
  activeDspChannels: number;
  activeAecChannels: number;
  enabledStageCount: number;
  memUsedPct: number;
  overloadCount: number;
  debugLoggingEnabled: boolean;
  history: EngineTelemetryPoint[];
}

export interface EngineLogEntry {
  id: string;
  timestamp: number;
  level: 'overload' | 'warning' | 'debug' | 'info';
  source: string;
  message: string;
  blockTimeUs?: number;
  budgetUs?: number;
}
export type PanelProfileId =
  | 'virtual-desktop'
  | 'virtual-mobile'
  | 'streamdeck-studio-1u'
  | 'streamdeck-mk2'
  | 'streamdeck-xl'
  | 'launchpad-mini-mk3'
  | 'xkeys-xk24'
  | 'esp32-s3'
  | 'rpi-gpio';
export type PanelKeyAction =
  | 'channel'
  | 'level-mode'
  | 'reply'
  | 'page-next'
  | 'page-prev'
  | 'all-mute'
  | 'empty';
export type PanelDetectionSource =
  | 'browser-ua'
  | 'peer-report'
  | 'usb-hid'
  | 'usb-midi'
  | 'manual';

export interface IntercomChannel {
  id: string;
  label: string;          // Short OLED label (e.g. DIR, CAM-1, PL-A)
  name: string;           // Full name (e.g. Director, Camera 1)
  type: ChannelType;
  portClass?: PortClass;  // Distinguishes Panel Ports (with control) vs 4-Wire Ports (audio-only) vs internal Buses
  transport: TransportType;
  description: string;
  // Dynamic routing configuration
  memberIds?: string[];   // Used for group (point-to-many) and partyline (many-to-many)
  programSourceId?: string; // Used for IFB: default audio feed (port, group bus, or partyline bus)
  ifbDimDb?: number;      // Used for IFB: ducking amount when interrupted (e.g. -18)
  ifbSourcePriorities?: Record<string, 0 | 1 | 2 | 3 | 4>; // 0 = No Duck (default), 1 = Highest, 4 = Lowest
  // AES67 + SAP + Ravenna announcement specifics
  aes67Multicast?: string;
  aes67Port?: number;
  aes67PtimeMs?: 0.125 | 0.25 | 1;
  aes67Channels?: 1 | 2;
  ptpDomain?: number;
  sapEnabled?: boolean;
  sapIntervalSec?: number;
  ravennaEnabled?: boolean;
  ravennaRtspPort?: number;
  // Opus specifics (virtual panels)
  opusBitrateKbps?: number;
  opusFrameMs?: 10 | 20 | 40;
  // Runtime state
  activeTalkerCount: number;
  isTransmitting: boolean;
  isMuted: boolean;
  outputGainDb: number;
  inputGainDb: number;
  dsp?: SourceDspConfig;  // Per-source DSP chain (all stages off & EQ flat by default)
  createdAt: number;
  color: string;          // Semantic key indicator color
}

export interface BenchmarkResult {
  timestamp: number;
  host: {
    platform: string;
    arch: string;
    release: string;
    cpuModel: string;
    cpuCores: number;
    totalMemGb: number;
    freeMemGb: number;
    loadAvg1m: number;
    nodeVersion: string;
  };
  parameters: {
    sampleRate: 48000;
    blockSizeSamples: 48;
    blockBudgetUs: 1000;
    iterations: number;
    matrixSizeTested: number;
    activeCrosspointsTested: number;
  };
  measurements: {
    avgBlockUs: number;
    p95BlockUs: number;
    p99BlockUs: number;
    maxBlockUs: number;
    cpuHeadroomPct: number;
    macOpsPerSecMillions: number;
    estOpusCostPerPanelUs: number;
    estAes67IoPerPortUs: number;
    jitterUs: number;
  };
  recommendations: {
    maxAes67FourWireChannels: number;
    maxOpusVirtualPanels: number;
    maxMixedChannelsNote: string;
    maxActiveCrosspoints: number;
    recommendedPtimeMs: 0.25 | 1;
    rtKernelSuggested: boolean;
    tierLabel: string;
  };
  blockTimeHistoryUs: number[];
}

export type IfbPriority = 0 | 1 | 2 | 3 | 4;

export interface Crosspoint {
  sourceId: string;
  destId: string;
  gainDb: number;         // -60 (off) to +12 dB
  muted: boolean;
  mode: CrosspointMode;
  active: boolean;        // Currently passing audio (talk tally or latched)
  isDimmed: boolean;      // True when IFB priority ducking is attenuating this route
  dimDb: number;          // Ducking attenuation in dB (e.g. -18)
  ifbPriority?: IfbPriority; // 0 = No Duck (default), 1 = Highest .. 4 = Lowest
  dimmedBySourceId?: string; // Source ID currently ducking this crosspoint
}

export type TunnelMode = 'cloudflare-tunnel' | 'tailscale-vpn' | 'direct-tls-turn' | 'wireguard';

export interface SecuritySettings {
  requirePanelAuth: boolean;
  requireEncryptedExternal: boolean;
  enableControlEnvelopeEncryption: boolean;
  tunnelMode: TunnelMode;
  publicExternalUrl: string;
  turnServerUrl: string;
  turnTlsPort: number;
}

export interface PanelUserSummary {
  id: string;
  username: string;
  displayName: string;
  allowedPanelIds: string[];
  role: 'operator' | 'admin';
  createdAt: number;
  lastLoginAt?: number;
}

export interface InviteRecord {
  id: string;
  label: string;
  panelId: string;
  usernameHint?: string;
  recipientEmail?: string;
  inviteUrl: string;
  qrDataUrl: string;
  expiresAt: number;
  createdAt: number;
  revoked: boolean;
}

export interface AuthSession {
  token: string;
  user: PanelUserSummary;
  expiresAt: number;
  encryptedTransport: boolean;
}

export interface ReplyRecord {
  targetChannelId: string;
  lastCallerId: string;
  lastCallerLabel: string;
  lastCallerName: string;
  timestamp: number;
  viaChannelId?: string;
}

export interface PanelKeyConfig {
  slot: number;
  targetId: string;       // Channel ID to talk/listen to (empty when action !== 'channel')
  mode: PanelKeyMode;
  action?: PanelKeyAction;
  customLabel?: string;
  customColor?: string;
  listenActive: boolean;
}

export interface EngineSwapEvent {
  version: number;
  timestamp: number;
  action: 'channel_add' | 'channel_remove' | 'channel_update' | 'crosspoint_update' | 'bulk_route' | 'preset_load';
  summary: string;
  audioDropoutSamples: 0;
}

export interface ConnectedPeer {
  id: string;
  name: string;
  channelId: string;
  clientType: 'desktop-panel' | 'mobile-panel' | 'streamdeck' | 'aes67-bridge';
  transport: 'opus-webrtc' | 'ws-control';
  panelProfileId?: PanelProfileId;
  detectedVia?: PanelDetectionSource;
  hardwareModel?: string;
  endpointDetail?: string;
  connectedAt: number;
}

export interface IntercomState {
  graphVersion: number;
  sampleRate: 48000;
  channels: IntercomChannel[];
  crosspoints: Record<string, Crosspoint>; // key: `${sourceId}::${destId}`
  replyHistory: Record<string, ReplyRecord>; // key: channelId receiving the talk
  panelLayouts: Record<string, PanelKeyConfig[]>; // key: panel channelId (active layout mirror)
  panelProfileLayouts: Record<string, Partial<Record<PanelProfileId, PanelKeyConfig[]>>>; // station -> profile -> keys
  panelAssignedProfile: Record<string, PanelProfileId>; // station -> default/pinned profile
  panelEncoderConfigs: Record<string, Partial<Record<PanelProfileId, Record<string, string>>>>; // station -> profile -> encoderId -> fn
  swapLog: EngineSwapEvent[];
  peers: ConnectedPeer[];
  ptpGrandmaster: {
    clockId: string;
    domain: number;
    offsetNs: number;
    syncState: 'LOCKED';
  };
  debugLoggingEnabled: boolean;
  engineHealth?: EngineHealthSnapshot;
  overloadLog: EngineLogEntry[];
  debugLog: EngineLogEntry[];
}

export type ServerMessage =
  | { type: 'state:init'; state: IntercomState; yourPeerId: string }
  | { type: 'state:delta'; state: IntercomState }
  | { type: 'engine:telemetry'; health: EngineHealthSnapshot }
  | { type: 'engine:log'; entry: EngineLogEntry }
  | { type: 'rtc:signal'; fromPeerId: string; fromChannelId: string; payload: unknown }
  | { type: 'tally:talk'; sourceId: string; destId: string; active: boolean; callerName?: string }
  | { type: 'reply:alert'; targetChannelId: string; record: ReplyRecord }
  | { type: 'audio:chime'; sourceId: string; destId: string; freqHz: number }
  | { type: 'error'; message: string };

export type ClientMessage =
  | {
      type: 'peer:hello';
      name: string;
      channelId: string;
      clientType: ConnectedPeer['clientType'];
      transport: ConnectedPeer['transport'];
      panelProfileId?: PanelProfileId;
      detectedVia?: PanelDetectionSource;
      hardwareModel?: string;
      endpointDetail?: string;
    }
  | { type: 'channel:create'; channel: Omit<IntercomChannel, 'activeTalkerCount' | 'isTransmitting' | 'createdAt'> }
  | { type: 'channel:update'; channelId: string; patch: Partial<IntercomChannel> }
  | { type: 'channel:delete'; channelId: string }
  | { type: 'dsp:set'; channelId: string; dsp: SourceDspConfig }
  | { type: 'dsp:reset'; channelId: string }
  | { type: 'engine:setDebug'; enabled: boolean }
  | { type: 'engine:clearLogs'; kind: 'overload' | 'debug' | 'all' }
  | { type: 'crosspoint:set'; sourceId: string; destId: string; gainDb?: number; muted?: boolean; mode?: CrosspointMode; dimDb?: number; ifbPriority?: IfbPriority }
  | { type: 'ifb:configure'; channelId: string; defaultSourceId?: string; dimDb?: number; sourcePriorities?: Record<string, IfbPriority> }
  | { type: 'crosspoint:talk'; sourceId: string; destId: string; active: boolean }
  | { type: 'crosspoint:clear'; sourceId: string; destId: string }
  | { type: 'panel:setKey'; panelId: string; key: PanelKeyConfig; profileId?: PanelProfileId }
  | { type: 'panel:setLayout'; panelId: string; profileId: PanelProfileId; keys: PanelKeyConfig[]; encoderConfig?: Record<string, string> }
  | { type: 'panel:setProfile'; panelId: string; profileId: PanelProfileId }
  | { type: 'panel:resetLayout'; panelId: string; profileId: PanelProfileId }
  | { type: 'audio:chime'; sourceId: string; destId: string; freqHz?: number }
  | { type: 'rtc:signal'; toPeerId: string; payload: unknown }
  | { type: 'preset:reset' };

export const crosspointKey = (sourceId: string, destId: string) => `${sourceId}::${destId}`;

export const MIN_GAIN_DB = -60;
export const MAX_GAIN_DB = 12;

export function formatGainDb(gainDb: number, muted?: boolean): string {
  if (muted || gainDb <= MIN_GAIN_DB) return '-∞';
  const sign = gainDb > 0 ? '+' : '';
  return `${sign}${gainDb.toFixed(1)}`;
}

export function dbToLinear(db: number): number {
  if (db <= MIN_GAIN_DB) return 0;
  return Math.pow(10, db / 20);
}

export function generateSdp(ch: IntercomChannel): string {
  const multicast = ch.aes67Multicast || '239.69.1.10';
  const port = ch.aes67Port || 5004;
  const ptime = ch.aes67PtimeMs || 1;
  const channels = ch.aes67Channels || 1;
  const domain = ch.ptpDomain ?? 0;
  const sessionId = Math.floor(ch.createdAt / 1000) || 1734567890;
  const payloadType = 97;

  return [
    'v=0',
    `o=- ${sessionId} ${sessionId} IN IP4 10.20.0.10`,
    `s=Korsak ${ch.label} (${ch.name})`,
    `i=AES67 Intercom ${ch.type.toUpperCase()} Stream`,
    `c=IN IP4 ${multicast}/32`,
    't=0 0',
    'a=clock-domain:PTPv2 0',
    `m=audio ${port} RTP/AVP ${payloadType}`,
    `a=rtpmap:${payloadType} L24/48000/${channels}`,
    `a=ptime:${ptime}`,
    'a=ts-refclk:ptp=IEEE1588-2008:00-1B-21-FF-FE-AA-BB-01:' + domain,
    'a=mediaclk:direct=0',
    'a=sendrecv',
  ].join('\r\n');
}

export function getPortClass(ch: IntercomChannel): PortClass {
  if (ch.portClass) return ch.portClass;
  if (ch.type === 'panel') return 'panel-port';
  if (ch.type === 'partyline' || ch.type === 'group') return 'bus';
  return 'four-wire';
}

export function isFourWire(ch: IntercomChannel): boolean {
  return getPortClass(ch) === 'four-wire';
}

export function isPanelPort(ch: IntercomChannel): boolean {
  return getPortClass(ch) === 'panel-port';
}

export function generateSapPacket(ch: IntercomChannel, hostIp = '10.20.0.10') {
  const sdp = generateSdp(ch);
  const hash = Math.abs(
    ch.id.split('').reduce((acc, c) => ((acc << 5) - acc + c.charCodeAt(0)) | 0, 0)
  ) & 0xffff;
  const msgIdHex = '0x' + hash.toString(16).padStart(4, '0').toUpperCase();
  const intervalSec = ch.sapIntervalSec ?? 30;
  return {
    protocol: 'SAP (RFC 2974)',
    multicastGroup: '239.255.255.255',
    port: 9875,
    versionFlags: '0x20 (v1, IPv4, announce, uncompressed)',
    msgIdHash: msgIdHex,
    originatingSource: hostIp,
    payloadType: 'application/sdp',
    intervalSec,
    enabled: ch.sapEnabled ?? true,
    headerBytesHex: [
      '20',
      '00',
      ((hash >> 8) & 0xff).toString(16).padStart(2, '0').toUpperCase(),
      (hash & 0xff).toString(16).padStart(2, '0').toUpperCase(),
      ...hostIp.split('.').map((o) => Number(o).toString(16).padStart(2, '0').toUpperCase()),
    ].join(' '),
    sdpBytes: sdp.length,
    sdp,
  };
}

export function generateRavennaAnnouncement(ch: IntercomChannel, hostName = 'korsak-core.local', hostIp = '10.20.0.10') {
  const rtspPort = ch.ravennaRtspPort ?? 8080;
  const sessionSlug = ch.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const rtspUrl = `rtsp://${hostIp}:${rtspPort}/by-name/${encodeURIComponent(ch.label)}`;
  return {
    protocol: 'RAVENNA (mDNS / DNS-SD + RTSP)',
    mdnsMulticast: '224.0.0.251:5353',
    instanceName: `Korsak ${ch.label}`,
    serviceType: '_rtsp._tcp.local',
    subtype: '_ravenna_session._sub._rtsp._tcp.local',
    hostTarget: hostName,
    hostIp,
    rtspPort,
    rtspUrl,
    enabled: ch.ravennaEnabled ?? true,
    txtRecords: [
      'txtvers=1',
      `name=Korsak ${ch.label}`,
      `info=${ch.name}`,
      `type=audio`,
      `codec=L24/48000/${ch.aes67Channels || 1}`,
      `ptime=${ch.aes67PtimeMs || 1}`,
      `mcast=${ch.aes67Multicast || '239.69.1.10'}:${ch.aes67Port || 5004}`,
      `ptp=IEEE1588-2008:00-1B-21-FF-FE-AA-BB-01:${ch.ptpDomain ?? 0}`,
      `uri=/by-name/${sessionSlug}`,
    ],
    avahiServiceXml: `<?xml version="1.0" standalone="no"?>
<!DOCTYPE service-group SYSTEM "avahi-service.dtd">
<service-group>
  <name>Korsak ${ch.label}</name>
  <service>
    <type>_rtsp._tcp</type>
    <subtype>_ravenna_session._sub._rtsp._tcp</subtype>
    <port>${rtspPort}</port>
    <txt-record>txtvers=1</txt-record>
    <txt-record>codec=L24/48000/${ch.aes67Channels || 1}</txt-record>
    <txt-record>ptime=${ch.aes67PtimeMs || 1}</txt-record>
    <txt-record>mcast=${ch.aes67Multicast || '239.69.1.10'}:${ch.aes67Port || 5004}</txt-record>
  </service>
</service-group>`,
  };
}

