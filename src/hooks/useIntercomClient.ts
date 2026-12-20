import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientMessage,
  ConnectedPeer,
  CrosspointMode,
  EngineHealthSnapshot,
  EngineLogEntry,
  IfbPriority,
  IntercomChannel,
  IntercomState,
  PanelDetectionSource,
  PanelKeyConfig,
  PanelProfileId,
  ServerMessage,
  SourceDspConfig,
  SystemAudioInputMode,
} from '../types/intercom';
import { audioEngine } from '../utils/audioUtils';
import { detectLocalBrowserPanel } from '../utils/panelDetect';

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
  const soundEnabledRef = useRef(soundEnabled);
  const activePanelRef = useRef(activePanelId);
  const detectedRef = useRef(detectedLocalProfile);
  const reconnectTimerRef = useRef<number | null>(null);
  const rtcPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());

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

  const ensureRtcConnection = useCallback(
    (remotePeerId: string, isOfferer: boolean) => {
      let pc = rtcPeersRef.current.get(remotePeerId);
      if (pc) return pc;

      pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });

      const localStream = audioEngine.getMicStream();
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
          remoteAudiosRef.current.set(remotePeerId, audio);
        }
        audio.srcObject = e.streams[0];
        void audioEngine.applyOutputToElement(audio);
        setConnectedAudioPeers(remoteAudiosRef.current.size);
      };

      pc.onconnectionstatechange = () => {
        if (pc?.connectionState === 'closed' || pc?.connectionState === 'failed') {
          rtcPeersRef.current.delete(remotePeerId);
          remoteAudiosRef.current.delete(remotePeerId);
          setConnectedAudioPeers(remoteAudiosRef.current.size);
        }
      };

      rtcPeersRef.current.set(remotePeerId, pc);

      if (isOfferer) {
        void (async () => {
          const offer = await pc.createOffer({ offerToReceiveAudio: true });
          // Prefer Opus with low-latency FEC
          if (offer.sdp) {
            offer.sdp = offer.sdp.replace(
              /useinbandfec=1/g,
              `useinbandfec=1;minptime=10;maxaveragebitrate=${opusBitrateKbps * 1000}`
            );
          }
          await pc.setLocalDescription(offer);
          send({ type: 'rtc:signal', toPeerId: remotePeerId, payload: { sdp: offer } });
        })();
      }

      return pc;
    },
    [opusBitrateKbps, send]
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
            const payload = msg.payload as { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
            const pc = ensureRtcConnection(msg.fromPeerId, false);
            if (payload.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
              if (payload.sdp.type === 'offer') {
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                send({ type: 'rtc:signal', toPeerId: msg.fromPeerId, payload: { sdp: answer } });
              }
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
      rtcPeersRef.current.forEach((pc) => pc.close());
      rtcPeersRef.current.clear();
      audioEngine.stopMic();
    };
  }, [ensureRtcConnection, send]);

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
        rtcPeersRef.current.forEach((pc) => pc.close());
        rtcPeersRef.current.clear();
        return;
      }
      const chDsp = state?.channels.find((c) => c.id === activePanelId)?.dsp;
      const result = await audioEngine.startMic(deviceId, chDsp, inputMode);
      if (result.stream) {
        setMicActive(true);
        setActiveInputLabel(result.label || 'Active Audio Input');
        if (state && peerId) {
          state.peers
            .filter((p) => p.id !== peerId && p.transport === 'opus-webrtc')
            .forEach((p) => ensureRtcConnection(p.id, true));
        }
      } else if (result.error) {
        setAudioError(result.error);
      }
    },
    [activePanelId, ensureRtcConnection, micActive, peerId, state]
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
      setState(null);
      setEngineHealth(null);
      setOverloadLog([]);
      setDebugLog([]);
      setLastError(null);
    }
  }, [send]);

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
