import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type ClientMessage,
  type ConnectedPeer,
  type CrosspointMode,
  type EngineHealthSnapshot,
  type EngineLogEntry,
  type IfbPriority,
  type IntercomChannel,
  type IntercomState,
  type PanelDetectionSource,
  type PanelKeyConfig,
  type PanelProfileId,
  type ServerMessage,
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
      (srcCh.outputGainDb || 0) +
      (destCh.inputGainDb || 0);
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
      fromBus &&
      !fromBus.muted &&
      fromBus.gainDb > -60 &&
      fromBus.active
    ) {
      const effDb =
        toBus.gainDb +
        fromBus.gainDb +
        (fromBus.isDimmed ? fromBus.dimDb : 0) +
        (srcCh.outputGainDb || 0) +
        (destCh.inputGainDb || 0);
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
  setPanelLayout: (panelId: string, profileId: PanelProfileId, keys: PanelKeyConfig[], encoderConfig?: Record<string, string>) => void;
  setPanelProfile: (panelId: string, profileId: PanelProfileId) => void;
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
}

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function useIntercomClient(): IntercomClient {
  const [state, setState] = useState<IntercomState | null>(null);
  const [connected, setConnected] = useState(false);
  const [peerId, setPeerId] = useState<string | null>(null);
  const [activePanelId, setActivePanelId] = useState('dir');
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

  const wsRef = useRef<WebSocket | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const stateRef = useRef<IntercomState | null>(null);
  const peerIdRef = useRef<string | null>(null);
  const micActiveRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  const activePanelRef = useRef(activePanelId);
  const detectedRef = useRef(detectedLocalProfile);
  const reconnectTimerRef = useRef<number | null>(null);
  const rtcPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const remotePeerChannelsRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    stateRef.current = state;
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

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const applyCrosspointAudioGating = useCallback(() => {
    const currentState = stateRef.current;
    const myPanelId = activePanelRef.current;
    for (const [remotePeerId, audio] of remoteAudiosRef.current.entries()) {
      const peerEntry = currentState?.peers.find((p) => p.id === remotePeerId);
      const srcChannelId = peerEntry?.channelId || remotePeerChannelsRef.current.get(remotePeerId);
      const route = computeIncomingAudioGain(currentState, srcChannelId, myPanelId);
      if (route.open) {
        audio.volume = route.gainLinear;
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

  // Re-evaluate incoming audio gating on every crosspoint/state/panel change
  useEffect(() => {
    applyCrosspointAudioGating();
  }, [state, activePanelId, applyCrosspointAudioGating]);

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
    remotePeerChannelsRef.current.delete(remotePeerId);
    setConnectedAudioPeers(remoteAudiosRef.current.size);
  }, []);

  const sendSdpOffer = useCallback(
    async (remotePeerId: string, pc: RTCPeerConnection) => {
      if (pc.signalingState !== 'stable') return;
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
    async (remotePeerId: string, pc: RTCPeerConnection, localStream: MediaStream | null): Promise<boolean> => {
      const audioTrack = localStream?.getAudioTracks()[0] || null;
      const existingSender = pc.getSenders().find((s) => s.track?.kind === 'audio' || (!s.track && pc.getTransceivers().some((t) => t.sender === s && t.receiver.track.kind === 'audio')));
      if (existingSender) {
        if (existingSender.track === audioTrack) return false;
        await existingSender.replaceTrack(audioTrack);
        return false; // replaceTrack requires no renegotiation
      }
      if (audioTrack && localStream) {
        pc.addTrack(audioTrack, localStream);
        return true; // newly added track needs SDP renegotiation
      }
      return false;
    },
    []
  );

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

      pc.ontrack = (e) => {
        let audio = remoteAudiosRef.current.get(remotePeerId);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          // Start strictly muted until live crosspoint matrix state allows this source through
          audio.muted = true;
          audio.volume = 0;
          remoteAudiosRef.current.set(remotePeerId, audio);
        }
        audio.srcObject = e.streams[0] || new MediaStream([e.track]);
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

  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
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
                }
              }
              applyCrosspointAudioGating();
            } else if (payload.candidate) {
              await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
            }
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

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current !== null) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      for (const remotePeerId of Array.from(rtcPeersRef.current.keys())) {
        cleanupRemotePeer(remotePeerId);
      }
      audioEngine.stopMic();
    };
  }, [applyCrosspointAudioGating, attachOrUpdateLocalAudioTrack, cleanupRemotePeer, ensureRtcConnection, send]);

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

  // Keep browser mic Web Audio DSP synchronized with the active station's DSP settings
  useEffect(() => {
    if (!micActive || !state) return;
    const ch = state.channels.find((c) => c.id === activePanelId);
    if (ch?.dsp) audioEngine.applyDsp(ch.dsp);
  }, [activePanelId, micActive, state]);

  const toggleMic = useCallback(
    async (deviceId?: string, inputMode: SystemAudioInputMode = 'headset') => {
      setAudioError(null);
      if (micActive) {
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
    setPanelLayout: (panelId, profileId, keys, encoderConfig) =>
      send({ type: 'panel:setLayout', panelId, profileId, keys, encoderConfig }),
    setPanelProfile: (panelId, profileId) => send({ type: 'panel:setProfile', panelId, profileId }),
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
  };
}
