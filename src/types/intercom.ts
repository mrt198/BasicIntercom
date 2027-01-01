export type ChannelType = 'panel' | 'partyline' | 'group' | 'ifb' | 'aes67' | 'program';
export type PortClass = 'panel-port' | 'four-wire' | 'bus';
export type TransportType = 'opus-webrtc' | 'aes67' | 'usb-headset' | 'local-io' | 'internal';
export type CrosspointMode = 'p2p' | 'group' | 'partyline' | 'ifb' | 'pgm';
export type PanelKeyMode = 'momentary' | 'latch' | 'both' | 'listen-only' | 'smart';
export type UiThemeId = 'slate' | 'obsidian' | 'amber' | 'daylight';

export interface GeneralSettings {
  httpControlPort: number;
  panelPort: number;
  wsPort: number;
  wsPath: string;
  bindInterface: string;
  aes67BasePort: number;
  sapPort: number;
  ravennaRtspPort: number;
  uiTheme: UiThemeId;
  restartRequiresConfirmation: boolean;
}

export interface PanelTlsInfo {
  mode: 'default' | 'custom';
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  isExpired: boolean;
  isSelfSigned: boolean;
  fingerprint256: string;
  san: string[];
  hasCaChain: boolean;
  updatedAt: number;
}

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
  gate?: {
    enabled: boolean;
    thresholdDb: number;   // -72 to -6
    rangeDb: number;       // -60 to 0 (attenuation depth when closed)
    attackMs: number;      // 0.5 to 50
    holdMs: number;        // 10 to 500
    releaseMs: number;     // 20 to 1000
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
    gate: {
      enabled: false,
      thresholdDb: -42,
      rangeDb: -36,
      attackMs: 4,
      holdMs: 80,
      releaseMs: 160,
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
  | 'esp32-p4-poe'
  | 'rpi-gpio';
export type PanelKeyAction =
  | 'channel'
  | 'level-mode'
  | 'level-up'
  | 'level-down'
  | 'volume-up'
  | 'volume-down'
  | 'listen-only'
  | 'default-talk'
  | 'default-listen'
  | 'sip-dial'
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

export type HardwareAudioDevicePreset =
  | 'usb-headset'
  | 'i2s-mic-amp'
  | 'usb-audio-interface'
  | 'internal-codec'
  | 'alsa-custom';

export interface HardwareAudioDeviceInfo {
  id: string;
  name: string;
  kind: 'input' | 'output' | 'duplex';
  driver: string;
  suggestedPreset?: HardwareAudioDevicePreset;
}

export type AudioTransportMode = 'unicast' | 'multicast';
export type AudioEncryptionMode = 'none' | 'aes-128-gcm' | 'chacha20-poly1305';

export interface HardwareAudioConfig {
  devicePreset: HardwareAudioDevicePreset;
  inputDevice: string;
  outputDevice: string;
  sampleRate: 48000;
  bitDepth: 16 | 24;
  channels: 1 | 2;
  inputGainDb: number;
  outputGainDb: number;
  autoConfigureServer: boolean;
  aes67TxEnabled: boolean;
  aes67TxMode: AudioTransportMode;
  aes67TxMulticast: string;
  aes67TxPort: number;
  aes67TxPtimeMs: 0.125 | 0.25 | 1;
  aes67TxPayloadType: number;
  aes67RxEnabled: boolean;
  aes67RxMode: AudioTransportMode;
  aes67RxMulticast: string;
  aes67RxPort: number;
  aes67RxJitterMs: number;
  aes67PeerHost?: string;
  aes67ServerHost?: string;
  aes67ServerRxPort?: number;
  audioEncryptionMode?: AudioEncryptionMode;
  audioEncryptionKey?: string;
  masterVolumePct?: number;
  adcVolumePotEnabled?: boolean;
  adcVolumePotGpio?: number;
  ptpDomain: number;
  networkInterface: string;
  lastAutoConfiguredAt?: number;
}

export const HARDWARE_AUDIO_PRESETS: Record<
  HardwareAudioDevicePreset,
  {
    label: string;
    shortLabel: string;
    inputDevice: string;
    outputDevice: string;
    bitDepth: 16 | 24;
    channels: 1 | 2;
    description: string;
  }
> = {
  'usb-headset': {
    label: 'USB Headset (Mic + Earpiece)',
    shortLabel: 'USB Headset',
    inputDevice: 'plughw:CARD=Headset,DEV=0',
    outputDevice: 'plughw:CARD=Headset,DEV=0',
    bitDepth: 16,
    channels: 1,
    description: 'Class-compliant USB headset microphone and dual earpieces',
  },
  'i2s-mic-amp': {
    label: 'I2S Mic & Amplifier (SBC HAT)',
    shortLabel: 'I2S Mic & Amp',
    inputDevice: 'plughw:CARD=sndrpigooglevoi,DEV=0',
    outputDevice: 'plughw:CARD=MAX98357A,DEV=0',
    bitDepth: 24,
    channels: 1,
    description: 'Direct I2S MEMS microphone (INMP441/SPH0645) and I2S amplifier (MAX98357A / PCM5102A)',
  },
  'usb-audio-interface': {
    label: 'USB Audio Device / Interface',
    shortLabel: 'USB Audio Device',
    inputDevice: 'plughw:CARD=USB,DEV=0',
    outputDevice: 'plughw:CARD=USB,DEV=0',
    bitDepth: 24,
    channels: 2,
    description: 'External USB sound card, broadcast interface, or USB DAC/ADC',
  },
  'internal-codec': {
    label: 'Internal Codec (Onboard SoC / 3.5mm)',
    shortLabel: 'Internal Codec',
    inputDevice: 'hw:0,0',
    outputDevice: 'hw:0,0',
    bitDepth: 24,
    channels: 2,
    description: 'Built-in SBC/motherboard analog audio codec or headphone/line jack',
  },
  'alsa-custom': {
    label: 'Custom ALSA / PipeWire Device',
    shortLabel: 'Custom ALSA',
    inputDevice: 'default',
    outputDevice: 'default',
    bitDepth: 24,
    channels: 1,
    description: 'Explicit ALSA hardware string (hw:x,y / plughw:) or PipeWire node',
  },
};

export function createDefaultHardwareAudioConfig(
  channelId = 'hw',
  preset: HardwareAudioDevicePreset = 'usb-headset'
): HardwareAudioConfig {
  const p = HARDWARE_AUDIO_PRESETS[preset];
  const hash =
    Math.abs(channelId.split('').reduce((acc, c) => ((acc << 5) - acc + c.charCodeAt(0)) | 0, 0)) % 220;
  const hostOctet = 10 + hash;
  return {
    devicePreset: preset,
    inputDevice: p.inputDevice,
    outputDevice: p.outputDevice,
    sampleRate: 48000,
    bitDepth: p.bitDepth,
    channels: p.channels,
    inputGainDb: 0,
    outputGainDb: 0,
    autoConfigureServer: true,
    aes67TxEnabled: true,
    aes67TxMode: 'unicast',
    aes67TxMulticast: `239.69.10.${hostOctet}`,
    aes67TxPort: 5004,
    aes67TxPtimeMs: 1,
    aes67TxPayloadType: 97,
    aes67RxEnabled: true,
    aes67RxMode: 'unicast',
    aes67RxMulticast: `239.69.20.${hostOctet}`,
    aes67RxPort: 5004,
    aes67RxJitterMs: 6,
    aes67ServerRxPort: 5100 + hostOctet,
    audioEncryptionMode: 'none',
    audioEncryptionKey: '',
    masterVolumePct: 80,
    ptpDomain: 0,
    networkInterface: 'eth0',
  };
}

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
  aes67TxMode?: AudioTransportMode;
  aes67RxMode?: AudioTransportMode;
  aes67Multicast?: string;
  aes67Port?: number;
  aes67PtimeMs?: 0.125 | 0.25 | 1;
  aes67Channels?: 1 | 2;
  ptpDomain?: number;
  sapEnabled?: boolean;
  sapIntervalSec?: number;
  ravennaEnabled?: boolean;
  ravennaRtspPort?: number;
  nmosEnabled?: boolean;
  nmosSenderId?: string;
  nmosReceiverId?: string;
  patchedInputFlowId?: string;
  patchedInputLabel?: string;
  patchedInputProtocol?: 'sap' | 'ravenna' | 'nmos';
  patchedInputMulticast?: string;
  patchedInputPort?: number;
  aes67DaemonSourceId?: number;
  aes67DaemonSinkId?: number;
  // Hardware SBC / Stream Deck local audio device & AES67 transceiver settings
  hardwareAudio?: HardwareAudioConfig;
  // Permanent speak / permanent listen assignments (always-on talk / receive routes)
  permanentSpeakIds?: string[];
  permanentListenIds?: string[];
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

export type UserRole = 'admin' | 'config' | 'user' | 'custom';

export interface UserPermissions {
  panelOperate: boolean;
  panelLayouts: boolean;
  panelTypes: boolean;
  dsp: boolean;
  ifb: boolean;
  channels: boolean;
  routing: boolean;
  aes67: boolean;
  configs: boolean;
  systemOptions: boolean;
  accessControl: boolean;
}

export const PERMISSION_META: Array<{
  key: keyof UserPermissions;
  label: string;
  description: string;
  category: 'Panels' | 'Audio' | 'Routing' | 'System';
}> = [
  { key: 'panelOperate', label: 'Operate Virtual Panel', description: 'Talk, listen, latch, reply, and choose local audio devices', category: 'Panels' },
  { key: 'panelLayouts', label: 'Panel Layouts', description: 'Edit button labels, targets, modes, and encoder assignments', category: 'Panels' },
  { key: 'panelTypes', label: 'Panel Types & Profiles', description: 'Change hardware/virtual panel profile types and auto-detection', category: 'Panels' },
  { key: 'dsp', label: 'Source DSP', description: 'Configure HPF, LPF, EQ, compressor, limiter, and AEC per source', category: 'Audio' },
  { key: 'ifb', label: 'IFB Config', description: 'Configure IFB default feeds, dim levels, and 4-level ducking priority', category: 'Audio' },
  { key: 'channels', label: 'Channels & 4-Wire', description: 'Add, edit, and remove panel ports, 4-wires, groups, and partylines', category: 'Audio' },
  { key: 'routing', label: 'Routing & Crosspoints', description: 'Edit crosspoint matrix levels, mutes, and network flow patching', category: 'Routing' },
  { key: 'aes67', label: 'AES67, SAP & Ravenna', description: 'Manage multicast flows, announcements, and aes67-linux-daemon sync', category: 'Routing' },
  { key: 'configs', label: 'Configurations', description: 'Save, load, import, export, and create blank show configurations', category: 'System' },
  { key: 'systemOptions', label: 'General & Remote Options', description: 'Ports, themes, restart, engine logs, and remote access invites', category: 'System' },
  { key: 'accessControl', label: 'Access Control & LDAP', description: 'Manage local users, permission tick boxes, and LDAP directory mappings', category: 'System' },
];

export const ROLE_PRESETS: Record<'admin' | 'config' | 'user', UserPermissions> = {
  admin: {
    panelOperate: true,
    panelLayouts: true,
    panelTypes: true,
    dsp: true,
    ifb: true,
    channels: true,
    routing: true,
    aes67: true,
    configs: true,
    systemOptions: true,
    accessControl: true,
  },
  config: {
    panelOperate: true,
    panelLayouts: true,
    panelTypes: true,
    dsp: true,
    ifb: true,
    channels: true,
    routing: false,
    aes67: false,
    configs: false,
    systemOptions: false,
    accessControl: false,
  },
  user: {
    panelOperate: true,
    panelLayouts: true,
    panelTypes: false,
    dsp: false,
    ifb: false,
    channels: false,
    routing: false,
    aes67: false,
    configs: false,
    systemOptions: false,
    accessControl: false,
  },
};

export function createPermissionsForRole(role: 'admin' | 'config' | 'user'): UserPermissions {
  return { ...ROLE_PRESETS[role] };
}

export function createEmptyPermissions(): UserPermissions {
  return {
    panelOperate: false,
    panelLayouts: false,
    panelTypes: false,
    dsp: false,
    ifb: false,
    channels: false,
    routing: false,
    aes67: false,
    configs: false,
    systemOptions: false,
    accessControl: false,
  };
}

export interface PanelUserSummary {
  id: string;
  username: string;
  displayName: string;
  allowedPanelIds: string[];
  role: UserRole;
  permissions: UserPermissions;
  source?: 'local' | 'ldap';
  mustChangePassword?: boolean;
  ldapDn?: string;
  ldapGroups?: string[];
  createdAt: number;
  lastLoginAt?: number;
}

export interface LdapConfig {
  enabled: boolean;
  url: string;
  startTls: boolean;
  rejectUnauthorized: boolean;
  baseDn: string;
  bindDn: string;
  bindPasswordSet: boolean;
  userSearchBase: string;
  userFilter: string;
  groupSearchBase: string;
  groupFilter: string;
  defaultRole: 'none' | 'user' | 'config' | 'admin';
}

export interface LdapRoleMapping {
  id: string;
  matchType: 'user' | 'group';
  identifier: string;
  label: string;
  role: UserRole;
  permissions: UserPermissions;
  allowedPanelIds: string[];
  createdAt: number;
}

export interface SavedConfigSummary {
  id: string;
  name: string;
  description: string;
  savedAt: number;
  channelCount: number;
  crosspointCount: number;
  panelCount: number;
  graphVersion: number;
}

export interface SavedConfigData {
  channels: IntercomChannel[];
  crosspoints: Record<string, Crosspoint>;
  panelLayouts: Record<string, PanelKeyConfig[]>;
  panelProfileLayouts: Record<string, Partial<Record<PanelProfileId, PanelKeyConfig[]>>>;
  panelAssignedProfile: Record<string, PanelProfileId>;
  panelEncoderConfigs: Record<string, Partial<Record<PanelProfileId, Record<string, string>>>>;
  panelPageCounts?: Record<string, Partial<Record<PanelProfileId, number>>>;
  generalSettings?: Partial<GeneralSettings>;
  mdnsConfig?: Partial<MdnsDiscoveryConfig>;
  nmosConfig?: Partial<Pick<NmosServerConfig, 'enabled' | 'registryUrl' | 'queryUrl' | 'nodeLabel' | 'apiVersion' | 'heartbeatIntervalSec' | 'autoRegister'>>;
}

export interface SavedConfigSnapshot extends SavedConfigSummary {
  data: SavedConfigData;
}

export type SystemAudioInputMode = 'headset' | 'system-device' | 'system-capture';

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
  page?: number;          // 0-indexed panel page (0 / undefined = Page 1)
  targetId: string;       // Channel ID to talk/listen to (empty when action !== 'channel' / channel-mode actions)
  mode: PanelKeyMode;
  action?: PanelKeyAction;
  customLabel?: string;
  customColor?: string;
  sipNumber?: string;
  listenActive: boolean;
}

export type SipCallDirection = 'inbound' | 'outbound';
export type SipCallStatus = 'ringing' | 'dialing' | 'active' | 'held' | 'ended';

export interface SipAccountConfig {
  enabled: boolean;
  serverHost: string;
  serverPort: number;
  transport: 'udp' | 'tcp' | 'tls';
  username: string;
  authId: string;
  passwordSet: boolean;
  displayName: string;
  domain: string;
  outboundProxy: string;
  codecPreference: 'PCMU/8000' | 'PCMA/8000' | 'G722/16000' | 'opus/48000';
  autoAnswer: boolean;
  defaultBridgeChannelId: string;
  registered: boolean;
  registrationStatus: 'disabled' | 'unregistered' | 'registered' | 'console-ready' | 'error';
  lastRegisterAt: number | null;
  lastError: string | null;
}

export interface SipCall {
  id: string;
  line: number;
  direction: SipCallDirection;
  remoteNumber: string;
  remoteName: string;
  status: SipCallStatus;
  muted: boolean;
  bridgeChannelId: string;
  originPanelId?: string;
  startedAt: number;
  answeredAt?: number;
  endedAt?: number;
  dtmfHistory: string;
}

export interface SipCallLogEntry {
  id: string;
  direction: SipCallDirection;
  remoteNumber: string;
  remoteName: string;
  status: 'answered' | 'missed' | 'cancelled' | 'completed';
  durationSec: number;
  timestamp: number;
  bridgeChannelId?: string;
}

export interface SipSpeedDial {
  id: string;
  label: string;
  number: string;
  bridgeChannelId?: string;
}

export interface SipState {
  account: SipAccountConfig;
  activeCalls: SipCall[];
  callLog: SipCallLogEntry[];
  speedDials: SipSpeedDial[];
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
  transport: 'opus-webrtc' | 'ws-control' | 'aes67';
  panelProfileId?: PanelProfileId;
  detectedVia?: PanelDetectionSource;
  hardwareModel?: string;
  endpointDetail?: string;
  availableAudioDevices?: HardwareAudioDeviceInfo[];
  hardwarePanelId?: string;
  softwareVersion?: string;
  latestVersion?: string;
  updateStatus?: 'up-to-date' | 'outdated' | 'updating' | 'restarting' | 'error' | 'unknown';
  updateMessage?: string;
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
  panelPageCounts?: Record<string, Partial<Record<PanelProfileId, number>>>; // station -> profile -> page count (default 1)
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
  | { type: 'audio:level'; channelId: string; inputDbfs: number; outputDbfs: number }
  | { type: 'audio:pcm'; sourceId: string; sampleRate: number; pcmBase64: string }
  | { type: 'panel:assign'; channelId: string; label: string; name: string }
  | {
      type: 'panel:update';
      kind: 'sbc-script' | 'esp32-ota';
      targetVersion: string;
      downloadUrl: string;
      sha256: string;
      sizeBytes?: number;
    }
  | { type: 'sip:state'; sip: SipState }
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
      hardwarePanelId?: string;
      softwareVersion?: string;
      availableAudioDevices?: HardwareAudioDeviceInfo[];
    }
  | { type: 'panel:update-status'; status: 'updating' | 'restarting' | 'up-to-date' | 'error'; version?: string; message?: string }
  | { type: 'channel:create'; channel: Omit<IntercomChannel, 'activeTalkerCount' | 'isTransmitting' | 'createdAt'> }
  | { type: 'channel:update'; channelId: string; patch: Partial<IntercomChannel> }
  | { type: 'channel:delete'; channelId: string }
  | { type: 'dsp:set'; channelId: string; dsp: SourceDspConfig }
  | { type: 'dsp:reset'; channelId: string }
  | { type: 'engine:setDebug'; enabled: boolean }
  | { type: 'engine:clearLogs'; kind: 'overload' | 'debug' | 'all' }
  | { type: 'crosspoint:set'; sourceId: string; destId: string; gainDb?: number; muted?: boolean; active?: boolean; mode?: CrosspointMode; dimDb?: number; ifbPriority?: IfbPriority }
  | { type: 'ifb:configure'; channelId: string; defaultSourceId?: string; dimDb?: number; sourcePriorities?: Record<string, IfbPriority> }
  | { type: 'crosspoint:talk'; sourceId: string; destId: string; active: boolean }
  | { type: 'crosspoint:clear'; sourceId: string; destId: string }
  | { type: 'panel:setKey'; panelId: string; key: PanelKeyConfig; profileId?: PanelProfileId }
  | { type: 'panel:setLayout'; panelId: string; profileId: PanelProfileId; keys: PanelKeyConfig[]; encoderConfig?: Record<string, string>; pageCount?: number }
  | { type: 'panel:setPageCount'; panelId: string; profileId: PanelProfileId; pageCount: number }
  | { type: 'panel:setProfile'; panelId: string; profileId: PanelProfileId }
  | { type: 'panel:setHardwareAudio'; panelId: string; hardwareAudio: HardwareAudioConfig; autoConfigureServer?: boolean }
  | { type: 'panel:setMasterVolume'; panelId: string; volumePct: number }
  | { type: 'panel:resetLayout'; panelId: string; profileId: PanelProfileId }
  | { type: 'sip:call'; number: string; bridgeChannelId?: string; originPanelId?: string }
  | { type: 'sip:hangup'; callId?: string }
  | { type: 'sip:dtmf'; callId: string; digit: string }
  | { type: 'auth:token'; token: string | null }
  | { type: 'audio:chime'; sourceId: string; destId: string; freqHz?: number }
  | { type: 'audio:level'; channelId: string; inputDbfs: number; outputDbfs?: number }
  | { type: 'audio:pcm'; sourceId: string; sampleRate: number; pcmBase64: string }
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

function stripCrlf(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateSdp(ch: IntercomChannel): string {
  const multicast = stripCrlf(ch.aes67Multicast || '239.69.1.10');
  const port = Math.max(1024, Math.min(65535, Math.round(ch.aes67Port || 5004)));
  const ptime = ch.aes67PtimeMs || 1;
  const channels = ch.aes67Channels === 2 ? 2 : 1;
  const domain = Math.max(0, Math.min(127, Math.round(ch.ptpDomain ?? 0)));
  const sessionId = Math.floor(ch.createdAt / 1000) || 1734567890;
  const payloadType = 97;
  const safeLabel = stripCrlf(ch.label);
  const safeName = stripCrlf(ch.name);

  return [
    'v=0',
    `o=- ${sessionId} ${sessionId} IN IP4 10.20.0.10`,
    `s=Korsak ${safeLabel} (${safeName})`,
    `i=AES67 Intercom ${stripCrlf(ch.type.toUpperCase())} Stream`,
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
  const rtspPort = Math.max(1024, Math.min(65535, Math.round(ch.ravennaRtspPort ?? 8080)));
  const sessionSlug = ch.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeLabel = stripCrlf(ch.label);
  const safeName = stripCrlf(ch.name);
  const safeMcast = stripCrlf(ch.aes67Multicast || '239.69.1.10');
  const safeAesPort = Math.max(1024, Math.min(65535, Math.round(ch.aes67Port || 5004)));
  const safeChCount = ch.aes67Channels === 2 ? 2 : 1;
  const safePtime = ch.aes67PtimeMs || 1;
  const safeDomain = Math.max(0, Math.min(127, Math.round(ch.ptpDomain ?? 0)));
  const rtspUrl = `rtsp://${hostIp}:${rtspPort}/by-name/${encodeURIComponent(safeLabel)}`;
  return {
    protocol: 'RAVENNA (mDNS / DNS-SD + RTSP)',
    mdnsMulticast: '224.0.0.251:5353',
    instanceName: `Korsak ${safeLabel}`,
    serviceType: '_rtsp._tcp.local',
    subtype: '_ravenna_session._sub._rtsp._tcp.local',
    hostTarget: hostName,
    hostIp,
    rtspPort,
    rtspUrl,
    enabled: ch.ravennaEnabled ?? true,
    txtRecords: [
      'txtvers=1',
      `name=Korsak ${safeLabel}`,
      `info=${safeName}`,
      `type=audio`,
      `codec=L24/48000/${safeChCount}`,
      `ptime=${safePtime}`,
      `mcast=${safeMcast}:${safeAesPort}`,
      `ptp=IEEE1588-2008:00-1B-21-FF-FE-AA-BB-01:${safeDomain}`,
      `uri=/by-name/${sessionSlug}`,
    ],
    avahiServiceXml: `<?xml version="1.0" standalone="no"?>
<!DOCTYPE service-group SYSTEM "avahi-service.dtd">
<service-group>
  <name>Korsak ${escapeXml(safeLabel)}</name>
  <service>
    <type>_rtsp._tcp</type>
    <subtype>_ravenna_session._sub._rtsp._tcp</subtype>
    <port>${rtspPort}</port>
    <txt-record>txtvers=1</txt-record>
    <txt-record>codec=L24/48000/${safeChCount}</txt-record>
    <txt-record>ptime=${escapeXml(String(safePtime))}</txt-record>
    <txt-record>mcast=${escapeXml(safeMcast)}:${safeAesPort}</txt-record>
  </service>
</service-group>`,
  };
}

export type NetworkFlowProtocol = 'sap' | 'ravenna' | 'nmos';

export interface NmosServerConfig {
  enabled: boolean;
  registryUrl: string;
  queryUrl: string;
  nodeLabel: string;
  apiVersion: 'v1.3' | 'v1.2';
  heartbeatIntervalSec: number;
  autoRegister: boolean;
  nodeId: string;
  deviceId: string;
  lastRegisteredAt: number | null;
  lastHeartbeatAt: number | null;
  lastStatus: 'idle' | 'registered' | 'error';
  lastError: string | null;
  registeredCount: number;
}

export interface DiscoveredNetworkFlow {
  id: string;
  label: string;
  description: string;
  protocol: NetworkFlowProtocol;
  origin: string;
  multicastIp: string;
  rtpPort: number;
  format: string;
  channels: 1 | 2;
  ptimeMs: number;
  ptpDomain: number;
  sdp?: string;
  rtspUrl?: string;
  nmosSenderId?: string;
  nmosFlowId?: string;
  sourceChannelId?: string;
  sourceKind: 'local-engine' | 'nmos-registry' | 'manual';
  discoveredAt: number;
}

/** Deterministic RFC 4122-shaped UUID derived from a string seed (stable across restarts). */
export function deriveNmosUuid(seed: string): string {
  const clean = seed.trim().toLowerCase();
  const h = [0x811c9dc5, 0x9e3779b1, 0x85ebca6b, 0xc2b2ae35];
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    h[0] = Math.imul(h[0] ^ c, 0x01000193) >>> 0;
    h[1] = Math.imul(h[1] ^ (c + i), 0x85ebca6b) >>> 0;
    h[2] = Math.imul(h[2] ^ (c * 31 + i), 0xc2b2ae35) >>> 0;
    h[3] = Math.imul(h[3] ^ (c + i * 17), 0x27d4eb2d) >>> 0;
  }
  const hex = h.map((v) => v.toString(16).padStart(8, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function buildNmosResourceBundle(
  channels: IntercomChannel[],
  config: NmosServerConfig,
  hostIp = '10.20.0.10',
  controlPort = 3000
) {
  const nowSec = Math.floor(Date.now() / 1000);
  const version = `${nowSec}:000000000`;
  const apiVer = config.apiVersion;
  const nodeLabel = stripCrlf(config.nodeLabel || 'Korsak Intercom Core');
  const nodeId = config.nodeId || deriveNmosUuid(`korsak:node:${nodeLabel}`);
  const deviceId = config.deviceId || deriveNmosUuid(`korsak:device:${nodeLabel}`);

  const activeChannels = channels.filter(
    (c) => (c.transport === 'aes67' || Boolean(c.aes67Multicast)) && c.nmosEnabled !== false
  );

  const sources: Record<string, unknown>[] = [];
  const flows: Record<string, unknown>[] = [];
  const senders: Record<string, unknown>[] = [];
  const receivers: Record<string, unknown>[] = [];

  for (const ch of activeChannels) {
    const safeLabel = stripCrlf(ch.label);
    const safeName = stripCrlf(ch.name);
    const sourceId = deriveNmosUuid(`korsak:source:${ch.id}`);
    const flowId = deriveNmosUuid(`korsak:flow:${ch.id}`);
    const senderId = ch.nmosSenderId || deriveNmosUuid(`korsak:sender:${ch.id}`);
    const receiverId = ch.nmosReceiverId || deriveNmosUuid(`korsak:receiver:${ch.id}`);
    const chCount = ch.aes67Channels === 2 ? 2 : 1;
    const mcast = stripCrlf(ch.aes67Multicast || '239.69.1.10');
    const port = Math.max(1024, Math.min(65535, Math.round(ch.aes67Port || 5004)));

    sources.push({
      id: sourceId,
      version,
      label: `${safeLabel} Source`,
      description: `${safeName} intercom audio source`,
      format: 'urn:x-nmos:format:audio',
      caps: {},
      tags: { korsak_channel_id: [ch.id], channel_type: [ch.type] },
      device_id: deviceId,
      parents: [],
      clock_name: 'clk0',
      channels: Array.from({ length: chCount }, (_, i) => ({
        label: chCount === 1 ? 'Mono' : i === 0 ? 'Left' : 'Right',
        symbol: chCount === 1 ? 'M' : i === 0 ? 'L' : 'R',
      })),
    });

    flows.push({
      id: flowId,
      version,
      label: `${safeLabel} Flow`,
      description: `L24/48000/${chCount} AES67 flow (${mcast}:${port})`,
      format: 'urn:x-nmos:format:audio',
      tags: { korsak_channel_id: [ch.id] },
      source_id: sourceId,
      device_id: deviceId,
      parents: [],
      media_type: 'audio/L24',
      sample_rate: { numerator: 48000 },
      bit_depth: 24,
    });

    senders.push({
      id: senderId,
      version,
      label: `${safeLabel} TX`,
      description: `${safeName} AES67 Sender`,
      flow_id: flowId,
      transport: 'urn:x-nmos:transport:rtp.mcast',
      device_id: deviceId,
      manifest_href: `http://${hostIp}:${controlPort}/api/sdp/${encodeURIComponent(ch.id)}`,
      interface_bindings: ['eth0'],
      subscription: { receiver_id: null, active: true },
      tags: { korsak_channel_id: [ch.id], multicast: [`${mcast}:${port}`] },
    });

    receivers.push({
      id: receiverId,
      version,
      label: `${safeLabel} RX`,
      description: `${safeName} Intercom Input Receiver`,
      format: 'urn:x-nmos:format:audio',
      caps: { media_types: ['audio/L24'] },
      transport: 'urn:x-nmos:transport:rtp.mcast',
      device_id: deviceId,
      interface_bindings: ['eth0'],
      subscription: {
        sender_id: ch.patchedInputFlowId ? deriveNmosUuid(`korsak:patch:${ch.patchedInputFlowId}`) : null,
        active: Boolean(ch.patchedInputFlowId),
      },
      tags: {
        korsak_channel_id: [ch.id],
        patched_label: ch.patchedInputLabel ? [ch.patchedInputLabel] : [],
      },
    });
  }

  const node = {
    id: nodeId,
    version,
    label: nodeLabel,
    description: 'Korsak Linux Intercom Engine (AES67 / SAP / Ravenna / NMOS)',
    href: `http://${hostIp}:${controlPort}/`,
    hostname: 'korsak-core.local',
    caps: {},
    tags: { role: ['intercom'], engine: ['korsak'] },
    api: {
      versions: [apiVer],
      endpoints: [{ host: hostIp, port: controlPort, protocol: 'http' }],
    },
    services: [
      { href: `http://${hostIp}:${controlPort}/api/ravenna/sessions`, type: 'urn:x-korsak:service:ravenna' },
    ],
    clocks: [{ name: 'clk0', ref_type: 'ptp', trace: false, version: 'IEEE1588-2008', gmid: '00-1b-21-ff-fe-aa-bb-01', locked: true }],
    interfaces: [{ name: 'eth0', chassis_id: null, port_id: '00-1b-21-aa-bb-01' }],
  };

  const device = {
    id: deviceId,
    version,
    label: `${nodeLabel} Matrix`,
    description: 'Variable-level crosspoint intercom matrix device',
    type: 'urn:x-nmos:device:generic',
    node_id: nodeId,
    senders: senders.map((s) => s.id as string),
    receivers: receivers.map((r) => r.id as string),
    controls: [
      { href: `http://${hostIp}:${controlPort}/api/nmos/resources`, type: 'urn:x-nmos:control:sr-ctrl/v1.1' },
    ],
    tags: {},
  };

  return { node, device, sources, flows, senders, receivers };
}

export function generateIs05PatchPayload(params: {
  receiverId: string;
  senderId: string | null;
  multicastIp?: string;
  rtpPort?: number;
  sdp?: string;
  masterEnable: boolean;
}) {
  return {
    receiverId: params.receiverId,
    endpoint: `/x-nmos/connection/v1.1/single/receivers/${params.receiverId}/staged`,
    body: {
      sender_id: params.senderId,
      master_enable: params.masterEnable,
      activation: {
        mode: 'activate_immediate',
      },
      transport_file: {
        data: params.sdp || null,
        type: params.sdp ? 'application/sdp' : null,
      },
      transport_params: [
        {
          destination_port: params.rtpPort ?? 5004,
          multicast_ip: params.multicastIp ?? null,
          rtp_enabled: params.masterEnable,
        },
      ],
    },
  };
}

export interface Aes67DaemonConfig {
  enabled: boolean;
  baseUrl: string;
  autoSyncFlows: boolean;
  lastStatus: 'idle' | 'connected' | 'error';
  lastSyncAt: number | null;
  lastError: string | null;
  remoteSourceCount: number;
  remoteSinkCount: number;
  daemonVersion?: string;
}

export interface MdnsDiscoveryConfig {
  enabled: boolean;
  autoAddPanels: boolean;
  advertiseServer: boolean;
  serviceName: string;
  browseIntervalSec: number;
}

export interface DiscoveredPanel {
  id: string;
  instanceName: string;
  label: string;
  name: string;
  profileId: PanelProfileId;
  host: string;
  port: number;
  transport: TransportType;
  source: 'mdns' | 'announce';
  status: 'discovered' | 'auto-added' | 'linked';
  channelId?: string;
  lastSeenAt: number;
}

export interface MdnsStatus {
  config: MdnsDiscoveryConfig;
  socketBound: boolean;
  multicastAddress: string;
  port: number;
  serverServiceType: string;
  panelServiceType: string;
  serverHost: string;
  serverPort: number;
  lastScanAt: number | null;
  lastError: string | null;
  discoveredPanels: DiscoveredPanel[];
}

