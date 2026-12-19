export type ChannelType = 'panel' | 'partyline' | 'group' | 'ifb' | 'aes67' | 'program';
export type TransportType = 'opus-webrtc' | 'aes67' | 'usb-headset' | 'local-io' | 'internal';
export type CrosspointMode = 'p2p' | 'group' | 'partyline' | 'ifb' | 'pgm';
export type PanelKeyMode = 'momentary' | 'latch' | 'both' | 'listen-only';

export interface IntercomChannel {
  id: string;
  label: string;          // Short OLED label (e.g. DIR, CAM-1, PL-A)
  name: string;           // Full name (e.g. Director, Camera 1)
  type: ChannelType;
  transport: TransportType;
  description: string;
  // Dynamic routing configuration
  memberIds?: string[];   // Used for group (point-to-many) and partyline (many-to-many)
  programSourceId?: string; // Used for IFB: nominal program audio feed
  ifbDimDb?: number;      // Used for IFB: ducking amount when interrupted (e.g. -18)
  // AES67 specifics
  aes67Multicast?: string;
  aes67Port?: number;
  aes67PtimeMs?: 0.125 | 0.25 | 1;
  aes67Channels?: 1 | 2;
  ptpDomain?: number;
  // Opus specifics (virtual panels)
  opusBitrateKbps?: number;
  opusFrameMs?: 10 | 20 | 40;
  // Runtime state
  activeTalkerCount: number;
  isTransmitting: boolean;
  isMuted: boolean;
  outputGainDb: number;
  inputGainDb: number;
  createdAt: number;
  color: string;          // Semantic key indicator color
}

export interface Crosspoint {
  sourceId: string;
  destId: string;
  gainDb: number;         // -60 (off) to +12 dB
  muted: boolean;
  mode: CrosspointMode;
  active: boolean;        // Currently passing audio (talk tally or latched)
  isDimmed: boolean;      // True when IFB interrupt is ducking this PGM feed
  dimDb: number;          // Ducking attenuation in dB (e.g. -18)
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
  targetId: string;       // Channel ID to talk/listen to
  mode: PanelKeyMode;
  customLabel?: string;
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
  connectedAt: number;
}

export interface IntercomState {
  graphVersion: number;
  sampleRate: 48000;
  channels: IntercomChannel[];
  crosspoints: Record<string, Crosspoint>; // key: `${sourceId}::${destId}`
  replyHistory: Record<string, ReplyRecord>; // key: channelId receiving the talk
  panelLayouts: Record<string, PanelKeyConfig[]>; // key: panel channelId
  swapLog: EngineSwapEvent[];
  peers: ConnectedPeer[];
  ptpGrandmaster: {
    clockId: string;
    domain: number;
    offsetNs: number;
    syncState: 'LOCKED';
  };
}

export type ServerMessage =
  | { type: 'state:init'; state: IntercomState; yourPeerId: string }
  | { type: 'state:delta'; state: IntercomState }
  | { type: 'rtc:signal'; fromPeerId: string; fromChannelId: string; payload: unknown }
  | { type: 'tally:talk'; sourceId: string; destId: string; active: boolean; callerName?: string }
  | { type: 'reply:alert'; targetChannelId: string; record: ReplyRecord }
  | { type: 'audio:chime'; sourceId: string; destId: string; freqHz: number }
  | { type: 'error'; message: string };

export type ClientMessage =
  | { type: 'peer:hello'; name: string; channelId: string; clientType: ConnectedPeer['clientType']; transport: ConnectedPeer['transport'] }
  | { type: 'channel:create'; channel: Omit<IntercomChannel, 'activeTalkerCount' | 'isTransmitting' | 'createdAt'> }
  | { type: 'channel:update'; channelId: string; patch: Partial<IntercomChannel> }
  | { type: 'channel:delete'; channelId: string }
  | { type: 'crosspoint:set'; sourceId: string; destId: string; gainDb?: number; muted?: boolean; mode?: CrosspointMode; dimDb?: number }
  | { type: 'crosspoint:talk'; sourceId: string; destId: string; active: boolean }
  | { type: 'crosspoint:clear'; sourceId: string; destId: string }
  | { type: 'panel:setKey'; panelId: string; key: PanelKeyConfig }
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
