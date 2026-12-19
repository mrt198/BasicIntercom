import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import crypto from 'crypto';
import {
  type ClientMessage,
  type ConnectedPeer,
  type Crosspoint,
  type IntercomChannel,
  type IntercomState,
  type ServerMessage,
  crosspointKey,
  generateSdp,
  MIN_GAIN_DB,
  MAX_GAIN_DB,
} from './src/types/intercom';
import { CODEBASE_BUNDLES } from './src/data/codebases';

const PORT = 3000;

function createInitialState(): IntercomState {
  const now = Date.now();
  const channels: IntercomChannel[] = [
    {
      id: 'dir',
      label: 'DIR',
      name: 'Director',
      type: 'panel',
      transport: 'opus-webrtc',
      description: 'Main gallery director keypanel (Stream Deck Studio 1U + USB headset).',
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
      transport: 'opus-webrtc',
      description: 'Show producer virtual panel (macOS / iPad Opus client).',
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
      transport: 'opus-webrtc',
      description: 'Mobile iOS/Android Unity-style panel on floor Wi-Fi using Opus.',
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
      name: 'Camera 1 (AES67)',
      type: 'aes67',
      transport: 'aes67',
      description: 'AES67 multicast camera beltpack receiver/sender (L24/48kHz, 1ms ptime).',
      aes67Multicast: '239.69.1.11',
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 1,
      ptpDomain: 0,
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
      name: 'Camera 2 (AES67)',
      type: 'aes67',
      transport: 'aes67',
      description: 'AES67 multicast handheld camera beltpack.',
      aes67Multicast: '239.69.1.12',
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 1,
      ptpDomain: 0,
      activeTalkerCount: 0,
      isTransmitting: false,
      isMuted: false,
      outputGainDb: 0,
      inputGainDb: 0,
      createdAt: now - 560000,
      color: '#38bdf8',
    },
    {
      id: 'pl-a',
      label: 'PL-A',
      name: 'Partyline A (Production)',
      type: 'partyline',
      transport: 'internal',
      description: 'Many-to-many N-1 mix-minus conference for gallery & cameras.',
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
      transport: 'internal',
      description: 'Point-to-many paging group routing announcements to all stage and camera panels.',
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
      transport: 'aes67',
      description: 'Stereo broadcast program feed feeding IFB buses before interrupt ducking.',
      aes67Multicast: '239.69.10.1',
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 2,
      ptpDomain: 0,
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
      transport: 'aes67',
      description: 'Interruptible foldback carrying PGM-1 at 0 dB, dimming -18 dB on Director/Producer talk.',
      programSourceId: 'pgm-1',
      ifbDimDb: -18,
      aes67Multicast: '239.69.2.1',
      aes67Port: 5004,
      aes67PtimeMs: 1,
      aes67Channels: 1,
      ptpDomain: 0,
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

  // IFB routes: Program feed active nominally + Director/Producer interrupt ducking
  setXp('pgm-1', 'ifb-1', -3, 'pgm', false, -18, true);
  setXp('dir', 'ifb-1', +2, 'ifb', false, -18, false);
  setXp('prod', 'ifb-1', 0, 'ifb', false, -18, false);

  return {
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
        { slot: 0, targetId: 'prod', mode: 'both', listenActive: true },
        { slot: 1, targetId: 'stage', mode: 'both', listenActive: true },
        { slot: 2, targetId: 'cam1', mode: 'both', listenActive: true },
        { slot: 3, targetId: 'cam2', mode: 'both', listenActive: true },
        { slot: 4, targetId: 'pl-a', mode: 'latch', listenActive: true },
        { slot: 5, targetId: 'grp-crew', mode: 'momentary', listenActive: false },
        { slot: 6, targetId: 'ifb-1', mode: 'momentary', listenActive: false },
        { slot: 7, targetId: 'pgm-1', mode: 'listen-only', listenActive: true },
      ],
      prod: [
        { slot: 0, targetId: 'dir', mode: 'both', listenActive: true },
        { slot: 1, targetId: 'stage', mode: 'both', listenActive: true },
        { slot: 2, targetId: 'pl-a', mode: 'latch', listenActive: true },
        { slot: 3, targetId: 'grp-crew', mode: 'momentary', listenActive: false },
        { slot: 4, targetId: 'ifb-1', mode: 'momentary', listenActive: false },
        { slot: 5, targetId: 'pgm-1', mode: 'listen-only', listenActive: true },
      ],
      stage: [
        { slot: 0, targetId: 'dir', mode: 'both', listenActive: true },
        { slot: 1, targetId: 'prod', mode: 'both', listenActive: true },
        { slot: 2, targetId: 'cam1', mode: 'momentary', listenActive: false },
        { slot: 3, targetId: 'cam2', mode: 'momentary', listenActive: false },
        { slot: 4, targetId: 'pl-a', mode: 'latch', listenActive: true },
        { slot: 5, targetId: 'ifb-1', mode: 'listen-only', listenActive: true },
      ],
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
  };
}

let state: IntercomState = createInitialState();
const clients = new Map<string, { ws: WebSocket; peer: ConnectedPeer | null }>();

function recomputeDerivedState() {
  // Determine active IFB ducking & transmitting states cleanly on the server
  const interruptedIfbs = new Set<string>();
  const talkCountPerDest = new Map<string, number>();
  const transmittingSources = new Set<string>();

  for (const xp of Object.values(state.crosspoints)) {
    xp.isDimmed = false;
    if (xp.active && !xp.muted) {
      if (xp.mode !== 'pgm') {
        transmittingSources.add(xp.sourceId);
        talkCountPerDest.set(xp.destId, (talkCountPerDest.get(xp.destId) || 0) + 1);
      }
      if (xp.mode === 'ifb') {
        interruptedIfbs.add(xp.destId);
      }
    }
  }

  for (const xp of Object.values(state.crosspoints)) {
    if (xp.mode === 'pgm' && interruptedIfbs.has(xp.destId)) {
      xp.isDimmed = true;
    }
  }

  for (const ch of state.channels) {
    ch.activeTalkerCount = talkCountPerDest.get(ch.id) || 0;
    ch.isTransmitting = transmittingSources.has(ch.id) || (ch.type === 'program' && !ch.isMuted);
  }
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
        entry.peer = {
          id: peerId,
          name: msg.name,
          channelId: msg.channelId,
          clientType: msg.clientType,
          transport: msg.transport,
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
      const ch: IntercomChannel = {
        ...raw,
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
          state.panelLayouts[ch.id] = [
            { slot: 0, targetId: 'dir', mode: 'both', listenActive: true },
            { slot: 1, targetId: 'prod', mode: 'both', listenActive: true },
            { slot: 2, targetId: 'pl-a', mode: 'latch', listenActive: true },
          ];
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
      for (const panelId of Object.keys(state.panelLayouts)) {
        state.panelLayouts[panelId] = state.panelLayouts[panelId].filter(
          (k) => k.targetId !== msg.channelId
        );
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
      };
      recomputeDerivedState();
      recordSwap(
        'crosspoint_update',
        `Set ${src.label} → ${dest.label} crosspoint to ${state.crosspoints[key].muted ? 'MUTE' : `${state.crosspoints[key].gainDb.toFixed(1)} dB`}`
      );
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
      if (!state.panelLayouts[msg.panelId]) {
        state.panelLayouts[msg.panelId] = [];
      }
      const list = state.panelLayouts[msg.panelId];
      const idx = list.findIndex((k) => k.slot === msg.key.slot);
      if (idx >= 0) {
        list[idx] = msg.key;
      } else {
        list.push(msg.key);
        list.sort((a, b) => a.slot - b.slot);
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
  app.use(express.json());

  app.get('/api/state', (_req, res) => {
    res.json(state);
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

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Korsak Intercom server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
