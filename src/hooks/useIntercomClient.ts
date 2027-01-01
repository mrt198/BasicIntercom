import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type ClientMessage,
  type ConnectedPeer,
  type CrosspointMode,
  type EngineHealthSnapshot,
  type EngineLogEntry,
  type HardwareAudioConfig,
  type HardwareAudioDeviceInfo,
  type IfbPriority,
  type IntercomChannel,
  type IntercomState,
  type PanelDetectionSource,
  type PanelKeyConfig,
  type PanelProfileId,
  type ServerMessage,
  type SipState,
  type SourceDspConfig,
  type SystemAudioInputMode,
  crosspointKey,
  dbToLinear,
} from '../types/intercom';
import { audioEngine } from '../utils/audioUtils';
import { detectLocalBrowserPanel } from '../utils/panelDetect';

/**
 * Computes whether live WebRTC audio from `sourceChannelId` should pass to `destPanelId`,
 * strictly respecting the crosspoint matrix state (muted, cleared, active talk, pgm, gain, dim,
 * and shared partyline/group bus routing).
 */
function computeIncomingAudioGain(
  state: IntercomState | null,
  sourceChannelId: string | undefined,
  destPanelId: string
): { open: boolean; gainLinear: number } {
  if (!state || !sourceChannelId || !destPanelId || sourceChannelId === destPanelId) {
    return { open: false, gainLinear: 0 };
  }
  const srcCh = state.channels.find((c) => c.id === sourceChannelId);
  const destCh = state.channels.find((c) => c.id === destPanelId);
  if (!srcCh || !destCh || srcCh.isMuted || destCh.isMuted) {
    return { open: false, gainLinear: 0 };
  }

  let bestLinear = 0;

  // 1. Direct crosspoint (sourceChannelId -> destPanelId)
  const direct = state.crosspoints[crosspointKey(sourceChannelId, destPanelId)];
  if (direct && !direct.muted && direct.gainDb > -60 && (direct.active || direct.mode === 'pgm')) {
    const effDb =
      direct.gainDb +
      (direct.isDimmed ? direct.dimDb : 0) +
      (srcCh.inputGainDb || 0) +
      (destCh.outputGainDb || 0);
    bestLinear = Math.max(bestLinear, dbToLinear(effDb));
  }

  // 2. Indirect bus paths (sourceChannelId -> partyline/group bus -> destPanelId)
  for (const bus of state.channels) {
    if (bus.type !== 'partyline' && bus.type !== 'group') continue;
    if (bus.isMuted) continue;
    const toBus = state.crosspoints[crosspointKey(sourceChannelId, bus.id)];
    const fromBus = state.crosspoints[crosspointKey(bus.id, destPanelId)];
    if (
      toBus &&
      !toBus.muted &&
      toBus.gainDb > -60 &&
      toBus.active &&
      ((fromBus && !fromBus.muted && fromBus.gainDb > -60 && (fromBus.active || bus.type === 'partyline' || bus.type === 'group')) ||
        (!fromBus && Array.isArray(bus.memberIds) && bus.memberIds.includes(destPanelId)))
    ) {
      const effDb =
        toBus.gainDb +
        (fromBus ? fromBus.gainDb + (fromBus.isDimmed ? fromBus.dimDb : 0) : 0) +
        (srcCh.inputGainDb || 0) +
        (destCh.outputGainDb || 0);
      bestLinear = Math.max(bestLinear, dbToLinear(effDb));
    }
  }

  if (bestLinear <= 0) {
    return { open: false, gainLinear: 0 };
  }
  return { open: true, gainLinear: Math.min(1, Math.max(0.0001, bestLinear)) };
}

export interface IntercomClient {
  state: IntercomState | null;
  connected: boolean;
  peerId: string | null;
  activePanelId: string;
  setActivePanelId: (id: string) => void;
  createChannel: (channel: Omit<IntercomChannel, 'activeTalkerCount' | 'isTransmitting' | 'createdAt'>) => void;
  updateChannel: (channelId: string, patch: Partial<IntercomChannel>) => void;
  deleteChannel: (channelId: string) => void;
  setCrosspoint: (params: {
    sourceId: string;
    destId: string;
    gainDb?: number;
    muted?: boolean;
    active?: boolean;
    mode?: CrosspointMode;
    dimDb?: number;
    ifbPriority?: IfbPriority;
  }) => void;
  configureIfb: (params: {
    channelId: string;
    defaultSourceId?: string;
    dimDb?: number;
    sourcePriorities?: Record<string, IfbPriority>;
  }) => void;
  clearCrosspoint: (sourceId: string, destId: string) => void;
  setTalk: (sourceId: string, destId: string, active: boolean) => void;
  setPanelKey: (panelId: string, key: PanelKeyConfig, profileId?: PanelProfileId) => void;
  setPanelLayout: (panelId: string, profileId: PanelProfileId, keys: PanelKeyConfig[], encoderConfig?: Record<string, string>, pageCount?: number) => void;
  setPanelPageCount: (panelId: string, profileId: PanelProfileId, pageCount: number) => void;
  setPanelProfile: (panelId: string, profileId: PanelProfileId) => void;
  setHardwareAudio: (panelId: string, hardwareAudio: HardwareAudioConfig, autoConfigureServer?: boolean) => void;
  resetPanelLayout: (panelId: string, profileId: PanelProfileId) => void;
  reportEndpointDetection: (info: {
    panelProfileId: PanelProfileId;
    detectedVia: PanelDetectionSource;
    hardwareModel: string;
    endpointDetail: string;
  }) => void;
  detectedLocalProfile: ReturnType<typeof detectLocalBrowserPanel>;
  engineHealth: EngineHealthSnapshot | null;
  overloadLog: EngineLogEntry[];
  debugLog: EngineLogEntry[];
  setSourceDsp: (channelId: string, dsp: SourceDspConfig) => void;
  resetSourceDsp: (channelId: string) => void;
  setDebugLogging: (enabled: boolean) => void;
  clearEngineLogs: (kind: 'overload' | 'debug' | 'all') => void;
  resetPreset: () => void;
  soundEnabled: boolean;
  setSoundEnabled: (v: boolean) => void;
  opusBitrateKbps: number;
  setOpusBitrateKbps: (v: number) => void;
  micActive: boolean;
  toggleMic: (deviceId?: string, inputMode?: SystemAudioInputMode) => Promise<void>;
  activeInputLabel: string;
  outputDeviceId: string;
  setOutputDevice: (deviceId: string) => Promise<{ ok: boolean; error?: string }>;
  audioError: string | null;
  sendAuthToken: (token: string | null) => void;
  lastError: string | null;
  connectedAudioPeers: number;
  soloChannelId: string | null;
  setSoloChannelId: (channelId: string | null) => void;
  liveInputDbfs: Record<string, number>;
  setMeteringEnabled: (enabled: boolean) => void;
  masterVolumePct: number;
  setMasterVolumePct: (pct: number) => void;
  sipState: SipState | null;
  setSipState: (sip: SipState) => void;
  sendSipCall: (number: string, bridgeChannelId?: string, originPanelId?: string) => void;
  sendSipHangup: (callId?: string) => void;
  sendSipDtmf: (callId: string, digit: string) => void;
}

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function useIntercomClient(): IntercomClient {
  const [state, setState] = useState<IntercomState | null>(null);
  const [connected, setConnected] = useState(false);
  const [peerId, setPeerId] = useState<string | null>(null);
  const [activePanelId, setActivePanelIdState] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('korsak.lastPanelId');
      return saved && saved.trim() ? saved.trim() : 'dir';
    } catch {
      return 'dir';
    }
  });
  const setActivePanelId = useCallback((id: string) => {
    setActivePanelIdState(id);
    try {
      window.localStorage.setItem('korsak.lastPanelId', id);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [opusBitrateKbps, setOpusBitrateKbps] = useState(32);
  const [micActive, setMicActive] = useState(false);
  const [activeInputLabel, setActiveInputLabel] = useState('');
  const [outputDeviceId, setOutputDeviceId] = useState('');
  const [audioError, setAudioError] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [connectedAudioPeers, setConnectedAudioPeers] = useState(0);
  const [detectedLocalProfile, setDetectedLocalProfile] = useState(() => detectLocalBrowserPanel());
  const [engineHealth, setEngineHealth] = useState<EngineHealthSnapshot | null>(null);
  const [overloadLog, setOverloadLog] = useState<EngineLogEntry[]>([]);
  const [debugLog, setDebugLog] = useState<EngineLogEntry[]>([]);
  const [soloChannelId, setSoloChannelId] = useState<string | null>(null);
  const [meteringEnabled, setMeteringEnabled] = useState(false);
  const [liveInputDbfs, setLiveInputDbfs] = useState<Record<string, number>>({});
  const [masterVolumePct, setMasterVolumePctState] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('korsak.masterVolumePct');
      const n = saved !== null ? Number(saved) : 85;
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 85;
    } catch {
      return 85;
    }
  });
  const [sipState, setSipState] = useState<SipState | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const stateRef = useRef<IntercomState | null>(null);
  const peerIdRef = useRef<string | null>(null);
  const micActiveRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  const activePanelRef = useRef(activePanelId);
  const masterVolumeRef = useRef(masterVolumePct);
  const soloChannelRef = useRef<string | null>(soloChannelId);
  const soloProgramBedActiveRef = useRef(false);
  const detectedRef = useRef(detectedLocalProfile);
  const reconnectTimerRef = useRef<number | null>(null);
  const connectFnRef = useRef<(() => void) | null>(null);
  const wantedMicRef = useRef<{ active: boolean; deviceId?: string; inputMode: SystemAudioInputMode }>({
    active: false,
    inputMode: 'headset',
  });
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const rtcPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const remoteAnalysersRef = useRef<
    Map<string, { analyser: AnalyserNode; source: MediaStreamAudioSourceNode; silentGain: GainNode; data: Uint8Array<ArrayBuffer> }>
  >(new Map());
  const remotePeerChannelsRef = useRef<Map<string, string>>(new Map());
  const pendingIceCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const pendingRenegotiateRef = useRef<Set<string>>(new Set());
  const remoteHardwareDbfsRef = useRef<Map<string, { db: number; at: number }>>(new Map());

  useEffect(() => {
    stateRef.current = state;
    if (state) {
      for (const p of state.peers) {
        remotePeerChannelsRef.current.set(p.id, p.channelId);
      }
    }
  }, [state]);

  useEffect(() => {
    peerIdRef.current = peerId;
  }, [peerId]);

  useEffect(() => {
    micActiveRef.current = micActive;
  }, [micActive]);

  useEffect(() => {
    detectedRef.current = detectedLocalProfile;
  }, [detectedLocalProfile]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    activePanelRef.current = activePanelId;
  }, [activePanelId]);

  useEffect(() => {
    soloChannelRef.current = soloChannelId;
  }, [soloChannelId]);

  useEffect(() => {
    masterVolumeRef.current = masterVolumePct;
    audioEngine.setMasterVolume(masterVolumePct, true);
    try {
      window.localStorage.setItem('korsak.masterVolumePct', String(masterVolumePct));
    } catch {
      // ignore storage errors
    }
  }, [masterVolumePct]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const applyCrosspointAudioGating = useCallback(() => {
    const currentState = stateRef.current;
    const myPanelId = activePanelRef.current;
    const soloId = soloChannelRef.current;
    const soloCh = soloId ? currentState?.channels.find((c) => c.id === soloId) : undefined;

    if (soloId && soloCh) {
      // Admin Solo (PFL): listen only to the soloed incoming source, muting all others
      for (const [remotePeerId, audio] of remoteAudiosRef.current.entries()) {
        const peerEntry = currentState?.peers.find((p) => p.id === remotePeerId);
        const srcChannelId = peerEntry?.channelId || remotePeerChannelsRef.current.get(remotePeerId);
        if (srcChannelId === soloId && !soloCh.isMuted) {
          audio.volume = Math.min(1, Math.max(0.0, dbToLinear(soloCh.inputGainDb || 0) * (masterVolumeRef.current / 100)));
          if (audio.muted) audio.muted = false;
          if (audio.paused && audio.srcObject) {
            void audio.play().catch(() => {});
          }
        } else {
          audio.muted = true;
          audio.volume = 0;
        }
      }

      if (soloCh.type === 'program' && !soloCh.isMuted) {
        soloProgramBedActiveRef.current = true;
        audioEngine.toggleProgramBed(true, -20 + (soloCh.inputGainDb || 0), false, 0);
      } else if (soloProgramBedActiveRef.current) {
        soloProgramBedActiveRef.current = false;
        audioEngine.toggleProgramBed(false);
      }

      if (soloId === myPanelId && micActiveRef.current && !soloCh.isMuted) {
        audioEngine.setSoloLocalMonitor(true, soloCh.inputGainDb || 0);
      } else {
        audioEngine.setSoloLocalMonitor(false);
      }
      return;
    }

    if (soloProgramBedActiveRef.current) {
      soloProgramBedActiveRef.current = false;
      audioEngine.toggleProgramBed(false);
    }
    audioEngine.setSoloLocalMonitor(false);

    for (const [remotePeerId, audio] of remoteAudiosRef.current.entries()) {
      const peerEntry = currentState?.peers.find((p) => p.id === remotePeerId);
      const srcChannelId = peerEntry?.channelId || remotePeerChannelsRef.current.get(remotePeerId);
      const route = computeIncomingAudioGain(currentState, srcChannelId, myPanelId);
      if (route.open) {
        audio.volume = Math.min(1, Math.max(0, route.gainLinear * (masterVolumeRef.current / 100)));
        if (audio.muted) {
          audio.muted = false;
        }
        if (audio.paused && audio.srcObject) {
          void audio.play().catch(() => {});
        }
      } else {
        audio.muted = true;
        audio.volume = 0;
      }
    }
  }, []);

  // Re-evaluate incoming audio gating on every crosspoint/state/panel/solo/volume change
  useEffect(() => {
    applyCrosspointAudioGating();
  }, [state, activePanelId, soloChannelId, micActive, masterVolumePct, applyCrosspointAudioGating]);

  // Sample real-time Web Audio RMS dBFS for remote WebRTC peers and local mic while Meterbridge is visible
  useEffect(() => {
    if (!meteringEnabled) return;
    const sampleLevels = () => {
      const currentState = stateRef.current;
      const next: Record<string, number> = {};
      if (micActiveRef.current) {
        next[activePanelRef.current] = audioEngine.getMicRmsDb();
      }
      for (const [remotePeerId, entry] of remoteAnalysersRef.current.entries()) {
        const peerObj = currentState?.peers.find((p) => p.id === remotePeerId);
        const chId = peerObj?.channelId || remotePeerChannelsRef.current.get(remotePeerId);
        if (!chId) continue;
        entry.analyser.getByteTimeDomainData(entry.data);
        let sum = 0;
        for (let i = 0; i < entry.data.length; i++) {
          const v = (entry.data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / entry.data.length);
        const db = rms > 0.001 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
        next[chId] = next[chId] !== undefined ? Math.max(next[chId], db) : db;
      }
      const now = Date.now();
      for (const [chId, hw] of remoteHardwareDbfsRef.current.entries()) {
        if (now - hw.at < 1500) {
          next[chId] = next[chId] !== undefined ? Math.max(next[chId], hw.db) : hw.db;
        } else {
          remoteHardwareDbfsRef.current.delete(chId);
        }
      }
      setLiveInputDbfs(next);
    };

    sampleLevels();
    const timer = window.setInterval(sampleLevels, 65);
    return () => window.clearInterval(timer);
  }, [meteringEnabled]);

  // Tap local browser mic PCM into WebSocket bridge whenever mic is active & an AES67 hardware panel exists
  // Derive stable boolean so state:delta updates (partyline/tally/meters) never tear down PCM capture mid-speech
  const hasAes67Panel = useMemo(
    () =>
      Boolean(
        state?.channels.some(
          (c) => c.id !== activePanelId && c.type === 'panel' && c.hardwareAudio?.aes67RxEnabled
        )
      ),
    [state?.channels, activePanelId]
  );

  useEffect(() => {
    if (!micActive || !hasAes67Panel) {
      audioEngine.setPcmBridgeCallback(null);
      return;
    }
    audioEngine.setPcmBridgeCallback((sampleRate, pcmBase64) => {
      if (!micActiveRef.current) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const curState = stateRef.current;
      const myId = activePanelRef.current;
      if (!curState) return;
      // Only send when at least one route from this panel to an AES67 panel (direct or via bus) is open
      const shouldSend = curState.channels.some((dest) => {
        if (dest.id === myId || dest.type !== 'panel' || !dest.hardwareAudio?.aes67RxEnabled) return false;
        return computeIncomingAudioGain(curState, myId, dest.id).open;
      });
      if (!shouldSend) return;
      send({
        type: 'audio:pcm',
        sourceId: myId,
        sampleRate,
        pcmBase64,
      });
    });
    return () => {
      audioEngine.setPcmBridgeCallback(null);
    };
  }, [activePanelId, micActive, hasAes67Panel, send]);

  // Broadcast local browser mic RMS dBFS so remote console Meterbridge views show live levels
  useEffect(() => {
    if (!micActive) return;
    const timer = window.setInterval(() => {
      if (!micActiveRef.current) return;
      send({
        type: 'audio:level',
        channelId: activePanelRef.current,
        inputDbfs: Number(audioEngine.getMicRmsDb().toFixed(1)),
      });
    }, 105);
    return () => window.clearInterval(timer);
  }, [micActive, send]);

  // Keep screen awake & media session active while mic is open (prevents Android lock from killing audio)
  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      mediaSession?: {
        playbackState: 'none' | 'paused' | 'playing';
        metadata: MediaMetadata | null;
      };
    };

    const requestWakeLock = async () => {
      if (!micActive || document.visibilityState !== 'visible' || !nav.wakeLock) return;
      if (wakeLockRef.current) return;
      try {
        const sentinel = await nav.wakeLock.request('screen');
        wakeLockRef.current = sentinel;
      } catch {
        // unsupported or battery saver blocked
      }
    };

    const releaseWakeLock = async () => {
      const s = wakeLockRef.current;
      wakeLockRef.current = null;
      if (s) {
        try {
          await s.release();
        } catch {
          // ignore release error
        }
      }
    };

    if (nav.mediaSession) {
      try {
        nav.mediaSession.playbackState = micActive ? 'playing' : 'none';
        if (micActive && typeof MediaMetadata !== 'undefined') {
          nav.mediaSession.metadata = new MediaMetadata({
            title: `Korsak Panel (${activePanelId.toUpperCase()})`,
            artist: 'Live Intercom Audio',
          });
        }
      } catch {
        // ignore unsupported mediaSession fields
      }
    }

    if (micActive) {
      void requestWakeLock();
    } else {
      void releaseWakeLock();
    }

    const onVis = () => {
      if (document.visibilityState === 'visible' && micActiveRef.current) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void releaseWakeLock();
    };
  }, [activePanelId, micActive]);

  const cleanupRemotePeer = useCallback((remotePeerId: string) => {
    const pc = rtcPeersRef.current.get(remotePeerId);
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore close error
      }
      rtcPeersRef.current.delete(remotePeerId);
    }
    const audio = remoteAudiosRef.current.get(remotePeerId);
    if (audio) {
      try {
        audio.pause();
        audio.srcObject = null;
      } catch {
        // ignore cleanup error
      }
      remoteAudiosRef.current.delete(remotePeerId);
    }
    const analyserEntry = remoteAnalysersRef.current.get(remotePeerId);
    if (analyserEntry) {
      try {
        analyserEntry.source.disconnect();
        analyserEntry.analyser.disconnect();
        analyserEntry.silentGain.disconnect();
      } catch {
        // ignore cleanup error
      }
      remoteAnalysersRef.current.delete(remotePeerId);
    }
    remotePeerChannelsRef.current.delete(remotePeerId);
    pendingIceCandidatesRef.current.delete(remotePeerId);
    pendingRenegotiateRef.current.delete(remotePeerId);
    setConnectedAudioPeers(remoteAudiosRef.current.size);
  }, []);

  const sendSdpOffer = useCallback(
    async (remotePeerId: string, pc: RTCPeerConnection) => {
      if (pc.signalingState !== 'stable') {
        pendingRenegotiateRef.current.add(remotePeerId);
        return;
      }
      pendingRenegotiateRef.current.delete(remotePeerId);
      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      if (offer.sdp) {
        offer.sdp = offer.sdp.replace(
          /useinbandfec=1/g,
          `useinbandfec=1;minptime=10;maxaveragebitrate=${opusBitrateKbps * 1000}`
        );
      }
      await pc.setLocalDescription(offer);
      send({ type: 'rtc:signal', toPeerId: remotePeerId, payload: { sdp: offer } });
    },
    [opusBitrateKbps, send]
  );

  const attachOrUpdateLocalAudioTrack = useCallback(
    async (_remotePeerId: string, pc: RTCPeerConnection, localStream: MediaStream | null): Promise<boolean> => {
      const audioTrack = localStream?.getAudioTracks()[0] || null;
      const audioTransceiver = pc
        .getTransceivers()
        .find((t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio');

      if (audioTransceiver) {
        const currentDir = audioTransceiver.currentDirection ?? audioTransceiver.direction;
        if (audioTransceiver.sender.track !== audioTrack) {
          await audioTransceiver.sender.replaceTrack(audioTrack);
        }
        if (audioTrack) {
          const needsDirectionRenegotiation =
            audioTransceiver.direction !== 'sendrecv' ||
            (currentDir !== 'sendrecv' && currentDir !== 'sendonly');
          if (audioTransceiver.direction !== 'sendrecv') {
            audioTransceiver.direction = 'sendrecv';
          }
          return needsDirectionRenegotiation;
        }
        return false;
      }

      if (audioTrack && localStream) {
        pc.addTrack(audioTrack, localStream);
        return true;
      }
      return false;
    },
    []
  );

  const flushPendingIceCandidates = useCallback(async (remotePeerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceCandidatesRef.current.get(remotePeerId);
    if (!queued || queued.length === 0 || !pc.remoteDescription) return;
    pendingIceCandidatesRef.current.delete(remotePeerId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale ICE candidate
      }
    }
  }, []);

  const ensureRtcConnection = useCallback(
    (remotePeerId: string, isOfferer: boolean) => {
      let pc = rtcPeersRef.current.get(remotePeerId);
      const localStream = audioEngine.getMicStream();

      if (pc) {
        if (isOfferer && localStream) {
          void (async () => {
            const needsOffer = await attachOrUpdateLocalAudioTrack(remotePeerId, pc!, localStream);
            if (needsOffer) {
              await sendSdpOffer(remotePeerId, pc!);
            }
          })();
        }
        return pc;
      }

      pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });

      if (localStream) {
        localStream.getTracks().forEach((track) => pc!.addTrack(track, localStream));
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          send({ type: 'rtc:signal', toPeerId: remotePeerId, payload: { candidate: e.candidate } });
        }
      };

      pc.onsignalingstatechange = () => {
        if (pc?.signalingState === 'stable' && pendingRenegotiateRef.current.has(remotePeerId) && micActiveRef.current) {
          const stream = audioEngine.getMicStream();
          if (stream) {
            void (async () => {
              const needsOffer = await attachOrUpdateLocalAudioTrack(remotePeerId, pc!, stream);
              if (needsOffer) {
                await sendSdpOffer(remotePeerId, pc!);
              } else {
                pendingRenegotiateRef.current.delete(remotePeerId);
              }
            })();
          }
        }
      };

      pc.ontrack = (e) => {
        let audio = remoteAudiosRef.current.get(remotePeerId);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          audio.setAttribute('playsinline', 'true');
          // Start strictly muted until live crosspoint matrix state allows this source through
          audio.muted = true;
          audio.volume = 0;
          remoteAudiosRef.current.set(remotePeerId, audio);
        }
        const stream = e.streams[0] || new MediaStream([e.track]);
        audio.srcObject = stream;
        if (!remoteAnalysersRef.current.has(remotePeerId)) {
          const ctx = audioEngine.ensureContext();
          if (ctx) {
            try {
              const source = ctx.createMediaStreamSource(stream);
              const analyser = ctx.createAnalyser();
              const silentGain = ctx.createGain();
              silentGain.gain.value = 0;
              analyser.fftSize = 256;
              // Zero-gain downstream sink forces Chrome/Edge to pull WebRTC audio frames into the AnalyserNode
              source.connect(analyser);
              analyser.connect(silentGain);
              silentGain.connect(ctx.destination);
              remoteAnalysersRef.current.set(remotePeerId, {
                analyser,
                source,
                silentGain,
                data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
              });
            } catch {
              // ignore analyser attach failure on unsupported stream
            }
          }
        }
        e.track.onunmute = () => {
          applyCrosspointAudioGating();
        };
        void audioEngine.applyOutputToElement(audio);
        applyCrosspointAudioGating();
        setConnectedAudioPeers(remoteAudiosRef.current.size);
      };

      pc.onconnectionstatechange = () => {
        if (pc?.connectionState === 'closed' || pc?.connectionState === 'failed') {
          cleanupRemotePeer(remotePeerId);
        }
      };

      rtcPeersRef.current.set(remotePeerId, pc);

      if (isOfferer) {
        void sendSdpOffer(remotePeerId, pc);
      }

      return pc;
    },
      [applyCrosspointAudioGating, attachOrUpdateLocalAudioTrack, cleanupRemotePeer, send, sendSdpOffer]
  );

  // Recover WebSocket, AudioContext, WebRTC peers, and mic track after Android screen lock / tab wake
  useEffect(() => {
    let recovering = false;
    const recoverAudioAndConnection = async () => {
      if (recovering) return;
      recovering = true;
      try {
        await audioEngine.resumeContext();
        const ws = wsRef.current;
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          if (reconnectTimerRef.current !== null) {
            window.clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = null;
          }
          connectFnRef.current?.();
        }
        // Re-acquire mic if Android ended the track while locked
        if (wantedMicRef.current.active && !audioEngine.hasLiveMicTrack()) {
          const chDsp = stateRef.current?.channels.find((c) => c.id === activePanelRef.current)?.dsp;
          const res = await audioEngine.startMic(
            wantedMicRef.current.deviceId,
            chDsp,
            wantedMicRef.current.inputMode
          );
          if (res.stream) {
            setMicActive(true);
            setActiveInputLabel(res.label || 'Active Audio Input');
            setAudioError(null);
            for (const [remotePeerId, pc] of rtcPeersRef.current.entries()) {
              if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
                cleanupRemotePeer(remotePeerId);
              } else {
                const needsOffer = await attachOrUpdateLocalAudioTrack(remotePeerId, pc, res.stream);
                if (needsOffer) {
                  await sendSdpOffer(remotePeerId, pc);
                }
              }
            }
          }
        }
        applyCrosspointAudioGating();
      } finally {
        recovering = false;
      }
    };

    const unlockPlayback = () => {
      void recoverAudioAndConnection();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void recoverAudioAndConnection();
      }
    };
    window.addEventListener('pointerdown', unlockPlayback, { passive: true });
    window.addEventListener('keydown', unlockPlayback, { passive: true });
    window.addEventListener('pageshow', onVisibilityChange);
    window.addEventListener('focus', onVisibilityChange);
    window.addEventListener('online', onVisibilityChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pointerdown', unlockPlayback);
      window.removeEventListener('keydown', unlockPlayback);
      window.removeEventListener('pageshow', onVisibilityChange);
      window.removeEventListener('focus', onVisibilityChange);
      window.removeEventListener('online', onVisibilityChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [applyCrosspointAudioGating, attachOrUpdateLocalAudioTrack, cleanupRemotePeer, sendSdpOffer]);

  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }
      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        if (authTokenRef.current) {
          ws.send(JSON.stringify({ type: 'auth:token', token: authTokenRef.current } satisfies ClientMessage));
          const det = detectedRef.current;
          const hello: ClientMessage = {
            type: 'peer:hello',
            name: `Console (${activePanelRef.current.toUpperCase()})`,
            channelId: activePanelRef.current,
            clientType: det.profileId === 'virtual-mobile' ? 'mobile-panel' : 'desktop-panel',
            transport: 'opus-webrtc',
            panelProfileId: det.profileId,
            detectedVia: det.detectedVia,
            hardwareModel: det.hardwareModel,
            endpointDetail: det.endpointDetail,
          };
          ws.send(JSON.stringify(hello));
        }
      };

      ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data) as ServerMessage;
          if (msg.type === 'state:init') {
            setState(msg.state);
            setPeerId(msg.yourPeerId);
            if (msg.state.engineHealth) setEngineHealth(msg.state.engineHealth);
            setOverloadLog(msg.state.overloadLog || []);
            setDebugLog(msg.state.debugLog || []);
          } else if (msg.type === 'state:delta') {
            setState(msg.state);
            if (msg.state.engineHealth) setEngineHealth(msg.state.engineHealth);
            setOverloadLog(msg.state.overloadLog || []);
            setDebugLog(msg.state.debugLog || []);
          } else if (msg.type === 'engine:telemetry') {
            setEngineHealth(msg.health);
          } else if (msg.type === 'engine:log') {
            if (msg.entry.level === 'overload' || msg.entry.level === 'warning') {
              setOverloadLog((prev) => [msg.entry, ...prev].slice(0, 80));
            }
            setDebugLog((prev) => [msg.entry, ...prev].slice(0, 150));
          } else if (msg.type === 'tally:talk') {
            if (soundEnabledRef.current && msg.active && msg.destId === activePanelRef.current) {
              audioEngine.playIntercomChime(740, -20, 95);
            }
          } else if (msg.type === 'audio:chime') {
            if (soundEnabledRef.current) {
              audioEngine.playIntercomChime(msg.freqHz, -18, 130);
            }
          } else if (msg.type === 'audio:level') {
            remoteHardwareDbfsRef.current.set(msg.channelId, {
              db: msg.inputDbfs,
              at: Date.now(),
            });
          } else if (msg.type === 'audio:pcm') {
            const curState = stateRef.current;
            const myId = activePanelRef.current;
            const soloId = soloChannelRef.current;
            let gainLinear = 0;
            if (soloId) {
              if (soloId === msg.sourceId) {
                const ch = curState?.channels.find((c) => c.id === soloId);
                if (ch && !ch.isMuted) {
                  gainLinear = Math.min(1.5, dbToLinear(ch.inputGainDb || 0));
                }
              }
            } else {
              const route = computeIncomingAudioGain(curState, msg.sourceId, myId);
              if (route.open) gainLinear = route.gainLinear;
            }
            if (gainLinear > 0.001) {
              audioEngine.playRemotePcmFrame(msg.sourceId, msg.pcmBase64, msg.sampleRate, gainLinear);
            }
          } else if (msg.type === 'rtc:signal') {
            if (msg.fromChannelId) {
              remotePeerChannelsRef.current.set(msg.fromPeerId, msg.fromChannelId);
            }
            const payload = msg.payload as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
            const pc = ensureRtcConnection(msg.fromPeerId, false);
            if (payload.sdp) {
              if (payload.sdp.type === 'offer') {
                // Polite/impolite offer glare guard based on peer ID ordering
                const myId = peerIdRef.current || '';
                const isPolite = myId < msg.fromPeerId;
                if (pc.signalingState !== 'stable') {
                  if (!isPolite) return;
                  await pc.setLocalDescription({ type: 'rollback' });
                }
                await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
                await flushPendingIceCandidates(msg.fromPeerId, pc);
                const localStream = audioEngine.getMicStream();
                if (localStream) {
                  await attachOrUpdateLocalAudioTrack(msg.fromPeerId, pc, localStream);
                }
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                send({ type: 'rtc:signal', toPeerId: msg.fromPeerId, payload: { sdp: answer } });
              } else {
                if (pc.signalingState === 'have-local-offer') {
                  await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
                  await flushPendingIceCandidates(msg.fromPeerId, pc);
                }
              }
              applyCrosspointAudioGating();
            } else if (payload.candidate) {
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
              } else {
                const list = pendingIceCandidatesRef.current.get(msg.fromPeerId) || [];
                list.push(payload.candidate);
                pendingIceCandidatesRef.current.set(msg.fromPeerId, list);
              }
            }
          } else if (msg.type === 'sip:state') {
            setSipState(msg.sip);
          } else if (msg.type === 'error') {
            setLastError(msg.message);
            window.setTimeout(() => setLastError(null), 4000);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!unmounted) {
          reconnectTimerRef.current = window.setTimeout(connect, 1800);
        }
      };
    };

    connectFnRef.current = connect;
    connect();

    return () => {
      unmounted = true;
      connectFnRef.current = null;
      if (reconnectTimerRef.current !== null) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      for (const remotePeerId of Array.from(rtcPeersRef.current.keys())) {
        cleanupRemotePeer(remotePeerId);
      }
      audioEngine.stopMic();
    };
  }, [applyCrosspointAudioGating, attachOrUpdateLocalAudioTrack, cleanupRemotePeer, ensureRtcConnection, flushPendingIceCandidates, send]);

  // Clean up disconnected peers & connect newly joined peers while local mic is active
  useEffect(() => {
    if (!state || !peerId) return;
    const activeIds = new Set(state.peers.map((p) => p.id));
    for (const existingRemoteId of Array.from(rtcPeersRef.current.keys())) {
      if (!activeIds.has(existingRemoteId)) {
        cleanupRemotePeer(existingRemoteId);
      }
    }
    if (micActiveRef.current) {
      for (const p of state.peers) {
        if (p.id !== peerId && p.transport === 'opus-webrtc' && !rtcPeersRef.current.has(p.id)) {
          ensureRtcConnection(p.id, true);
        }
      }
    }
  }, [cleanupRemotePeer, ensureRtcConnection, peerId, state]);

  // Announce active panel changes or newly detected hardware to server (only when signed in)
  useEffect(() => {
    if (connected && authTokenRef.current) {
      const det = detectedLocalProfile;
      send({
        type: 'peer:hello',
        name: `Console (${activePanelId.toUpperCase()})`,
        channelId: activePanelId,
        clientType: det.profileId === 'virtual-mobile' ? 'mobile-panel' : det.detectedVia === 'usb-hid' || det.detectedVia === 'usb-midi' ? 'streamdeck' : 'desktop-panel',
        transport: 'opus-webrtc',
        panelProfileId: det.profileId,
        detectedVia: det.detectedVia,
        hardwareModel: det.hardwareModel,
        endpointDetail: det.endpointDetail,
      } satisfies ClientMessage);
    }
  }, [activePanelId, connected, detectedLocalProfile, send]);

  // Keep browser mic Web Audio DSP synchronized only when the active station's DSP actually changes
  const lastDspKeyRef = useRef<string>('');
  useEffect(() => {
    if (!micActive || !state) {
      lastDspKeyRef.current = '';
      return;
    }
    const ch = state.channels.find((c) => c.id === activePanelId);
    if (!ch?.dsp) return;
    const key = `${activePanelId}:${JSON.stringify(ch.dsp)}`;
    if (key === lastDspKeyRef.current) return;
    lastDspKeyRef.current = key;
    audioEngine.applyDsp(ch.dsp);
  }, [activePanelId, micActive, state]);

  const toggleMic = useCallback(
    async (deviceId?: string, inputMode: SystemAudioInputMode = 'headset') => {
      setAudioError(null);
      if (micActive) {
        wantedMicRef.current = { active: false, inputMode };
        audioEngine.stopMic();
        setMicActive(false);
        setActiveInputLabel('');
        // Mute outgoing track on existing peer connections without tearing down incoming audio reception
        for (const [remotePeerId, pc] of rtcPeersRef.current.entries()) {
          void attachOrUpdateLocalAudioTrack(remotePeerId, pc, null);
        }
        return;
      }
      const chDsp = state?.channels.find((c) => c.id === activePanelId)?.dsp;
      const result = await audioEngine.startMic(deviceId, chDsp, inputMode);
      if (result.stream) {
        wantedMicRef.current = { active: true, deviceId, inputMode };
        setMicActive(true);
        setActiveInputLabel(result.label || 'Active Audio Input');
        if (state && peerId) {
          for (const p of state.peers) {
            if (p.id !== peerId && p.transport === 'opus-webrtc') {
              ensureRtcConnection(p.id, true);
            }
          }
        }
        applyCrosspointAudioGating();
      } else if (result.error) {
        setAudioError(result.error);
      }
    },
    [activePanelId, applyCrosspointAudioGating, attachOrUpdateLocalAudioTrack, ensureRtcConnection, micActive, peerId, state]
  );

  const setOutputDevice = useCallback(async (deviceId: string) => {
    setOutputDeviceId(deviceId);
    const res = await audioEngine.setOutputDevice(deviceId);
    for (const el of remoteAudiosRef.current.values()) {
      await audioEngine.applyOutputToElement(el, deviceId);
    }
    if (!res.ok && res.error) setAudioError(res.error);
    return res;
  }, []);

  const sendAuthToken = useCallback((token: string | null) => {
    authTokenRef.current = token;
    send({ type: 'auth:token', token });
    if (token) {
      const det = detectedRef.current;
      send({
        type: 'peer:hello',
        name: `Console (${activePanelRef.current.toUpperCase()})`,
        channelId: activePanelRef.current,
        clientType: det.profileId === 'virtual-mobile' ? 'mobile-panel' : 'desktop-panel',
        transport: 'opus-webrtc',
        panelProfileId: det.profileId,
        detectedVia: det.detectedVia,
        hardwareModel: det.hardwareModel,
        endpointDetail: det.endpointDetail,
      } satisfies ClientMessage);
    } else {
      for (const remotePeerId of Array.from(rtcPeersRef.current.keys())) {
        cleanupRemotePeer(remotePeerId);
      }
      setSoloChannelId(null);
      setState(null);
      setEngineHealth(null);
      setOverloadLog([]);
      setDebugLog([]);
      setLastError(null);
    }
  }, [cleanupRemotePeer, send]);

  return {
    state,
    connected,
    peerId,
    activePanelId,
    setActivePanelId,
    createChannel: (channel) => send({ type: 'channel:create', channel }),
    updateChannel: (channelId, patch) => send({ type: 'channel:update', channelId, patch }),
    deleteChannel: (channelId) => send({ type: 'channel:delete', channelId }),
    setCrosspoint: (params) => send({ type: 'crosspoint:set', ...params }),
    configureIfb: (params) => send({ type: 'ifb:configure', ...params }),
    clearCrosspoint: (sourceId, destId) => send({ type: 'crosspoint:clear', sourceId, destId }),
    setTalk: (sourceId, destId, active) => {
      send({ type: 'crosspoint:talk', sourceId, destId, active });
      // Re-evaluate gating inside user gesture so browser autoplay unlocks allowed routes
      applyCrosspointAudioGating();
      if (soundEnabled && active) {
        audioEngine.playIntercomChime(520, -24, 65);
      }
    },
    setPanelKey: (panelId, key, profileId) => send({ type: 'panel:setKey', panelId, key, profileId }),
    setPanelLayout: (panelId, profileId, keys, encoderConfig, pageCount) =>
      send({ type: 'panel:setLayout', panelId, profileId, keys, encoderConfig, pageCount }),
    setPanelPageCount: (panelId, profileId, pageCount) =>
      send({ type: 'panel:setPageCount', panelId, profileId, pageCount }),
    setPanelProfile: (panelId, profileId) => send({ type: 'panel:setProfile', panelId, profileId }),
    setHardwareAudio: (panelId, hardwareAudio, autoConfigureServer) =>
      send({ type: 'panel:setHardwareAudio', panelId, hardwareAudio, autoConfigureServer }),
    resetPanelLayout: (panelId, profileId) => send({ type: 'panel:resetLayout', panelId, profileId }),
    reportEndpointDetection: (info) => {
      setDetectedLocalProfile({
        profileId: info.panelProfileId,
        detectedVia: info.detectedVia === 'peer-report' || info.detectedVia === 'manual' ? 'browser-ua' : info.detectedVia,
        hardwareModel: info.hardwareModel,
        endpointDetail: info.endpointDetail,
      });
      send({
        type: 'peer:hello',
        name: `Console (${activePanelRef.current.toUpperCase()})`,
        channelId: activePanelRef.current,
        clientType:
          info.panelProfileId === 'virtual-mobile'
            ? 'mobile-panel'
            : info.panelProfileId === 'virtual-desktop'
            ? 'desktop-panel'
            : 'streamdeck',
        transport: 'opus-webrtc',
        panelProfileId: info.panelProfileId,
        detectedVia: info.detectedVia,
        hardwareModel: info.hardwareModel,
        endpointDetail: info.endpointDetail,
      });
    },
    detectedLocalProfile,
    engineHealth,
    overloadLog,
    debugLog,
    setSourceDsp: (channelId, dsp) => send({ type: 'dsp:set', channelId, dsp }),
    resetSourceDsp: (channelId) => send({ type: 'dsp:reset', channelId }),
    setDebugLogging: (enabled) => send({ type: 'engine:setDebug', enabled }),
    clearEngineLogs: (kind) => send({ type: 'engine:clearLogs', kind }),
    resetPreset: () => send({ type: 'preset:reset' }),
    soundEnabled,
    setSoundEnabled,
    opusBitrateKbps,
    setOpusBitrateKbps,
    micActive,
    toggleMic,
    activeInputLabel,
    outputDeviceId,
    setOutputDevice,
    audioError,
    sendAuthToken,
    lastError,
    connectedAudioPeers,
    soloChannelId,
    setSoloChannelId,
    liveInputDbfs,
    setMeteringEnabled,
    masterVolumePct,
    setMasterVolumePct: (pct: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      setMasterVolumePctState(clamped);
      audioEngine.setMasterVolume(clamped, true);
      send({ type: 'panel:setMasterVolume', panelId: activePanelRef.current, volumePct: clamped });
    },
    sipState,
    setSipState,
    sendSipCall: (number: string, bridgeChannelId?: string, originPanelId?: string) =>
      send({ type: 'sip:call', number, bridgeChannelId, originPanelId: originPanelId || activePanelRef.current }),
    sendSipHangup: (callId?: string) => send({ type: 'sip:hangup', callId }),
    sendSipDtmf: (callId: string, digit: string) => send({ type: 'sip:dtmf', callId, digit }),
  };
}
