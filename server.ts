import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import crypto from 'crypto';
import {
  type BenchmarkResult,
  type ClientMessage,
  type ConnectedPeer,
  type Crosspoint,
  type EngineHealthSnapshot,
  type EngineLogEntry,
  type EngineTelemetryPoint,
  type IntercomChannel,
  type IntercomState,
  type PanelProfileId,
  type ServerMessage,
  createDefaultSourceDsp,
  crosspointKey,
  generateRavennaAnnouncement,
  generateSapPacket,
  generateSdp,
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
  createPanelUser,
  deletePanelUser,
  getSecuritySettings,
  listInvites,
  listPanelUsers,
  revokeInvite,
  revokeSessionToken,
  updateSecuritySettings,
  verifyInviteToken,
  verifySessionToken,
} from './server/authStore';

const PORT = 3000;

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

let state: IntercomState = createInitialState();
const clients = new Map<string, { ws: WebSocket; peer: ConnectedPeer | null }>();

function recomputeDerivedState() {
  const talkCountPerDest = new Map<string, number>();
  const transmittingSources = new Set<string>();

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

function broadcast(msg: ServerMessage) {
  const payload = JSON.stringify(msg);
  for (const { ws } of clients.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function syncPeersList() {
  const activePeers: ConnectedPeer[] = [];
  for (const entry of clients.values()) {
    if (entry.peer) activePeers.push(entry.peer);
  }
  state.peers = activePeers;
}

function clampGain(db: number): number {
  return Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, Math.round(db * 2) / 2));
}

function handleClientMessage(peerId: string, msg: ClientMessage) {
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
        entry.peer = {
          id: peerId,
          name: msg.name,
          channelId: msg.channelId,
          clientType: msg.clientType,
          transport: msg.transport,
          panelProfileId: inferredProfile,
          detectedVia: msg.detectedVia ?? 'peer-report',
          hardwareModel: msg.hardwareModel || getPanelProfile(inferredProfile).shortName,
          endpointDetail: msg.endpointDetail,
          connectedAt: Date.now(),
        };
        syncPeersList();
        broadcast({ type: 'state:delta', state });
      }
      break;
    }

    case 'channel:create': {
      const raw = msg.channel;
      if (!raw.id || state.channels.some((c) => c.id === raw.id)) {
        return; // Idempotent guard
      }
      const inferredClass =
        raw.portClass ??
        (raw.type === 'panel'
          ? 'panel-port'
          : raw.type === 'partyline' || raw.type === 'group'
          ? 'bus'
          : 'four-wire');
      const isAes = raw.transport === 'aes67' || Boolean(raw.aes67Multicast);
      const ch: IntercomChannel = {
        ...raw,
        portClass: inferredClass,
        sapEnabled: isAes ? (raw.sapEnabled ?? true) : false,
        sapIntervalSec: isAes ? (raw.sapIntervalSec ?? 30) : undefined,
        ravennaEnabled: isAes ? (raw.ravennaEnabled ?? true) : false,
        ravennaRtspPort: isAes ? (raw.ravennaRtspPort ?? 8080) : undefined,
        dsp: raw.dsp ?? createDefaultSourceDsp(),
        activeTalkerCount: 0,
        isTransmitting: raw.type === 'program',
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
      const ch = state.channels.find((c) => c.id === msg.channelId);
      if (!ch) return;
      Object.assign(ch, msg.patch);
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
      if (msg.sourceId === msg.destId) return;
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

      state.crosspoints[key] = {
        sourceId: msg.sourceId,
        destId: msg.destId,
        gainDb: msg.gainDb !== undefined ? clampGain(msg.gainDb) : existing?.gainDb ?? 0,
        muted: msg.muted !== undefined ? msg.muted : existing?.muted ?? false,
        mode: msg.mode ?? existing?.mode ?? defaultMode,
        active: existing?.active ?? (defaultMode === 'pgm'),
        isDimmed: existing?.isDimmed ?? false,
        dimDb: msg.dimDb !== undefined ? clampGain(msg.dimDb) : existing?.dimDb ?? dest.ifbDimDb ?? -18,
        ifbPriority: msg.ifbPriority !== undefined ? msg.ifbPriority : existing?.ifbPriority ?? 0,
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
      const ch = state.channels.find((c) => c.id === msg.channelId);
      if (!ch) return;

      // Ensure channel is configured as an IFB output
      ch.type = 'ifb';
      if (msg.dimDb !== undefined) {
        ch.ifbDimDb = Math.max(-48, Math.min(-3, msg.dimDb));
        for (const xp of Object.values(state.crosspoints)) {
          if (xp.destId === ch.id) xp.dimDb = ch.ifbDimDb;
        }
      }

      if (msg.defaultSourceId !== undefined && msg.defaultSourceId !== ch.programSourceId) {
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

      if (msg.sourcePriorities) {
        ch.ifbSourcePriorities = { ...(ch.ifbSourcePriorities || {}), ...msg.sourcePriorities };
        for (const [srcId, prio] of Object.entries(msg.sourcePriorities)) {
          if (srcId === ch.id || srcId === ch.programSourceId) continue;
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
      const idx = list.findIndex((k) => k.slot === msg.key.slot);
      if (msg.key.action === 'empty') {
        if (idx >= 0) list.splice(idx, 1);
      } else if (idx >= 0) {
        list[idx] = msg.key;
      } else {
        list.push(msg.key);
        list.sort((a, b) => a.slot - b.slot);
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
      if (!(msg.profileId in PANEL_PROFILE_MAP)) return;
      if (!state.panelProfileLayouts[msg.panelId]) {
        state.panelProfileLayouts[msg.panelId] = {};
      }
      const cleaned = [...msg.keys]
        .filter((k) => k.action !== 'empty')
        .sort((a, b) => a.slot - b.slot);
      state.panelProfileLayouts[msg.panelId][msg.profileId] = cleaned;
      if (msg.encoderConfig) {
        if (!state.panelEncoderConfigs[msg.panelId]) {
          state.panelEncoderConfigs[msg.panelId] = {};
        }
        state.panelEncoderConfigs[msg.panelId][msg.profileId] = msg.encoderConfig;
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
      const ch = state.channels.find((c) => c.id === msg.channelId);
      if (!ch) return;
      ch.dsp = msg.dsp;
      const enabled: string[] = [];
      if (msg.dsp.hpf.enabled) enabled.push(`HPF ${msg.dsp.hpf.freqHz}Hz`);
      if (msg.dsp.lpf.enabled) enabled.push(`LPF ${msg.dsp.lpf.freqHz}Hz`);
      if (msg.dsp.eq.enabled) enabled.push('EQ');
      if (msg.dsp.compressor.enabled) enabled.push(`Comp ${msg.dsp.compressor.ratio}:1`);
      if (msg.dsp.limiter.enabled) enabled.push(`Lim ${msg.dsp.limiter.ceilingDb}dB`);
      if (msg.dsp.aec.enabled) enabled.push(`AEC ${msg.dsp.aec.tailLengthMs}ms`);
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
    if (!settings.requirePanelAuth || listPanelUsers().length === 0) return true;
    const token = extractBearerToken(req);
    if (token && verifySessionToken(token)) return true;
    if (isLocalRequest(req)) return true;
    res.status(401).json({ error: 'Sign in with a valid panel session to modify remote access settings.' });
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
    if (!requireConsoleAuth(req, res)) return;
    const body = req.body as {
      username?: string;
      password?: string;
      displayName?: string;
      allowedPanelIds?: string[];
      role?: 'operator' | 'admin';
    };
    const result = createPanelUser({
      username: String(body.username || ''),
      password: String(body.password || ''),
      displayName: body.displayName ? String(body.displayName) : undefined,
      allowedPanelIds: Array.isArray(body.allowedPanelIds) ? body.allowedPanelIds.map(String) : [],
      role: body.role === 'admin' ? 'admin' : 'operator',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ user: result.user });
  });

  app.delete('/api/users/:userId', (req, res) => {
    if (!requireConsoleAuth(req, res)) return;
    const deleted = deletePanelUser(req.params.userId);
    if (!deleted) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Virtual Panel Authentication (Bearer token held in JS memory)
  app.post('/api/auth/login', (req, res) => {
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

    const result = authenticatePanelUser(
      String(body.username || ''),
      String(body.password || ''),
      encrypted || isLocalHost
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

  app.get('/api/state', (_req, res) => {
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
    const enabled = Boolean((req.body as { enabled?: boolean })?.enabled);
    state.debugLoggingEnabled = enabled;
    if (state.engineHealth) state.engineHealth.debugLoggingEnabled = enabled;
    pushEngineLog('info', 'engine', enabled ? 'Debug logging enabled' : 'Debug logging disabled');
    broadcast({ type: 'state:delta', state });
    res.json({ debugLoggingEnabled: state.debugLoggingEnabled });
  });

  app.post('/api/engine/logs/clear', (req, res) => {
    const kind = ((req.body as { kind?: string })?.kind || 'all') as 'overload' | 'debug' | 'all';
    if (kind === 'overload' || kind === 'all') state.overloadLog = [];
    if (kind === 'debug' || kind === 'all') state.debugLog = [];
    if (state.engineHealth) {
      state.engineHealth.overloadCount = state.overloadLog.filter((l) => l.level === 'overload').length;
    }
    broadcast({ type: 'state:delta', state });
    res.json({ ok: true });
  });

  app.post('/api/engine/stress', (_req, res) => {
    // Runs a real Float32 DSP burst heavy enough to exercise the 1 ms deadline & overload logger
    const snap = collectEngineHealthSnapshot(140);
    broadcast({ type: 'engine:telemetry', health: snap });
    broadcast({ type: 'state:delta', state });
    res.json({ health: snap, overloadLog: state.overloadLog });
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
    res.json({
      panelId,
      label: ch.label,
      name: ch.name,
      assignedProfileId: activeProfileId,
      profile,
      connectedPeers,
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
    res.json({
      panelId,
      label: ch.label,
      name: ch.name,
      profileId: profId,
      profile,
      keys,
      encoders: state.panelEncoderConfigs[panelId]?.[profId] || {},
      channels: state.channels.map((c) => ({ id: c.id, label: c.label, name: c.name, type: c.type, color: c.color })),
    });
  });

  app.get('/api/sdp/:channelId', (req, res) => {
    const ch = state.channels.find((c) => c.id === req.params.channelId);
    if (!ch) {
      res.status(404).send('Channel not found');
      return;
    }
    res.setHeader('Content-Type', 'application/sdp');
    res.setHeader('Content-Disposition', `attachment; filename="${ch.id}.sdp"`);
    res.send(generateSdp(ch));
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
    res.setHeader('Content-Disposition', `attachment; filename="korsak-${ch.id}.service"`);
    res.send(ann.avahiServiceXml);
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

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const peerId = crypto.randomUUID();
    clients.set(peerId, { ws, peer: null });

    const initMsg: ServerMessage = { type: 'state:init', state, yourPeerId: peerId };
    ws.send(JSON.stringify(initMsg));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as ClientMessage;
        handleClientMessage(peerId, msg);
      } catch {
        ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON payload' } satisfies ServerMessage));
      }
    });

    ws.on('close', () => {
      clients.delete(peerId);
      syncPeersList();
      broadcast({ type: 'state:delta', state });
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(process.cwd(), 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(process.cwd(), 'dist/index.html'));
    });
  }

  // Start real 1 Hz host CPU & DSP audio-deadline telemetry loop
  collectEngineHealthSnapshot();
  setInterval(() => {
    const health = collectEngineHealthSnapshot();
    if (clients.size > 0) {
      broadcast({ type: 'engine:telemetry', health });
    }
  }, 1000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Korsak Intercom server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
