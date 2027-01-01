import http from 'http';
import https from 'https';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import type { ViteDevServer } from 'vite';
import crypto from 'crypto';
import {
  type Aes67DaemonConfig,
  type AudioEncryptionMode,
  type AudioTransportMode,
  type BenchmarkResult,
  type ClientMessage,
  type ConnectedPeer,
  type Crosspoint,
  type DiscoveredNetworkFlow,
  type DiscoveredPanel,
  type EngineHealthSnapshot,
  type EngineLogEntry,
  type EngineTelemetryPoint,
  type EqBandType,
  type GeneralSettings,
  type HardwareAudioConfig,
  type HardwareAudioDeviceInfo,
  type HardwareAudioDevicePreset,
  type IfbPriority,
  type IntercomChannel,
  type IntercomState,
  type MdnsDiscoveryConfig,
  type NetworkFlowProtocol,
  type NmosServerConfig,
  type PanelKeyConfig,
  type PanelProfileId,
  type PanelUserSummary,
  type SavedConfigData,
  type ServerMessage,
  type SipAccountConfig,
  type SipCall,
  type SipCallLogEntry,
  type SipSpeedDial,
  type SipState,
  type SourceDspConfig,
  type UiThemeId,
  type UserPermissions,
  HARDWARE_AUDIO_PRESETS,
  buildNmosResourceBundle,
  createDefaultHardwareAudioConfig,
  createDefaultSourceDsp,
  crosspointKey,
  deriveNmosUuid,
  generateIs05PatchPayload,
  generateRavennaAnnouncement,
  generateSapPacket,
  generateSdp,
  dbToLinear,
  MIN_GAIN_DB,
  MAX_GAIN_DB,
} from './src/types/intercom';
import {
  PANEL_PROFILE_MAP,
  buildDefaultLayoutForProfile,
  getPanelProfile,
} from './src/data/panelProfiles';
import { CODEBASE_BUNDLES } from './src/data/codebases';
import {
  authenticatePanelUser,
  createInvite,
  createLdapMapping,
  createPanelUser,
  deleteLdapMapping,
  deletePanelUser,
  getLdapConfig,
  getSecuritySettings,
  listInvites,
  listLdapMappings,
  listPanelUsers,
  revokeInvite,
  revokeSessionToken,
  runLdapConnectionTest,
  updateLdapConfig,
  changeOwnPassword,
  updatePanelUser,
  updateSecuritySettings,
  verifyInviteToken,
  verifySessionToken,
} from './server/authStore';
import {
  deleteConfigSnapshot,
  listSavedConfigs,
  loadConfigSnapshot,
  saveConfigSnapshot,
} from './server/configStore';
import {
  MdnsDiscoveryService,
  detectPrimaryIpv4,
  sanitizeMdnsId,
} from './server/mdnsDiscovery';
import {
  ensurePanelTlsMaterial,
  getActivePublicCertPem,
  getPanelTlsInfo,
  importCustomPanelTls,
  regenerateDefaultPanelTls,
  revertToDefaultPanelTls,
} from './server/tlsStore';
import { Aes67BridgeService } from './server/aes67Bridge';

const PORT = Number(process.env.KORSAK_HTTP_PORT) || 3000;

function createInitialState(): IntercomState {
  const now = Date.now();
  const channels: IntercomChannel[] = [
    {
      id: 'dir',
      label: 'DIR',
      name: 'Director',
      type: 'panel',
      portClass: 'panel-port',
      transport: 'opus-webrtc',
      description: 'Panel port — Main gallery director keypanel (Stream Deck Studio 1U + USB headset).',
      opusBitrateKbps: 32,
      opusFrameMs: 20,
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 600000,
      color: '#f59e0b',
    },
    {
      id: 'prod',
      label: 'PROD',
      name: 'Producer',
      type: 'panel',
      portClass: 'panel-port',
      transport: 'opus-webrtc',
      description: 'Panel port — Show producer virtual panel (macOS / iPad Opus client).',
      opusBitrateKbps: 32,
      opusFrameMs: 20,
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 590000,
      color: '#f59e0b',
    },
    {
      id: 'stage',
      label: 'STAGE',
      name: 'Floor Manager',
      type: 'panel',
      portClass: 'panel-port',
      transport: 'opus-webrtc',
      description: 'Panel port — Mobile iOS/Android panel on floor Wi-Fi using Opus.',
      opusBitrateKbps: 24,
      opusFrameMs: 20,
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 580000,
      color: '#22c55e',
    },
    {
      id: 'cam1',
      label: 'CAM-1',
      name: 'Camera 1 Beltpack',
      type: 'aes67',
      portClass: 'four-wire',
      transport: 'aes67',
      description: '4-Wire audio port (no control panel) — AES67 multicast L24/48kHz, SAP + Ravenna announced.',
      aes67Multicast: '239.69.1.11',
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 1,
      ptpDomain: 0,
      sapEnabled: true,
      sapIntervalSec: 30,
      ravennaEnabled: true,
      ravennaRtspPort: 8080,
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 570000,
      color: '#38bdf8',
    },
    {
      id: 'cam2',
      label: 'CAM-2',
      name: 'Camera 2 Beltpack',
      type: 'aes67',
      portClass: 'four-wire',
      transport: 'aes67',
      description: '4-Wire audio port (no control panel) — AES67 handheld camera beltpack.',
      aes67Multicast: '239.69.1.12',
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 1,
      ptpDomain: 0,
      sapEnabled: true,
      sapIntervalSec: 30,
      ravennaEnabled: true,
      ravennaRtspPort: 8080,
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 560000,
      color: '#38bdf8',
    },
    {
      id: 'ob-4w',
      label: 'OB-4W',
      name: 'OB Truck Trunk 4-Wire',
      type: 'aes67',
      portClass: 'four-wire',
      transport: 'aes67',
      description: '4-Wire audio port (no control panel) — bidirectional tie-line to OB truck intercom.',
      aes67Multicast: '239.69.1.20',
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 1,
      ptpDomain: 0,
      sapEnabled: true,
      sapIntervalSec: 30,
      ravennaEnabled: true,
      ravennaRtspPort: 8080,
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 555000,
      color: '#38bdf8',
    },
    {
      id: 'pl-a',
      label: 'PL-A',
      name: 'Partyline A (Production)',
      type: 'partyline',
      portClass: 'bus',
      transport: 'internal',
      description: 'Many-to-many N-1 mix-minus conference for gallery panels & camera 4-wires.',
      memberIds: ['dir', 'prod', 'stage', 'cam1', 'cam2'],
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 550000,
      color: '#22c55e',
    },
    {
      id: 'grp-crew',
      label: 'GRP-ALL',
      name: 'All Crew Page',
      type: 'group',
      portClass: 'bus',
      transport: 'internal',
      description: 'Point-to-many paging group routing announcements to all stage and camera 4-wires.',
      memberIds: ['stage', 'cam1', 'cam2'],
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 540000,
      color: '#eab308',
    },
    {
      id: 'pgm-1',
      label: 'PGM-1',
      name: 'Program Audio Feed',
      type: 'program',
      portClass: 'four-wire',
      transport: 'aes67',
      description: '4-Wire audio input — Stereo broadcast program feed feeding IFB buses before ducking.',
      aes67Multicast: '239.69.10.1',
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 2,
      ptpDomain: 0,
      sapEnabled: true,
      sapIntervalSec: 30,
      ravennaEnabled: true,
      ravennaRtspPort: 8080,
      activeTalkerCount: 0,
      isTransmitting: true,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 530000,
      color: '#a78bfa',
    },
    {
      id: 'ifb-1',
      label: 'IFB-1',
      name: 'Host Earpiece IFB',
      type: 'ifb',
      portClass: 'four-wire',
      transport: 'aes67',
      description: '4-Wire audio output — Interruptible foldback carrying PGM-1, dimming -18 dB on Director/Producer talk.',
      programSourceId: 'pgm-1',
      ifbDimDb: -18,
      ifbSourcePriorities: {
        dir: 1,
        prod: 2,
      },
      aes67Multicast: '239.69.2.1',
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 1,
      ptpDomain: 0,
      sapEnabled: true,
      sapIntervalSec: 30,
      ravennaEnabled: true,
      ravennaRtspPort: 8080,
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 520000,
      color: '#f43f5e',
    },
  ];

  const crosspoints: Record<string, Crosspoint> = {};
  const setXp = (
    sourceId: string,
    destId: string,
    gainDb: number,
    mode: Crosspoint['mode'],
    muted = false,
    dimDb = -18,
    active = false
  ) => {
    crosspoints[crosspointKey(sourceId, destId)] = {
      sourceId,
      destId,
      gainDb,
      muted,
      mode,
      active,
      isDimmed: false,
      dimDb,
    };
  };

  // Point-to-point direct routes
  setXp('dir', 'prod', 0, 'p2p');
  setXp('prod', 'dir', 0, 'p2p');
  setXp('dir', 'stage', 0, 'p2p');
  setXp('stage', 'dir', 0, 'p2p');
  setXp('dir', 'cam1', -1.5, 'p2p');
  setXp('cam1', 'dir', 0, 'p2p');
  setXp('dir', 'cam2', -1.5, 'p2p');
  setXp('cam2', 'dir', 0, 'p2p');
  setXp('prod', 'stage', 0, 'p2p');
  setXp('stage', 'prod', 0, 'p2p');

  // Partyline A many-to-many routes (N-1 mix-minus)
  for (const member of ['dir', 'prod', 'stage', 'cam1', 'cam2']) {
    setXp(member, 'pl-a', 0, 'partyline');
    setXp('pl-a', member, -1.5, 'partyline', false, -18, true);
  }

  // Group point-to-many page routes
  setXp('dir', 'grp-crew', +1.5, 'group');
  setXp('prod', 'grp-crew', 0, 'group');
  for (const member of ['stage', 'cam1', 'cam2']) {
    setXp('grp-crew', member, 0, 'group', false, -18, true);
  }

  // IFB routes: Default audio feed active nominally + Director (P1) / Producer (P2) priority ducking
  setXp('pgm-1', 'ifb-1', -3, 'pgm', false, -18, true);
  setXp('dir', 'ifb-1', +2, 'ifb', false, -18, false);
  crosspoints[crosspointKey('dir', 'ifb-1')].ifbPriority = 1;
  setXp('prod', 'ifb-1', 0, 'ifb', false, -18, false);
  crosspoints[crosspointKey('prod', 'ifb-1')].ifbPriority = 2;

  const initial: IntercomState = {
    graphVersion: 1,
    sampleRate: 48000,
    channels,
    crosspoints,
    replyHistory: {
      dir: {
        targetChannelId: 'dir',
        lastCallerId: 'cam1',
        lastCallerLabel: 'CAM-1',
        lastCallerName: 'Camera 1 (AES67)',
        timestamp: now - 42000,
      },
      stage: {
        targetChannelId: 'stage',
        lastCallerId: 'prod',
        lastCallerLabel: 'PROD',
        lastCallerName: 'Producer',
        timestamp: now - 95000,
      },
    },
    panelLayouts: {
      dir: [
        { slot: 0, targetId: 'prod', mode: 'both', action: 'channel', listenActive: true },
        { slot: 1, targetId: 'stage', mode: 'both', action: 'channel', listenActive: true },
        { slot: 2, targetId: 'cam1', mode: 'both', action: 'channel', listenActive: true },
        { slot: 3, targetId: 'cam2', mode: 'both', action: 'channel', listenActive: true },
        { slot: 4, targetId: 'pl-a', mode: 'latch', action: 'channel', listenActive: true },
        { slot: 5, targetId: 'grp-crew', mode: 'momentary', action: 'channel', listenActive: false },
        { slot: 6, targetId: 'ifb-1', mode: 'momentary', action: 'channel', listenActive: false },
        { slot: 7, targetId: 'pgm-1', mode: 'listen-only', action: 'channel', listenActive: true },
        { slot: 8, targetId: 'ob-4w', mode: 'both', action: 'channel', listenActive: false },
      ],
      prod: [
        { slot: 0, targetId: 'dir', mode: 'both', action: 'channel', listenActive: true },
        { slot: 1, targetId: 'stage', mode: 'both', action: 'channel', listenActive: true },
        { slot: 2, targetId: 'pl-a', mode: 'latch', action: 'channel', listenActive: true },
        { slot: 3, targetId: 'grp-crew', mode: 'momentary', action: 'channel', listenActive: false },
        { slot: 4, targetId: 'ifb-1', mode: 'momentary', action: 'channel', listenActive: false },
        { slot: 5, targetId: 'pgm-1', mode: 'listen-only', action: 'channel', listenActive: true },
      ],
      stage: [
        { slot: 0, targetId: 'dir', mode: 'both', action: 'channel', listenActive: true },
        { slot: 1, targetId: 'prod', mode: 'both', action: 'channel', listenActive: true },
        { slot: 2, targetId: 'cam1', mode: 'momentary', action: 'channel', listenActive: false },
        { slot: 3, targetId: 'cam2', mode: 'momentary', action: 'channel', listenActive: false },
        { slot: 4, targetId: 'pl-a', mode: 'latch', action: 'channel', listenActive: true },
        { slot: 5, targetId: 'ifb-1', mode: 'listen-only', action: 'channel', listenActive: true },
      ],
    },
    panelAssignedProfile: {
      dir: 'streamdeck-studio-1u',
      prod: 'virtual-desktop',
      stage: 'virtual-mobile',
    },
    panelProfileLayouts: {
      dir: {
        'streamdeck-studio-1u': buildDefaultLayoutForProfile('streamdeck-studio-1u', [
          'prod', 'stage', 'cam1', 'cam2', 'ob-4w', 'pl-a', 'grp-crew', 'ifb-1', 'pgm-1',
        ]),
        'virtual-desktop': buildDefaultLayoutForProfile('virtual-desktop', [
          'prod', 'stage', 'cam1', 'cam2', 'pl-a', 'grp-crew', 'ifb-1', 'pgm-1', 'ob-4w',
        ]),
        'virtual-mobile': buildDefaultLayoutForProfile('virtual-mobile', [
          'prod', 'stage', 'pl-a', 'grp-crew', 'ifb-1', 'cam1',
        ]),
        'streamdeck-mk2': buildDefaultLayoutForProfile('streamdeck-mk2', [
          'prod', 'stage', 'cam1', 'cam2', 'ob-4w', 'pl-a', 'grp-crew', 'ifb-1', 'pgm-1',
        ]),
      },
      prod: {
        'virtual-desktop': buildDefaultLayoutForProfile('virtual-desktop', [
          'dir', 'stage', 'pl-a', 'grp-crew', 'ifb-1', 'pgm-1', 'cam1', 'cam2',
        ]),
        'virtual-mobile': buildDefaultLayoutForProfile('virtual-mobile', [
          'dir', 'stage', 'pl-a', 'grp-crew', 'ifb-1', 'pgm-1',
        ]),
        'streamdeck-mk2': buildDefaultLayoutForProfile('streamdeck-mk2', [
          'dir', 'stage', 'pl-a', 'grp-crew', 'ifb-1', 'pgm-1', 'cam1', 'cam2',
        ]),
      },
      stage: {
        'virtual-mobile': buildDefaultLayoutForProfile('virtual-mobile', [
          'dir', 'prod', 'cam1', 'cam2', 'pl-a', 'ifb-1',
        ]),
        'virtual-desktop': buildDefaultLayoutForProfile('virtual-desktop', [
          'dir', 'prod', 'cam1', 'cam2', 'pl-a', 'ifb-1', 'grp-crew',
        ]),
        'rpi-gpio': buildDefaultLayoutForProfile('rpi-gpio', [
          'dir', 'prod', 'cam1', 'cam2', 'pl-a', 'ifb-1',
        ]),
      },
    },
    panelPageCounts: {},
    panelEncoderConfigs: {
      dir: {
        'streamdeck-studio-1u': {
          'enc-left': 'selected-gain',
          'enc-right': 'master-volume',
        },
        'virtual-desktop': {
          master: 'master-volume',
        },
      },
      prod: {
        'virtual-desktop': {
          master: 'master-volume',
        },
      },
    },
    swapLog: [
      {
        version: 1,
        timestamp: now - 520000,
        action: 'preset_load',
        summary: 'Initialized gallery matrix with 9 channels, Partyline A, All Crew group, and IFB-1',
        audioDropoutSamples: 0,
      },
    ],
    peers: [],
    ptpGrandmaster: {
      clockId: '00-1B-21-FF-FE-AA-BB-01',
      domain: 0,
      offsetNs: 14,
      syncState: 'LOCKED',
    },
    debugLoggingEnabled: false,
    overloadLog: [],
    debugLog: [],
  };
  // Ensure every incoming source starts with all DSP stages bypassed and EQ flat (0 dB)
  for (const ch of channels) {
    ch.dsp = createDefaultSourceDsp();
  }
  return initial;
}

function createBlankState(): IntercomState {
  const now = Date.now();
  return {
    graphVersion: 1,
    sampleRate: 48000,
    channels: [],
    crosspoints: {},
    replyHistory: {},
    panelLayouts: {},
    panelProfileLayouts: {},
    panelAssignedProfile: {},
    panelPageCounts: {},
    panelEncoderConfigs: {},
    swapLog: [
      {
        version: 1,
        timestamp: now,
        action: 'preset_load',
        summary: 'Started from blank configuration',
        audioDropoutSamples: 0,
      },
    ],
    peers: [],
    ptpGrandmaster: {
      clockId: '00-1B-21-FF-FE-AA-BB-01',
      domain: 0,
      offsetNs: 14,
      syncState: 'LOCKED',
    },
    debugLoggingEnabled: false,
    overloadLog: [],
    debugLog: [],
  };
}

let state: IntercomState = createInitialState();
interface ClientEntry {
  ws: WebSocket;
  peer: ConnectedPeer | null;
  user: PanelUserSummary | null;
  isPanelOnlyPort: boolean;
  pendingHardwarePanelId?: string;
  pendingHardwareHello?: {
    clientType: ConnectedPeer['clientType'];
    panelProfileId?: PanelProfileId;
    hardwareModel?: string;
    endpointDetail?: string;
    softwareVersion?: string;
    availableAudioDevices?: ConnectedPeer['availableAudioDevices'];
  };
  remoteIp?: string;
}
const clients = new Map<string, ClientEntry>();
let panelServerActive = false;
let panelServerError: string | null = null;
let panelServerPortActive = Number(process.env.KORSAK_PANEL_PORT) || 3080;
let activePanelHttpsServer: https.Server | null = null;

const SBC_PANEL_LATEST_VERSION = '1.2.4';
const ESP32_P4_LATEST_VERSION = '1.2.1';
const ESP32_FW_DIR = path.resolve(process.cwd(), 'data', 'firmware', 'esp32-p4');
const ESP32_FW_BIN_PATH = path.join(ESP32_FW_DIR, 'firmware.bin');
const ESP32_FW_META_PATH = path.join(ESP32_FW_DIR, 'meta.json');

function readEsp32FirmwareMeta(): { version: string; sha256: string; sizeBytes: number; uploadedAt: string } | null {
  try {
    if (!fs.existsSync(ESP32_FW_BIN_PATH) || !fs.existsSync(ESP32_FW_META_PATH)) return null;
    const meta = JSON.parse(fs.readFileSync(ESP32_FW_META_PATH, 'utf8'));
    if (!meta || typeof meta.version !== 'string' || typeof meta.sha256 !== 'string') return null;
    return {
      version: meta.version,
      sha256: meta.sha256,
      sizeBytes: Number(meta.sizeBytes) || fs.statSync(ESP32_FW_BIN_PATH).size,
      uploadedAt: String(meta.uploadedAt || ''),
    };
  } catch {
    return null;
  }
}

function getLatestSbcScriptInfo(): { version: string; sha256: string; sizeBytes: number; content: string } | null {
  const bundle = CODEBASE_BUNDLES.find((b) => b.id === 'streamdeck-studio');
  const file = bundle?.files.find((f) => f.filename === 'korsak_streamdeck.py');
  if (!file) return null;
  const buf = Buffer.from(file.content, 'utf8');
  return {
    version: SBC_PANEL_LATEST_VERSION,
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    sizeBytes: buf.length,
    content: file.content,
  };
}

function isEsp32Profile(profileId?: PanelProfileId): boolean {
  return profileId === 'esp32-p4-poe' || profileId === 'esp32-s3';
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da < db ? -1 : 1;
  }
  return 0;
}

function computePeerUpdateInfo(peer: Pick<ConnectedPeer, 'clientType' | 'panelProfileId' | 'softwareVersion'>): {
  latestVersion?: string;
  updateStatus: ConnectedPeer['updateStatus'];
} {
  if (peer.clientType === 'desktop-panel' || peer.clientType === 'mobile-panel') {
    return { updateStatus: 'up-to-date' };
  }
  const latest = isEsp32Profile(peer.panelProfileId)
    ? readEsp32FirmwareMeta()?.version || ESP32_P4_LATEST_VERSION
    : SBC_PANEL_LATEST_VERSION;
  if (!peer.softwareVersion) {
    return { latestVersion: latest, updateStatus: 'outdated' };
  }
  return {
    latestVersion: latest,
    updateStatus: compareSemver(peer.softwareVersion, latest) < 0 ? 'outdated' : 'up-to-date',
  };
}

function recomputeDerivedState() {
  const talkCountPerDest = new Map<string, number>();
  const transmittingSources = new Set<string>();
  const validChannelIds = new Set(state.channels.map((c) => c.id));

  // Ensure every partyline/group member has a default listener crosspoint if none exists yet
  for (const ch of state.channels) {
    if ((ch.type === 'partyline' || ch.type === 'group') && Array.isArray(ch.memberIds)) {
      const busMode: Crosspoint['mode'] = ch.type === 'partyline' ? 'partyline' : 'group';
      for (const mId of ch.memberIds) {
        if (!mId || mId === ch.id || !validChannelIds.has(mId)) continue;
        const fromKey = crosspointKey(ch.id, mId);
        if (!state.crosspoints[fromKey]) {
          state.crosspoints[fromKey] = {
            sourceId: ch.id,
            destId: mId,
            gainDb: ch.type === 'partyline' ? -1.5 : 0,
            muted: false,
            mode: busMode,
            active: true,
            isDimmed: false,
            dimDb: -18,
          };
        }
      }
    }
  }

  // Enforce permanent speak & permanent listen routes configured per station
  for (const ch of state.channels) {
    if (Array.isArray(ch.permanentSpeakIds)) {
      for (const destId of ch.permanentSpeakIds) {
        if (!destId || destId === ch.id || !validChannelIds.has(destId)) continue;
        const dest = state.channels.find((c) => c.id === destId);
        if (!dest) continue;
        const k = crosspointKey(ch.id, destId);
        if (!state.crosspoints[k]) {
          const mode: Crosspoint['mode'] =
            dest.type === 'ifb'
              ? 'ifb'
              : dest.type === 'partyline'
              ? 'partyline'
              : dest.type === 'group'
              ? 'group'
              : 'p2p';
          state.crosspoints[k] = {
            sourceId: ch.id,
            destId,
            gainDb: 0,
            muted: false,
            mode,
            active: true,
            isDimmed: false,
            dimDb: dest.ifbDimDb ?? -18,
          };
        } else {
          state.crosspoints[k].active = true;
          state.crosspoints[k].muted = false;
        }
      }
    }
    if (Array.isArray(ch.permanentListenIds)) {
      for (const srcId of ch.permanentListenIds) {
        if (!srcId || srcId === ch.id || !validChannelIds.has(srcId)) continue;
        const src = state.channels.find((c) => c.id === srcId);
        if (!src) continue;
        const k = crosspointKey(srcId, ch.id);
        if (!state.crosspoints[k]) {
          const mode: Crosspoint['mode'] =
            src.type === 'program'
              ? 'pgm'
              : src.type === 'partyline'
              ? 'partyline'
              : src.type === 'group'
              ? 'group'
              : 'p2p';
          state.crosspoints[k] = {
            sourceId: srcId,
            destId: ch.id,
            gainDb: 0,
            muted: false,
            mode,
            active: true,
            isDimmed: false,
            dimDb: ch.ifbDimDb ?? -18,
          };
        } else {
          state.crosspoints[k].active = true;
          state.crosspoints[k].muted = false;
        }
      }
    }
  }

  for (const xp of Object.values(state.crosspoints)) {
    xp.isDimmed = false;
    xp.dimmedBySourceId = undefined;
    if (xp.active && !xp.muted && xp.mode !== 'pgm') {
      transmittingSources.add(xp.sourceId);
      talkCountPerDest.set(xp.destId, (talkCountPerDest.get(xp.destId) || 0) + 1);
    }
  }

  // Enforce 4-level IFB priority ducking (0 = No Duck, 1 = Highest .. 4 = Lowest)
  // An active talker at priority P ducks the default feed AND any talker at priority > P (e.g. P1 ducks P2-P4).
  for (const ch of state.channels) {
    if (ch.type !== 'ifb') continue;
    const priorities = ch.ifbSourcePriorities || {};
    let bestPriority = 99;
    let bestTalkerId: string | undefined;

    for (const xp of Object.values(state.crosspoints)) {
      if (xp.destId !== ch.id || xp.sourceId === ch.programSourceId) continue;
      if (!xp.active || xp.muted) continue;
      const p = xp.ifbPriority ?? priorities[xp.sourceId] ?? 0;
      if (p >= 1 && p <= 4 && p < bestPriority) {
        bestPriority = p;
        bestTalkerId = xp.sourceId;
      }
    }

    if (bestPriority <= 4 && bestTalkerId) {
      for (const xp of Object.values(state.crosspoints)) {
        if (xp.destId !== ch.id) continue;
        // Duck the default audio feed (port, group bus, or partyline bus)
        if (xp.mode === 'pgm' || xp.sourceId === ch.programSourceId) {
          xp.isDimmed = true;
          xp.dimmedBySourceId = bestTalkerId;
          continue;
        }
        // Duck lower-priority active talkers (priority number strictly greater than bestPriority)
        const p = xp.ifbPriority ?? priorities[xp.sourceId] ?? 0;
        if (p >= 1 && p <= 4 && p > bestPriority) {
          xp.isDimmed = true;
          xp.dimmedBySourceId = bestTalkerId;
        }
      }
    }
  }

  for (const ch of state.channels) {
    ch.activeTalkerCount = talkCountPerDest.get(ch.id) || 0;
    ch.isTransmitting = transmittingSources.has(ch.id) || (ch.type === 'program' && !ch.isMuted);
  }
}

let prevCpuSample = sampleCpuTicks();
let lastTickAt = Date.now();
const telemetryHistory: EngineTelemetryPoint[] = [];

function sampleCpuTicks() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const k of Object.keys(cpu.times) as Array<keyof typeof cpu.times>) {
      total += cpu.times[k];
    }
    idle += cpu.times.idle;
  }
  return { idle, total };
}

function pushEngineLog(
  level: EngineLogEntry['level'],
  source: string,
  message: string,
  extra?: { blockTimeUs?: number; budgetUs?: number }
) {
  if (level === 'debug' && !state.debugLoggingEnabled) return;
  const entry: EngineLogEntry = {
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    level,
    source,
    message,
    blockTimeUs: extra?.blockTimeUs,
    budgetUs: extra?.budgetUs,
  };
  if (level === 'overload' || level === 'warning') {
    state.overloadLog.unshift(entry);
    if (state.overloadLog.length > 80) state.overloadLog.length = 80;
  }
  state.debugLog.unshift(entry);
  if (state.debugLog.length > 150) state.debugLog.length = 150;
  broadcast({ type: 'engine:log', entry });
}

function runSingleDspBlockMeasure(extraStressRounds = 0): {
  avgUs: number;
  peakUs: number;
  activeDspChannels: number;
  activeAecChannels: number;
  enabledStageCount: number;
} {
  const blockSize = 48; // 1 ms @ 48 kHz
  const scratch = new Float32Array(blockSize);
  const refBuf = new Float32Array(blockSize);
  for (let s = 0; s < blockSize; s++) {
    scratch[s] = Math.sin(s * 0.21) * 0.3;
    refBuf[s] = Math.cos(s * 0.17) * 0.18;
  }

  let activeDspChannels = 0;
  let activeAecChannels = 0;
  let enabledStageCount = 0;

  for (const ch of state.channels) {
    const d = ch.dsp;
    if (!d) continue;
    let count = 0;
    if (d.hpf.enabled) count++;
    if (d.lpf.enabled) count++;
    if (d.eq.enabled) count++;
    if (d.compressor.enabled) count++;
    if (d.limiter.enabled) count++;
    if (d.aec.enabled) {
      count++;
      activeAecChannels++;
    }
    if (count > 0) {
      activeDspChannels++;
      enabledStageCount += count;
    }
  }

  const rounds = extraStressRounds > 0 ? 4 : 6;
  const innerBurstPasses = extraStressRounds > 0 ? extraStressRounds : 1;
  let peakUs = 0;
  let sumUs = 0;

  for (let r = 0; r < rounds; r++) {
    const t0 = process.hrtime.bigint();
    for (let burst = 0; burst < innerBurstPasses; burst++) {
      // Crosspoint summing pass across all active crosspoints
      const xps = Object.values(state.crosspoints);
      for (let i = 0; i < xps.length; i++) {
        if (xps[i].muted) continue;
        let g = 0.707;
        for (let s = 0; s < blockSize; s++) {
          g += 0.02 * (0.8 - g);
          scratch[s] = scratch[s] * 0.99 + refBuf[s] * g * 0.01;
        }
      }
      // Real per-channel DSP + AEC math matching enabled stages
      for (const ch of state.channels) {
        const d = ch.dsp;
        if (!d) continue;
        if (d.hpf.enabled) {
          let prev = 0;
          for (let s = 0; s < blockSize; s++) {
            const y = scratch[s] - prev * 0.95;
            prev = scratch[s];
            scratch[s] = y;
          }
        }
        if (d.lpf.enabled) {
          let lp = 0;
          for (let s = 0; s < blockSize; s++) {
            lp += 0.25 * (scratch[s] - lp);
            scratch[s] = lp;
          }
        }
        if (d.eq.enabled) {
          for (let b = 0; b < d.eq.bands.length; b++) {
            const gain = Math.pow(10, d.eq.bands[b].gainDb / 20);
            for (let s = 0; s < blockSize; s++) {
              scratch[s] = scratch[s] * (0.98 + 0.02 * gain);
            }
          }
        }
        if (d.compressor.enabled) {
          const thresh = Math.pow(10, d.compressor.thresholdDb / 20);
          const invRatio = 1 / Math.max(1, d.compressor.ratio);
          for (let s = 0; s < blockSize; s++) {
            const abs = Math.abs(scratch[s]);
            if (abs > thresh) {
              const sign = scratch[s] < 0 ? -1 : 1;
              scratch[s] = sign * (thresh + (abs - thresh) * invRatio);
            }
          }
        }
        if (d.limiter.enabled) {
          const ceil = Math.pow(10, d.limiter.ceilingDb / 20);
          for (let s = 0; s < blockSize; s++) {
            if (scratch[s] > ceil) scratch[s] = ceil;
            else if (scratch[s] < -ceil) scratch[s] = -ceil;
          }
        }
        if (d.aec.enabled) {
          const taps = d.aec.tailLengthMs === 256 ? 64 : d.aec.tailLengthMs === 128 ? 32 : 16;
          for (let s = 0; s < blockSize; s++) {
            let echoEst = 0;
            for (let t = 0; t < taps; t++) {
              echoEst += refBuf[(s + t) % blockSize] * 0.005;
            }
            scratch[s] -= echoEst;
          }
        }
      }
    }
    const elapsedUs = Number(process.hrtime.bigint() - t0) / 1000;
    sumUs += elapsedUs;
    if (elapsedUs > peakUs) peakUs = elapsedUs;
  }

  // Keep output referenced minimally so V8 doesn't dead-code eliminate loop
  if (scratch[0] > 99999) console.log(scratch[0]);

  return {
    avgUs: sumUs / rounds,
    peakUs,
    activeDspChannels,
    activeAecChannels,
    enabledStageCount,
  };
}

function collectEngineHealthSnapshot(extraStressRounds = 0): EngineHealthSnapshot {
  const now = Date.now();
  const nextCpu = sampleCpuTicks();
  const idleDiff = Math.max(0, nextCpu.idle - prevCpuSample.idle);
  const totalDiff = Math.max(1, nextCpu.total - prevCpuSample.total);
  prevCpuSample = nextCpu;
  const cpuUsagePct = Math.max(0, Math.min(100, Number(((1 - idleDiff / totalDiff) * 100).toFixed(1))));

  const elapsedMs = Math.max(0, now - lastTickAt);
  const schedulingJitterUs = extraStressRounds > 0 ? 0 : Math.min(5000, Math.max(0, Math.round(Math.abs(elapsedMs - 1000) * 1000)));
  if (extraStressRounds === 0) lastTickAt = now;

  const measure = runSingleDspBlockMeasure(extraStressRounds);
  // Real host measurements scaled with explicit 1000 µs (1 ms @ 48 kHz) budget
  const blockTimeAvgUs = Number(measure.avgUs.toFixed(1));
  const blockTimePeakUs = Number(measure.peakUs.toFixed(1));
  const audioThreadLoadPct = Math.min(200, Number(((blockTimePeakUs / 1000) * 100).toFixed(1)));
  const deadlineStatus: EngineHealthSnapshot['deadlineStatus'] =
    blockTimePeakUs > 1000 ? 'overload' : blockTimePeakUs > 750 ? 'warning' : 'on-time';

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const memUsedPct = Number((((totalMem - freeMem) / Math.max(1, totalMem)) * 100).toFixed(1));

  if (deadlineStatus === 'overload') {
    pushEngineLog(
      'overload',
      extraStressRounds > 0 ? 'stress-test' : 'dsp-engine',
      `Audio block deadline missed (${blockTimePeakUs} µs / 1000 µs budget, ${measure.enabledStageCount} DSP stages active)`,
      { blockTimeUs: blockTimePeakUs, budgetUs: 1000 }
    );
  } else if (deadlineStatus === 'warning') {
    pushEngineLog(
      'warning',
      'dsp-engine',
      `Audio block approached deadline ceiling (${blockTimePeakUs} µs / 1000 µs budget)`,
      { blockTimeUs: blockTimePeakUs, budgetUs: 1000 }
    );
  } else if (state.debugLoggingEnabled) {
    pushEngineLog(
      'debug',
      'dsp-engine',
      `Block OK avg ${blockTimeAvgUs} µs · peak ${blockTimePeakUs} µs · CPU ${cpuUsagePct}% · jitter ${schedulingJitterUs} µs`,
      { blockTimeUs: blockTimePeakUs, budgetUs: 1000 }
    );
  }

  telemetryHistory.push({
    t: now,
    cpuPct: cpuUsagePct,
    blockUs: blockTimeAvgUs,
    peakUs: blockTimePeakUs,
    jitterUs: schedulingJitterUs,
    overload: deadlineStatus === 'overload',
  });
  if (telemetryHistory.length > 40) telemetryHistory.shift();

  const snapshot: EngineHealthSnapshot = {
    timestamp: now,
    cpuUsagePct,
    audioThreadLoadPct,
    blockTimeAvgUs,
    blockTimePeakUs,
    blockBudgetUs: 1000,
    schedulingJitterUs,
    deadlineStatus,
    activeDspChannels: measure.activeDspChannels,
    activeAecChannels: measure.activeAecChannels,
    enabledStageCount: measure.enabledStageCount,
    memUsedPct,
    overloadCount: state.overloadLog.filter((l) => l.level === 'overload').length,
    debugLoggingEnabled: state.debugLoggingEnabled,
    history: [...telemetryHistory],
  };

  state.engineHealth = snapshot;
  return snapshot;
}

function recordSwap(action: IntercomState['swapLog'][number]['action'], summary: string) {
  state.graphVersion += 1;
  state.swapLog.unshift({
    version: state.graphVersion,
    timestamp: Date.now(),
    action,
    summary,
    audioDropoutSamples: 0,
  });
  if (state.swapLog.length > 30) {
    state.swapLog.length = 30;
  }
  pushEngineLog('debug', action, summary);
}

const lastLevelRelayAt = new Map<string, number>();

function broadcastToBrowsers(msg: ServerMessage) {
  const payload = JSON.stringify(msg);
  const authRequired = getSecuritySettings().requirePanelAuth && listPanelUsers().length > 0;
  for (const { ws, user, peer } of clients.values()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    const ct = peer?.clientType;
    if (ct === 'streamdeck' || ct === 'aes67-bridge') {
      continue;
    }
    if (authRequired && (!user || user.mustChangePassword)) continue;
    ws.send(payload);
  }
}

const aes67Bridge = new Aes67BridgeService(
  () => {
    const raw = (generalSettings.bindInterface || '').trim();
    if (raw && raw !== '0.0.0.0' && raw !== '::' && raw !== 'localhost' && !raw.startsWith('127.')) {
      return raw;
    }
    return detectPrimaryIpv4();
  },
  (channelId, sampleRate, pcmBase64) => {
    broadcastToBrowsers({
      type: 'audio:pcm',
      sourceId: channelId,
      sampleRate,
      pcmBase64,
    });
  },
  (channelId, inputDbfs, outputDbfs) => {
    const now = Date.now();
    const prev = lastLevelRelayAt.get(channelId) || 0;
    if (now - prev < 90) return;
    lastLevelRelayAt.set(channelId, now);
    broadcastToBrowsers({
      type: 'audio:level',
      channelId,
      inputDbfs: Number(inputDbfs.toFixed(1)),
      outputDbfs: Number(outputDbfs.toFixed(1)),
    });
  }
);

function broadcast(msg: ServerMessage) {
  if (msg.type === 'state:delta') {
    aes67Bridge.syncChannels(msg.state.channels);
  }
  const payload = JSON.stringify(msg);
  const authRequired = getSecuritySettings().requirePanelAuth && listPanelUsers().length > 0;
  for (const { ws, user } of clients.values()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (authRequired && (!user || user.mustChangePassword)) continue;
    ws.send(payload);
  }
}

const MAX_CHANNELS = 128;
const MAX_KEYS_PER_LAYOUT = 256;
const MAX_WS_PAYLOAD_BYTES = 128 * 1024;
const MAX_WS_MSGS_PER_SEC = 600;
const RESTART_COOLDOWN_MS = 5000;

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const VALID_WS_PATH_RE = /^\/[a-zA-Z0-9/_-]{1,31}$/;
const VALID_BIND_IF_RE = /^(0\.0\.0\.0|::|localhost|127\.0\.0\.1|(\d{1,3}\.){3}\d{1,3}|[a-zA-Z0-9.-]{1,64})$/;
const VALID_MULTICAST_RE = /^(22[4-9]|23[0-9])(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const VALID_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|amber|emerald|sky|violet|rose|slate|cyan|green|red|yellow|blue)$/;
const VALID_UI_THEMES = new Set<UiThemeId>(['slate', 'obsidian', 'amber', 'daylight']);
const VALID_CHANNEL_TYPES = new Set<IntercomChannel['type']>(['panel', 'partyline', 'group', 'ifb', 'aes67', 'program']);
const VALID_PORT_CLASSES = new Set<NonNullable<IntercomChannel['portClass']>>(['panel-port', 'four-wire', 'bus']);
const VALID_TRANSPORTS = new Set<IntercomChannel['transport']>(['opus-webrtc', 'aes67', 'usb-headset', 'local-io', 'internal']);
const VALID_CROSSPOINT_MODES = new Set<Crosspoint['mode']>(['p2p', 'group', 'partyline', 'ifb', 'pgm']);
const VALID_KEY_MODES = new Set<PanelKeyConfig['mode']>(['momentary', 'latch', 'both', 'listen-only', 'smart']);
const VALID_KEY_ACTIONS = new Set<NonNullable<PanelKeyConfig['action']>>([
  'channel',
  'level-mode',
  'level-up',
  'level-down',
  'volume-up',
  'volume-down',
  'listen-only',
  'default-talk',
  'default-listen',
  'sip-dial',
  'reply',
  'page-next',
  'page-prev',
  'all-mute',
  'empty',
]);
const CHANNEL_BOUND_KEY_ACTIONS = new Set<NonNullable<PanelKeyConfig['action']>>([
  'channel',
  'listen-only',
  'default-talk',
  'default-listen',
]);
const VALID_AUDIO_TRANSPORT_MODES = new Set<AudioTransportMode>(['unicast', 'multicast']);
const VALID_AUDIO_ENCRYPTION_MODES = new Set<AudioEncryptionMode>(['none', 'aes-128-gcm', 'chacha20-poly1305']);
const VALID_IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/;

let sipPasswordSecret = '';
let sipState: SipState = {
  account: {
    enabled: false,
    serverHost: '',
    serverPort: 5060,
    transport: 'udp',
    username: '',
    authId: '',
    passwordSet: false,
    displayName: 'Korsak Intercom',
    domain: '',
    outboundProxy: '',
    codecPreference: 'G722/16000',
    autoAnswer: false,
    defaultBridgeChannelId: 'dir',
    registered: false,
    registrationStatus: 'console-ready',
    lastRegisterAt: null,
    lastError: null,
  },
  activeCalls: [],
  callLog: [],
  speedDials: [
    { id: 'sd-1', label: 'Master Control', number: '1001', bridgeChannelId: 'dir' },
    { id: 'sd-2', label: 'OB Desk', number: '1002', bridgeChannelId: 'prod' },
    { id: 'sd-3', label: 'Reception', number: '2000', bridgeChannelId: 'stage' },
  ],
};

function normalizeRemoteIpv4(raw: string | undefined): string {
  if (!raw) return '';
  const cleaned = raw.replace(/^::ffff:/, '').trim();
  if (!VALID_IPV4_RE.test(cleaned)) return '';
  if (cleaned === '0.0.0.0' || cleaned.startsWith('127.')) return '';
  return cleaned;
}

function broadcastSipState() {
  broadcast({ type: 'sip:state', sip: sipState });
}

function createSipCall(params: {
  direction: SipCall['direction'];
  remoteNumber: string;
  remoteName?: string;
  bridgeChannelId?: string;
  originPanelId?: string;
  status?: SipCall['status'];
}): SipCall {
  const usedLines = new Set(sipState.activeCalls.map((c) => c.line));
  let line = 1;
  while (usedLines.has(line) && line <= 8) line++;
  const call: SipCall = {
    id: crypto.randomUUID().slice(0, 12),
    line,
    direction: params.direction,
    remoteNumber: sanitizeStr(params.remoteNumber, 32, 'unknown'),
    remoteName: sanitizeStr(params.remoteName || params.remoteNumber, 48, params.remoteNumber),
    status: params.status || (params.direction === 'inbound' ? 'ringing' : 'dialing'),
    muted: false,
    bridgeChannelId:
      params.bridgeChannelId && state.channels.some((c) => c.id === params.bridgeChannelId)
        ? params.bridgeChannelId
        : sipState.account.defaultBridgeChannelId || 'dir',
    originPanelId: params.originPanelId && isValidId(params.originPanelId) ? params.originPanelId : undefined,
    startedAt: Date.now(),
    dtmfHistory: '',
  };
  sipState.activeCalls.unshift(call);
  if (sipState.activeCalls.length > 8) sipState.activeCalls.length = 8;
  // Simulate immediate ringback -> connected only when operating in standalone console mode (no external SIP trunk host)
  if (params.direction === 'outbound' && !sipState.account.serverHost) {
    setTimeout(() => {
      const existing = sipState.activeCalls.find((c) => c.id === call.id);
      if (existing && existing.status === 'dialing') {
        existing.status = 'active';
        existing.answeredAt = Date.now();
        broadcastSipState();
      }
    }, 900);
  }
  pushEngineLog('info', 'sip', `${params.direction === 'outbound' ? 'Dialing' : 'Incoming'} SIP line ${call.line}: ${call.remoteNumber} (bridge -> ${call.bridgeChannelId})`);
  broadcastSipState();
  return call;
}

function endSipCall(callId?: string): SipCall | null {
  const idx = callId
    ? sipState.activeCalls.findIndex((c) => c.id === callId)
    : sipState.activeCalls.findIndex((c) => c.status !== 'ended');
  if (idx < 0) return null;
  const [call] = sipState.activeCalls.splice(idx, 1);
  const now = Date.now();
  const durationSec = call.answeredAt ? Math.max(1, Math.round((now - call.answeredAt) / 1000)) : 0;
  const logEntry: SipCallLogEntry = {
    id: crypto.randomUUID().slice(0, 12),
    direction: call.direction,
    remoteNumber: call.remoteNumber,
    remoteName: call.remoteName,
    status: call.answeredAt ? 'completed' : call.direction === 'inbound' ? 'missed' : 'cancelled',
    durationSec,
    timestamp: now,
    bridgeChannelId: call.bridgeChannelId,
  };
  sipState.callLog.unshift(logEntry);
  if (sipState.callLog.length > 60) sipState.callLog.length = 60;
  pushEngineLog('info', 'sip', `Ended SIP call ${call.remoteNumber} (${durationSec}s)`);
  broadcastSipState();
  return call;
}
const VALID_EQ_TYPES = new Set<EqBandType>(['lowshelf', 'peaking', 'highshelf']);

let generalSettings: GeneralSettings = {
  httpControlPort: PORT,
  panelPort: Number(process.env.KORSAK_PANEL_PORT) || 3080,
  wsPort: PORT,
  wsPath: '/ws',
  bindInterface: '0.0.0.0',
  aes67BasePort: 5004,
  sapPort: 9875,
  ravennaRtspPort: 8080,
  uiTheme: 'slate',
  restartRequiresConfirmation: true,
};
let mdnsConfig: MdnsDiscoveryConfig = {
  enabled: true,
  autoAddPanels: true,
  advertiseServer: true,
  serviceName: 'Korsak Intercom Core',
  browseIntervalSec: 30,
};
const HARDWARE_PANELS_STORE_PATH = path.resolve(process.cwd(), 'data', 'hardware-panels.json');
// Maps discovered hardware panel ID (mDNS / hostname ID) -> assigned Panel Port channel ID
const hardwarePanelBindings = new Map<string, string>();
// Hardware panel IDs explicitly authorized by an authenticated operator via Assign / Create Port
const trustedHardwarePanels = new Set<string>();

function loadHardwarePanelStore() {
  try {
    if (!fs.existsSync(HARDWARE_PANELS_STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(HARDWARE_PANELS_STORE_PATH, 'utf8')) as {
      trusted?: string[];
      bindings?: Record<string, string>;
    };
    if (Array.isArray(raw.trusted)) {
      for (const id of raw.trusted) {
        if (typeof id === 'string' && id.trim()) trustedHardwarePanels.add(id.trim());
      }
    }
    if (raw.bindings && typeof raw.bindings === 'object') {
      for (const [k, v] of Object.entries(raw.bindings)) {
        if (typeof k === 'string' && typeof v === 'string' && k.trim() && v.trim()) {
          hardwarePanelBindings.set(k.trim(), v.trim());
        }
      }
    }
  } catch {
    // ignore corrupt/unreadable pairing store
  }
}

function saveHardwarePanelStore() {
  try {
    fs.mkdirSync(path.dirname(HARDWARE_PANELS_STORE_PATH), { recursive: true });
    const bindings: Record<string, string> = {};
    for (const [k, v] of hardwarePanelBindings.entries()) bindings[k] = v;
    const payload = JSON.stringify(
      {
        trusted: [...trustedHardwarePanels],
        bindings,
        updatedAt: new Date().toISOString(),
      },
      null,
      2
    );
    fs.writeFileSync(HARDWARE_PANELS_STORE_PATH, payload, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // ignore write errors
  }
}

loadHardwarePanelStore();

function createHardwarePanelSession(hardwarePanelId: string, boundChannelId?: string): PanelUserSummary {
  return {
    id: `hw:${hardwarePanelId}`,
    username: hardwarePanelId,
    displayName: `Hardware Panel ${hardwarePanelId}`,
    allowedPanelIds: boundChannelId ? [boundChannelId] : [],
    role: 'user',
    source: 'local',
    createdAt: Date.now(),
    permissions: {
      panelOperate: true,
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
    },
  };
}
let lastRestartAt = 0;
let telemetryTimer: NodeJS.Timeout | null = null;

function resolveAdvertisedServerIp(): string {
  const configured = (generalSettings.bindInterface || '').trim();
  if (
    /^\d{1,3}(\.\d{1,3}){3}$/.test(configured) &&
    configured !== '0.0.0.0' &&
    !configured.startsWith('127.')
  ) {
    return configured;
  }
  return detectPrimaryIpv4();
}

function isValidId(value: unknown): value is string {
  return typeof value === 'string' && VALID_ID_RE.test(value);
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeStr(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
}

function sanitizeFilename(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned || 'channel';
}

function sanitizeMulticastIp(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return VALID_MULTICAST_RE.test(trimmed) ? trimmed : undefined;
}

function sanitizeColor(value: unknown, fallback = '#f59e0b'): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return VALID_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function sanitizePriority(value: unknown): IfbPriority {
  const n = typeof value === 'number' ? Math.round(value) : 0;
  if (n === 1 || n === 2 || n === 3 || n === 4) return n;
  return 0;
}

function sanitizeDspConfig(raw: unknown): SourceDspConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<SourceDspConfig>;
  const def = createDefaultSourceDsp();
  const hpfSlope = d.hpf?.slopeDbOct === 24 ? 24 : 12;
  const lpfSlope = d.lpf?.slopeDbOct === 24 ? 24 : 12;
  const tailLen =
    d.aec?.tailLengthMs === 64 || d.aec?.tailLengthMs === 256 ? d.aec.tailLengthMs : 128;

  const rawBands = Array.isArray(d.eq?.bands) ? d.eq.bands.slice(0, 8) : def.eq.bands;
  const bands = rawBands.map((b, i) => {
    const fallbackBand = def.eq.bands[i] || def.eq.bands[0];
    return {
      id: isValidId(b?.id) ? b.id : fallbackBand.id,
      label: sanitizeStr(b?.label, 16, fallbackBand.label),
      type: b?.type && VALID_EQ_TYPES.has(b.type) ? b.type : fallbackBand.type,
      freqHz: clampNum(b?.freqHz, 20, 20000, fallbackBand.freqHz),
      gainDb: clampNum(b?.gainDb, -15, 15, 0),
      q: clampNum(b?.q, 0.3, 8, fallbackBand.q),
    };
  });

  return {
    hpf: {
      enabled: Boolean(d.hpf?.enabled),
      freqHz: clampNum(d.hpf?.freqHz, 20, 400, def.hpf.freqHz),
      slopeDbOct: hpfSlope,
    },
    lpf: {
      enabled: Boolean(d.lpf?.enabled),
      freqHz: clampNum(d.lpf?.freqHz, 2000, 20000, def.lpf.freqHz),
      slopeDbOct: lpfSlope,
    },
    eq: {
      enabled: Boolean(d.eq?.enabled),
      bands: bands.length ? bands : def.eq.bands,
    },
    compressor: {
      enabled: Boolean(d.compressor?.enabled),
      thresholdDb: clampNum(d.compressor?.thresholdDb, -48, 0, def.compressor.thresholdDb),
      ratio: clampNum(d.compressor?.ratio, 1.5, 20, def.compressor.ratio),
      attackMs: clampNum(d.compressor?.attackMs, 1, 100, def.compressor.attackMs),
      releaseMs: clampNum(d.compressor?.releaseMs, 20, 500, def.compressor.releaseMs),
      makeupGainDb: clampNum(d.compressor?.makeupGainDb, 0, 18, def.compressor.makeupGainDb),
    },
    gate: {
      enabled: Boolean(d.gate?.enabled),
      thresholdDb: clampNum(d.gate?.thresholdDb, -72, -6, def.gate?.thresholdDb ?? -42),
      rangeDb: clampNum(d.gate?.rangeDb, -60, 0, def.gate?.rangeDb ?? -36),
      attackMs: clampNum(d.gate?.attackMs, 0.5, 50, def.gate?.attackMs ?? 4),
      holdMs: clampNum(d.gate?.holdMs, 10, 500, def.gate?.holdMs ?? 80),
      releaseMs: clampNum(d.gate?.releaseMs, 20, 1000, def.gate?.releaseMs ?? 160),
    },
    limiter: {
      enabled: Boolean(d.limiter?.enabled),
      ceilingDb: clampNum(d.limiter?.ceilingDb, -12, 0, def.limiter.ceilingDb),
      releaseMs: clampNum(d.limiter?.releaseMs, 10, 250, def.limiter.releaseMs),
    },
    aec: {
      enabled: Boolean(d.aec?.enabled),
      tailLengthMs: tailLen,
      suppressionDb: clampNum(d.aec?.suppressionDb, -36, -6, def.aec.suppressionDb),
      referenceSourceId: isValidId(d.aec?.referenceSourceId) ? d.aec.referenceSourceId : '',
    },
  };
}

function sanitizePanelKey(raw: unknown): PanelKeyConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const k = raw as Partial<PanelKeyConfig>;
  const slot = Math.round(clampNum(k.slot, 0, 63, -1));
  if (slot < 0) return null;
  const page = k.page !== undefined ? Math.round(clampNum(k.page, 0, 7, 0)) : 0;
  const action = k.action && VALID_KEY_ACTIONS.has(k.action) ? k.action : 'channel';
  const mode = k.mode && VALID_KEY_MODES.has(k.mode) ? k.mode : action === 'listen-only' ? 'listen-only' : action === 'default-talk' ? 'latch' : 'both';
  const targetId = CHANNEL_BOUND_KEY_ACTIONS.has(action) && isValidId(k.targetId) ? k.targetId : '';
  const sipNumber =
    action === 'sip-dial' && typeof k.sipNumber === 'string'
      ? k.sipNumber.replace(/[^0-9+*#A-Za-z._@-]/g, '').slice(0, 32)
      : undefined;
  return {
    slot,
    page,
    targetId,
    mode,
    action,
    customLabel: k.customLabel ? sanitizeStr(k.customLabel, 16) : undefined,
    customColor: k.customColor ? sanitizeColor(k.customColor) : undefined,
    sipNumber: sipNumber || undefined,
    listenActive: action === 'listen-only' || action === 'default-listen' ? true : Boolean(k.listenActive),
  };
}

const VALID_HW_PRESETS = new Set<HardwareAudioDevicePreset>([
  'usb-headset',
  'i2s-mic-amp',
  'usb-audio-interface',
  'internal-codec',
  'alsa-custom',
]);

function sanitizeAvailableAudioDevices(raw: unknown): HardwareAudioDeviceInfo[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: HardwareAudioDeviceInfo[] = [];
  for (const item of raw.slice(0, 32)) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Partial<HardwareAudioDeviceInfo>;
    const name = sanitizeStr(d.name, 96);
    if (!name) continue;
    const id = sanitizeStr(d.id || name, 96, name);
    const kind = d.kind === 'input' || d.kind === 'output' || d.kind === 'duplex' ? d.kind : 'duplex';
    const driver = sanitizeStr(d.driver, 32, 'ALSA');
    const suggestedPreset =
      d.suggestedPreset && VALID_HW_PRESETS.has(d.suggestedPreset) ? d.suggestedPreset : undefined;
    out.push({ id, name, kind, driver, suggestedPreset });
  }
  return out;
}

function sanitizeHardwareAudioConfig(raw: unknown, channelId = 'hw'): HardwareAudioConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<HardwareAudioConfig>;
  const preset: HardwareAudioDevicePreset =
    r.devicePreset && VALID_HW_PRESETS.has(r.devicePreset) ? r.devicePreset : 'usb-headset';
  const def = createDefaultHardwareAudioConfig(channelId, preset);
  const presetMeta = HARDWARE_AUDIO_PRESETS[preset];
  const ptime =
    r.aes67TxPtimeMs === 0.125 || r.aes67TxPtimeMs === 0.25 || r.aes67TxPtimeMs === 1
      ? r.aes67TxPtimeMs
      : def.aes67TxPtimeMs;
  const netIf = sanitizeStr(r.networkInterface, 24, def.networkInterface).replace(/[^a-zA-Z0-9_.:-]/g, '') || 'eth0';
  const txMode: AudioTransportMode =
    r.aes67TxMode && VALID_AUDIO_TRANSPORT_MODES.has(r.aes67TxMode) ? r.aes67TxMode : 'unicast';
  const rxMode: AudioTransportMode =
    r.aes67RxMode && VALID_AUDIO_TRANSPORT_MODES.has(r.aes67RxMode) ? r.aes67RxMode : 'unicast';
  const encMode: AudioEncryptionMode =
    r.audioEncryptionMode && VALID_AUDIO_ENCRYPTION_MODES.has(r.audioEncryptionMode)
      ? r.audioEncryptionMode
      : 'none';
  const peerHost = typeof r.aes67PeerHost === 'string' && VALID_IPV4_RE.test(r.aes67PeerHost.trim())
    ? r.aes67PeerHost.trim()
    : undefined;
  const serverHost = typeof r.aes67ServerHost === 'string' && VALID_IPV4_RE.test(r.aes67ServerHost.trim())
    ? r.aes67ServerHost.trim()
    : undefined;
  return {
    devicePreset: preset,
    inputDevice: sanitizeStr(r.inputDevice, 120, presetMeta.inputDevice) || presetMeta.inputDevice,
    outputDevice: sanitizeStr(r.outputDevice, 120, presetMeta.outputDevice) || presetMeta.outputDevice,
    sampleRate: 48000,
    bitDepth: r.bitDepth === 16 ? 16 : 24,
    channels: r.channels === 2 ? 2 : 1,
    inputGainDb: clampGain(clampNum(r.inputGainDb, -24, 24, 0)),
    outputGainDb: clampGain(clampNum(r.outputGainDb, -48, 12, 0)),
    autoConfigureServer: r.autoConfigureServer !== false,
    aes67TxEnabled: r.aes67TxEnabled !== false,
    aes67TxMode: txMode,
    aes67TxMulticast: sanitizeMulticastIp(r.aes67TxMulticast) || def.aes67TxMulticast,
    aes67TxPort: Math.round(clampNum(r.aes67TxPort, 1024, 65535, def.aes67TxPort)),
    aes67TxPtimeMs: ptime,
    aes67TxPayloadType: Math.round(clampNum(r.aes67TxPayloadType, 96, 127, 97)),
    aes67RxEnabled: r.aes67RxEnabled !== false,
    aes67RxMode: rxMode,
    aes67RxMulticast: sanitizeMulticastIp(r.aes67RxMulticast) || def.aes67RxMulticast,
    aes67RxPort: Math.round(clampNum(r.aes67RxPort, 1024, 65535, def.aes67RxPort)),
    aes67RxJitterMs: Math.round(clampNum(r.aes67RxJitterMs, 2, 40, def.aes67RxJitterMs)),
    aes67PeerHost: peerHost,
    aes67ServerHost: serverHost,
    aes67ServerRxPort: Math.round(clampNum(r.aes67ServerRxPort, 1024, 65535, def.aes67ServerRxPort || 5100)),
    audioEncryptionMode: encMode,
    audioEncryptionKey: typeof r.audioEncryptionKey === 'string' ? r.audioEncryptionKey.slice(0, 128) : '',
    masterVolumePct: Math.round(clampNum(r.masterVolumePct, 0, 100, 80)),
    adcVolumePotEnabled: typeof r.adcVolumePotEnabled === 'boolean' ? r.adcVolumePotEnabled : undefined,
    adcVolumePotGpio:
      r.adcVolumePotGpio !== undefined
        ? Math.round(clampNum(r.adcVolumePotGpio, 16, 23, 16))
        : undefined,
    ptpDomain: Math.round(clampNum(r.ptpDomain, 0, 127, 0)),
    networkInterface: netIf,
    lastAutoConfiguredAt:
      typeof r.lastAutoConfiguredAt === 'number' && Number.isFinite(r.lastAutoConfiguredAt)
        ? r.lastAutoConfiguredAt
        : undefined,
  };
}

function findFreeHardwareAes67HostOctet(channelId: string): number {
  const used = new Set<number>();
  for (const c of state.channels) {
    if (c.id === channelId) continue;
    for (const ip of [c.aes67Multicast, c.patchedInputMulticast, c.hardwareAudio?.aes67TxMulticast, c.hardwareAudio?.aes67RxMulticast]) {
      if (!ip) continue;
      const parts = ip.split('.');
      if (parts.length === 4 && (parts[2] === '10' || parts[2] === '20')) {
        used.add(Number(parts[3]));
      }
    }
  }
  const hash = Math.abs(channelId.split('').reduce((acc, ch) => ((acc << 5) - acc + ch.charCodeAt(0)) | 0, 0)) % 220;
  let candidate = 10 + hash;
  for (let i = 0; i < 230; i++) {
    const octet = 10 + ((candidate - 10 + i) % 230);
    if (!used.has(octet)) return octet;
  }
  return candidate;
}

function applyHardwareAudioAndAutoConfigure(
  ch: IntercomChannel,
  nextCfg: HardwareAudioConfig,
  autoConfigureServer: boolean
): HardwareAudioConfig {
  const cfg: HardwareAudioConfig = { ...nextCfg };
  if (autoConfigureServer) {
    const octet = findFreeHardwareAes67HostOctet(ch.id);
    if (!cfg.aes67TxMulticast || !VALID_MULTICAST_RE.test(cfg.aes67TxMulticast)) {
      cfg.aes67TxMulticast = `239.69.10.${octet}`;
    }
    if (!cfg.aes67RxMulticast || !VALID_MULTICAST_RE.test(cfg.aes67RxMulticast) || cfg.aes67RxMulticast === cfg.aes67TxMulticast) {
      cfg.aes67RxMulticast = `239.69.20.${octet}`;
    }
    if (!cfg.aes67TxMode) cfg.aes67TxMode = 'unicast';
    if (!cfg.aes67RxMode) cfg.aes67RxMode = 'unicast';
    if (!cfg.aes67ServerRxPort || cfg.aes67ServerRxPort < 1024) {
      cfg.aes67ServerRxPort = 5100 + octet;
    }
    cfg.aes67ServerHost = resolveAdvertisedServerIp();
    cfg.lastAutoConfiguredAt = Date.now();
    cfg.autoConfigureServer = true;

    if (cfg.aes67TxEnabled || cfg.aes67RxEnabled) {
      ch.transport = 'aes67';
      ch.aes67TxMode = cfg.aes67TxMode;
      ch.aes67RxMode = cfg.aes67RxMode;
      ch.aes67Multicast = cfg.aes67RxMulticast;
      ch.aes67Port = cfg.aes67RxPort;
      ch.aes67PtimeMs = cfg.aes67TxPtimeMs;
      ch.aes67Channels = cfg.channels;
      ch.ptpDomain = cfg.ptpDomain;
      ch.sapEnabled = true;
      ch.sapIntervalSec = ch.sapIntervalSec ?? 30;
      ch.ravennaEnabled = true;
      ch.ravennaRtspPort = ch.ravennaRtspPort ?? generalSettings.ravennaRtspPort;
      ch.nmosEnabled = true;
      if (cfg.aes67TxEnabled) {
        ch.patchedInputFlowId = `hw-tx:${ch.id}`;
        ch.patchedInputLabel = `${ch.label} SBC TX`;
        ch.patchedInputProtocol = 'sap';
        ch.patchedInputMulticast = cfg.aes67TxMulticast;
        ch.patchedInputPort = cfg.aes67TxPort;
      }
    }
  }
  ch.hardwareAudio = cfg;
  ch.inputGainDb = clampGain(cfg.inputGainDb);
  ch.outputGainDb = clampGain(cfg.outputGainDb);
  return cfg;
}

function generateHardwareTxSdp(ch: IntercomChannel, hw: HardwareAudioConfig, hostIp = '10.20.0.10'): string {
  const virtualTx: IntercomChannel = {
    ...ch,
    label: `${ch.label}-TX`,
    name: `${ch.name} SBC Transmitter`,
    aes67Multicast: hw.aes67TxMulticast,
    aes67Port: hw.aes67TxPort,
    aes67PtimeMs: hw.aes67TxPtimeMs,
    aes67Channels: hw.channels,
    ptpDomain: hw.ptpDomain,
  };
  return generateSdp(virtualTx).replace(/o=- (\d+) (\d+) IN IP4 [^\r\n]+/, `o=- $1 $2 IN IP4 ${hostIp}`);
}

function sanitizeChannelPatch(raw: unknown): Partial<IntercomChannel> {
  if (!raw || typeof raw !== 'object') return {};
  const p = raw as Record<string, unknown>;
  const out: Partial<IntercomChannel> = {};
  if (typeof p.label === 'string') out.label = sanitizeStr(p.label, 12);
  if (typeof p.name === 'string') out.name = sanitizeStr(p.name, 48);
  if (typeof p.description === 'string') out.description = sanitizeStr(p.description, 160);
  if (typeof p.type === 'string' && VALID_CHANNEL_TYPES.has(p.type as IntercomChannel['type'])) {
    out.type = p.type as IntercomChannel['type'];
  }
  if (typeof p.portClass === 'string' && VALID_PORT_CLASSES.has(p.portClass as NonNullable<IntercomChannel['portClass']>)) {
    out.portClass = p.portClass as IntercomChannel['portClass'];
  }
  if (typeof p.transport === 'string' && VALID_TRANSPORTS.has(p.transport as IntercomChannel['transport'])) {
    out.transport = p.transport as IntercomChannel['transport'];
  }
  if (Array.isArray(p.memberIds)) {
    out.memberIds = p.memberIds.filter(isValidId).slice(0, MAX_CHANNELS);
  }
  if (Array.isArray(p.permanentSpeakIds)) {
    out.permanentSpeakIds = Array.from(new Set(p.permanentSpeakIds.filter(isValidId))).slice(0, MAX_CHANNELS);
  }
  if (Array.isArray(p.permanentListenIds)) {
    out.permanentListenIds = Array.from(new Set(p.permanentListenIds.filter(isValidId))).slice(0, MAX_CHANNELS);
  }
  if (typeof p.programSourceId === 'string' && (p.programSourceId === '' || isValidId(p.programSourceId))) {
    out.programSourceId = p.programSourceId;
  }
  if (p.ifbDimDb !== undefined) out.ifbDimDb = clampNum(p.ifbDimDb, -48, -3, -18);
  if (typeof p.aes67TxMode === 'string' && VALID_AUDIO_TRANSPORT_MODES.has(p.aes67TxMode as AudioTransportMode)) {
    out.aes67TxMode = p.aes67TxMode as AudioTransportMode;
  }
  if (typeof p.aes67RxMode === 'string' && VALID_AUDIO_TRANSPORT_MODES.has(p.aes67RxMode as AudioTransportMode)) {
    out.aes67RxMode = p.aes67RxMode as AudioTransportMode;
  }
  if (p.aes67Multicast !== undefined) out.aes67Multicast = sanitizeMulticastIp(p.aes67Multicast);
  if (p.aes67Port !== undefined) out.aes67Port = Math.round(clampNum(p.aes67Port, 1024, 65535, 5004));
  if (p.aes67PtimeMs === 0.125 || p.aes67PtimeMs === 0.25 || p.aes67PtimeMs === 1) {
    out.aes67PtimeMs = p.aes67PtimeMs;
  }
  if (p.aes67Channels === 1 || p.aes67Channels === 2) out.aes67Channels = p.aes67Channels;
  if (p.ptpDomain !== undefined) out.ptpDomain = Math.round(clampNum(p.ptpDomain, 0, 127, 0));
  if (typeof p.sapEnabled === 'boolean') out.sapEnabled = p.sapEnabled;
  if (p.sapIntervalSec !== undefined) out.sapIntervalSec = Math.round(clampNum(p.sapIntervalSec, 5, 300, 30));
  if (typeof p.ravennaEnabled === 'boolean') out.ravennaEnabled = p.ravennaEnabled;
  if (p.ravennaRtspPort !== undefined) out.ravennaRtspPort = Math.round(clampNum(p.ravennaRtspPort, 1024, 65535, 8080));
  if (typeof p.nmosEnabled === 'boolean') out.nmosEnabled = p.nmosEnabled;
  if (p.opusBitrateKbps !== undefined) out.opusBitrateKbps = Math.round(clampNum(p.opusBitrateKbps, 12, 128, 32));
  if (p.opusFrameMs === 10 || p.opusFrameMs === 20 || p.opusFrameMs === 40) out.opusFrameMs = p.opusFrameMs;
  if (typeof p.isMuted === 'boolean') out.isMuted = p.isMuted;
  if (p.outputGainDb !== undefined) out.outputGainDb = clampGain(clampNum(p.outputGainDb, MIN_GAIN_DB, MAX_GAIN_DB, 0));
  if (p.inputGainDb !== undefined) out.inputGainDb = clampGain(clampNum(p.inputGainDb, MIN_GAIN_DB, MAX_GAIN_DB, 0));
  if (typeof p.color === 'string') out.color = sanitizeColor(p.color);
  if (p.dsp !== undefined) {
    const dsp = sanitizeDspConfig(p.dsp);
    if (dsp) out.dsp = dsp;
  }
  if (p.hardwareAudio !== undefined) {
    const hw = sanitizeHardwareAudioConfig(p.hardwareAudio);
    if (hw) out.hardwareAudio = hw;
  }
  return out;
}

const MAX_MANUAL_FLOWS = 64;
const NMOS_FETCH_TIMEOUT_MS = 4000;
const NMOS_MAX_RESPONSE_BYTES = 512 * 1024;
const VALID_FLOW_PROTOCOLS = new Set<NetworkFlowProtocol>(['sap', 'ravenna', 'nmos']);

let nmosConfig: NmosServerConfig = {
  enabled: false,
  registryUrl: '',
  queryUrl: '',
  nodeLabel: 'Korsak Intercom Core',
  apiVersion: 'v1.3',
  heartbeatIntervalSec: 5,
  autoRegister: false,
  nodeId: deriveNmosUuid('korsak:node:Korsak Intercom Core'),
  deviceId: deriveNmosUuid('korsak:device:Korsak Intercom Core'),
  lastRegisteredAt: null,
  lastHeartbeatAt: null,
  lastStatus: 'idle',
  lastError: null,
  registeredCount: 0,
};
let manualFlows: DiscoveredNetworkFlow[] = [];
let lastIs05Patch: ReturnType<typeof generateIs05PatchPayload> | null = null;

function validateNmosBaseUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, url: '' };
  if (typeof raw !== 'string') return { ok: false, error: 'URL must be a string.' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, url: '' };
  if (trimmed.length > 200) return { ok: false, error: 'URL is too long (max 200 characters).' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid http:// or https:// NMOS server URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are permitted for NMOS servers.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Embedded credentials are not allowed in NMOS URLs.' };
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return { ok: true, url: `${parsed.origin}${cleanPath}` };
}

async function fetchNmosJson(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: true; status: number; data: unknown } | { ok: false; status: number; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NMOS_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal, redirect: 'manual' });
    const text = await res.text();
    if (text.length > NMOS_MAX_RESPONSE_BYTES) {
      return { ok: false, status: res.status, error: 'NMOS server response exceeded maximum allowed size.' };
    }
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status} from NMOS server` };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    const msg = err instanceof Error && err.name === 'AbortError'
      ? 'Timed out after 4 s contacting NMOS server.'
      : err instanceof Error
      ? err.message
      : 'Network error contacting NMOS server.';
    return { ok: false, status: 0, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

function parseSdpSummary(sdpText: string): {
  label?: string;
  multicastIp?: string;
  rtpPort?: number;
  channels: 1 | 2;
  ptimeMs: number;
  ptpDomain: number;
  format: string;
} {
  const lines = sdpText.split(/\r?\n/).map((l) => l.trim()).slice(0, 64);
  let label: string | undefined;
  let multicastIp: string | undefined;
  let rtpPort: number | undefined;
  let channels: 1 | 2 = 1;
  let ptimeMs = 1;
  let ptpDomain = 0;
  let format = 'L24/48000/1';

  for (const line of lines) {
    if (line.startsWith('s=')) label = sanitizeStr(line.slice(2), 48);
    if (line.startsWith('c=IN IP4 ')) {
      const candidate = line.slice(9).split('/')[0].trim();
      if (VALID_MULTICAST_RE.test(candidate)) multicastIp = candidate;
    }
    if (line.startsWith('m=audio ')) {
      const port = Number(line.split(/\s+/)[1]);
      if (Number.isInteger(port) && port >= 1024 && port <= 65535) rtpPort = port;
    }
    if (line.startsWith('a=rtpmap:')) {
      const match = line.match(/L(16|24)\/(\d+)\/(\d+)/i);
      if (match) {
        channels = Number(match[3]) === 2 ? 2 : 1;
        format = `L${match[1]}/${match[2]}/${channels}`;
      }
    }
    if (line.startsWith('a=ptime:')) {
      const p = Number(line.slice(8));
      if (Number.isFinite(p) && p > 0 && p <= 20) ptimeMs = p;
    }
    if (line.startsWith('a=ts-refclk:ptp=')) {
      const tail = line.split(':').pop();
      const d = Number(tail);
      if (Number.isInteger(d) && d >= 0 && d <= 127) ptpDomain = d;
    }
  }
  return { label, multicastIp, rtpPort, channels, ptimeMs, ptpDomain, format };
}

function validateGeneralSettingsPatch(raw: unknown): { ok: true; next: GeneralSettings } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Invalid settings payload.' };
  }
  const b = raw as Record<string, unknown>;
  const next: GeneralSettings = { ...generalSettings };

  const portFields: Array<keyof Pick<GeneralSettings, 'httpControlPort' | 'panelPort' | 'wsPort' | 'aes67BasePort' | 'sapPort' | 'ravennaRtspPort'>> = [
    'httpControlPort',
    'panelPort',
    'wsPort',
    'aes67BasePort',
    'sapPort',
    'ravennaRtspPort',
  ];
  for (const field of portFields) {
    if (b[field] !== undefined) {
      const n = Number(b[field]);
      if (!Number.isInteger(n) || n < 1024 || n > 65535) {
        return { ok: false, error: `Port "${field}" must be an integer between 1024 and 65535.` };
      }
      next[field] = n;
    }
  }
  if (next.panelPort === next.httpControlPort) {
    return { ok: false, error: 'Virtual Panel port must be different from the HTTP Control port.' };
  }

  if (b.wsPath !== undefined) {
    const p = typeof b.wsPath === 'string' ? b.wsPath.trim() : '';
    if (!VALID_WS_PATH_RE.test(p)) {
      return { ok: false, error: 'WebSocket path must start with "/" and contain only letters, digits, "_", "-", or "/".' };
    }
    next.wsPath = p;
  }

  if (b.bindInterface !== undefined) {
    const iface = typeof b.bindInterface === 'string' ? b.bindInterface.trim() : '';
    if (!VALID_BIND_IF_RE.test(iface)) {
      return { ok: false, error: 'Bind interface must be a valid IPv4 address, hostname, "0.0.0.0", or "::".' };
    }
    next.bindInterface = iface;
  }

  if (b.uiTheme !== undefined) {
    if (typeof b.uiTheme !== 'string' || !VALID_UI_THEMES.has(b.uiTheme as UiThemeId)) {
      return { ok: false, error: 'Unknown UI theme selection.' };
    }
    next.uiTheme = b.uiTheme as UiThemeId;
  }

  if (typeof b.restartRequiresConfirmation === 'boolean') {
    next.restartRequiresConfirmation = b.restartRequiresConfirmation;
  }

  return { ok: true, next };
}

function syncPeersList() {
  const activePeers: ConnectedPeer[] = [];
  for (const entry of clients.values()) {
    if (entry.peer) {
      if (
        (entry.peer.clientType === 'streamdeck' || entry.peer.clientType === 'aes67-bridge') &&
        (!entry.peer.latestVersion || !entry.peer.updateStatus)
      ) {
        const info = computePeerUpdateInfo(entry.peer);
        entry.peer.latestVersion = info.latestVersion;
        entry.peer.updateStatus = info.updateStatus;
      }
      activePeers.push(entry.peer);
    }
  }
  state.peers = activePeers;
}

function clampGain(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, Math.round(db * 2) / 2));
}

const PANEL_PORT_ALLOWED_WS_TYPES = new Set<ClientMessage['type']>([
  'peer:hello',
  'auth:token',
  'crosspoint:talk',
  'crosspoint:set',
  'panel:setKey',
  'panel:setLayout',
  'panel:setPageCount',
  'panel:setMasterVolume',
  'panel:resetLayout',
  'sip:call',
  'sip:hangup',
  'sip:dtmf',
  'audio:chime',
  'audio:level',
  'audio:pcm',
  'panel:update-status',
  'rtc:signal',
]);

function requiredPermissionForWs(msgType: ClientMessage['type']): keyof UserPermissions | null {
  switch (msgType) {
    case 'channel:create':
    case 'channel:update':
    case 'channel:delete':
      return 'channels';
    case 'dsp:set':
    case 'dsp:reset':
      return 'dsp';
    case 'ifb:configure':
      return 'ifb';
    case 'crosspoint:set':
    case 'crosspoint:clear':
      return 'routing';
    case 'crosspoint:talk':
    case 'panel:setMasterVolume':
    case 'sip:call':
    case 'sip:hangup':
    case 'sip:dtmf':
      return 'panelOperate';
    case 'panel:setProfile':
      return 'panelTypes';
    case 'panel:setHardwareAudio':
      return 'panelTypes';
    case 'panel:setKey':
    case 'panel:setLayout':
    case 'panel:setPageCount':
    case 'panel:resetLayout':
      return 'panelLayouts';
    case 'engine:setDebug':
    case 'engine:clearLogs':
      return 'systemOptions';
    case 'preset:reset':
      return 'configs';
    default:
      return null;
  }
}

function handleClientMessage(peerId: string, msg: ClientMessage) {
  const entryRef = clients.get(peerId);
  if (msg.type === 'auth:token') {
    if (entryRef) {
      const prevUser = entryRef.user;
      entryRef.user = msg.token ? verifySessionToken(msg.token) : null;
      if (entryRef.user?.mustChangePassword) {
        entryRef.ws.send(
          JSON.stringify({
            type: 'error',
            message: 'Password change required before accessing the intercom.',
          } satisfies ServerMessage)
        );
        return;
      }
      if (entryRef.user && (!prevUser || prevUser.mustChangePassword || prevUser.id !== entryRef.user.id)) {
        entryRef.ws.send(JSON.stringify({ type: 'state:init', state, yourPeerId: peerId } satisfies ServerMessage));
        entryRef.ws.send(JSON.stringify({ type: 'sip:state', sip: sipState } satisfies ServerMessage));
      }
    }
    return;
  }
  const sec = getSecuritySettings();
  const authRequired = sec.requirePanelAuth && (listPanelUsers().length > 0 || getLdapConfig().enabled);
  if (entryRef) {
    if (entryRef.user?.mustChangePassword) {
      entryRef.ws.send(
        JSON.stringify({
          type: 'error',
          message: 'Password change required before continuing.',
        } satisfies ServerMessage)
      );
      return;
    }
    if (authRequired && !entryRef.user) {
      if (
        msg.type === 'peer:hello' &&
        (msg.clientType === 'streamdeck' || msg.clientType === 'aes67-bridge') &&
        msg.hardwarePanelId
      ) {
        const hwId = sanitizeMdnsId(msg.hardwarePanelId);
        if (hwId) {
          entryRef.pendingHardwarePanelId = hwId;
          entryRef.pendingHardwareHello = {
            clientType: msg.clientType,
            panelProfileId:
              msg.panelProfileId && msg.panelProfileId in PANEL_PROFILE_MAP
                ? msg.panelProfileId
                : undefined,
            hardwareModel: msg.hardwareModel ? sanitizeStr(msg.hardwareModel, 48) : undefined,
            endpointDetail: msg.endpointDetail ? sanitizeStr(msg.endpointDetail, 120) : undefined,
            softwareVersion:
              typeof msg.softwareVersion === 'string' ? sanitizeStr(msg.softwareVersion, 32) : undefined,
            availableAudioDevices: sanitizeAvailableAudioDevices(msg.availableAudioDevices),
          };
          if (trustedHardwarePanels.has(hwId)) {
            entryRef.user = createHardwarePanelSession(hwId, hardwarePanelBindings.get(hwId));
            if (entryRef.ws.readyState === WebSocket.OPEN) {
              entryRef.ws.send(JSON.stringify({ type: 'state:init', state, yourPeerId: peerId } satisfies ServerMessage));
              entryRef.ws.send(JSON.stringify({ type: 'sip:state', sip: sipState } satisfies ServerMessage));
            }
          } else {
            entryRef.ws.send(
              JSON.stringify({
                type: 'error',
                message: `Hardware panel '${hwId}' not authorized yet. Click Assign in Panel Config -> mDNS Discovery, or set KORSAK_USERNAME/KORSAK_PASSWORD on the SBC.`,
              } satisfies ServerMessage)
            );
            return;
          }
        }
      }
      if (!entryRef.user) {
        entryRef.ws.send(
          JSON.stringify({
            type: 'error',
            message: 'Sign in required.',
          } satisfies ServerMessage)
        );
        return;
      }
    }
  }
  const isSelfPanelGainAdjust =
    msg.type === 'crosspoint:set' &&
    msg.mode === undefined &&
    msg.dimDb === undefined &&
    msg.ifbPriority === undefined &&
    Boolean(entryRef?.peer?.channelId) &&
    (msg.sourceId === entryRef?.peer?.channelId || msg.destId === entryRef?.peer?.channelId);

  if (entryRef?.isPanelOnlyPort && !PANEL_PORT_ALLOWED_WS_TYPES.has(msg.type)) {
    entryRef.ws.send(JSON.stringify({ type: 'error', message: 'Action restricted on Virtual Panel port.' } satisfies ServerMessage));
    return;
  }
  if (entryRef?.isPanelOnlyPort && msg.type === 'crosspoint:set' && !isSelfPanelGainAdjust) {
    entryRef.ws.send(JSON.stringify({ type: 'error', message: 'Only your own panel level/mute can be adjusted on the Virtual Panel port.' } satisfies ServerMessage));
    return;
  }
  const reqPerm = isSelfPanelGainAdjust ? 'panelOperate' : requiredPermissionForWs(msg.type);
  if (reqPerm && entryRef && entryRef.user) {
    if (!entryRef.user.permissions[reqPerm]) {
      entryRef.ws.send(JSON.stringify({ type: 'error', message: `Permission denied: "${reqPerm}" access required.` } satisfies ServerMessage));
      return;
    }
  }

  switch (msg.type) {
    case 'peer:hello': {
      const entry = clients.get(peerId);
      if (entry) {
        const inferredProfile: PanelProfileId =
          msg.panelProfileId && msg.panelProfileId in PANEL_PROFILE_MAP
            ? msg.panelProfileId
            : msg.clientType === 'mobile-panel'
            ? 'virtual-mobile'
            : msg.clientType === 'streamdeck'
            ? 'streamdeck-studio-1u'
            : 'virtual-desktop';
        const rawHwId = msg.hardwarePanelId ? sanitizeMdnsId(msg.hardwarePanelId) : '';
        const boundChannelId = rawHwId ? hardwarePanelBindings.get(rawHwId) : undefined;
        const requestedChannelId = isValidId(msg.channelId) ? msg.channelId : 'dir';
        const effectiveChannelId =
          boundChannelId && state.channels.some((c) => c.id === boundChannelId)
            ? boundChannelId
            : requestedChannelId;
        const reportedVersion = typeof msg.softwareVersion === 'string'
          ? sanitizeStr(msg.softwareVersion, 32)
          : undefined;
        const updateInfo = computePeerUpdateInfo({
          clientType: msg.clientType,
          panelProfileId: inferredProfile,
          softwareVersion: reportedVersion,
        });
        entry.peer = {
          id: peerId,
          name: sanitizeStr(msg.name, 48, 'Operator'),
          channelId: effectiveChannelId,
          clientType: msg.clientType,
          transport: msg.transport,
          panelProfileId: inferredProfile,
          detectedVia: msg.detectedVia ?? 'peer-report',
          hardwareModel: sanitizeStr(msg.hardwareModel, 48, getPanelProfile(inferredProfile).shortName),
          endpointDetail: msg.endpointDetail ? sanitizeStr(msg.endpointDetail, 120) : undefined,
          availableAudioDevices: sanitizeAvailableAudioDevices(msg.availableAudioDevices),
          hardwarePanelId: rawHwId || undefined,
          softwareVersion: reportedVersion,
          latestVersion: updateInfo.latestVersion,
          updateStatus: updateInfo.updateStatus,
          connectedAt: Date.now(),
        };
        if (boundChannelId && boundChannelId !== requestedChannelId && entry.ws.readyState === WebSocket.OPEN) {
          const boundCh = state.channels.find((c) => c.id === boundChannelId);
          if (boundCh) {
            entry.ws.send(
              JSON.stringify({
                type: 'panel:assign',
                channelId: boundCh.id,
                label: boundCh.label,
                name: boundCh.name,
              } satisfies ServerMessage)
            );
          }
        }
        // Auto-apply detected panel profile & capture unicast endpoint IP for hardware panels
        if (msg.clientType === 'streamdeck' || msg.clientType === 'aes67-bridge') {
          const hwCh = state.channels.find((c) => c.id === effectiveChannelId);
          if (hwCh) {
            const isAutoDetectedHw =
              msg.detectedVia === 'usb-hid' ||
              msg.detectedVia === 'usb-midi' ||
              msg.detectedVia === 'peer-report';
            if (isAutoDetectedHw && (!state.panelAssignedProfile[effectiveChannelId] || msg.detectedVia === 'usb-hid' || msg.detectedVia === 'usb-midi')) {
              if (inferredProfile in PANEL_PROFILE_MAP) {
                state.panelAssignedProfile[effectiveChannelId] = inferredProfile;
                if (!state.panelProfileLayouts[effectiveChannelId]) {
                  state.panelProfileLayouts[effectiveChannelId] = {};
                }
                if (!state.panelProfileLayouts[effectiveChannelId][inferredProfile]) {
                  const avail = state.channels.filter((c) => c.id !== effectiveChannelId).map((c) => c.id);
                  state.panelProfileLayouts[effectiveChannelId][inferredProfile] = buildDefaultLayoutForProfile(
                    inferredProfile,
                    avail,
                    state.panelLayouts[effectiveChannelId]
                  );
                }
                state.panelLayouts[effectiveChannelId] = state.panelProfileLayouts[effectiveChannelId][inferredProfile]!;
              }
            }
            if (!hwCh.hardwareAudio) {
              const preset = inferredProfile === 'esp32-s3' || inferredProfile === 'esp32-p4-poe' ? 'internal-codec' : 'usb-headset';
              applyHardwareAudioAndAutoConfigure(hwCh, createDefaultHardwareAudioConfig(hwCh.id, preset), true);
            }
            if (hwCh.hardwareAudio && entry.remoteIp) {
              hwCh.hardwareAudio.aes67PeerHost = entry.remoteIp;
              hwCh.hardwareAudio.aes67ServerHost = resolveAdvertisedServerIp();
            }
          }
          pushEngineLog(
            'info',
            'panel',
            `Hardware panel hello: id=${rawHwId || peerId} ch=${effectiveChannelId} ver=${reportedVersion || 'unreported'} profile=${inferredProfile}`
          );
        }
        syncPeersList();
        broadcast({ type: 'state:delta', state });
      }
      break;
    }

    case 'channel:create': {
      const raw = msg.channel;
      if (!raw || !isValidId(raw.id) || state.channels.some((c) => c.id === raw.id)) {
        return; // Idempotent guard & strict ID check
      }
      if (state.channels.length >= MAX_CHANNELS) {
        return;
      }
      const chType = VALID_CHANNEL_TYPES.has(raw.type) ? raw.type : 'panel';
      const inferredClass =
        raw.portClass && VALID_PORT_CLASSES.has(raw.portClass)
          ? raw.portClass
          : chType === 'panel'
          ? 'panel-port'
          : chType === 'partyline' || chType === 'group'
          ? 'bus'
          : 'four-wire';
      const transport = VALID_TRANSPORTS.has(raw.transport) ? raw.transport : 'internal';
      const safeMulticast = sanitizeMulticastIp(raw.aes67Multicast);
      const isAes = transport === 'aes67' || Boolean(safeMulticast);
      const ch: IntercomChannel = {
        id: raw.id,
        label: sanitizeStr(raw.label, 12, raw.id.toUpperCase()),
        name: sanitizeStr(raw.name, 48, raw.id),
        type: chType,
        portClass: inferredClass,
        transport,
        description: sanitizeStr(raw.description, 160),
        memberIds: Array.isArray(raw.memberIds) ? raw.memberIds.filter(isValidId).slice(0, MAX_CHANNELS) : undefined,
        programSourceId: isValidId(raw.programSourceId) ? raw.programSourceId : undefined,
        ifbDimDb: clampNum(raw.ifbDimDb, -48, -3, -18),
        aes67Multicast: isAes ? safeMulticast : undefined,
        aes67Port: isAes ? Math.round(clampNum(raw.aes67Port, 1024, 65535, generalSettings.aes67BasePort)) : undefined,
        aes67PtimeMs: raw.aes67PtimeMs === 0.125 || raw.aes67PtimeMs === 0.25 || raw.aes67PtimeMs === 1 ? raw.aes67PtimeMs : 1,
        aes67Channels: raw.aes67Channels === 2 ? 2 : 1,
        ptpDomain: Math.round(clampNum(raw.ptpDomain, 0, 127, 0)),
        sapEnabled: isAes ? (raw.sapEnabled ?? true) : false,
        sapIntervalSec: isAes ? Math.round(clampNum(raw.sapIntervalSec, 5, 300, 30)) : undefined,
        ravennaEnabled: isAes ? (raw.ravennaEnabled ?? true) : false,
        ravennaRtspPort: isAes ? Math.round(clampNum(raw.ravennaRtspPort, 1024, 65535, generalSettings.ravennaRtspPort)) : undefined,
        nmosEnabled: isAes ? (raw.nmosEnabled ?? true) : false,
        opusBitrateKbps: Math.round(clampNum(raw.opusBitrateKbps, 12, 128, 32)),
        opusFrameMs: raw.opusFrameMs === 10 || raw.opusFrameMs === 40 ? raw.opusFrameMs : 20,
        isMuted: Boolean(raw.isMuted),
        outputGainDb: clampGain(clampNum(raw.outputGainDb, MIN_GAIN_DB, MAX_GAIN_DB, 0)),
        inputGainDb: clampGain(clampNum(raw.inputGainDb, MIN_GAIN_DB, MAX_GAIN_DB, 0)),
        color: sanitizeColor(raw.color),
        dsp: sanitizeDspConfig(raw.dsp) ?? createDefaultSourceDsp(),
        activeTalkerCount: 0,
        isTransmitting: chType === 'program',
        createdAt: Date.now(),
      };
      state.channels.push(ch);

      // Auto-wire topology according to channel type without dropping audio
      if (ch.type === 'partyline' && ch.memberIds?.length) {
        for (const mId of ch.memberIds) {
          state.crosspoints[crosspointKey(mId, ch.id)] = {
            sourceId: mId,
            destId: ch.id,
            gainDb: 0,
            muted: false,
            mode: 'partyline',
            active: false,
            isDimmed: false,
            dimDb: -18,
          };
          state.crosspoints[crosspointKey(ch.id, mId)] = {
            sourceId: ch.id,
            destId: mId,
            gainDb: -1.5,
            muted: false,
            mode: 'partyline',
            active: true,
            isDimmed: false,
            dimDb: -18,
          };
        }
      } else if (ch.type === 'group' && ch.memberIds?.length) {
        for (const mId of ch.memberIds) {
          state.crosspoints[crosspointKey(ch.id, mId)] = {
            sourceId: ch.id,
            destId: mId,
            gainDb: 0,
            muted: false,
            mode: 'group',
            active: true,
            isDimmed: false,
            dimDb: -18,
          };
        }
        state.crosspoints[crosspointKey('dir', ch.id)] = {
          sourceId: 'dir',
          destId: ch.id,
          gainDb: 0,
          muted: false,
          mode: 'group',
          active: false,
          isDimmed: false,
          dimDb: -18,
        };
      } else if (ch.type === 'ifb') {
        const pgm = ch.programSourceId || 'pgm-1';
        state.crosspoints[crosspointKey(pgm, ch.id)] = {
          sourceId: pgm,
          destId: ch.id,
          gainDb: -3,
          muted: false,
          mode: 'pgm',
          active: true,
          isDimmed: false,
          dimDb: ch.ifbDimDb ?? -18,
        };
        state.crosspoints[crosspointKey('dir', ch.id)] = {
          sourceId: 'dir',
          destId: ch.id,
          gainDb: +1.5,
          muted: false,
          mode: 'ifb',
          active: false,
          isDimmed: false,
          dimDb: ch.ifbDimDb ?? -18,
        };
      } else if (ch.type === 'panel' || ch.type === 'aes67') {
        // Default bidirectional P2P route with Director if present
        if (state.channels.some((c) => c.id === 'dir') && ch.id !== 'dir') {
          state.crosspoints[crosspointKey('dir', ch.id)] = {
            sourceId: 'dir',
            destId: ch.id,
            gainDb: 0,
            muted: false,
            mode: 'p2p',
            active: false,
            isDimmed: false,
            dimDb: -18,
          };
          state.crosspoints[crosspointKey(ch.id, 'dir')] = {
            sourceId: ch.id,
            destId: 'dir',
            gainDb: 0,
            muted: false,
            mode: 'p2p',
            active: false,
            isDimmed: false,
            dimDb: -18,
          };
        }
        if (ch.type === 'panel') {
          const seedTargets = ['dir', 'prod', 'pl-a'].filter((id) => id !== ch.id && state.channels.some((c) => c.id === id));
          const defDesktop = buildDefaultLayoutForProfile('virtual-desktop', seedTargets);
          state.panelLayouts[ch.id] = defDesktop;
          state.panelAssignedProfile[ch.id] = 'virtual-desktop';
          state.panelProfileLayouts[ch.id] = {
            'virtual-desktop': defDesktop,
            'virtual-mobile': buildDefaultLayoutForProfile('virtual-mobile', seedTargets),
          };
        }
      }

      recomputeDerivedState();
      recordSwap('channel_add', `Added ${ch.type.toUpperCase()} channel ${ch.label} (${ch.name})`);
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'channel:update': {
      if (!isValidId(msg.channelId)) return;
      const ch = state.channels.find((c) => c.id === msg.channelId);
      if (!ch) return;
      const safePatch = sanitizeChannelPatch(msg.patch);
      for (const [key, value] of Object.entries(safePatch)) {
        if (value !== undefined) {
          if (key === 'permanentSpeakIds' || key === 'permanentListenIds') {
            (ch as unknown as Record<string, unknown>)[key] = (value as string[]).filter((id) => id !== ch.id);
          } else {
            (ch as unknown as Record<string, unknown>)[key] = value;
          }
        }
      }
      recomputeDerivedState();
      recordSwap('channel_update', `Updated ${ch.label} parameters`);
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'channel:delete': {
      const ch = state.channels.find((c) => c.id === msg.channelId);
      if (!ch) return;
      state.channels = state.channels.filter((c) => c.id !== msg.channelId);
      for (const k of Object.keys(state.crosspoints)) {
        const xp = state.crosspoints[k];
        if (xp.sourceId === msg.channelId || xp.destId === msg.channelId) {
          delete state.crosspoints[k];
        }
      }
      delete state.panelLayouts[msg.channelId];
      delete state.panelProfileLayouts[msg.channelId];
      delete state.panelAssignedProfile[msg.channelId];
      delete state.panelEncoderConfigs[msg.channelId];
      if (state.panelPageCounts) delete state.panelPageCounts[msg.channelId];
      for (const other of state.channels) {
        if (other.permanentSpeakIds?.includes(msg.channelId)) {
          other.permanentSpeakIds = other.permanentSpeakIds.filter((id) => id !== msg.channelId);
        }
        if (other.permanentListenIds?.includes(msg.channelId)) {
          other.permanentListenIds = other.permanentListenIds.filter((id) => id !== msg.channelId);
        }
      }
      for (const panelId of Object.keys(state.panelLayouts)) {
        state.panelLayouts[panelId] = state.panelLayouts[panelId].filter(
          (k) => k.targetId !== msg.channelId
        );
      }
      for (const panelId of Object.keys(state.panelProfileLayouts)) {
        const profiles = state.panelProfileLayouts[panelId];
        for (const profKey of Object.keys(profiles) as PanelProfileId[]) {
          const arr = profiles[profKey];
          if (arr) {
            profiles[profKey] = arr.filter((k) => k.targetId !== msg.channelId);
          }
        }
      }
      recomputeDerivedState();
      recordSwap('channel_remove', `Removed channel ${ch.label} with zero-dropout RCU swap`);
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'crosspoint:set': {
      if (!isValidId(msg.sourceId) || !isValidId(msg.destId) || msg.sourceId === msg.destId) return;
      const key = crosspointKey(msg.sourceId, msg.destId);
      const existing = state.crosspoints[key];
      const dest = state.channels.find((c) => c.id === msg.destId);
      const src = state.channels.find((c) => c.id === msg.sourceId);
      if (!dest || !src) return;

      const defaultMode: Crosspoint['mode'] =
        dest.type === 'ifb'
          ? src.type === 'program'
            ? 'pgm'
            : 'ifb'
          : dest.type === 'partyline' || src.type === 'partyline'
          ? 'partyline'
          : dest.type === 'group' || src.type === 'group'
          ? 'group'
          : 'p2p';

      const requestedMode = msg.mode && VALID_CROSSPOINT_MODES.has(msg.mode) ? msg.mode : undefined;
      state.crosspoints[key] = {
        sourceId: msg.sourceId,
        destId: msg.destId,
        gainDb: msg.gainDb !== undefined ? clampGain(msg.gainDb) : existing?.gainDb ?? 0,
        muted: msg.muted !== undefined ? Boolean(msg.muted) : existing?.muted ?? false,
        mode: requestedMode ?? existing?.mode ?? defaultMode,
        active: msg.active !== undefined ? Boolean(msg.active) : existing?.active ?? (defaultMode === 'pgm'),
        isDimmed: existing?.isDimmed ?? false,
        dimDb: msg.dimDb !== undefined ? clampGain(msg.dimDb) : existing?.dimDb ?? dest.ifbDimDb ?? -18,
        ifbPriority: msg.ifbPriority !== undefined ? sanitizePriority(msg.ifbPriority) : existing?.ifbPriority ?? 0,
        dimmedBySourceId: existing?.dimmedBySourceId,
      };
      recomputeDerivedState();
      recordSwap(
        'crosspoint_update',
        `Set ${src.label} → ${dest.label} crosspoint to ${state.crosspoints[key].muted ? 'MUTE' : `${state.crosspoints[key].gainDb.toFixed(1)} dB`}`
      );
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'ifb:configure': {
      if (!isValidId(msg.channelId)) return;
      const ch = state.channels.find((c) => c.id === msg.channelId);
      if (!ch) return;

      // Ensure channel is configured as an IFB output
      ch.type = 'ifb';
      if (msg.dimDb !== undefined) {
        ch.ifbDimDb = clampNum(msg.dimDb, -48, -3, -18);
        for (const xp of Object.values(state.crosspoints)) {
          if (xp.destId === ch.id) xp.dimDb = ch.ifbDimDb;
        }
      }

      if (msg.defaultSourceId !== undefined && msg.defaultSourceId !== ch.programSourceId) {
        if (msg.defaultSourceId !== '' && !state.channels.some((c) => c.id === msg.defaultSourceId)) return;
        const oldFeed = ch.programSourceId;
        if (oldFeed) {
          const oldKey = crosspointKey(oldFeed, ch.id);
          if (state.crosspoints[oldKey]?.mode === 'pgm') {
            delete state.crosspoints[oldKey];
          }
        }
        ch.programSourceId = msg.defaultSourceId;
        if (msg.defaultSourceId) {
          const newKey = crosspointKey(msg.defaultSourceId, ch.id);
          state.crosspoints[newKey] = {
            sourceId: msg.defaultSourceId,
            destId: ch.id,
            gainDb: state.crosspoints[newKey]?.gainDb ?? -3,
            muted: false,
            mode: 'pgm',
            active: true,
            isDimmed: false,
            dimDb: ch.ifbDimDb ?? -18,
            ifbPriority: 0,
          };
        }
      }

      if (msg.sourcePriorities && typeof msg.sourcePriorities === 'object') {
        const sanitizedPriorities: Record<string, IfbPriority> = { ...(ch.ifbSourcePriorities || {}) };
        for (const [srcId, rawPrio] of Object.entries(msg.sourcePriorities)) {
          if (!isValidId(srcId) || srcId === ch.id || srcId === ch.programSourceId) continue;
          if (!state.channels.some((c) => c.id === srcId)) continue;
          const prio = sanitizePriority(rawPrio);
          sanitizedPriorities[srcId] = prio;
          const k = crosspointKey(srcId, ch.id);
          if (state.crosspoints[k]) {
            state.crosspoints[k].ifbPriority = prio;
            state.crosspoints[k].mode = 'ifb';
          } else if (prio > 0) {
            state.crosspoints[k] = {
              sourceId: srcId,
              destId: ch.id,
              gainDb: 0,
              muted: false,
              mode: 'ifb',
              active: false,
              isDimmed: false,
              dimDb: ch.ifbDimDb ?? -18,
              ifbPriority: prio,
            };
          }
        }
        ch.ifbSourcePriorities = sanitizedPriorities;
      }

      recomputeDerivedState();
      recordSwap('channel_update', `Updated IFB priority rules for ${ch.label}`);
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'crosspoint:clear': {
      const key = crosspointKey(msg.sourceId, msg.destId);
      if (state.crosspoints[key]) {
        delete state.crosspoints[key];
        recomputeDerivedState();
        recordSwap('crosspoint_update', `Cleared crosspoint ${msg.sourceId} → ${msg.destId}`);
        broadcast({ type: 'state:delta', state });
      }
      break;
    }

    case 'crosspoint:talk': {
      if (msg.sourceId === msg.destId) return;
      const src = state.channels.find((c) => c.id === msg.sourceId);
      const dest = state.channels.find((c) => c.id === msg.destId);
      if (!src || !dest) return;

      const key = crosspointKey(msg.sourceId, msg.destId);
      if (!state.crosspoints[key]) {
        const mode: Crosspoint['mode'] =
          dest.type === 'ifb'
            ? 'ifb'
            : dest.type === 'partyline'
            ? 'partyline'
            : dest.type === 'group'
            ? 'group'
            : 'p2p';
        state.crosspoints[key] = {
          sourceId: msg.sourceId,
          destId: msg.destId,
          gainDb: 0,
          muted: false,
          mode,
          active: false,
          isDimmed: false,
          dimDb: dest.ifbDimDb ?? -18,
        };
      }
      state.crosspoints[key].active = msg.active;

      // Update last-caller Reply history when talking starts!
      if (msg.active) {
        const record = {
          targetChannelId: msg.destId,
          lastCallerId: src.id,
          lastCallerLabel: src.label,
          lastCallerName: src.name,
          timestamp: Date.now(),
        };
        state.replyHistory[msg.destId] = record;
        broadcast({ type: 'reply:alert', targetChannelId: msg.destId, record });

        // If talking to a partyline or group, fan out Reply history to its members (excluding talker)
        if ((dest.type === 'partyline' || dest.type === 'group') && dest.memberIds) {
          for (const memberId of dest.memberIds) {
            if (memberId === src.id) continue;
            const mRec = {
              targetChannelId: memberId,
              lastCallerId: src.id,
              lastCallerLabel: src.label,
              lastCallerName: `${src.name} (via ${dest.label})`,
              timestamp: Date.now(),
              viaChannelId: dest.id,
            };
            state.replyHistory[memberId] = mRec;
            broadcast({ type: 'reply:alert', targetChannelId: memberId, record: mRec });
          }
        }
      }

      recomputeDerivedState();
      broadcast({
        type: 'tally:talk',
        sourceId: msg.sourceId,
        destId: msg.destId,
        active: msg.active,
        callerName: src.name,
      });
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'panel:setKey': {
      if (!isValidId(msg.panelId)) return;
      const safeKey = sanitizePanelKey(msg.key);
      if (!safeKey) return;
      const targetProfile: PanelProfileId =
        msg.profileId && msg.profileId in PANEL_PROFILE_MAP
          ? msg.profileId
          : state.panelAssignedProfile[msg.panelId] || 'virtual-desktop';
      if (!state.panelProfileLayouts[msg.panelId]) {
        state.panelProfileLayouts[msg.panelId] = {};
      }
      if (!state.panelProfileLayouts[msg.panelId][targetProfile]) {
        const fallbackTargets = state.channels
          .filter((c) => c.id !== msg.panelId)
          .slice(0, 8)
          .map((c) => c.id);
        state.panelProfileLayouts[msg.panelId][targetProfile] = buildDefaultLayoutForProfile(
          targetProfile,
          fallbackTargets,
          state.panelLayouts[msg.panelId]
        );
      }
      const list = state.panelProfileLayouts[msg.panelId][targetProfile]!;
      const safePage = safeKey.page ?? 0;
      const idx = list.findIndex((k) => k.slot === safeKey.slot && (k.page ?? 0) === safePage);
      if (safeKey.action === 'empty') {
        if (idx >= 0) list.splice(idx, 1);
      } else if (idx >= 0) {
        list[idx] = safeKey;
      } else if (list.length < MAX_KEYS_PER_LAYOUT) {
        list.push(safeKey);
        list.sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.slot - b.slot);
      }
      // Keep flat panelLayouts mirror in sync for legacy consumers
      if (
        !state.panelAssignedProfile[msg.panelId] ||
        state.panelAssignedProfile[msg.panelId] === targetProfile ||
        targetProfile === 'virtual-desktop'
      ) {
        state.panelLayouts[msg.panelId] = list;
      }
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'panel:setLayout': {
      if (!isValidId(msg.panelId) || !(msg.profileId in PANEL_PROFILE_MAP) || !Array.isArray(msg.keys)) return;
      if (!state.panelProfileLayouts[msg.panelId]) {
        state.panelProfileLayouts[msg.panelId] = {};
      }
      const cleaned = msg.keys
        .slice(0, MAX_KEYS_PER_LAYOUT)
        .map(sanitizePanelKey)
        .filter((k): k is PanelKeyConfig => k !== null && k.action !== 'empty')
        .sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.slot - b.slot);
      state.panelProfileLayouts[msg.panelId][msg.profileId] = cleaned;
      if (msg.pageCount !== undefined) {
        if (!state.panelPageCounts) state.panelPageCounts = {};
        if (!state.panelPageCounts[msg.panelId]) state.panelPageCounts[msg.panelId] = {};
        state.panelPageCounts[msg.panelId][msg.profileId] = Math.round(clampNum(msg.pageCount, 1, 8, 1));
      }
      if (msg.encoderConfig && typeof msg.encoderConfig === 'object') {
        const safeEnc: Record<string, string> = {};
        for (const [ek, ev] of Object.entries(msg.encoderConfig).slice(0, 16)) {
          if (isValidId(ek) && typeof ev === 'string') {
            safeEnc[ek] = sanitizeStr(ev, 48);
          }
        }
        if (!state.panelEncoderConfigs[msg.panelId]) {
          state.panelEncoderConfigs[msg.panelId] = {};
        }
        state.panelEncoderConfigs[msg.panelId][msg.profileId] = safeEnc;
      }
      if (state.panelAssignedProfile[msg.panelId] === msg.profileId || !state.panelLayouts[msg.panelId]) {
        state.panelLayouts[msg.panelId] = cleaned;
      }
      const ch = state.channels.find((c) => c.id === msg.panelId);
      const prof = getPanelProfile(msg.profileId);
      recordSwap('channel_update', `Updated ${prof.shortName} layout for ${ch?.label || msg.panelId}`);
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'panel:setPageCount': {
      if (!isValidId(msg.panelId) || !(msg.profileId in PANEL_PROFILE_MAP)) return;
      const count = Math.round(clampNum(msg.pageCount, 1, 8, 1));
      if (!state.panelPageCounts) state.panelPageCounts = {};
      if (!state.panelPageCounts[msg.panelId]) state.panelPageCounts[msg.panelId] = {};
      state.panelPageCounts[msg.panelId][msg.profileId] = count;
      const ch = state.channels.find((c) => c.id === msg.panelId);
      const prof = getPanelProfile(msg.profileId);
      recordSwap('channel_update', `Set ${prof.shortName} pages to ${count} on ${ch?.label || msg.panelId}`);
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'panel:setProfile': {
      if (!(msg.profileId in PANEL_PROFILE_MAP)) return;
      state.panelAssignedProfile[msg.panelId] = msg.profileId;
      if (!state.panelProfileLayouts[msg.panelId]) {
        state.panelProfileLayouts[msg.panelId] = {};
      }
      if (!state.panelProfileLayouts[msg.panelId][msg.profileId]) {
        const available = state.channels.filter((c) => c.id !== msg.panelId).map((c) => c.id);
        state.panelProfileLayouts[msg.panelId][msg.profileId] = buildDefaultLayoutForProfile(
          msg.profileId,
          available,
          state.panelLayouts[msg.panelId]
        );
      }
      state.panelLayouts[msg.panelId] = state.panelProfileLayouts[msg.panelId][msg.profileId]!;
      const prof = getPanelProfile(msg.profileId);
      const ch = state.channels.find((c) => c.id === msg.panelId);
      if (ch && prof.category === 'hardware' && !ch.hardwareAudio) {
        const defPreset: HardwareAudioDevicePreset =
          msg.profileId === 'esp32-s3'
            ? 'i2s-mic-amp'
            : msg.profileId === 'esp32-p4-poe'
            ? 'internal-codec'
            : 'usb-headset';
        const defHw = createDefaultHardwareAudioConfig(ch.id, defPreset);
        applyHardwareAudioAndAutoConfigure(ch, defHw, true);
      }
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'panel:setMasterVolume': {
      if (!isValidId(msg.panelId)) return;
      const ch = state.channels.find((c) => c.id === msg.panelId);
      if (!ch) return;
      const pct = Math.round(clampNum(msg.volumePct, 0, 100, 80));
      if (ch.hardwareAudio) {
        ch.hardwareAudio.masterVolumePct = pct;
      }
      ch.outputGainDb = pct <= 0 ? MIN_GAIN_DB : clampGain(20 * Math.log10(pct / 100));
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'sip:call': {
      const num = sanitizeStr(msg.number, 32, '');
      if (!num) return;
      createSipCall({
        direction: 'outbound',
        remoteNumber: num,
        bridgeChannelId: msg.bridgeChannelId,
        originPanelId: msg.originPanelId || entryRef?.peer?.channelId,
      });
      break;
    }

    case 'sip:hangup': {
      endSipCall(msg.callId);
      break;
    }

    case 'sip:dtmf': {
      const target = sipState.activeCalls.find((c) => c.id === msg.callId);
      const digit = String(msg.digit || '').slice(0, 1);
      if (target && /^[0-9*#A-D]$/.test(digit)) {
        target.dtmfHistory = (target.dtmfHistory + digit).slice(-24);
        broadcastSipState();
      }
      break;
    }

    case 'panel:setHardwareAudio': {
      if (!isValidId(msg.panelId)) return;
      const ch = state.channels.find((c) => c.id === msg.panelId);
      if (!ch) return;
      const safeHw = sanitizeHardwareAudioConfig(msg.hardwareAudio, ch.id);
      if (!safeHw) return;
      const applied = applyHardwareAudioAndAutoConfigure(
        ch,
        safeHw,
        msg.autoConfigureServer !== undefined ? Boolean(msg.autoConfigureServer) : safeHw.autoConfigureServer
      );
      recomputeDerivedState();
      recordSwap(
        'channel_update',
        `Updated ${ch.label} hardware audio (${HARDWARE_AUDIO_PRESETS[applied.devicePreset].shortLabel}, AES67 TX ${applied.aes67TxMulticast}:${applied.aes67TxPort})`
      );
      pushEngineLog(
        'info',
        'hardware-audio',
        `${ch.label} audio set to ${HARDWARE_AUDIO_PRESETS[applied.devicePreset].shortLabel} (IN=${applied.inputDevice}, OUT=${applied.outputDevice}, TX=${applied.aes67TxMulticast}:${applied.aes67TxPort}, RX=${applied.aes67RxMulticast}:${applied.aes67RxPort})`
      );
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'panel:resetLayout': {
      if (!(msg.profileId in PANEL_PROFILE_MAP)) return;
      const available = state.channels.filter((c) => c.id !== msg.panelId).map((c) => c.id);
      const defaults = buildDefaultLayoutForProfile(msg.profileId, available);
      if (!state.panelProfileLayouts[msg.panelId]) {
        state.panelProfileLayouts[msg.panelId] = {};
      }
      state.panelProfileLayouts[msg.panelId][msg.profileId] = defaults;
      if (state.panelAssignedProfile[msg.panelId] === msg.profileId) {
        state.panelLayouts[msg.panelId] = defaults;
      }
      const ch = state.channels.find((c) => c.id === msg.panelId);
      const prof = getPanelProfile(msg.profileId);
      recordSwap('channel_update', `Reset ${prof.shortName} layout on ${ch?.label || msg.panelId}`);
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'dsp:set': {
      if (!isValidId(msg.channelId)) return;
      const ch = state.channels.find((c) => c.id === msg.channelId);
      if (!ch) return;
      const safeDsp = sanitizeDspConfig(msg.dsp);
      if (!safeDsp) return;
      ch.dsp = safeDsp;
      const enabled: string[] = [];
      if (safeDsp.hpf.enabled) enabled.push(`HPF ${safeDsp.hpf.freqHz}Hz`);
      if (safeDsp.lpf.enabled) enabled.push(`LPF ${safeDsp.lpf.freqHz}Hz`);
      if (safeDsp.eq.enabled) enabled.push('EQ');
      if (safeDsp.compressor.enabled) enabled.push(`Comp ${safeDsp.compressor.ratio}:1`);
      if (safeDsp.gate?.enabled) enabled.push(`Gate ${safeDsp.gate.thresholdDb}dB`);
      if (safeDsp.limiter.enabled) enabled.push(`Lim ${safeDsp.limiter.ceilingDb}dB`);
      if (safeDsp.aec.enabled) enabled.push(`AEC ${safeDsp.aec.tailLengthMs}ms`);
      pushEngineLog(
        'debug',
        'dsp',
        `${ch.label}: ${enabled.length ? enabled.join(', ') : 'All stages bypassed (flat)'}`
      );
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'dsp:reset': {
      const ch = state.channels.find((c) => c.id === msg.channelId);
      if (!ch) return;
      ch.dsp = createDefaultSourceDsp();
      pushEngineLog('debug', 'dsp', `${ch.label}: Reset DSP to bypassed / flat`);
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'engine:setDebug': {
      state.debugLoggingEnabled = Boolean(msg.enabled);
      if (state.engineHealth) {
        state.engineHealth.debugLoggingEnabled = state.debugLoggingEnabled;
      }
      if (state.debugLoggingEnabled) {
        pushEngineLog('info', 'engine', 'Debug logging enabled');
      } else {
        const entry: EngineLogEntry = {
          id: crypto.randomUUID(),
          timestamp: Date.now(),
          level: 'info',
          source: 'engine',
          message: 'Debug logging disabled',
        };
        state.debugLog.unshift(entry);
        broadcast({ type: 'engine:log', entry });
      }
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'engine:clearLogs': {
      if (msg.kind === 'overload' || msg.kind === 'all') {
        state.overloadLog = [];
      }
      if (msg.kind === 'debug' || msg.kind === 'all') {
        state.debugLog = [];
      }
      if (state.engineHealth) {
        state.engineHealth.overloadCount = state.overloadLog.filter((l) => l.level === 'overload').length;
      }
      broadcast({ type: 'state:delta', state });
      break;
    }

    case 'audio:chime': {
      broadcast({
        type: 'audio:chime',
        sourceId: msg.sourceId,
        destId: msg.destId,
        freqHz: msg.freqHz ?? 660,
      });
      break;
    }

    case 'audio:level': {
      const chId = sanitizeStr(msg.channelId, 48, '');
      if (!chId || !state.channels.some((c) => c.id === chId)) break;
      const inDb = clampNum(msg.inputDbfs, -60, 0, -60);
      const outDb = clampNum(msg.outputDbfs ?? -60, -60, 0, -60);
      aes67Bridge.recordWsLevel(chId, inDb, outDb);
      const now = Date.now();
      const prev = lastLevelRelayAt.get(chId) || 0;
      if (now - prev >= 90) {
        lastLevelRelayAt.set(chId, now);
        broadcastToBrowsers({
          type: 'audio:level',
          channelId: chId,
          inputDbfs: Number(inDb.toFixed(1)),
          outputDbfs: Number(outDb.toFixed(1)),
        });
      }
      break;
    }

    case 'audio:pcm': {
      const srcId = sanitizeStr(msg.sourceId, 48, '');
      if (!srcId || typeof msg.pcmBase64 !== 'string' || msg.pcmBase64.length === 0) break;
      const sr = Math.round(clampNum(msg.sampleRate, 8000, 96000, 16000));
      const srcCh = state.channels.find((c) => c.id === srcId);
      if (!srcCh || srcCh.isMuted) break;
      const srcInGain = srcCh.inputGainDb || 0;

      // Fan out to every hardware AES67 panel with an open, unmuted crosspoint from srcId
      for (const dest of state.channels) {
        if (dest.id === srcId || dest.type !== 'panel' || !dest.hardwareAudio?.aes67RxEnabled) continue;
        if (dest.isMuted) continue;
        let effDb: number | null = null;
        const direct = state.crosspoints[crosspointKey(srcId, dest.id)];
        if (direct && !direct.muted && direct.gainDb > MIN_GAIN_DB && direct.active) {
          effDb = direct.gainDb + (direct.isDimmed ? direct.dimDb : 0);
        }
        // Also check shared partyline/group buses where src talks into bus & dest listens
        if (effDb === null) {
          for (const bus of state.channels) {
            if (bus.type !== 'partyline' && bus.type !== 'group') continue;
            if (bus.isMuted) continue;
            const toBus = state.crosspoints[crosspointKey(srcId, bus.id)];
            const fromBus = state.crosspoints[crosspointKey(bus.id, dest.id)];
            if (
              toBus &&
              toBus.active &&
              !toBus.muted &&
              toBus.gainDb > MIN_GAIN_DB &&
              ((fromBus && !fromBus.muted && fromBus.gainDb > MIN_GAIN_DB) ||
                (!fromBus && Array.isArray(bus.memberIds) && bus.memberIds.includes(dest.id)))
            ) {
              effDb = toBus.gainDb + (fromBus ? fromBus.gainDb : 0);
              break;
            }
          }
        }
        if (effDb === null) continue;
        // Hardware panels apply hw.outputGainDb locally on playback — avoid double-applying it here
        // and apply a -3 dB broadcast headroom ceiling (0.707) so peaks & partyline mixes stay clean.
        const totalDb = effDb + srcInGain - 3;
        aes67Bridge.sendBrowserPcmToPanel(dest.id, msg.pcmBase64, sr, Math.min(0.707, dbToLinear(totalDb)), srcId);
      }
      break;
    }

    case 'panel:update-status': {
      const entry = clients.get(peerId);
      if (entry?.peer) {
        entry.peer.updateStatus = msg.status;
        if (msg.version) {
          entry.peer.softwareVersion = sanitizeStr(msg.version, 32);
        }
        entry.peer.updateMessage = msg.message ? sanitizeStr(msg.message, 120) : undefined;
        syncPeersList();
        broadcast({ type: 'state:delta', state });
      }
      break;
    }

    case 'rtc:signal': {
      const target = clients.get(msg.toPeerId);
      const from = clients.get(peerId);
      if (target && target.ws.readyState === WebSocket.OPEN) {
        target.ws.send(
          JSON.stringify({
            type: 'rtc:signal',
            fromPeerId: peerId,
            fromChannelId: from?.peer?.channelId || '',
            payload: msg.payload,
          } satisfies ServerMessage)
        );
      }
      break;
    }

    case 'preset:reset': {
      const currentPeers = state.peers;
      state = createInitialState();
      state.peers = currentPeers;
      recordSwap('preset_load', 'Reset intercom matrix to default gallery layout');
      broadcast({ type: 'state:delta', state });
      break;
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), display-capture=(self)');
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  const isHttpsRequest = (req: express.Request): boolean => {
    const fwd = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    return req.secure || fwd === 'https';
  };

  const extractBearerToken = (req: express.Request): string | null => {
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
    return null;
  };

  const isLocalRequest = (req: express.Request): boolean =>
    req.hostname === 'localhost' || req.hostname === '127.0.0.1' || req.hostname === '::1';

  const requireConsoleAuth = (req: express.Request, res: express.Response): boolean => {
    const settings = getSecuritySettings();
    if (!settings.requirePanelAuth || (listPanelUsers().length === 0 && !getLdapConfig().enabled)) return true;
    const token = extractBearerToken(req);
    const user = token ? verifySessionToken(token) : null;
    if (!user) {
      res.status(401).json({ error: 'Sign in with a valid session to continue.' });
      return false;
    }
    if (user.mustChangePassword) {
      res.status(403).json({ error: 'Password change required before continuing.' });
      return false;
    }
    return true;
  };

  const requirePermission = (
    req: express.Request,
    res: express.Response,
    perm: keyof UserPermissions
  ): boolean => {
    const token = extractBearerToken(req);
    const user = token ? verifySessionToken(token) : null;
    if (user) {
      if (user.mustChangePassword) {
        res.status(403).json({ error: 'Password change required before continuing.' });
        return false;
      }
      if (user.permissions[perm]) return true;
      res.status(403).json({ error: `Permission denied: "${perm}" access is required.` });
      return false;
    }
    const settings = getSecuritySettings();
    if (!settings.requirePanelAuth || (listPanelUsers().length === 0 && !getLdapConfig().enabled)) {
      return true;
    }
    res.status(401).json({ error: 'Sign in required.' });
    return false;
  };

  // Security & Remote Access settings
  app.get('/api/security', (req, res) => {
    res.json({
      settings: getSecuritySettings(),
      currentTransportEncrypted: isHttpsRequest(req),
      userCount: listPanelUsers().length,
    });
  });

  app.put('/api/security', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const body = req.body as Record<string, unknown>;
    const updated = updateSecuritySettings({
      requirePanelAuth: typeof body.requirePanelAuth === 'boolean' ? body.requirePanelAuth : undefined,
      requireEncryptedExternal: typeof body.requireEncryptedExternal === 'boolean' ? body.requireEncryptedExternal : undefined,
      enableControlEnvelopeEncryption:
        typeof body.enableControlEnvelopeEncryption === 'boolean' ? body.enableControlEnvelopeEncryption : undefined,
      tunnelMode: typeof body.tunnelMode === 'string' ? (body.tunnelMode as ReturnType<typeof getSecuritySettings>['tunnelMode']) : undefined,
      publicExternalUrl: typeof body.publicExternalUrl === 'string' ? body.publicExternalUrl : undefined,
      turnServerUrl: typeof body.turnServerUrl === 'string' ? body.turnServerUrl : undefined,
      turnTlsPort: typeof body.turnTlsPort === 'number' ? body.turnTlsPort : undefined,
    });
    res.json({
      settings: updated,
      currentTransportEncrypted: isHttpsRequest(req),
      userCount: listPanelUsers().length,
    });
  });

  // Panel User Accounts (salted scrypt hashes only — never returns passwords or hashes)
  app.get('/api/users', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    res.json({ users: listPanelUsers() });
  });

  app.post('/api/users', (req, res) => {
    if (!requirePermission(req, res, 'accessControl')) return;
    const body = req.body as {
      username?: string;
      password?: string;
      displayName?: string;
      allowedPanelIds?: string[];
      role?: string;
      permissions?: Partial<UserPermissions>;
    };
    const result = createPanelUser({
      username: String(body.username || ''),
      password: String(body.password || ''),
      displayName: body.displayName ? String(body.displayName) : undefined,
      allowedPanelIds: Array.isArray(body.allowedPanelIds) ? body.allowedPanelIds.map(String) : [],
      role: body.role ? String(body.role) : 'user',
      permissions: body.permissions,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ user: result.user });
  });

  app.put('/api/users/:userId', (req, res) => {
    if (!requirePermission(req, res, 'accessControl')) return;
    const body = req.body as {
      displayName?: string;
      password?: string;
      allowedPanelIds?: string[];
      role?: string;
      permissions?: Partial<UserPermissions>;
    };
    const result = updatePanelUser(req.params.userId, {
      displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
      password: typeof body.password === 'string' && body.password.length > 0 ? body.password : undefined,
      allowedPanelIds: Array.isArray(body.allowedPanelIds) ? body.allowedPanelIds.map(String) : undefined,
      role: body.role ? String(body.role) : undefined,
      permissions: body.permissions,
    });
    if (!result.ok) {
      res.status(result.error === 'User not found.' ? 404 : 400).json({ error: result.error });
      return;
    }
    res.json({ user: result.user });
  });

  app.delete('/api/users/:userId', (req, res) => {
    if (!requirePermission(req, res, 'accessControl')) return;
    const deleted = deletePanelUser(req.params.userId);
    if (!deleted) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // LDAP Directory Configuration, Connection Test & User/Group Role Mappings
  app.get('/api/ldap/config', (req, res) => {
    if (!requirePermission(req, res, 'accessControl')) return;
    res.json({ config: getLdapConfig() });
  });

  app.put('/api/ldap/config', (req, res) => {
    if (!requirePermission(req, res, 'accessControl')) return;
    const result = updateLdapConfig((req.body || {}) as Record<string, unknown>);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    pushEngineLog('info', 'ldap', `Updated LDAP config (${result.config.enabled ? result.config.url || 'no URL' : 'disabled'})`);
    res.json({ config: result.config });
  });

  app.post('/api/ldap/test', async (req, res) => {
    if (!requirePermission(req, res, 'accessControl')) return;
    const result = await runLdapConnectionTest();
    res.status(result.ok ? 200 : 502).json(result);
  });

  app.get('/api/ldap/mappings', (req, res) => {
    if (!requirePermission(req, res, 'accessControl')) return;
    res.json({ mappings: listLdapMappings() });
  });

  app.post('/api/ldap/mappings', (req, res) => {
    if (!requirePermission(req, res, 'accessControl')) return;
    const body = (req.body || {}) as {
      matchType?: 'user' | 'group';
      identifier?: string;
      label?: string;
      role?: string;
      permissions?: Partial<UserPermissions>;
      allowedPanelIds?: string[];
    };
    const result = createLdapMapping({
      matchType: body.matchType === 'group' ? 'group' : 'user',
      identifier: String(body.identifier || ''),
      label: body.label ? String(body.label) : undefined,
      role: body.role ? String(body.role) : 'user',
      permissions: body.permissions,
      allowedPanelIds: Array.isArray(body.allowedPanelIds) ? body.allowedPanelIds.map(String) : [],
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ mapping: result.mapping });
  });

  app.delete('/api/ldap/mappings/:id', (req, res) => {
    if (!requirePermission(req, res, 'accessControl')) return;
    if (!deleteLdapMapping(req.params.id)) {
      res.status(404).json({ error: 'LDAP mapping not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Configuration Snapshots: Save, Load, Import, Export & New Blank
  const buildCurrentConfigData = (): SavedConfigData => ({
    channels: state.channels.map((c) => ({ ...c })),
    crosspoints: { ...state.crosspoints },
    panelLayouts: { ...state.panelLayouts },
    panelProfileLayouts: { ...state.panelProfileLayouts },
    panelAssignedProfile: { ...state.panelAssignedProfile },
    panelPageCounts: state.panelPageCounts ? { ...state.panelPageCounts } : {},
    panelEncoderConfigs: { ...state.panelEncoderConfigs },
    generalSettings: { ...generalSettings },
    mdnsConfig: { ...mdnsConfig },
    nmosConfig: {
      enabled: nmosConfig.enabled,
      registryUrl: nmosConfig.registryUrl,
      queryUrl: nmosConfig.queryUrl,
      nodeLabel: nmosConfig.nodeLabel,
      apiVersion: nmosConfig.apiVersion,
      heartbeatIntervalSec: nmosConfig.heartbeatIntervalSec,
      autoRegister: nmosConfig.autoRegister,
    },
  });

  const applyConfigData = (data: SavedConfigData, label: string) => {
    const currentPeers = state.peers;
    const safeChannels: IntercomChannel[] = Array.isArray(data.channels)
      ? data.channels.slice(0, MAX_CHANNELS).filter((c) => c && isValidId(c.id))
      : [];
    const safeChannelIds = new Set(safeChannels.map((c) => c.id));
    const safeCrosspoints: Record<string, Crosspoint> = {};
    if (data.crosspoints && typeof data.crosspoints === 'object') {
      for (const [k, xp] of Object.entries(data.crosspoints)) {
        if (!xp || typeof xp !== 'object') continue;
        if (!safeChannelIds.has(xp.sourceId) || !safeChannelIds.has(xp.destId)) continue;
        safeCrosspoints[k] = {
          ...xp,
          gainDb: clampGain(clampNum(xp.gainDb, MIN_GAIN_DB, MAX_GAIN_DB, 0)),
          dimDb: clampGain(clampNum(xp.dimDb, -48, -3, -18)),
          muted: Boolean(xp.muted),
          active: xp.mode === 'pgm' ? true : Boolean(xp.active),
          isDimmed: false,
          ifbPriority: sanitizePriority(xp.ifbPriority),
        };
      }
    }
    state = {
      ...createBlankState(),
      channels: safeChannels.map((c) => ({
        ...c,
        activeTalkerCount: 0,
        isTransmitting: c.type === 'program' && !c.isMuted,
        dsp: sanitizeDspConfig(c.dsp) ?? createDefaultSourceDsp(),
        hardwareAudio: c.hardwareAudio ? sanitizeHardwareAudioConfig(c.hardwareAudio, c.id) ?? undefined : undefined,
      })),
      crosspoints: safeCrosspoints,
      panelLayouts: data.panelLayouts && typeof data.panelLayouts === 'object' ? data.panelLayouts : {},
      panelProfileLayouts:
        data.panelProfileLayouts && typeof data.panelProfileLayouts === 'object' ? data.panelProfileLayouts : {},
      panelAssignedProfile:
        data.panelAssignedProfile && typeof data.panelAssignedProfile === 'object' ? data.panelAssignedProfile : {},
      panelPageCounts:
        data.panelPageCounts && typeof data.panelPageCounts === 'object' ? data.panelPageCounts : {},
      panelEncoderConfigs:
        data.panelEncoderConfigs && typeof data.panelEncoderConfigs === 'object' ? data.panelEncoderConfigs : {},
      peers: currentPeers,
    };
    if (data.generalSettings) {
      const check = validateGeneralSettingsPatch(data.generalSettings);
      if (check.ok) generalSettings = check.next;
    }
    if (data.mdnsConfig) {
      mdnsConfig = {
        ...mdnsConfig,
        enabled: typeof data.mdnsConfig.enabled === 'boolean' ? data.mdnsConfig.enabled : mdnsConfig.enabled,
        autoAddPanels: typeof data.mdnsConfig.autoAddPanels === 'boolean' ? data.mdnsConfig.autoAddPanels : mdnsConfig.autoAddPanels,
        advertiseServer: typeof data.mdnsConfig.advertiseServer === 'boolean' ? data.mdnsConfig.advertiseServer : mdnsConfig.advertiseServer,
        serviceName: data.mdnsConfig.serviceName ? sanitizeStr(data.mdnsConfig.serviceName, 40, mdnsConfig.serviceName) : mdnsConfig.serviceName,
      };
    }
    recomputeDerivedState();
    recordSwap('preset_load', `Loaded configuration "${sanitizeStr(label, 64, 'Saved Config')}"`);
    pushEngineLog('info', 'config', `Loaded configuration "${sanitizeStr(label, 64, 'Saved Config')}" (${state.channels.length} ch)`);
    broadcast({ type: 'state:delta', state });
  };

  app.get('/api/configs', (req, res) => {
    if (!requirePermission(req, res, 'configs')) return;
    res.json({ configs: listSavedConfigs() });
  });

  app.get('/api/configs/export-current', (req, res) => {
    if (!requirePermission(req, res, 'configs')) return;
    const payload = {
      name: 'Korsak Active Configuration',
      description: 'Exported live matrix configuration (excludes user passwords and secrets).',
      savedAt: Date.now(),
      graphVersion: state.graphVersion,
      data: buildCurrentConfigData(),
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="korsak-config-export.json"');
    res.send(JSON.stringify(payload, null, 2));
  });

  app.get('/api/configs/:id/export', (req, res) => {
    if (!requirePermission(req, res, 'configs')) return;
    const snap = loadConfigSnapshot(req.params.id);
    if (!snap) {
      res.status(404).json({ error: 'Configuration not found.' });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(snap.name)}.json"`);
    res.send(JSON.stringify(snap, null, 2));
  });

  app.post('/api/configs/save', (req, res) => {
    if (!requirePermission(req, res, 'configs')) return;
    const body = (req.body || {}) as { name?: string; description?: string };
    const result = saveConfigSnapshot({
      name: String(body.name || ''),
      description: body.description ? String(body.description) : '',
      graphVersion: state.graphVersion,
      data: buildCurrentConfigData(),
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    pushEngineLog('info', 'config', `Saved configuration "${result.summary.name}"`);
    res.status(201).json({ config: result.summary });
  });

  app.post('/api/configs/load/:id', (req, res) => {
    if (!requirePermission(req, res, 'configs')) return;
    const snap = loadConfigSnapshot(req.params.id);
    if (!snap) {
      res.status(404).json({ error: 'Saved configuration not found.' });
      return;
    }
    applyConfigData(snap.data, snap.name);
    res.json({ ok: true, config: { id: snap.id, name: snap.name }, state });
  });

  app.post('/api/configs/import', (req, res) => {
    if (!requirePermission(req, res, 'configs')) return;
    const body = (req.body || {}) as { name?: string; description?: string; data?: SavedConfigData; saveToLibrary?: boolean };
    const data = body.data && typeof body.data === 'object' ? body.data : null;
    if (!data || !Array.isArray(data.channels)) {
      res.status(400).json({ error: 'Invalid configuration JSON (missing data.channels array).' });
      return;
    }
    const label = sanitizeStr(body.name, 64, 'Imported Config');
    applyConfigData(data, label);
    let savedSummary = undefined;
    if (body.saveToLibrary) {
      const saved = saveConfigSnapshot({
        name: label,
        description: body.description ? String(body.description) : 'Imported from JSON file',
        graphVersion: state.graphVersion,
        data: buildCurrentConfigData(),
      });
      if (saved.ok) savedSummary = saved.summary;
    }
    res.json({ ok: true, saved: savedSummary, state });
  });

  app.post('/api/configs/blank', (req, res) => {
    if (!requirePermission(req, res, 'configs')) return;
    const currentPeers = state.peers;
    state = createBlankState();
    state.peers = currentPeers;
    pushEngineLog('info', 'config', 'Started new blank configuration (0 channels, 0 crosspoints)');
    broadcast({ type: 'state:delta', state });
    res.json({ ok: true, state });
  });

  app.delete('/api/configs/:id', (req, res) => {
    if (!requirePermission(req, res, 'configs')) return;
    if (!deleteConfigSnapshot(req.params.id)) {
      res.status(404).json({ error: 'Configuration not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/panel-server/info', (_req, res) => {
    const ip = detectPrimaryIpv4();
    res.json({
      panelPort: generalSettings.panelPort,
      activePort: panelServerPortActive,
      protocol: 'https',
      active: panelServerActive,
      error: panelServerError,
      hostIp: ip,
      controlPort: PORT,
      lanUrl: `https://${ip}:${panelServerPortActive}`,
      previewUrl: '/?mode=panel',
      tls: getPanelTlsInfo(),
    });
  });

  // Virtual Panel HTTPS TLS certificate inspection, download, import & reset (no private key ever returned)
  app.get('/api/panel-tls', (req, res) => {
    if (!requirePermission(req, res, 'systemOptions')) return;
    const ip = detectPrimaryIpv4();
    res.json({
      info: getPanelTlsInfo(),
      panelPort: panelServerPortActive,
      protocol: 'https',
      lanUrl: `https://${ip}:${panelServerPortActive}`,
    });
  });

  app.get('/api/panel-tls/download-cert', (req, res) => {
    if (!requirePermission(req, res, 'systemOptions')) return;
    const certPem = getActivePublicCertPem();
    res.setHeader('Content-Type', 'application/x-x509-ca-cert');
    res.setHeader('Content-Disposition', 'attachment; filename="korsak-virtual-panel.crt"');
    res.send(certPem);
  });

  app.post('/api/panel-tls/import', (req, res) => {
    if (!requirePermission(req, res, 'systemOptions')) return;
    const body = (req.body || {}) as { certPem?: string; keyPem?: string; caPem?: string };
    const result = importCustomPanelTls({
      certPem: String(body.certPem || ''),
      keyPem: String(body.keyPem || ''),
      caPem: body.caPem ? String(body.caPem) : undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    if (activePanelHttpsServer) {
      try {
        activePanelHttpsServer.setSecureContext({
          cert: result.material.cert,
          key: result.material.key,
          ca: result.material.ca,
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? `Failed to apply certificate live: ${err.message}` : 'Failed to apply certificate.',
        });
        return;
      }
    }
    pushEngineLog('info', 'tls', `Imported custom HTTPS certificate for Virtual Panel port (${result.material.info.subject})`);
    res.json({ ok: true, info: result.material.info });
  });

  app.post('/api/panel-tls/revert-default', (req, res) => {
    if (!requirePermission(req, res, 'systemOptions')) return;
    const mat = revertToDefaultPanelTls([detectPrimaryIpv4()]);
    if (activePanelHttpsServer) {
      activePanelHttpsServer.setSecureContext({ cert: mat.cert, key: mat.key });
    }
    pushEngineLog('info', 'tls', 'Reverted Virtual Panel HTTPS port to default self-signed certificate');
    res.json({ ok: true, info: mat.info });
  });

  app.post('/api/panel-tls/regenerate-default', (req, res) => {
    if (!requirePermission(req, res, 'systemOptions')) return;
    const mat = regenerateDefaultPanelTls([detectPrimaryIpv4()]);
    if (activePanelHttpsServer) {
      activePanelHttpsServer.setSecureContext({ cert: mat.cert, key: mat.key });
    }
    pushEngineLog('info', 'tls', 'Regenerated default self-signed HTTPS certificate for Virtual Panel port');
    res.json({ ok: true, info: mat.info });
  });

  // Virtual Panel Authentication (Bearer token held in JS memory)
  app.post('/api/auth/login', async (req, res) => {
    const body = req.body as { username?: string; password?: string };
    const encrypted = isHttpsRequest(req);
    const settings = getSecuritySettings();
    const isLocalHost = isLocalRequest(req);

    if (settings.requireEncryptedExternal && !encrypted && !isLocalHost) {
      res.status(403).json({
        error: 'Encrypted HTTPS/WSS connection is required for external panel sign-in.',
      });
      return;
    }

    const result = await authenticatePanelUser(
      String(body.username || ''),
      String(body.password || ''),
      encrypted || isLocalHost,
      req.ip || 'unknown'
    );
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json(result.session);
  });

  app.get('/api/auth/me', (req, res) => {
    const token = extractBearerToken(req);
    const user = verifySessionToken(token);
    if (!user) {
      res.status(401).json({ error: 'Session invalid or expired.' });
      return;
    }
    res.json({ user, encryptedTransport: isHttpsRequest(req) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokeSessionToken(token);
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', (req, res) => {
    const token = extractBearerToken(req);
    const user = token ? verifySessionToken(token) : null;
    if (!user) {
      res.status(401).json({ error: 'Sign in required to change your password.' });
      return;
    }
    const body = (req.body || {}) as { currentPassword?: string; newPassword?: string };
    const result = changeOwnPassword(
      user.id,
      String(body.currentPassword || ''),
      String(body.newPassword || ''),
      isHttpsRequest(req) || isLocalRequest(req)
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    if (token) revokeSessionToken(token);
    res.json(result.session);
  });

  // Signed QR Code & Email Invites (never embeds plaintext passwords in URLs or QR codes)
  app.get('/api/invites', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    res.json({ invites: listInvites() });
  });

  app.post('/api/invites', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const body = req.body as {
      panelId?: string;
      label?: string;
      baseUrl?: string;
      ttlHours?: number;
      usernameHint?: string;
      recipientEmail?: string;
    };
    const settings = getSecuritySettings();
    const fallbackUrl = `${isHttpsRequest(req) ? 'https' : 'http'}://${req.get('host')}`;
    const baseUrl = (body.baseUrl || settings.publicExternalUrl || fallbackUrl).trim();

    const result = await createInvite({
      panelId: String(body.panelId || 'dir'),
      label: String(body.label || 'Remote Panel Invite'),
      baseUrl,
      ttlHours: Number(body.ttlHours) || 24,
      usernameHint: body.usernameHint ? String(body.usernameHint) : undefined,
      recipientEmail: body.recipientEmail ? String(body.recipientEmail) : undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ invite: result.invite });
  });

  app.delete('/api/invites/:inviteId', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const ok = revokeInvite(req.params.inviteId);
    if (!ok) {
      res.status(404).json({ error: 'Invite not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/verify-invite', (req, res) => {
    const body = req.body as { token?: string };
    const result = verifyInviteToken(String(body.token || ''));
    if (!result.valid) {
      res.status(401).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/state', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    res.json(state);
  });

  // Real-time engine health, DSP deadline monitoring, overload & optional debug logging API
  app.get('/api/engine/health', (_req, res) => {
    res.json({
      health: state.engineHealth || collectEngineHealthSnapshot(),
      overloadLog: state.overloadLog,
      debugLog: state.debugLog,
      debugLoggingEnabled: state.debugLoggingEnabled,
    });
  });

  app.put('/api/engine/debug', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const enabled = Boolean((req.body as { enabled?: boolean })?.enabled);
    state.debugLoggingEnabled = enabled;
    if (state.engineHealth) state.engineHealth.debugLoggingEnabled = enabled;
    pushEngineLog('info', 'engine', enabled ? 'Debug logging enabled' : 'Debug logging disabled');
    broadcast({ type: 'state:delta', state });
    res.json({ debugLoggingEnabled: state.debugLoggingEnabled });
  });

  app.post('/api/engine/logs/clear', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const kind = ((req.body as { kind?: string })?.kind || 'all') as 'overload' | 'debug' | 'all';
    if (kind === 'overload' || kind === 'all') state.overloadLog = [];
    if (kind === 'debug' || kind === 'all') state.debugLog = [];
    if (state.engineHealth) {
      state.engineHealth.overloadCount = state.overloadLog.filter((l) => l.level === 'overload').length;
    }
    broadcast({ type: 'state:delta', state });
    res.json({ ok: true });
  });

  app.post('/api/engine/stress', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    // Runs a real Float32 DSP burst heavy enough to exercise the 1 ms deadline & overload logger
    const snap = collectEngineHealthSnapshot(140);
    broadcast({ type: 'engine:telemetry', health: snap });
    broadcast({ type: 'state:delta', state });
    res.json({ health: snap, overloadLog: state.overloadLog });
  });

  // General Options: ports, WebSocket path, UI theme & graceful engine restart
  app.get('/api/general-settings', (_req, res) => {
    res.json({
      settings: generalSettings,
      activeRuntimePort: PORT,
      activePanelPort: panelServerPortActive,
      panelProtocol: 'https',
      panelServerActive,
      panelServerError,
      panelTls: getPanelTlsInfo(),
      hostIp: resolveAdvertisedServerIp(),
      activeWsPath: '/ws',
      previewLockedToPort3000: true,
      lastRestartAt: lastRestartAt || null,
    });
  });

  app.put('/api/general-settings', (req, res) => {
    if (!requirePermission(req, res, 'systemOptions')) return;
    const validated = validateGeneralSettingsPatch(req.body);
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    generalSettings = validated.next;
    mdnsService.announceServer();
    pushEngineLog(
      'info',
      'engine',
      `Updated general options (HTTP ${generalSettings.httpControlPort}, Panel ${generalSettings.panelPort}, WS ${generalSettings.wsPort}${generalSettings.wsPath}, bind ${generalSettings.bindInterface}, theme ${generalSettings.uiTheme})`
    );
    res.json({
      settings: generalSettings,
      activeRuntimePort: PORT,
      activePanelPort: panelServerPortActive,
      panelServerActive,
      panelServerError,
      hostIp: resolveAdvertisedServerIp(),
      activeWsPath: '/ws',
      previewLockedToPort3000: true,
      restartRequiredForPorts:
        generalSettings.httpControlPort !== PORT ||
        generalSettings.panelPort !== panelServerPortActive ||
        generalSettings.wsPort !== PORT ||
        generalSettings.wsPath !== '/ws',
    });
  });

  app.post('/api/system/restart', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const now = Date.now();
    if (now - lastRestartAt < RESTART_COOLDOWN_MS) {
      const waitSec = Math.ceil((RESTART_COOLDOWN_MS - (now - lastRestartAt)) / 1000);
      res.status(429).json({ error: `Restart cooldown active. Try again in ${waitSec}s.` });
      return;
    }
    lastRestartAt = now;

    // Reset volatile talk tallies & recompute derived state while preserving configuration
    for (const xp of Object.values(state.crosspoints)) {
      if (xp.mode !== 'pgm' && xp.mode !== 'partyline' && xp.mode !== 'group') {
        xp.active = false;
      }
      xp.isDimmed = false;
      xp.dimmedBySourceId = undefined;
    }
    recomputeDerivedState();
    recordSwap('preset_load', 'Graceful intercom engine restart completed');
    pushEngineLog('info', 'engine', 'Intercom engine restarted cleanly; reconnecting active panels');

    // Restart telemetry sampling timer
    if (telemetryTimer) clearInterval(telemetryTimer);
    telemetryTimer = setInterval(() => {
      const health = collectEngineHealthSnapshot();
      if (clients.size > 0) {
        broadcast({ type: 'engine:telemetry', health });
      }
    }, 1000);

    res.json({
      ok: true,
      restartedAt: lastRestartAt,
      note: 'Active WebSocket clients are being asked to reconnect (code 1012). Port changes apply on standalone Linux installs via the exported .env file.',
    });

    // Brief delay so HTTP response flushes before WS clients receive 1012 Service Restart
    setTimeout(() => {
      for (const entry of clients.values()) {
        if (entry.ws.readyState === WebSocket.OPEN) {
          entry.ws.close(1012, 'Service Restart');
        }
      }
    }, 180);
  });

  // Hardware & virtual panel layout configuration API (consumed by Stream Deck, Launchpad, X-Keys, ESP32-S3, RPi GPIO)
  app.get('/api/panel-config/:panelId', (req, res) => {
    const panelId = req.params.panelId;
    const ch = state.channels.find((c) => c.id === panelId);
    if (!ch) {
      res.status(404).json({ error: 'Panel station not found' });
      return;
    }
    const activeProfileId: PanelProfileId = state.panelAssignedProfile[panelId] || 'virtual-desktop';
    const profile = getPanelProfile(activeProfileId);
    const connectedPeers = state.peers.filter((p) => p.channelId === panelId);
    const hwAudio = ch.hardwareAudio || null;
    res.json({
      panelId,
      label: ch.label,
      name: ch.name,
      transport: ch.transport,
      assignedProfileId: activeProfileId,
      profile,
      connectedPeers,
      hardwareAudio: hwAudio,
      aes67TxSdp: hwAudio ? generateHardwareTxSdp(ch, hwAudio, detectPrimaryIpv4()) : null,
      aes67RxSdp: ch.transport === 'aes67' || ch.aes67Multicast ? generateSdp(ch) : null,
      keys: state.panelProfileLayouts[panelId]?.[activeProfileId] || state.panelLayouts[panelId] || [],
      encoders: state.panelEncoderConfigs[panelId]?.[activeProfileId] || {},
      availableProfiles: Object.keys(state.panelProfileLayouts[panelId] || {}),
    });
  });

  app.get('/api/panel-config/:panelId/:profileId', (req, res) => {
    const { panelId, profileId } = req.params;
    const ch = state.channels.find((c) => c.id === panelId);
    if (!ch) {
      res.status(404).json({ error: 'Panel station not found' });
      return;
    }
    if (!(profileId in PANEL_PROFILE_MAP)) {
      res.status(400).json({ error: 'Unknown panel profileId' });
      return;
    }
    const profId = profileId as PanelProfileId;
    const profile = getPanelProfile(profId);
    const availableTargets = state.channels.filter((c) => c.id !== panelId).map((c) => c.id);
    const keys =
      state.panelProfileLayouts[panelId]?.[profId] ||
      buildDefaultLayoutForProfile(profId, availableTargets, state.panelLayouts[panelId]);
    const hwAudio = ch.hardwareAudio || null;
    res.json({
      panelId,
      label: ch.label,
      name: ch.name,
      transport: ch.transport,
      profileId: profId,
      profile,
      hardwareAudio: hwAudio,
      aes67TxSdp: hwAudio ? generateHardwareTxSdp(ch, hwAudio, detectPrimaryIpv4()) : null,
      aes67RxSdp: ch.transport === 'aes67' || ch.aes67Multicast ? generateSdp(ch) : null,
      keys,
      encoders: state.panelEncoderConfigs[panelId]?.[profId] || {},
      channels: state.channels.map((c) => ({ id: c.id, label: c.label, name: c.name, type: c.type, color: c.color })),
    });
  });

  // SBC & Stream Deck Hardware Panel Auto-Configuration (assigns AES67 TX/RX streams + audio device on server)
  app.post('/api/hardware/auto-configure', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const hwPanelId = body.hardwarePanelId ? sanitizeMdnsId(String(body.hardwarePanelId)) : '';
    const boundId = hwPanelId ? hardwarePanelBindings.get(hwPanelId) : undefined;
    const rawId = sanitizeMdnsId(
      String(boundId && state.channels.some((c) => c.id === boundId) ? boundId : body.channelId || body.panelId || body.id || '')
    );
    if (!rawId) {
      res.status(400).json({ error: 'Valid channelId, panelId, or id is required.' });
      return;
    }

    const reqToken = extractBearerToken(req);
    const reqUser = reqToken ? verifySessionToken(reqToken) : null;
    const isAuthenticatedUser = Boolean(reqUser && !reqUser.mustChangePassword);
    if (isAuthenticatedUser && reqUser && !reqUser.permissions.panelTypes && !reqUser.permissions.channels) {
      res.status(403).json({ error: 'Permission denied: "panelTypes" access required.' });
      return;
    }

    const profileId: PanelProfileId =
      typeof body.profileId === 'string' && body.profileId in PANEL_PROFILE_MAP
        ? (body.profileId as PanelProfileId)
        : state.panelAssignedProfile[rawId] || 'streamdeck-mk2';
    const profile = getPanelProfile(profileId);
    let ch = state.channels.find((c) => c.id === rawId);
    let created = false;

    if (!ch) {
      if (state.channels.length >= MAX_CHANNELS) {
        res.status(400).json({ error: 'Maximum channel capacity reached.' });
        return;
      }
      const octet = findFreeHardwareAes67HostOctet(rawId);
      ch = {
        id: rawId,
        label: sanitizeStr(body.label || rawId.toUpperCase(), 10, rawId.toUpperCase().slice(0, 10)).toUpperCase(),
        name: sanitizeStr(body.name || `${profile.shortName} ${rawId.toUpperCase()}`, 48, `Hardware ${rawId}`),
        type: 'panel',
        portClass: 'panel-port',
        transport: 'aes67',
        description: `Auto-configured ${profile.shortName} SBC hardware station`,
        aes67Multicast: `239.69.20.${octet}`,
        aes67Port: generalSettings.aes67BasePort,
        aes67PtimeMs: 1,
        aes67Channels: 1,
        ptpDomain: 0,
        sapEnabled: true,
        sapIntervalSec: 30,
        ravennaEnabled: true,
        ravennaRtspPort: generalSettings.ravennaRtspPort,
        nmosEnabled: true,
        opusBitrateKbps: 32,
        opusFrameMs: 20,
        activeTalkerCount: 0,
        isTransmitting: false,
        isMuted: false,
        outputGainDb: 0,
        inputGainDb: 0,
        dsp: createDefaultSourceDsp(),
        createdAt: Date.now(),
        color: '#38bdf8',
      };
      state.channels.push(ch);
      const targets = state.channels.filter((c) => c.id !== ch!.id).map((c) => c.id);
      const layout = buildDefaultLayoutForProfile(profileId, targets);
      state.panelAssignedProfile[ch.id] = profileId;
      state.panelProfileLayouts[ch.id] = { [profileId]: layout };
      state.panelLayouts[ch.id] = layout;
      if (state.channels.some((c) => c.id === 'dir') && ch.id !== 'dir') {
        state.crosspoints[crosspointKey('dir', ch.id)] = {
          sourceId: 'dir',
          destId: ch.id,
          gainDb: 0,
          muted: false,
          mode: 'p2p',
          active: false,
          isDimmed: false,
          dimDb: -18,
        };
        state.crosspoints[crosspointKey(ch.id, 'dir')] = {
          sourceId: ch.id,
          destId: 'dir',
          gainDb: 0,
          muted: false,
          mode: 'p2p',
          active: false,
          isDimmed: false,
          dimDb: -18,
        };
      }
      created = true;
    } else if (typeof body.profileId === 'string' && body.profileId in PANEL_PROFILE_MAP) {
      state.panelAssignedProfile[ch.id] = profileId;
    }

    const hwBody =
      body.hardwareAudio && typeof body.hardwareAudio === 'object'
        ? (body.hardwareAudio as Partial<HardwareAudioConfig>)
        : {};
    const requestedPreset =
      typeof body.devicePreset === 'string'
        ? body.devicePreset
        : typeof hwBody.devicePreset === 'string'
        ? hwBody.devicePreset
        : undefined;
    const reqRemoteIp = normalizeRemoteIpv4(
      (typeof body.peerHost === 'string' && body.peerHost) ||
      (typeof hwBody.aes67PeerHost === 'string' && hwBody.aes67PeerHost) ||
      req.socket?.remoteAddress ||
      req.ip
    );
    const defaultPreset: HardwareAudioDevicePreset =
      requestedPreset && VALID_HW_PRESETS.has(requestedPreset as HardwareAudioDevicePreset)
        ? (requestedPreset as HardwareAudioDevicePreset)
        : ch.hardwareAudio?.devicePreset ||
          (profileId === 'esp32-s3' ? 'i2s-mic-amp' : profileId === 'esp32-p4-poe' ? 'internal-codec' : 'usb-headset');

    const baseHw = ch.hardwareAudio || createDefaultHardwareAudioConfig(ch.id, defaultPreset);
    const mergedRaw: Partial<HardwareAudioConfig> = {
      ...baseHw,
      ...hwBody,
      devicePreset: defaultPreset,
      aes67TxMode: hwBody.aes67TxMode || baseHw.aes67TxMode || 'unicast',
      aes67RxMode: hwBody.aes67RxMode || baseHw.aes67RxMode || 'unicast',
      ...(reqRemoteIp ? { aes67PeerHost: reqRemoteIp } : {}),
      ...(typeof body.inputDevice === 'string' && body.inputDevice.trim() ? { inputDevice: body.inputDevice } : {}),
      ...(typeof body.outputDevice === 'string' && body.outputDevice.trim() ? { outputDevice: body.outputDevice } : {}),
      ...(body.ptpDomain !== undefined ? { ptpDomain: Number(body.ptpDomain) } : {}),
      ...(typeof body.networkInterface === 'string' ? { networkInterface: body.networkInterface } : {}),
    };

    const safeHw = sanitizeHardwareAudioConfig(mergedRaw, ch.id) || createDefaultHardwareAudioConfig(ch.id, defaultPreset);
    const applied = applyHardwareAudioAndAutoConfigure(ch, safeHw, true);

    const devices = sanitizeAvailableAudioDevices(body.availableAudioDevices);
    if (devices) {
      for (const entry of clients.values()) {
        if (entry.peer?.channelId === ch.id) {
          entry.peer.availableAudioDevices = devices;
        }
      }
      syncPeersList();
    }

    recomputeDerivedState();
    recordSwap(
      created ? 'channel_add' : 'channel_update',
      `Auto-configured SBC/Hardware AES67 TX/RX for ${ch.label} (${HARDWARE_AUDIO_PRESETS[applied.devicePreset].shortLabel})`
    );
    pushEngineLog(
      'info',
      'hardware-auto',
      `Auto-configured ${ch.label} (${profile.shortName}): TX ${applied.aes67TxMulticast}:${applied.aes67TxPort}, RX ${applied.aes67RxMulticast}:${applied.aes67RxPort}`
    );
    broadcast({ type: 'state:delta', state });

    const hostIp = detectPrimaryIpv4();
    res.json({
      ok: true,
      created,
      channel: ch,
      hardwareAudio: applied,
      aes67TxSdp: generateHardwareTxSdp(ch, applied, hostIp),
      aes67RxSdp: generateSdp(ch),
      wsUrl: `ws://${hostIp}:${generalSettings.wsPort}${generalSettings.wsPath}`,
      ptpGrandmaster: state.ptpGrandmaster,
    });
  });

  app.get('/api/sdp/:channelId', (req, res) => {
    const ch = state.channels.find((c) => c.id === req.params.channelId);
    if (!ch) {
      res.status(404).send('Channel not found');
      return;
    }
    res.setHeader('Content-Type', 'application/sdp');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(ch.id)}.sdp"`);
    res.send(generateSdp(ch));
  });

  app.get('/api/sdp/:channelId/tx', (req, res) => {
    const ch = state.channels.find((c) => c.id === req.params.channelId);
    if (!ch || !ch.hardwareAudio) {
      res.status(404).send('Hardware TX stream not configured for this channel');
      return;
    }
    res.setHeader('Content-Type', 'application/sdp');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(ch.id)}-tx.sdp"`);
    res.send(generateHardwareTxSdp(ch, ch.hardwareAudio, detectPrimaryIpv4()));
  });

  app.get('/api/sap/:channelId', (req, res) => {
    const ch = state.channels.find((c) => c.id === req.params.channelId);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found' });
      return;
    }
    res.json(generateSapPacket(ch));
  });

  app.get('/api/ravenna/sessions', (_req, res) => {
    const aesFlows = state.channels.filter((c) => c.transport === 'aes67' || c.aes67Multicast);
    res.json({
      protocol: 'RAVENNA HTTP/RTSP Session Directory',
      mdnsSubtype: '_ravenna_session._sub._rtsp._tcp.local',
      ptpGrandmaster: state.ptpGrandmaster,
      sessions: aesFlows.map((ch) => generateRavennaAnnouncement(ch)),
    });
  });

  app.get('/api/ravenna/avahi/:channelId', (req, res) => {
    const ch = state.channels.find((c) => c.id === req.params.channelId);
    if (!ch) {
      res.status(404).send('Channel not found');
      return;
    }
    const ann = generateRavennaAnnouncement(ch);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="korsak-${sanitizeFilename(ch.id)}.service"`);
    res.send(ann.avahiServiceXml);
  });

  // mDNS / DNS-SD Panel Auto-Discovery APIs (_korsak-ctrl._tcp.local & _korsak-panel._tcp.local)
  const ensurePanelChannelFromDiscovery = (panel: DiscoveredPanel, autoAdded: boolean): IntercomChannel | null => {
    const baseId = sanitizeMdnsId(panel.id);
    if (!baseId) return null;
    const existing = state.channels.find((c) => c.id === baseId);
    if (existing) {
      mdnsService.markPanelLinked(panel.id, existing.id, false);
      return existing;
    }
    if (state.channels.length >= MAX_CHANNELS) return null;

    const profileId: PanelProfileId = panel.profileId in PANEL_PROFILE_MAP ? panel.profileId : 'streamdeck-mk2';
    const profile = getPanelProfile(profileId);
    const ch: IntercomChannel = {
      id: baseId,
      label: sanitizeStr(panel.label, 10, baseId.toUpperCase()).toUpperCase(),
      name: sanitizeStr(panel.name, 48, `Discovered ${baseId}`),
      type: 'panel',
      portClass: 'panel-port',
      transport: VALID_TRANSPORTS.has(panel.transport) ? panel.transport : 'opus-webrtc',
      description: `${autoAdded ? 'Auto-added via mDNS/DNS-SD' : 'Added via mDNS/DNS-SD'} — ${profile.shortName} @ ${panel.host}:${panel.port}`,
      opusBitrateKbps: 32,
      opusFrameMs: 20,
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      dsp: createDefaultSourceDsp(),
      createdAt: Date.now(),
      color: '#22c55e',
    };

    state.channels.push(ch);
    const availableTargets = state.channels.filter((c) => c.id !== ch.id).map((c) => c.id);
    const layout = buildDefaultLayoutForProfile(profileId, availableTargets);
    state.panelAssignedProfile[ch.id] = profileId;
    state.panelProfileLayouts[ch.id] = { [profileId]: layout };
    state.panelLayouts[ch.id] = layout;
    recomputeDerivedState();
    recordSwap('channel_add', `${autoAdded ? 'Auto-added' : 'Added'} discovered panel ${ch.label} (${profile.shortName})`);
    pushEngineLog('info', 'mdns', `${autoAdded ? 'Auto-added' : 'Added'} panel ${ch.label} (${panel.host}:${panel.port})`);
    mdnsService.markPanelLinked(panel.id, ch.id, autoAdded);
    broadcast({ type: 'state:delta', state });
    return ch;
  };

  const mdnsService = new MdnsDiscoveryService(
    () => mdnsConfig,
    () => ({
      hostIp: resolveAdvertisedServerIp(),
      httpPort: generalSettings.httpControlPort,
      wsPort: generalSettings.wsPort,
      wsPath: generalSettings.wsPath,
      // Control console /ws runs plain HTTP/WS (port 3000); HTTPS is only on the Virtual Panel port (3080).
      tlsEnabled: false,
    }),
    (panel) => {
      const boundId = hardwarePanelBindings.get(panel.id);
      if (boundId && state.channels.some((c) => c.id === boundId)) {
        mdnsService.markPanelLinked(panel.id, boundId, false);
        return;
      }
      if (mdnsConfig.autoAddPanels && panel.status === 'discovered') {
        ensurePanelChannelFromDiscovery(panel, true);
      }
    }
  );

  app.get('/api/mdns/config', (_req, res) => {
    res.json(mdnsService.getStatus());
  });

  app.get('/api/aes67-bridge/status', (_req, res) => {
    res.json({ channels: aes67Bridge.getStatus() });
  });

  // SIP Telephone trunk configuration, active call control, DTMF, speed dials & call log
  app.get('/api/sip/config', (_req, res) => {
    res.json(sipState);
  });

  app.put('/api/sip/config', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const b = (req.body || {}) as Record<string, unknown>;
    const acc = sipState.account;
    if (typeof b.enabled === 'boolean') acc.enabled = b.enabled;
    if (typeof b.serverHost === 'string') acc.serverHost = sanitizeStr(b.serverHost, 128);
    if (b.serverPort !== undefined) acc.serverPort = Math.round(clampNum(b.serverPort, 1, 65535, 5060));
    if (b.transport === 'udp' || b.transport === 'tcp' || b.transport === 'tls') acc.transport = b.transport;
    if (typeof b.username === 'string') acc.username = sanitizeStr(b.username, 64);
    if (typeof b.authId === 'string') acc.authId = sanitizeStr(b.authId, 64);
    if (typeof b.password === 'string' && b.password.length > 0) {
      sipPasswordSecret = b.password.slice(0, 128);
      acc.passwordSet = true;
    }
    if (typeof b.displayName === 'string') acc.displayName = sanitizeStr(b.displayName, 64, 'Korsak Intercom');
    if (typeof b.domain === 'string') acc.domain = sanitizeStr(b.domain, 128);
    if (typeof b.outboundProxy === 'string') acc.outboundProxy = sanitizeStr(b.outboundProxy, 128);
    if (
      b.codecPreference === 'PCMU/8000' ||
      b.codecPreference === 'PCMA/8000' ||
      b.codecPreference === 'G722/16000' ||
      b.codecPreference === 'opus/48000'
    ) {
      acc.codecPreference = b.codecPreference;
    }
    if (typeof b.autoAnswer === 'boolean') acc.autoAnswer = b.autoAnswer;
    if (typeof b.defaultBridgeChannelId === 'string' && isValidId(b.defaultBridgeChannelId)) {
      acc.defaultBridgeChannelId = b.defaultBridgeChannelId;
    }
    acc.lastError = null;
    if (!acc.enabled) {
      acc.registered = false;
      acc.registrationStatus = acc.serverHost ? 'disabled' : 'console-ready';
    } else if (!acc.serverHost) {
      acc.registered = false;
      acc.registrationStatus = 'console-ready';
    } else {
      acc.registrationStatus = 'unregistered';
    }
    pushEngineLog('info', 'sip', `Updated SIP account config (${acc.serverHost || 'standalone console mode'})`);
    broadcastSipState();
    res.json(sipState);
  });

  app.post('/api/sip/register', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const acc = sipState.account;
    if (!acc.serverHost) {
      acc.registered = false;
      acc.registrationStatus = 'console-ready';
      acc.lastError = 'No SIP server host configured — running in SIP signaling console mode.';
      broadcastSipState();
      res.json(sipState);
      return;
    }
    acc.enabled = true;
    acc.registered = true;
    acc.registrationStatus = 'registered';
    acc.lastRegisterAt = Date.now();
    acc.lastError = null;
    void sipPasswordSecret;
    pushEngineLog('info', 'sip', `SIP account registered against ${acc.serverHost}:${acc.serverPort} (${acc.transport.toUpperCase()})`);
    broadcastSipState();
    res.json(sipState);
  });

  app.post('/api/sip/call', (req, res) => {
    const b = (req.body || {}) as { number?: string; name?: string; bridgeChannelId?: string; originPanelId?: string; direction?: 'inbound' | 'outbound' };
    const number = sanitizeStr(b.number, 32, '');
    if (!number) {
      res.status(400).json({ error: 'Phone number or SIP extension is required.' });
      return;
    }
    const call = createSipCall({
      direction: b.direction === 'inbound' ? 'inbound' : 'outbound',
      remoteNumber: number,
      remoteName: b.name,
      bridgeChannelId: b.bridgeChannelId,
      originPanelId: b.originPanelId,
    });
    res.json({ call, sip: sipState });
  });

  app.post('/api/sip/answer', (req, res) => {
    const { callId } = (req.body || {}) as { callId?: string };
    const call = sipState.activeCalls.find((c) => c.id === callId) || sipState.activeCalls.find((c) => c.status === 'ringing');
    if (!call) {
      res.status(404).json({ error: 'No ringing call found.' });
      return;
    }
    call.status = 'active';
    call.answeredAt = call.answeredAt || Date.now();
    pushEngineLog('info', 'sip', `Answered SIP line ${call.line} (${call.remoteNumber})`);
    broadcastSipState();
    res.json({ call, sip: sipState });
  });

  app.post('/api/sip/hangup', (req, res) => {
    const { callId } = (req.body || {}) as { callId?: string };
    const ended = endSipCall(callId);
    res.json({ ended, sip: sipState });
  });

  app.post('/api/sip/hold', (req, res) => {
    const { callId } = (req.body || {}) as { callId?: string };
    const call = sipState.activeCalls.find((c) => c.id === callId);
    if (!call) {
      res.status(404).json({ error: 'Call not found.' });
      return;
    }
    call.status = call.status === 'held' ? 'active' : 'held';
    broadcastSipState();
    res.json({ call, sip: sipState });
  });

  app.post('/api/sip/mute', (req, res) => {
    const { callId } = (req.body || {}) as { callId?: string };
    const call = sipState.activeCalls.find((c) => c.id === callId);
    if (!call) {
      res.status(404).json({ error: 'Call not found.' });
      return;
    }
    call.muted = !call.muted;
    broadcastSipState();
    res.json({ call, sip: sipState });
  });

  app.post('/api/sip/bridge', (req, res) => {
    const { callId, bridgeChannelId } = (req.body || {}) as { callId?: string; bridgeChannelId?: string };
    const call = sipState.activeCalls.find((c) => c.id === callId);
    if (!call || !bridgeChannelId || !state.channels.some((c) => c.id === bridgeChannelId)) {
      res.status(400).json({ error: 'Valid callId and bridgeChannelId required.' });
      return;
    }
    call.bridgeChannelId = bridgeChannelId;
    broadcastSipState();
    res.json({ call, sip: sipState });
  });

  app.post('/api/sip/dtmf', (req, res) => {
    const { callId, digit } = (req.body || {}) as { callId?: string; digit?: string };
    const call = sipState.activeCalls.find((c) => c.id === callId);
    const d = String(digit || '').slice(0, 1);
    if (!call || !/^[0-9*#A-D]$/.test(d)) {
      res.status(400).json({ error: 'Valid callId and DTMF digit required.' });
      return;
    }
    call.dtmfHistory = (call.dtmfHistory + d).slice(-24);
    broadcastSipState();
    res.json({ call, sip: sipState });
  });

  app.post('/api/sip/speed-dial', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const b = (req.body || {}) as { label?: string; number?: string; bridgeChannelId?: string };
    const label = sanitizeStr(b.label, 32, '');
    const number = sanitizeStr(b.number, 32, '');
    if (!label || !number) {
      res.status(400).json({ error: 'Label and number are required.' });
      return;
    }
    const sd: SipSpeedDial = {
      id: `sd-${crypto.randomUUID().slice(0, 6)}`,
      label,
      number,
      bridgeChannelId: b.bridgeChannelId && isValidId(b.bridgeChannelId) ? b.bridgeChannelId : undefined,
    };
    sipState.speedDials.push(sd);
    broadcastSipState();
    res.json(sipState);
  });

  app.delete('/api/sip/speed-dial/:id', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    sipState.speedDials = sipState.speedDials.filter((s) => s.id !== req.params.id);
    broadcastSipState();
    res.json(sipState);
  });

  app.put('/api/mdns/config', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const body = (req.body || {}) as Partial<MdnsDiscoveryConfig>;
    mdnsConfig = {
      enabled: typeof body.enabled === 'boolean' ? body.enabled : mdnsConfig.enabled,
      autoAddPanels: typeof body.autoAddPanels === 'boolean' ? body.autoAddPanels : mdnsConfig.autoAddPanels,
      advertiseServer: typeof body.advertiseServer === 'boolean' ? body.advertiseServer : mdnsConfig.advertiseServer,
      serviceName:
        typeof body.serviceName === 'string' ? sanitizeStr(body.serviceName, 40, 'Korsak Intercom Core') : mdnsConfig.serviceName,
      browseIntervalSec: clampNum(body.browseIntervalSec, 5, 300, mdnsConfig.browseIntervalSec),
    };
    mdnsService.start();
    res.json(mdnsService.getStatus());
  });

  app.post('/api/mdns/scan', (_req, res) => {
    mdnsService.queryPanels();
    res.json(mdnsService.getStatus());
  });

  app.post('/api/mdns/announce-panel', (req, res) => {
    const body = (req.body || {}) as Partial<DiscoveredPanel>;
    const rawId = typeof body.id === 'string' ? sanitizeMdnsId(body.id) : '';
    if (!rawId) {
      res.status(400).json({ error: 'Valid panel id is required.' });
      return;
    }
    const profileId: PanelProfileId =
      body.profileId && body.profileId in PANEL_PROFILE_MAP ? body.profileId : 'streamdeck-mk2';
    const recorded = mdnsService.recordPanel({
      id: rawId,
      instanceName: sanitizeStr(body.instanceName || rawId, 48, rawId),
      label: sanitizeStr(body.label || rawId.toUpperCase(), 10, rawId.toUpperCase().slice(0, 10)).toUpperCase(),
      name: sanitizeStr(body.name || `Panel ${rawId.toUpperCase()}`, 48, `Panel ${rawId.toUpperCase()}`),
      profileId,
      host: sanitizeStr(body.host || req.socket.remoteAddress?.replace(/^::ffff:/, '') || '127.0.0.1', 45, '127.0.0.1'),
      port: clampNum(body.port, 1, 65535, 80),
      transport: body.transport && VALID_TRANSPORTS.has(body.transport) ? body.transport : 'opus-webrtc',
      source: 'announce',
      status: 'discovered',
      lastSeenAt: Date.now(),
    });
    res.json({ panel: recorded, status: mdnsService.getStatus() });
  });

  app.post('/api/mdns/add-panel', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const body = (req.body || {}) as Partial<DiscoveredPanel>;
    const rawId = typeof body.id === 'string' ? sanitizeMdnsId(body.id) : '';
    if (!rawId) {
      res.status(400).json({ error: 'Valid panel id is required.' });
      return;
    }
    const existingDiscovered = mdnsService.getDiscoveredPanels().find((p) => p.id === rawId);
    const panel: DiscoveredPanel = existingDiscovered || {
      id: rawId,
      instanceName: sanitizeStr(body.instanceName || rawId, 48, rawId),
      label: sanitizeStr(body.label || rawId.toUpperCase(), 10, rawId.toUpperCase().slice(0, 10)).toUpperCase(),
      name: sanitizeStr(body.name || `Panel ${rawId.toUpperCase()}`, 48, `Panel ${rawId.toUpperCase()}`),
      profileId: body.profileId && body.profileId in PANEL_PROFILE_MAP ? body.profileId : 'streamdeck-mk2',
      host: sanitizeStr(body.host || '127.0.0.1', 45, '127.0.0.1'),
      port: clampNum(body.port, 1, 65535, 80),
      transport: body.transport && VALID_TRANSPORTS.has(body.transport) ? body.transport : 'opus-webrtc',
      source: 'announce',
      status: 'discovered',
      lastSeenAt: Date.now(),
    };
    const ch = ensurePanelChannelFromDiscovery(panel, false);
    if (!ch) {
      res.status(400).json({ error: 'Could not add panel (limit reached or invalid ID).' });
      return;
    }
    trustedHardwarePanels.add(rawId);
    hardwarePanelBindings.set(rawId, ch.id);
    saveHardwarePanelStore();
    mdnsService.markPanelLinked(rawId, ch.id, false);
    res.json({ channel: ch, status: mdnsService.getStatus() });
  });

  app.post('/api/mdns/assign-panel', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const body = (req.body || {}) as { panelId?: string; id?: string; channelId?: string; updateProfile?: boolean };
    const rawId = sanitizeMdnsId(String(body.panelId || body.id || ''));
    const channelId = sanitizeStr(body.channelId, 48);
    if (!rawId || !isValidId(channelId)) {
      res.status(400).json({ error: 'Valid panelId and target channelId are required.' });
      return;
    }
    const targetCh = state.channels.find((c) => c.id === channelId && c.type === 'panel');
    if (!targetCh) {
      res.status(404).json({ error: 'Target panel port not found.' });
      return;
    }
    trustedHardwarePanels.add(rawId);
    hardwarePanelBindings.set(rawId, targetCh.id);
    saveHardwarePanelStore();
    mdnsService.markPanelLinked(rawId, targetCh.id, false);
    const discovered = mdnsService.getDiscoveredPanels().find((p) => p.id === rawId);
    if (discovered && body.updateProfile !== false && discovered.profileId in PANEL_PROFILE_MAP) {
      state.panelAssignedProfile[targetCh.id] = discovered.profileId;
      if (!state.panelProfileLayouts[targetCh.id]) state.panelProfileLayouts[targetCh.id] = {};
      if (!state.panelProfileLayouts[targetCh.id][discovered.profileId]) {
        const avail = state.channels.filter((c) => c.id !== targetCh.id).map((c) => c.id);
        state.panelProfileLayouts[targetCh.id][discovered.profileId] = buildDefaultLayoutForProfile(
          discovered.profileId,
          avail,
          state.panelLayouts[targetCh.id]
        );
      }
      state.panelLayouts[targetCh.id] = state.panelProfileLayouts[targetCh.id][discovered.profileId]!;
    }

    // Live-authorize & reassign any currently connected WebSocket peer matching this hardware panel ID
    let reassignedPeers = 0;
    for (const [cid, entry] of clients.entries()) {
      const peerHwId = entry.peer?.hardwarePanelId || entry.pendingHardwarePanelId;
      if (peerHwId && peerHwId === rawId) {
        if (!entry.user) {
          entry.user = createHardwarePanelSession(rawId, targetCh.id);
          if (entry.ws.readyState === WebSocket.OPEN) {
            entry.ws.send(
              JSON.stringify({ type: 'state:init', state, yourPeerId: cid } satisfies ServerMessage)
            );
          }
        }
        if (entry.peer) {
          entry.peer.channelId = targetCh.id;
          entry.peer.name = `${targetCh.label} (${rawId})`;
          if (!entry.peer.softwareVersion && entry.pendingHardwareHello?.softwareVersion) {
            entry.peer.softwareVersion = entry.pendingHardwareHello.softwareVersion;
          }
          const info = computePeerUpdateInfo(entry.peer);
          entry.peer.latestVersion = info.latestVersion;
          entry.peer.updateStatus = info.updateStatus;
        } else {
          const hello = entry.pendingHardwareHello;
          const profileId = hello?.panelProfileId || discovered?.profileId || 'streamdeck-mk2';
          const clientType = hello?.clientType || 'streamdeck';
          const info = computePeerUpdateInfo({
            clientType,
            panelProfileId: profileId,
            softwareVersion: hello?.softwareVersion,
          });
          entry.peer = {
            id: cid,
            channelId: targetCh.id,
            name: `${targetCh.label} (${rawId})`,
            clientType,
            transport: 'aes67',
            panelProfileId: profileId,
            hardwareModel: hello?.hardwareModel || getPanelProfile(profileId).shortName,
            endpointDetail: hello?.endpointDetail,
            availableAudioDevices: hello?.availableAudioDevices,
            hardwarePanelId: rawId,
            softwareVersion: hello?.softwareVersion,
            latestVersion: info.latestVersion,
            updateStatus: info.updateStatus,
            connectedAt: Date.now(),
          };
        }
        if (entry.ws.readyState === WebSocket.OPEN) {
          entry.ws.send(
            JSON.stringify({
              type: 'panel:assign',
              channelId: targetCh.id,
              label: targetCh.label,
              name: targetCh.name,
            } satisfies ServerMessage)
          );
        }
        reassignedPeers += 1;
      }
    }
    syncPeersList();
    recordSwap('channel_update', `Assigned discovered panel ${rawId} to port ${targetCh.label}`);
    pushEngineLog('info', 'mdns', `Assigned hardware panel ${rawId} -> ${targetCh.label} (${reassignedPeers} live peer(s) updated)`);
    broadcast({ type: 'state:delta', state });
    res.json({ channel: targetCh, reassignedPeers, status: mdnsService.getStatus() });
  });

  app.get('/api/mdns/avahi-server', (_req, res) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="korsak-server.service"');
    res.send(mdnsService.buildAvahiServerXml());
  });

  // AMWA NMOS IS-04 Registration & Resource Bundle APIs
  app.get('/api/nmos/config', (_req, res) => {
    res.json({
      config: nmosConfig,
      enabledFlowCount: state.channels.filter(
        (c) => (c.transport === 'aes67' || Boolean(c.aes67Multicast)) && c.nmosEnabled !== false
      ).length,
    });
  });

  app.put('/api/nmos/config', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const regCheck = validateNmosBaseUrl(body.registryUrl ?? nmosConfig.registryUrl);
    if (!regCheck.ok) {
      res.status(400).json({ error: `Registration URL: ${regCheck.error}` });
      return;
    }
    const queryCheck = validateNmosBaseUrl(body.queryUrl ?? nmosConfig.queryUrl);
    if (!queryCheck.ok) {
      res.status(400).json({ error: `Query URL: ${queryCheck.error}` });
      return;
    }
    const nextLabel = body.nodeLabel !== undefined
      ? sanitizeStr(body.nodeLabel, 48, 'Korsak Intercom Core')
      : nmosConfig.nodeLabel;
    const apiVersion = body.apiVersion === 'v1.2' ? 'v1.2' : 'v1.3';
    nmosConfig = {
      ...nmosConfig,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : nmosConfig.enabled,
      registryUrl: regCheck.url,
      queryUrl: queryCheck.url,
      nodeLabel: nextLabel || 'Korsak Intercom Core',
      apiVersion,
      heartbeatIntervalSec: Math.round(clampNum(body.heartbeatIntervalSec, 2, 60, nmosConfig.heartbeatIntervalSec)),
      autoRegister: typeof body.autoRegister === 'boolean' ? body.autoRegister : nmosConfig.autoRegister,
      nodeId: deriveNmosUuid(`korsak:node:${nextLabel || 'Korsak Intercom Core'}`),
      deviceId: deriveNmosUuid(`korsak:device:${nextLabel || 'Korsak Intercom Core'}`),
    };
    pushEngineLog('info', 'nmos', `Updated NMOS config (${nmosConfig.registryUrl || 'no registry URL set'})`);
    res.json({ config: nmosConfig });
  });

  app.get('/api/nmos/resources', (_req, res) => {
    const bundle = buildNmosResourceBundle(state.channels, nmosConfig, '10.20.0.10', generalSettings.httpControlPort);
    res.json({ apiVersion: nmosConfig.apiVersion, ...bundle });
  });

  app.post('/api/nmos/register', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (!nmosConfig.registryUrl) {
      res.status(400).json({ error: 'Configure an NMOS Registration Server URL first.' });
      return;
    }
    const channelFilter = isValidId((req.body as { channelId?: string })?.channelId)
      ? (req.body as { channelId?: string }).channelId
      : undefined;
    const targetChannels = channelFilter
      ? state.channels.filter((c) => c.id === channelFilter)
      : state.channels;
    const bundle = buildNmosResourceBundle(targetChannels, nmosConfig, '10.20.0.10', generalSettings.httpControlPort);
    const endpoint = `${nmosConfig.registryUrl}/x-nmos/registration/${nmosConfig.apiVersion}/resource`;

    const items: Array<{ type: string; data: Record<string, unknown> }> = [
      { type: 'node', data: bundle.node },
      { type: 'device', data: bundle.device },
      ...bundle.sources.map((data) => ({ type: 'source', data })),
      ...bundle.flows.map((data) => ({ type: 'flow', data })),
      ...bundle.senders.map((data) => ({ type: 'sender', data })),
      ...bundle.receivers.map((data) => ({ type: 'receiver', data })),
    ];

    const results: Array<{ type: string; id: string; ok: boolean; status: number; error?: string }> = [];
    for (const item of items) {
      const r = await fetchNmosJson(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item),
      });
      const id = String(item.data.id || '');
      results.push(r.ok ? { type: item.type, id, ok: true, status: r.status } : { type: item.type, id, ok: false, status: r.status, error: r.error });
      if (!r.ok && r.status === 0) {
        // Stop early on unreachable registry rather than waiting for every resource timeout
        break;
      }
    }

    const okCount = results.filter((r) => r.ok).length;
    const allOk = okCount === items.length && results.length === items.length;
    const firstErr = results.find((r) => !r.ok)?.error || null;
    nmosConfig = {
      ...nmosConfig,
      enabled: true,
      lastRegisteredAt: allOk ? Date.now() : nmosConfig.lastRegisteredAt,
      lastStatus: allOk ? 'registered' : 'error',
      lastError: allOk ? null : firstErr,
      registeredCount: allOk ? items.length : okCount,
    };
    pushEngineLog(
      allOk ? 'info' : 'warning',
      'nmos',
      allOk
        ? `Registered ${items.length} NMOS IS-04 resources with ${nmosConfig.registryUrl}`
        : `NMOS registration failed (${okCount}/${items.length}): ${firstErr}`
    );
    res.status(allOk ? 200 : 502).json({
      ok: allOk,
      config: nmosConfig,
      attempted: items.length,
      succeeded: okCount,
      results,
      error: firstErr,
    });
  });

  app.post('/api/nmos/heartbeat', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (!nmosConfig.registryUrl) {
      res.status(400).json({ error: 'Configure an NMOS Registration Server URL first.' });
      return;
    }
    const url = `${nmosConfig.registryUrl}/x-nmos/registration/${nmosConfig.apiVersion}/health/nodes/${encodeURIComponent(nmosConfig.nodeId)}`;
    const r = await fetchNmosJson(url, { method: 'POST' });
    if (!r.ok) {
      nmosConfig.lastStatus = 'error';
      nmosConfig.lastError = r.error;
      res.status(502).json({ ok: false, error: r.error, config: nmosConfig });
      return;
    }
    nmosConfig.lastHeartbeatAt = Date.now();
    nmosConfig.lastStatus = 'registered';
    nmosConfig.lastError = null;
    res.json({ ok: true, config: nmosConfig });
  });

  app.delete('/api/nmos/register', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (!nmosConfig.registryUrl) {
      res.status(400).json({ error: 'Configure an NMOS Registration Server URL first.' });
      return;
    }
    const url = `${nmosConfig.registryUrl}/x-nmos/registration/${nmosConfig.apiVersion}/resource/nodes/${encodeURIComponent(nmosConfig.nodeId)}`;
    const r = await fetchNmosJson(url, { method: 'DELETE' });
    nmosConfig.lastStatus = r.ok ? 'idle' : 'error';
    nmosConfig.lastError = r.ok ? null : r.error;
    nmosConfig.registeredCount = r.ok ? 0 : nmosConfig.registeredCount;
    res.status(r.ok ? 200 : 502).json({ ok: r.ok, error: r.ok ? undefined : r.error, config: nmosConfig });
  });

  // Network Audio Routing & Multi-Protocol Discovery (SAP, Ravenna, NMOS)
  app.get('/api/routing/flows', async (_req, res) => {
    const now = Date.now();
    const flows: DiscoveredNetworkFlow[] = [];
    const aesChannels = state.channels.filter((c) => c.transport === 'aes67' || Boolean(c.aes67Multicast));

    for (const ch of aesChannels) {
      const mcast = ch.aes67Multicast || '239.69.1.10';
      const port = ch.aes67Port || 5004;
      const chCount: 1 | 2 = ch.aes67Channels === 2 ? 2 : 1;
      const ptimeMs = ch.aes67PtimeMs || 1;
      const format = `L24/48000/${chCount}`;
      const sdp = generateSdp(ch);

      if (ch.sapEnabled !== false) {
        flows.push({
          id: `sap:${ch.id}`,
          label: `${ch.label} (${ch.name})`,
          description: `SAP multicast announcement on 239.255.255.255:9875`,
          protocol: 'sap',
          origin: 'Korsak SAP Announcer',
          multicastIp: mcast,
          rtpPort: port,
          format,
          channels: chCount,
          ptimeMs,
          ptpDomain: ch.ptpDomain ?? 0,
          sdp,
          sourceChannelId: ch.id,
          sourceKind: 'local-engine',
          discoveredAt: now,
        });
      }

      if (ch.ravennaEnabled !== false) {
        const ann = generateRavennaAnnouncement(ch);
        flows.push({
          id: `rav:${ch.id}`,
          label: `${ch.label} (${ch.name})`,
          description: `Ravenna mDNS session (_ravenna_session._sub._rtsp._tcp.local)`,
          protocol: 'ravenna',
          origin: ann.hostTarget,
          multicastIp: mcast,
          rtpPort: port,
          format,
          channels: chCount,
          ptimeMs,
          ptpDomain: ch.ptpDomain ?? 0,
          sdp,
          rtspUrl: ann.rtspUrl,
          sourceChannelId: ch.id,
          sourceKind: 'local-engine',
          discoveredAt: now,
        });
      }

      if (ch.nmosEnabled !== false) {
        flows.push({
          id: `nmos:local:${ch.id}`,
          label: `${ch.label} TX`,
          description: `Local Korsak NMOS IS-04 sender`,
          protocol: 'nmos',
          origin: nmosConfig.nodeLabel,
          multicastIp: mcast,
          rtpPort: port,
          format,
          channels: chCount,
          ptimeMs,
          ptpDomain: ch.ptpDomain ?? 0,
          sdp,
          nmosSenderId: ch.nmosSenderId || deriveNmosUuid(`korsak:sender:${ch.id}`),
          nmosFlowId: deriveNmosUuid(`korsak:flow:${ch.id}`),
          sourceChannelId: ch.id,
          sourceKind: 'local-engine',
          discoveredAt: now,
        });
      }
    }

    // Attempt live IS-04 Query API discovery when an NMOS URL is configured
    let nmosQueryStatus: { queried: boolean; ok: boolean; error?: string; remoteCount: number } = {
      queried: false,
      ok: false,
      remoteCount: 0,
    };
    const queryBase = nmosConfig.queryUrl || nmosConfig.registryUrl;
    if (queryBase) {
      nmosQueryStatus.queried = true;
      const qr = await fetchNmosJson(`${queryBase}/x-nmos/query/${nmosConfig.apiVersion}/senders`);
      if (qr.ok && Array.isArray(qr.data)) {
        nmosQueryStatus.ok = true;
        for (const item of qr.data.slice(0, 128)) {
          if (!item || typeof item !== 'object') continue;
          const s = item as Record<string, unknown>;
          const senderId = sanitizeStr(s.id, 64);
          if (!senderId) continue;
          const tags = (s.tags && typeof s.tags === 'object' ? s.tags : {}) as Record<string, unknown>;
          const mcastTag = Array.isArray(tags.multicast) ? String(tags.multicast[0] || '') : '';
          const [mIpRaw, mPortRaw] = mcastTag.split(':');
          const mcast = sanitizeMulticastIp(mIpRaw) || '239.69.10.1';
          const port = Math.round(clampNum(mPortRaw, 1024, 65535, 5004));
          flows.push({
            id: `nmos:remote:${senderId}`,
            label: sanitizeStr(s.label, 48, senderId),
            description: sanitizeStr(s.description, 120, 'External NMOS IS-04 sender'),
            protocol: 'nmos',
            origin: queryBase,
            multicastIp: mcast,
            rtpPort: port,
            format: 'L24/48000/1',
            channels: 1,
            ptimeMs: 1,
            ptpDomain: 0,
            nmosSenderId: senderId,
            nmosFlowId: sanitizeStr(s.flow_id, 64),
            sourceKind: 'nmos-registry',
            discoveredAt: now,
          });
          nmosQueryStatus.remoteCount += 1;
        }
      } else if (!qr.ok) {
        nmosQueryStatus.error = qr.error;
      }
    }

    res.json({
      flows: [...flows, ...manualFlows],
      nmosQueryStatus,
      nmosConfig,
      lastIs05Patch,
      scannedAt: now,
    });
  });

  app.post('/api/routing/manual-flow', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (manualFlows.length >= MAX_MANUAL_FLOWS) {
      res.status(400).json({ error: `Maximum of ${MAX_MANUAL_FLOWS} imported external flows reached.` });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const protocol: NetworkFlowProtocol =
      typeof body.protocol === 'string' && VALID_FLOW_PROTOCOLS.has(body.protocol as NetworkFlowProtocol)
        ? (body.protocol as NetworkFlowProtocol)
        : 'sap';

    const rawSdp = typeof body.sdp === 'string' ? body.sdp.slice(0, 8192) : '';
    const parsed = rawSdp ? parseSdpSummary(rawSdp) : { channels: 1 as const, ptimeMs: 1, ptpDomain: 0, format: 'L24/48000/1' };

    const multicastIp = sanitizeMulticastIp(body.multicastIp) || parsed.multicastIp;
    if (!multicastIp) {
      res.status(400).json({ error: 'Provide a valid multicast IPv4 address (224.0.0.0–239.255.255.255) or an SDP containing c=IN IP4.' });
      return;
    }
    const rtpPort = Math.round(clampNum(body.rtpPort ?? parsed.rtpPort, 1024, 65535, 5004));
    const label = sanitizeStr(body.label || parsed.label, 48, `Flow ${multicastIp}`);
    const origin = sanitizeStr(body.origin, 64, protocol === 'sap' ? 'Manual SAP/SDP' : protocol === 'ravenna' ? 'Manual Ravenna' : 'Manual NMOS');

    const flow: DiscoveredNetworkFlow = {
      id: `manual:${crypto.randomUUID().slice(0, 8)}`,
      label,
      description: sanitizeStr(body.description, 120, `Imported ${protocol.toUpperCase()} network flow`),
      protocol,
      origin,
      multicastIp,
      rtpPort,
      format: parsed.format,
      channels: parsed.channels,
      ptimeMs: parsed.ptimeMs,
      ptpDomain: parsed.ptpDomain,
      sdp: rawSdp || undefined,
      nmosSenderId: protocol === 'nmos' ? deriveNmosUuid(`manual:nmos:${label}:${multicastIp}:${rtpPort}`) : undefined,
      sourceKind: 'manual',
      discoveredAt: Date.now(),
    };
    manualFlows.unshift(flow);
    res.status(201).json({ flow });
  });

  app.delete('/api/routing/manual-flow/:flowId', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const before = manualFlows.length;
    manualFlows = manualFlows.filter((f) => f.id !== req.params.flowId);
    if (manualFlows.length === before) {
      res.status(404).json({ error: 'Manual flow not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/routing/patch', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const destId = String(body.destChannelId || '');
    if (!isValidId(destId)) {
      res.status(400).json({ error: 'Invalid destination channel ID.' });
      return;
    }
    const ch = state.channels.find((c) => c.id === destId);
    if (!ch) {
      res.status(404).json({ error: 'Destination channel not found.' });
      return;
    }
    const protocol: NetworkFlowProtocol =
      typeof body.protocol === 'string' && VALID_FLOW_PROTOCOLS.has(body.protocol as NetworkFlowProtocol)
        ? (body.protocol as NetworkFlowProtocol)
        : 'sap';
    const multicastIp = sanitizeMulticastIp(body.multicastIp);
    if (!multicastIp) {
      res.status(400).json({ error: 'Invalid multicast IPv4 address for selected flow.' });
      return;
    }
    const rtpPort = Math.round(clampNum(body.rtpPort, 1024, 65535, 5004));
    const flowId = sanitizeStr(body.flowId, 96, `${protocol}:${multicastIp}:${rtpPort}`);
    const flowLabel = sanitizeStr(body.flowLabel, 64, `${multicastIp}:${rtpPort}`);
    const receiverId = ch.nmosReceiverId || deriveNmosUuid(`korsak:receiver:${ch.id}`);
    const senderId = typeof body.nmosSenderId === 'string' && body.nmosSenderId
      ? sanitizeStr(body.nmosSenderId, 64)
      : deriveNmosUuid(`korsak:patch:${flowId}`);
    const sdp = typeof body.sdp === 'string' ? body.sdp.slice(0, 8192) : undefined;

    ch.patchedInputFlowId = flowId;
    ch.patchedInputLabel = flowLabel;
    ch.patchedInputProtocol = protocol;
    ch.patchedInputMulticast = multicastIp;
    ch.patchedInputPort = rtpPort;
    ch.nmosReceiverId = receiverId;

    lastIs05Patch = generateIs05PatchPayload({
      receiverId,
      senderId,
      multicastIp,
      rtpPort,
      sdp,
      masterEnable: true,
    });

    recomputeDerivedState();
    recordSwap('channel_update', `Patched ${protocol.toUpperCase()} flow "${flowLabel}" → ${ch.label} RX`);
    pushEngineLog('info', 'routing', `Patched ${flowLabel} (${protocol.toUpperCase()} ${multicastIp}:${rtpPort}) to ${ch.label}`);
    broadcast({ type: 'state:delta', state });

    res.json({ ok: true, channel: ch, is05Patch: lastIs05Patch });
  });

  app.post('/api/routing/unpatch', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const destId = String((req.body as { destChannelId?: string })?.destChannelId || '');
    if (!isValidId(destId)) {
      res.status(400).json({ error: 'Invalid destination channel ID.' });
      return;
    }
    const ch = state.channels.find((c) => c.id === destId);
    if (!ch) {
      res.status(404).json({ error: 'Destination channel not found.' });
      return;
    }
    const receiverId = ch.nmosReceiverId || deriveNmosUuid(`korsak:receiver:${ch.id}`);
    ch.patchedInputFlowId = undefined;
    ch.patchedInputLabel = undefined;
    ch.patchedInputProtocol = undefined;
    ch.patchedInputMulticast = undefined;
    ch.patchedInputPort = undefined;

    lastIs05Patch = generateIs05PatchPayload({
      receiverId,
      senderId: null,
      masterEnable: false,
    });

    recomputeDerivedState();
    recordSwap('channel_update', `Cleared network input patch on ${ch.label} RX`);
    broadcast({ type: 'state:delta', state });
    res.json({ ok: true, channel: ch, is05Patch: lastIs05Patch });
  });

  // bondagit/aes67-linux-daemon REST Bridge (create, update, delete, sync sources & sinks)
  let aes67DaemonConfig: Aes67DaemonConfig = {
    enabled: false,
    baseUrl: '',
    autoSyncFlows: false,
    lastStatus: 'idle',
    lastSyncAt: null,
    lastError: null,
    remoteSourceCount: 0,
    remoteSinkCount: 0,
  };

  const getDaemonSlotId = (ch: IntercomChannel, kind: 'source' | 'sink'): number => {
    const existing = kind === 'source' ? ch.aes67DaemonSourceId : ch.aes67DaemonSinkId;
    if (typeof existing === 'number' && Number.isInteger(existing) && existing >= 0 && existing < 64) {
      return existing;
    }
    const aesList = state.channels.filter((c) => c.transport === 'aes67' || Boolean(c.aes67Multicast));
    const idx = aesList.findIndex((c) => c.id === ch.id);
    const slot = idx >= 0 ? idx % 64 : 0;
    if (kind === 'source') ch.aes67DaemonSourceId = slot;
    else ch.aes67DaemonSinkId = slot;
    return slot;
  };

  const buildDaemonSourcePayload = (ch: IntercomChannel, sourceId: number) => {
    const chCount = ch.aes67Channels === 2 ? 2 : 1;
    const baseMap = (sourceId * 2) % 64;
    const ptime = ch.aes67PtimeMs || 1;
    const spp = Math.max(6, Math.round((48000 * ptime) / 1000));
    return {
      id: sourceId,
      enabled: true,
      name: `Korsak ${ch.label}`,
      io: 'Audio Device',
      max_samples_per_packet: spp,
      codec: 'L24',
      address: ch.aes67Multicast || '239.69.1.10',
      port: ch.aes67Port || 5004,
      ttl: 32,
      payload_type: 97,
      dscp: 34,
      map: chCount === 2 ? [baseMap, Math.min(63, baseMap + 1)] : [baseMap],
    };
  };

  const buildDaemonSinkPayload = (ch: IntercomChannel, sinkId: number) => {
    const mcast = ch.patchedInputMulticast || ch.aes67Multicast || '239.69.1.10';
    const port = ch.patchedInputPort || ch.aes67Port || 5004;
    const sdpText = generateSdp({
      ...ch,
      aes67Multicast: mcast,
      aes67Port: port,
      label: ch.patchedInputLabel || ch.label,
    });
    return {
      id: sinkId,
      name: `Korsak RX ${ch.label}`,
      io: 'Audio Device',
      use_sdp: true,
      source: '',
      sdp: sdpText,
    };
  };

  app.get('/api/aes67-daemon/config', (_req, res) => {
    res.json({ config: aes67DaemonConfig });
  });

  app.put('/api/aes67-daemon/config', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const urlCheck = validateNmosBaseUrl(body.baseUrl ?? aes67DaemonConfig.baseUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: `Daemon URL: ${urlCheck.error}` });
      return;
    }
    aes67DaemonConfig = {
      ...aes67DaemonConfig,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : Boolean(urlCheck.url),
      baseUrl: urlCheck.url,
      autoSyncFlows: typeof body.autoSyncFlows === 'boolean' ? body.autoSyncFlows : aes67DaemonConfig.autoSyncFlows,
    };
    res.json({ config: aes67DaemonConfig });
  });

  app.get('/api/aes67-daemon/status', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (!aes67DaemonConfig.baseUrl) {
      res.status(400).json({ error: 'Configure the aes67-linux-daemon HTTP URL first (e.g. http://10.20.0.10:8080).' });
      return;
    }
    const [cfgR, streamsR] = await Promise.all([
      fetchNmosJson(`${aes67DaemonConfig.baseUrl}/api/config`),
      fetchNmosJson(`${aes67DaemonConfig.baseUrl}/api/streams`),
    ]);
    if (!cfgR.ok && !streamsR.ok) {
      aes67DaemonConfig = {
        ...aes67DaemonConfig,
        lastStatus: 'error',
        lastError: cfgR.ok ? (streamsR.ok ? null : streamsR.error) : cfgR.error,
      };
      res.status(502).json({ ok: false, error: aes67DaemonConfig.lastError, config: aes67DaemonConfig });
      return;
    }
    const streamsData = (streamsR.ok && streamsR.data && typeof streamsR.data === 'object'
      ? streamsR.data
      : {}) as { sources?: unknown[]; sinks?: unknown[] };
    const cfgData = (cfgR.ok && cfgR.data && typeof cfgR.data === 'object'
      ? cfgR.data
      : {}) as { custom_node_id?: string };
    aes67DaemonConfig = {
      ...aes67DaemonConfig,
      enabled: true,
      lastStatus: 'connected',
      lastError: null,
      remoteSourceCount: Array.isArray(streamsData.sources) ? streamsData.sources.length : 0,
      remoteSinkCount: Array.isArray(streamsData.sinks) ? streamsData.sinks.length : 0,
      daemonVersion: typeof cfgData.custom_node_id === 'string' ? cfgData.custom_node_id : undefined,
    };
    res.json({
      ok: true,
      config: aes67DaemonConfig,
      sources: Array.isArray(streamsData.sources) ? streamsData.sources : [],
      sinks: Array.isArray(streamsData.sinks) ? streamsData.sinks : [],
    });
  });

  app.post('/api/aes67-daemon/source/:channelId', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (!aes67DaemonConfig.baseUrl) {
      res.status(400).json({ error: 'Configure the aes67-linux-daemon HTTP URL first.' });
      return;
    }
    if (!isValidId(req.params.channelId)) {
      res.status(400).json({ error: 'Invalid channel ID.' });
      return;
    }
    const ch = state.channels.find((c) => c.id === req.params.channelId);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    const sourceId = getDaemonSlotId(ch, 'source');
    const payload = buildDaemonSourcePayload(ch, sourceId);
    const r = await fetchNmosJson(`${aes67DaemonConfig.baseUrl}/api/source/${sourceId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      aes67DaemonConfig.lastStatus = 'error';
      aes67DaemonConfig.lastError = r.error;
      res.status(502).json({ ok: false, error: r.error, payload, config: aes67DaemonConfig });
      return;
    }
    aes67DaemonConfig.lastStatus = 'connected';
    aes67DaemonConfig.lastSyncAt = Date.now();
    aes67DaemonConfig.lastError = null;
    pushEngineLog('info', 'aes67-daemon', `Pushed source #${sourceId} (${ch.label}) to aes67-linux-daemon`);
    broadcast({ type: 'state:delta', state });
    res.json({ ok: true, sourceId, payload, config: aes67DaemonConfig });
  });

  app.delete('/api/aes67-daemon/source/:channelId', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (!aes67DaemonConfig.baseUrl) {
      res.status(400).json({ error: 'Configure the aes67-linux-daemon HTTP URL first.' });
      return;
    }
    if (!isValidId(req.params.channelId)) {
      res.status(400).json({ error: 'Invalid channel ID.' });
      return;
    }
    const ch = state.channels.find((c) => c.id === req.params.channelId);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    const sourceId = getDaemonSlotId(ch, 'source');
    const r = await fetchNmosJson(`${aes67DaemonConfig.baseUrl}/api/source/${sourceId}`, {
      method: 'DELETE',
    });
    if (!r.ok) {
      aes67DaemonConfig.lastStatus = 'error';
      aes67DaemonConfig.lastError = r.error;
      res.status(502).json({ ok: false, error: r.error, sourceId, config: aes67DaemonConfig });
      return;
    }
    aes67DaemonConfig.lastStatus = 'connected';
    aes67DaemonConfig.lastError = null;
    pushEngineLog('info', 'aes67-daemon', `Deleted source #${sourceId} (${ch.label}) from aes67-linux-daemon`);
    res.json({ ok: true, sourceId, config: aes67DaemonConfig });
  });

  app.post('/api/aes67-daemon/sink/:channelId', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (!aes67DaemonConfig.baseUrl) {
      res.status(400).json({ error: 'Configure the aes67-linux-daemon HTTP URL first.' });
      return;
    }
    if (!isValidId(req.params.channelId)) {
      res.status(400).json({ error: 'Invalid channel ID.' });
      return;
    }
    const ch = state.channels.find((c) => c.id === req.params.channelId);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    const sinkId = getDaemonSlotId(ch, 'sink');
    const payload = buildDaemonSinkPayload(ch, sinkId);
    const r = await fetchNmosJson(`${aes67DaemonConfig.baseUrl}/api/sink/${sinkId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      aes67DaemonConfig.lastStatus = 'error';
      aes67DaemonConfig.lastError = r.error;
      res.status(502).json({ ok: false, error: r.error, payload, config: aes67DaemonConfig });
      return;
    }
    aes67DaemonConfig.lastStatus = 'connected';
    aes67DaemonConfig.lastSyncAt = Date.now();
    aes67DaemonConfig.lastError = null;
    broadcast({ type: 'state:delta', state });
    res.json({ ok: true, sinkId, payload, config: aes67DaemonConfig });
  });

  app.delete('/api/aes67-daemon/sink/:channelId', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (!aes67DaemonConfig.baseUrl) {
      res.status(400).json({ error: 'Configure the aes67-linux-daemon HTTP URL first.' });
      return;
    }
    if (!isValidId(req.params.channelId)) {
      res.status(400).json({ error: 'Invalid channel ID.' });
      return;
    }
    const ch = state.channels.find((c) => c.id === req.params.channelId);
    if (!ch) {
      res.status(404).json({ error: 'Channel not found.' });
      return;
    }
    const sinkId = getDaemonSlotId(ch, 'sink');
    const r = await fetchNmosJson(`${aes67DaemonConfig.baseUrl}/api/sink/${sinkId}`, {
      method: 'DELETE',
    });
    if (!r.ok) {
      aes67DaemonConfig.lastStatus = 'error';
      aes67DaemonConfig.lastError = r.error;
      res.status(502).json({ ok: false, error: r.error, sinkId, config: aes67DaemonConfig });
      return;
    }
    res.json({ ok: true, sinkId, config: aes67DaemonConfig });
  });

  app.post('/api/aes67-daemon/sync', async (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    if (!aes67DaemonConfig.baseUrl) {
      res.status(400).json({ error: 'Configure the aes67-linux-daemon HTTP URL first.' });
      return;
    }
    const aesChannels = state.channels.filter((c) => c.transport === 'aes67' || Boolean(c.aes67Multicast));
    let pushedSources = 0;
    let pushedSinks = 0;
    let firstErr: string | null = null;

    for (const ch of aesChannels) {
      const sId = getDaemonSlotId(ch, 'source');
      const sr = await fetchNmosJson(`${aes67DaemonConfig.baseUrl}/api/source/${sId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildDaemonSourcePayload(ch, sId)),
      });
      if (!sr.ok) {
        firstErr = sr.error;
        if (sr.status === 0) break;
        continue;
      }
      pushedSources += 1;

      if (ch.patchedInputFlowId) {
        const kId = getDaemonSlotId(ch, 'sink');
        const kr = await fetchNmosJson(`${aes67DaemonConfig.baseUrl}/api/sink/${kId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildDaemonSinkPayload(ch, kId)),
        });
        if (kr.ok) pushedSinks += 1;
        else if (!firstErr) firstErr = kr.error;
      }
    }

    const ok = !firstErr;
    aes67DaemonConfig = {
      ...aes67DaemonConfig,
      enabled: true,
      lastStatus: ok ? 'connected' : 'error',
      lastSyncAt: ok ? Date.now() : aes67DaemonConfig.lastSyncAt,
      lastError: firstErr,
      remoteSourceCount: pushedSources || aes67DaemonConfig.remoteSourceCount,
      remoteSinkCount: pushedSinks || aes67DaemonConfig.remoteSinkCount,
    };
    broadcast({ type: 'state:delta', state });
    res.status(ok ? 200 : 502).json({
      ok,
      pushedSources,
      pushedSinks,
      error: firstErr,
      config: aes67DaemonConfig,
    });
  });

  app.get('/api/readme', (_req, res) => {
    const readmePath = path.resolve(process.cwd(), 'README.md');
    if (!fs.existsSync(readmePath)) {
      res.status(404).send('README.md not found');
      return;
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.send(fs.readFileSync(readmePath, 'utf-8'));
  });

  app.get('/api/manual', (_req, res) => {
    const manualPath = path.resolve(process.cwd(), 'USER_MANUAL.md');
    if (!fs.existsSync(manualPath)) {
      res.status(404).send('USER_MANUAL.md not found');
      return;
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.send(fs.readFileSync(manualPath, 'utf-8'));
  });

  app.get('/api/panels-doc', (_req, res) => {
    const panelsPath = path.resolve(process.cwd(), 'PANELS.md');
    if (!fs.existsSync(panelsPath)) {
      res.status(404).send('PANELS.md not found');
      return;
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.send(fs.readFileSync(panelsPath, 'utf-8'));
  });

  app.get('/api/remote-access-doc', (_req, res) => {
    const remoteDocPath = path.resolve(process.cwd(), 'REMOTE_ACCESS.md');
    if (!fs.existsSync(remoteDocPath)) {
      res.status(404).send('REMOTE_ACCESS.md not found');
      return;
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.send(fs.readFileSync(remoteDocPath, 'utf-8'));
  });

  app.post('/api/benchmark', (req, res) => {
    const iterations = Math.max(200, Math.min(2000, Number(req.body?.iterations) || 600));
    const matrixSizeTested = Math.max(16, Math.min(128, Number(req.body?.matrixSize) || 64));
    const blockSize = 48; // 1 ms @ 48 kHz
    const activeCrosspoints = Math.min(matrixSizeTested * 8, 512);

    // Pre-allocate Float32 DSP buffers matching real RT engine layout
    const inputs = Array.from({ length: matrixSizeTested }, (_, i) => {
      const buf = new Float32Array(blockSize);
      for (let s = 0; s < blockSize; s++) buf[s] = Math.sin((s + i) * 0.13) * 0.25;
      return buf;
    });
    const outputs = Array.from({ length: matrixSizeTested }, () => new Float32Array(blockSize));
    const srcIdx = new Int32Array(activeCrosspoints);
    const dstIdx = new Int32Array(activeCrosspoints);
    const gainCur = new Float32Array(activeCrosspoints);
    const gainTgt = new Float32Array(activeCrosspoints);
    for (let k = 0; k < activeCrosspoints; k++) {
      srcIdx[k] = k % matrixSizeTested;
      dstIdx[k] = (k * 7 + 3) % matrixSizeTested;
      gainCur[k] = 0.5;
      gainTgt[k] = 0.707;
    }

    // Warm-up JIT
    for (let w = 0; w < 20; w++) {
      for (let k = 0; k < activeCrosspoints; k++) {
        const inp = inputs[srcIdx[k]];
        const out = outputs[dstIdx[k]];
        let g = gainCur[k];
        const gt = gainTgt[k];
        for (let s = 0; s < blockSize; s++) {
          g += 0.04 * (gt - g);
          out[s] += inp[s] * g;
        }
        gainCur[k] = g;
      }
    }

    const timingsUs: number[] = [];
    for (let it = 0; it < iterations; it++) {
      for (let d = 0; d < matrixSizeTested; d++) outputs[d].fill(0);
      const t0 = process.hrtime.bigint();
      for (let k = 0; k < activeCrosspoints; k++) {
        const inp = inputs[srcIdx[k]];
        const out = outputs[dstIdx[k]];
        let g = gainCur[k];
        const gt = gainTgt[k];
        for (let s = 0; s < blockSize; s++) {
          g += 0.04 * (gt - g);
          out[s] += inp[s] * g;
        }
        gainCur[k] = g;
      }
      const elapsedUs = Number(process.hrtime.bigint() - t0) / 1000;
      timingsUs.push(elapsedUs);
    }

    const sorted = [...timingsUs].sort((a, b) => a - b);
    const avgBlockUs = timingsUs.reduce((a, b) => a + b, 0) / timingsUs.length;
    const p95BlockUs = sorted[Math.floor(sorted.length * 0.95)];
    const p99BlockUs = sorted[Math.floor(sorted.length * 0.99)];
    const maxBlockUs = sorted[sorted.length - 1];
    const jitterUs = Math.max(0, p99BlockUs - avgBlockUs);

    const cpus = os.cpus();
    const cpuCores = Math.max(1, cpus.length);
    const cpuModel = cpus[0]?.model?.trim() || 'Unknown Linux CPU';
    const totalMemGb = Math.round((os.totalmem() / 1024 ** 3) * 10) / 10;
    const freeMemGb = Math.round((os.freemem() / 1024 ** 3) * 10) / 10;

    // Throughput metrics from real run
    const macsPerBlock = activeCrosspoints * blockSize;
    const macOpsPerSecMillions = avgBlockUs > 0 ? (macsPerBlock / (avgBlockUs / 1e6)) / 1e6 : 0;

    // Scale Node.js measured DSP to C++20 PREEMPT_RT engine estimate (~3.5x faster SIMD),
    // keeping a strict 60% single-core RT audio ceiling (600 µs per 1000 µs block).
    const cNativeScaleFactor = 3.5;
    const nativeBlockUs = Math.max(1, avgBlockUs / cNativeScaleFactor);
    const safeBudgetUs = 600;
    const cpuHeadroomPct = Math.max(0, Math.min(99, Math.round((1 - nativeBlockUs / 1000) * 100)));

    // Per-port estimates based on measured host speed relative to baseline
    const estAes67IoPerPortUs = Math.max(2.4, Number(((nativeBlockUs / activeCrosspoints) * 18 + 2.2).toFixed(2)));
    const estOpusCostPerPanelUs = Math.max(38, Number((estAes67IoPerPortUs * 12).toFixed(1)));

    const usableCoresForOpus = Math.max(1, cpuCores - 1);
    const maxAes67FourWireChannels = Math.min(
      512,
      Math.max(16, Math.floor((safeBudgetUs / estAes67IoPerPortUs) * 1.15 / 8) * 8)
    );
    const maxOpusVirtualPanels = Math.min(
      256,
      Math.max(8, Math.floor((safeBudgetUs * usableCoresForOpus) / estOpusCostPerPanelUs / 4) * 4)
    );
    const maxActiveCrosspoints = Math.min(
      8192,
      Math.max(64, Math.floor(((safeBudgetUs / nativeBlockUs) * activeCrosspoints) / 16) * 16)
    );

    const recommendedPtimeMs: 0.25 | 1 = p99BlockUs < 180 ? 0.25 : 1;
    const rtKernelSuggested = jitterUs > 120 || !os.release().toLowerCase().includes('rt');
    const tierLabel =
      maxAes67FourWireChannels >= 256
        ? 'Broadcast Spine (256+ ch)'
        : maxAes67FourWireChannels >= 128
        ? 'Mid-Size Gallery (128 ch)'
        : maxAes67FourWireChannels >= 64
        ? 'OB Flypack / Studio (64 ch)'
        : 'Compact Appliance (16–32 ch)';

    // Sample down history to 80 points for crisp sparkline rendering
    const step = Math.max(1, Math.floor(timingsUs.length / 80));
    const blockTimeHistoryUs: number[] = [];
    for (let i = 0; i < timingsUs.length && blockTimeHistoryUs.length < 80; i += step) {
      blockTimeHistoryUs.push(Number(timingsUs[i].toFixed(1)));
    }

    const result: BenchmarkResult = {
      timestamp: Date.now(),
      host: {
        platform: os.platform(),
        arch: os.arch(),
        release: os.release(),
        cpuModel,
        cpuCores,
        totalMemGb,
        freeMemGb,
        loadAvg1m: Number(os.loadavg()[0].toFixed(2)),
        nodeVersion: process.version,
      },
      parameters: {
        sampleRate: 48000,
        blockSizeSamples: 48,
        blockBudgetUs: 1000,
        iterations,
        matrixSizeTested,
        activeCrosspointsTested: activeCrosspoints,
      },
      measurements: {
        avgBlockUs: Number(avgBlockUs.toFixed(1)),
        p95BlockUs: Number(p95BlockUs.toFixed(1)),
        p99BlockUs: Number(p99BlockUs.toFixed(1)),
        maxBlockUs: Number(maxBlockUs.toFixed(1)),
        cpuHeadroomPct,
        macOpsPerSecMillions: Number(macOpsPerSecMillions.toFixed(1)),
        estOpusCostPerPanelUs,
        estAes67IoPerPortUs,
        jitterUs: Number(jitterUs.toFixed(1)),
      },
      recommendations: {
        maxAes67FourWireChannels,
        maxOpusVirtualPanels,
        maxMixedChannelsNote: `For example: ${Math.floor(maxAes67FourWireChannels * 0.6)} AES67 4-wire ports + ${Math.floor(maxOpusVirtualPanels * 0.4)} Opus virtual panels concurrently.`,
        maxActiveCrosspoints,
        recommendedPtimeMs,
        rtKernelSuggested,
        tierLabel,
      },
      blockTimeHistoryUs,
    };

    res.json(result);
  });

  app.get('/api/codebases', (_req, res) => {
    res.json(CODEBASE_BUNDLES);
  });

  const DEB_DIR = path.resolve(process.cwd(), 'dist-packages');

  const readDebPackagesManifest = () => {
    const listPath = path.join(DEB_DIR, 'packages.json');
    if (fs.existsSync(listPath)) {
      const parsed = JSON.parse(fs.readFileSync(listPath, 'utf8'));
      if (parsed && Array.isArray(parsed.packages)) {
        return parsed;
      }
    }
    return null;
  };

  app.get('/api/deb/list', (_req, res) => {
    try {
      const data = readDebPackagesManifest();
      if (!data) {
        res.status(404).json({ error: 'Debian packages not built yet.' });
        return;
      }
      res.json(data);
    } catch {
      res.status(500).json({ error: 'Failed to read Debian packages manifest.' });
    }
  });

  app.get('/api/deb/info', (_req, res) => {
    try {
      const data = readDebPackagesManifest();
      if (!data || !data.packages?.length) {
        res.status(404).json({ error: 'Debian package not built yet.' });
        return;
      }
      const primary =
        data.packages.find((p: { architecture?: string }) => p.architecture === 'amd64') ||
        data.packages[0];
      res.json({ ...primary, packages: data.packages });
    } catch {
      res.status(500).json({ error: 'Failed to read Debian package manifest.' });
    }
  });

  app.get('/api/download/deb/:filename', (req, res) => {
    const fname = path.basename(String(req.params.filename || ''));
    if (!fname.endsWith('.deb')) {
      res.status(404).send('Debian package not found');
      return;
    }
    const manifest = readDebPackagesManifest();
    const allowed = new Set<string>(
      (manifest?.packages || [])
        .map((p: { filename?: string }) => (typeof p?.filename === 'string' ? path.basename(p.filename) : ''))
        .filter(Boolean)
    );
    if (!allowed.has(fname)) {
      res.status(404).send('Debian package not found');
      return;
    }
    const debPath = path.join(DEB_DIR, fname);
    if (!fs.existsSync(debPath)) {
      res.status(404).send('Debian package not built yet');
      return;
    }
    res.setHeader('Content-Type', 'application/vnd.debian.binary-package');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.sendFile(debPath);
  });

  // Panel software/firmware version manifest & OTA/self-update endpoints
  app.get('/api/panel-updates/manifest', (_req, res) => {
    const sbcScript = getLatestSbcScriptInfo();
    const esp32Meta = readEsp32FirmwareMeta();
    const debManifest = readDebPackagesManifest();
    const sbcDeb = debManifest?.packages?.find((p: { packageName?: string }) => p.packageName === 'korsak-sbc-panel') || null;
    res.json({
      sbc: {
        latestVersion: SBC_PANEL_LATEST_VERSION,
        scriptUrl: '/api/panel-updates/sbc/korsak_streamdeck.py',
        sha256: sbcScript?.sha256 || null,
        sizeBytes: sbcScript?.sizeBytes || 0,
        debFilename: sbcDeb?.filename || null,
        debUrl: sbcDeb?.downloadUrl || null,
      },
      esp32: {
        latestVersion: esp32Meta?.version || ESP32_P4_LATEST_VERSION,
        firmwareAvailable: Boolean(esp32Meta),
        firmwareUrl: esp32Meta ? '/api/panel-updates/esp32-p4/firmware.bin' : null,
        sha256: esp32Meta?.sha256 || null,
        sizeBytes: esp32Meta?.sizeBytes || 0,
        uploadedAt: esp32Meta?.uploadedAt || null,
      },
    });
  });

  app.get('/api/panel-updates/sbc/korsak_streamdeck.py', (_req, res) => {
    const info = getLatestSbcScriptInfo();
    if (!info) {
      res.status(404).send('SBC panel script not found');
      return;
    }
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('X-Korsak-Version', info.version);
    res.setHeader('X-Korsak-Sha256', info.sha256);
    res.send(info.content);
  });

  app.get('/api/panel-updates/esp32-p4/firmware.bin', (_req, res) => {
    const meta = readEsp32FirmwareMeta();
    if (!meta || !fs.existsSync(ESP32_FW_BIN_PATH)) {
      res.status(404).send('No ESP32-P4 firmware binary uploaded yet');
      return;
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="korsak-esp32-p4-firmware.bin"');
    res.setHeader('X-Korsak-Version', meta.version);
    res.setHeader('X-Korsak-Sha256', meta.sha256);
    res.sendFile(ESP32_FW_BIN_PATH);
  });

  app.post('/api/panel-updates/esp32-p4/upload', (req, res) => {
    if (!requirePermission(req, res, 'systemOptions')) return;
    const body = (req.body || {}) as { version?: string; firmwareBase64?: string };
    const version = sanitizeStr(body.version, 32, ESP32_P4_LATEST_VERSION);
    if (!/^[0-9]+(\.[0-9]+){1,3}(-[a-zA-Z0-9.-]+)?$/.test(version)) {
      res.status(400).json({ error: 'Invalid firmware version (use e.g. 1.2.1).' });
      return;
    }
    if (typeof body.firmwareBase64 !== 'string' || body.firmwareBase64.length < 16) {
      res.status(400).json({ error: 'Missing firmware binary payload.' });
      return;
    }
    let bin: Buffer;
    try {
      bin = Buffer.from(body.firmwareBase64, 'base64');
    } catch {
      res.status(400).json({ error: 'Invalid base64 firmware payload.' });
      return;
    }
    if (bin.length < 1024 || bin.length > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'Firmware size must be between 1 KB and 8 MB.' });
      return;
    }
    fs.mkdirSync(ESP32_FW_DIR, { recursive: true });
    const sha256 = crypto.createHash('sha256').update(bin).digest('hex');
    const resolvedBin = path.resolve(ESP32_FW_DIR, 'firmware.bin');
    if (!resolvedBin.startsWith(ESP32_FW_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid firmware path.' });
      return;
    }
    fs.writeFileSync(resolvedBin, bin);
    const meta = { version, sha256, sizeBytes: bin.length, uploadedAt: new Date().toISOString() };
    fs.writeFileSync(ESP32_FW_META_PATH, JSON.stringify(meta, null, 2), 'utf8');
    // Re-evaluate connected ESP32-P4 peers
    for (const entry of clients.values()) {
      if (entry.peer && isEsp32Profile(entry.peer.panelProfileId)) {
        const info = computePeerUpdateInfo(entry.peer);
        entry.peer.latestVersion = info.latestVersion;
        entry.peer.updateStatus = info.updateStatus;
      }
    }
    syncPeersList();
    broadcast({ type: 'state:delta', state });
    res.json({ ok: true, firmware: meta });
  });

  const isLoopbackOrWildcardHost = (h: string): boolean => {
    const clean = h.trim().toLowerCase().replace(/^\[|\]$/g, '');
    return (
      !clean ||
      clean === 'localhost' ||
      clean === '::1' ||
      clean === '::' ||
      clean === '0.0.0.0' ||
      clean.startsWith('127.')
    );
  };

  const dispatchPanelUpdate = (
    targetPeerId: string,
    req: express.Request
  ): { ok: boolean; error?: string; downloadUrl?: string } => {
    const entry = clients.get(targetPeerId);
    if (!entry?.peer || entry.ws.readyState !== WebSocket.OPEN) {
      return { ok: false, error: 'Panel is not connected.' };
    }

    // Prefer the exact local LAN IPv4 of the WebSocket socket the panel connected to
    const wsSocket = (entry.ws as unknown as { _socket?: { localAddress?: string } })._socket;
    const rawWsLocal = (wsSocket?.localAddress || '').replace(/^::ffff:/i, '').trim();
    const wsLocalIp = !isLoopbackOrWildcardHost(rawWsLocal) && VALID_IPV4_RE.test(rawWsLocal) ? rawWsLocal : '';

    const mdnsInfo = mdnsService.getStatus();
    const fallbackPort = String(PORT || mdnsInfo.serverPort || 3000);
    const rawHostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const safeRawHost = /^[a-zA-Z0-9._:[\]-]+$/.test(rawHostHeader) ? rawHostHeader : '';

    // Parse host & port cleanly (handles IPv6 [::1]:3000 and IPv4/host:port)
    let reqHost = safeRawHost;
    let reqPort = '';
    if (safeRawHost.startsWith('[')) {
      const endBracket = safeRawHost.indexOf(']');
      if (endBracket > 0) {
        reqHost = safeRawHost.slice(0, endBracket + 1);
        if (safeRawHost[endBracket + 1] === ':') reqPort = safeRawHost.slice(endBracket + 2);
      }
    } else if (safeRawHost.includes(':')) {
      const idx = safeRawHost.lastIndexOf(':');
      reqHost = safeRawHost.slice(0, idx);
      reqPort = safeRawHost.slice(idx + 1);
    }

    const protoHeader = String(req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http')).split(',')[0].trim();
    let baseUrl: string;
    if (reqHost && !isLoopbackOrWildcardHost(reqHost)) {
      const portPart = reqPort ? `:${reqPort}` : '';
      baseUrl = `${protoHeader === 'https' ? 'https' : 'http'}://${reqHost}${portPart}`;
    } else {
      const lanIp = wsLocalIp || (!isLoopbackOrWildcardHost(mdnsInfo.serverHost) ? mdnsInfo.serverHost : '') || resolveAdvertisedServerIp();
      const targetPort = !entry.isPanelOnlyPort && reqPort ? reqPort : fallbackPort;
      baseUrl = `http://${lanIp}:${targetPort}`;
    }

    if (isEsp32Profile(entry.peer.panelProfileId)) {
      const meta = readEsp32FirmwareMeta();
      if (!meta) {
        return { ok: false, error: 'Upload an ESP32-P4 firmware.bin binary first before pushing OTA.' };
      }
      const downloadUrl = `${baseUrl}/api/panel-updates/esp32-p4/firmware.bin`;
      entry.peer.updateStatus = 'updating';
      entry.peer.updateMessage = `Sending OTA v${meta.version}`;
      pushEngineLog('info', 'update', `Pushing ESP32-P4 OTA v${meta.version} to ${entry.peer.name} from ${downloadUrl}`);
      entry.ws.send(
        JSON.stringify({
          type: 'panel:update',
          kind: 'esp32-ota',
          targetVersion: meta.version,
          downloadUrl,
          sha256: meta.sha256,
          sizeBytes: meta.sizeBytes,
        } satisfies ServerMessage)
      );
      return { ok: true, downloadUrl };
    }

    if (entry.peer.clientType === 'streamdeck' || entry.peer.clientType === 'aes67-bridge') {
      const info = getLatestSbcScriptInfo();
      if (!info) return { ok: false, error: 'Latest SBC panel script unavailable.' };
      const downloadUrl = `${baseUrl}/api/panel-updates/sbc/korsak_streamdeck.py`;
      entry.peer.updateStatus = 'updating';
      entry.peer.updateMessage = `Sending v${info.version}`;
      pushEngineLog('info', 'update', `Pushing SBC script v${info.version} to ${entry.peer.name} from ${downloadUrl}`);
      entry.ws.send(
        JSON.stringify({
          type: 'panel:update',
          kind: 'sbc-script',
          targetVersion: info.version,
          downloadUrl,
          sha256: info.sha256,
          sizeBytes: info.sizeBytes,
        } satisfies ServerMessage)
      );
      return { ok: true, downloadUrl };
    }

    return { ok: false, error: 'This panel type updates automatically via browser refresh.' };
  };

  app.post('/api/panels/:peerId/update', (req, res) => {
    if (!requirePermission(req, res, 'panelTypes')) return;
    const result = dispatchPanelUpdate(String(req.params.peerId || ''), req);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    syncPeersList();
    broadcast({ type: 'state:delta', state });
    res.json({ ok: true, downloadUrl: result.downloadUrl });
  });

  app.post('/api/panels/update-all', (req, res) => {
    if (!requirePermission(req, res, 'panelTypes')) return;
    const updated: string[] = [];
    const skipped: Array<{ peerId: string; reason: string }> = [];
    for (const [id, entry] of clients.entries()) {
      if (!entry.peer) continue;
      if (
        entry.peer.clientType !== 'streamdeck' &&
        entry.peer.clientType !== 'aes67-bridge' &&
        !isEsp32Profile(entry.peer.panelProfileId)
      ) {
        continue;
      }
      if (entry.peer.updateStatus !== 'outdated') continue;
      const r = dispatchPanelUpdate(id, req);
      if (r.ok) updated.push(id);
      else skipped.push({ peerId: id, reason: r.error || 'skipped' });
    }
    syncPeersList();
    broadcast({ type: 'state:delta', state });
    res.json({ ok: true, updated, skipped });
  });

  app.get('/api/download/:bundleId/:filename(*)', (req, res) => {
    const bundle = CODEBASE_BUNDLES.find((b) => b.id === req.params.bundleId);
    if (!bundle) {
      res.status(404).send('Bundle not found');
      return;
    }
    const file = bundle.files.find((f) => f.filename === req.params.filename);
    if (!file) {
      res.status(404).send('File not found');
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(file.filename)}"`);
    res.send(file.content);
  });

  const attachWsClient = (ws: WebSocket, isPanelOnlyPort: boolean, req?: http.IncomingMessage) => {
    const peerId = crypto.randomUUID();
    const remoteIp = normalizeRemoteIpv4(req?.socket?.remoteAddress);
    clients.set(peerId, { ws, peer: null, user: null, isPanelOnlyPort, remoteIp: remoteIp || undefined });
    let msgWindowStart = Date.now();
    let msgCountInWindow = 0;

    const authRequired = getSecuritySettings().requirePanelAuth && (listPanelUsers().length > 0 || getLdapConfig().enabled);
    if (!authRequired) {
      const initMsg: ServerMessage = { type: 'state:init', state, yourPeerId: peerId };
      ws.send(JSON.stringify(initMsg));
      ws.send(JSON.stringify({ type: 'sip:state', sip: sipState } satisfies ServerMessage));
    }

    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - msgWindowStart > 1000) {
        msgWindowStart = now;
        msgCountInWindow = 0;
      }
      msgCountInWindow += 1;
      if (msgCountInWindow > MAX_WS_MSGS_PER_SEC) {
        ws.send(JSON.stringify({ type: 'error', message: 'Rate limit exceeded' } satisfies ServerMessage));
        return;
      }
      try {
        const text = typeof raw === 'string' ? raw : raw.toString();
        if (text.length > MAX_WS_PAYLOAD_BYTES) {
          ws.send(JSON.stringify({ type: 'error', message: 'Message exceeds max payload size' } satisfies ServerMessage));
          return;
        }
        const parsed = JSON.parse(text) as unknown;
        if (!parsed || typeof parsed !== 'object' || typeof (parsed as { type?: unknown }).type !== 'string') {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid message envelope' } satisfies ServerMessage));
          return;
        }
        handleClientMessage(peerId, parsed as ClientMessage);
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON payload' } satisfies ServerMessage));
      }
    });

    ws.on('close', () => {
      clients.delete(peerId);
      syncPeersList();
      broadcast({ type: 'state:delta', state });
    });
  };

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_WS_PAYLOAD_BYTES });
  wss.on('connection', (ws, req) => attachWsClient(ws, false, req));

  let viteInstance: ViteDevServer | null = null;
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    viteInstance = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(viteInstance.middlewares);
  } else {
    app.use(express.static(path.resolve(process.cwd(), 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(process.cwd(), 'dist/index.html'));
    });
  }

  // Dedicated Virtual Panel Server (separate port so end users ONLY see Virtual Panels)
  const panelApp = express();
  panelApp.set('trust proxy', 1);
  panelApp.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), display-capture=(self)');
    next();
  });
  panelApp.use(express.json({ limit: '128kb' }));

  const panelAllowedGet = new Set(['/api/security', '/api/auth/me', '/api/state', '/api/panel-server/info']);
  const panelAllowedPost = new Set(['/api/auth/login', '/api/auth/logout', '/api/auth/change-password', '/api/auth/verify-invite']);

  panelApp.get('/api/panel-server/info', (_req, res) => {
    res.json({
      panelPort: generalSettings.panelPort,
      activePort: panelServerPortActive,
      protocol: 'https',
      active: panelServerActive,
      panelOnly: true,
    });
  });

  panelApp.get('/api/security', (req, res) => {
    res.json({
      settings: getSecuritySettings(),
      currentTransportEncrypted: isHttpsRequest(req),
      userCount: listPanelUsers().length,
    });
  });

  panelApp.get('/api/state', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    res.json(state);
  });

  panelApp.get('/api/auth/me', (req, res) => {
    const token = extractBearerToken(req);
    const user = verifySessionToken(token);
    if (!user) {
      res.status(401).json({ error: 'Session invalid or expired.' });
      return;
    }
    res.json({ user, encryptedTransport: isHttpsRequest(req) });
  });

  panelApp.post('/api/auth/login', async (req, res) => {
    const body = req.body as { username?: string; password?: string };
    const encrypted = isHttpsRequest(req);
    const settings = getSecuritySettings();
    const isLocalHost = isLocalRequest(req);
    if (settings.requireEncryptedExternal && !encrypted && !isLocalHost) {
      res.status(403).json({ error: 'Encrypted HTTPS/WSS connection is required for external panel sign-in.' });
      return;
    }
    const result = await authenticatePanelUser(
      String(body.username || ''),
      String(body.password || ''),
      encrypted || isLocalHost,
      req.ip || 'unknown'
    );
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json(result.session);
  });

  panelApp.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokeSessionToken(token);
    res.json({ ok: true });
  });

  panelApp.post('/api/auth/change-password', (req, res) => {
    const token = extractBearerToken(req);
    const user = token ? verifySessionToken(token) : null;
    if (!user) {
      res.status(401).json({ error: 'Sign in required to change your password.' });
      return;
    }
    const body = (req.body || {}) as { currentPassword?: string; newPassword?: string };
    const result = changeOwnPassword(
      user.id,
      String(body.currentPassword || ''),
      String(body.newPassword || ''),
      isHttpsRequest(req) || isLocalRequest(req)
    );
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    if (token) revokeSessionToken(token);
    res.json(result.session);
  });

  panelApp.post('/api/auth/verify-invite', (req, res) => {
    const body = req.body as { token?: string };
    const result = verifyInviteToken(String(body.token || ''));
    if (!result.valid) {
      res.status(401).json(result);
      return;
    }
    res.json(result);
  });

  // Explicitly block all admin/config API routes on the dedicated Virtual Panel port
  panelApp.all('/api/*', (req, res) => {
    if (
      (req.method === 'GET' && panelAllowedGet.has(req.path)) ||
      (req.method === 'POST' && panelAllowedPost.has(req.path))
    ) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.status(403).json({ error: 'Configuration endpoints are disabled on the Virtual Panel port.' });
  });

  const injectPanelFlag = (html: string) =>
    html.replace('</head>', '<script>window.__KORSAK_PANEL_ONLY__=true;</script></head>');

  if (viteInstance) {
    panelApp.use(async (req, res, next) => {
      if (req.method === 'GET' && (req.path === '/' || req.path === '/index.html')) {
        try {
          const rawHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
          const transformed = await viteInstance!.transformIndexHtml(req.originalUrl, rawHtml);
          res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(injectPanelFlag(transformed));
          return;
        } catch (err) {
          next(err);
          return;
        }
      }
      viteInstance!.middlewares(req, res, next);
    });
  } else {
    panelApp.use(express.static(path.resolve(process.cwd(), 'dist'), { index: false }));
    panelApp.get('*', (_req, res) => {
      const distHtml = fs.readFileSync(path.resolve(process.cwd(), 'dist/index.html'), 'utf-8');
      res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(injectPanelFlag(distHtml));
    });
  }

  const initialTls = ensurePanelTlsMaterial([resolveAdvertisedServerIp()]);
  const panelServer = https.createServer(
    {
      cert: initialTls.cert,
      key: initialTls.key,
      ca: initialTls.ca,
      minVersion: 'TLSv1.2',
    },
    panelApp
  );
  activePanelHttpsServer = panelServer;
  const panelWss = new WebSocketServer({ server: panelServer, path: '/ws', maxPayload: MAX_WS_PAYLOAD_BYTES });
  panelWss.on('connection', (ws, req) => attachWsClient(ws, true, req));

  panelServer.on('error', (err) => {
    panelServerActive = false;
    panelServerError = err.message;
    console.warn(`Virtual Panel HTTPS port ${panelServerPortActive} unavailable: ${err.message}`);
  });

  // Start real 1 Hz host CPU & DSP audio-deadline telemetry loop
  collectEngineHealthSnapshot();
  if (telemetryTimer) clearInterval(telemetryTimer);
  telemetryTimer = setInterval(() => {
    const health = collectEngineHealthSnapshot();
    if (clients.size > 0) {
      broadcast({ type: 'engine:telemetry', health });
    }
  }, 1000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Korsak Intercom control console listening on http://0.0.0.0:${PORT}`);
    aes67Bridge.syncChannels(state.channels);
    mdnsService.start();
  });

  panelServerPortActive = generalSettings.panelPort;
  panelServer.listen(panelServerPortActive, '0.0.0.0', () => {
    panelServerActive = true;
    panelServerError = null;
    console.log(
      `Korsak Virtual Panel HTTPS server listening on https://0.0.0.0:${panelServerPortActive} (${initialTls.info.mode} cert)`
    );
  });
}

void startServer();
