import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Usb,
  Smartphone,
  Monitor,
  Cpu,
  RotateCcw,
  Trash2,
  ArrowLeftRight,
  Copy,
  Check,
  Download,
  Sliders,
  CornerUpLeft,
  ChevronLeft,
  ChevronRight,
  VolumeX,
  Wand2,
  Radar,
  Mic,
  Radio,
  Sparkles,
  GripVertical,
  Plus,
  Minus,
  Volume2,
  Headphones,
  Phone,
  Lock,
  RefreshCw,
  Upload,
  Maximize2,
  X,
} from 'lucide-react';
import {
  type HardwareAudioConfig,
  type HardwareAudioDevicePreset,
  type IntercomChannel,
  type IntercomState,
  type MdnsDiscoveryConfig,
  type MdnsStatus,
  type PanelDetectionSource,
  type PanelKeyAction,
  type PanelKeyConfig,
  type PanelKeyMode,
  type PanelProfileId,
  HARDWARE_AUDIO_PRESETS,
  createDefaultHardwareAudioConfig,
  crosspointKey,
  isFourWire,
  isPanelPort,
  MAX_GAIN_DB,
  MIN_GAIN_DB,
} from '../types/intercom';
import {
  ENCODER_FUNCTION_LABELS,
  KEY_ACTION_LABELS,
  KEY_COLOR_SWATCHES,
  PANEL_PROFILES,
  buildDefaultLayoutForProfile,
  getPanelProfile,
  type EncoderFunction,
  type PanelProfile,
} from '../data/panelProfiles';
import {
  detectLocalBrowserPanel,
  probeMidiPanel,
  probeUsbHidPanel,
  supportsWebHid,
  supportsWebMidi,
} from '../utils/panelDetect';

interface PanelConfigViewProps {
  state: IntercomState;
  activePanelId: string;
  setActivePanelId: (id: string) => void;
  onSetPanelKey: (panelId: string, key: PanelKeyConfig, profileId?: PanelProfileId) => void;
  onSetPanelLayout: (
    panelId: string,
    profileId: PanelProfileId,
    keys: PanelKeyConfig[],
    encoderConfig?: Record<string, string>,
    pageCount?: number
  ) => void;
  onSetPanelPageCount: (panelId: string, profileId: PanelProfileId, pageCount: number) => void;
  onUpdateChannel: (channelId: string, patch: Partial<IntercomChannel>) => void;
  onSetPanelProfile: (panelId: string, profileId: PanelProfileId) => void;
  onResetPanelLayout: (panelId: string, profileId: PanelProfileId) => void;
  onSetHardwareAudio: (panelId: string, hardwareAudio: HardwareAudioConfig, autoConfigureServer?: boolean) => void;
  onReportEndpointDetection: (info: {
    panelProfileId: PanelProfileId;
    detectedVia: PanelDetectionSource;
    hardwareModel: string;
    endpointDetail: string;
  }) => void;
  detectedLocalProfile: ReturnType<typeof detectLocalBrowserPanel>;
  authToken?: string | null;
}

const DETECTION_SOURCE_LABEL: Record<PanelDetectionSource, string> = {
  'browser-ua': 'Browser Endpoint',
  'peer-report': 'Hardware Bridge Report',
  'usb-hid': 'WebHID USB Probe',
  'usb-midi': 'WebMIDI Probe',
  manual: 'Manual Assignment',
};

function getActionShortLabel(action: PanelKeyAction, customLabel?: string): string {
  if (customLabel) return customLabel;
  switch (action) {
    case 'level-mode':
      return 'LEVEL';
    case 'level-up':
      return 'LVL +';
    case 'level-down':
      return 'LVL -';
    case 'volume-up':
      return 'VOL +';
    case 'volume-down':
      return 'VOL -';
    case 'listen-only':
      return 'MON';
    case 'default-talk':
      return 'D-TALK';
    case 'default-listen':
      return 'D-LSTN';
    case 'sip-dial':
      return 'SIP';
    case 'reply':
      return 'REPLY';
    case 'page-next':
      return 'PG +';
    case 'page-prev':
      return 'PG -';
    case 'all-mute':
      return 'MUTE';
    case 'empty':
      return '';
    default:
      return 'KEY';
  }
}

function getActionColor(action: PanelKeyAction): string {
  switch (action) {
    case 'level-mode':
    case 'level-up':
    case 'level-down':
      return '#eab308';
    case 'volume-up':
    case 'volume-down':
      return '#f59e0b';
    case 'listen-only':
    case 'default-listen':
      return '#22c55e';
    case 'default-talk':
      return '#ef4444';
    case 'sip-dial':
      return '#38bdf8';
    case 'reply':
      return '#f43f5e';
    case 'page-next':
    case 'page-prev':
      return '#38bdf8';
    case 'all-mute':
      return '#ef4444';
    default:
      return '#64748b';
  }
}

function ActionGlyph({ action, className = 'w-3.5 h-3.5' }: { action: PanelKeyAction; className?: string }) {
  switch (action) {
    case 'level-mode':
      return <Sliders className={className} />;
    case 'level-up':
      return <Plus className={className} />;
    case 'level-down':
      return <Minus className={className} />;
    case 'volume-up':
    case 'volume-down':
      return <Volume2 className={className} />;
    case 'listen-only':
    case 'default-listen':
      return <Headphones className={className} />;
    case 'sip-dial':
      return <Phone className={className} />;
    case 'reply':
      return <CornerUpLeft className={className} />;
    case 'page-next':
      return <ChevronRight className={className} />;
    case 'page-prev':
      return <ChevronLeft className={className} />;
    case 'all-mute':
      return <VolumeX className={className} />;
    default:
      return null;
  }
}

type PanelDragPayload =
  | { kind: 'slot'; fromSlot: number }
  | { kind: 'channel'; targetId: string }
  | { kind: 'action'; action: Exclude<PanelKeyAction, 'channel' | 'empty'>; defaultLabel: string };

const PANEL_CONTROL_PALETTE: Array<{
  action: Exclude<PanelKeyAction, 'channel' | 'empty'>;
  shortLabel: string;
  name: string;
  hint: string;
  color: string;
}> = [
  { action: 'level-mode', shortLabel: 'LEVEL', name: 'Level Mode', hint: 'Toggle per-key dB edit', color: '#eab308' },
  { action: 'level-up', shortLabel: 'LVL +', name: 'Level +', hint: '+1.5 dB crosspoint', color: '#eab308' },
  { action: 'level-down', shortLabel: 'LVL -', name: 'Level -', hint: '-1.5 dB crosspoint', color: '#eab308' },
  { action: 'volume-up', shortLabel: 'VOL +', name: 'Volume +', hint: '+5% master / ALSA vol', color: '#f59e0b' },
  { action: 'volume-down', shortLabel: 'VOL -', name: 'Volume -', hint: '-5% master / ALSA vol', color: '#f59e0b' },
  { action: 'listen-only', shortLabel: 'MON', name: 'Listen Only', hint: 'Monitor 4-wire / PL', color: '#22c55e' },
  { action: 'default-talk', shortLabel: 'D-TALK', name: 'Default Talk', hint: 'Starts latched ON', color: '#ef4444' },
  { action: 'default-listen', shortLabel: 'D-LSTN', name: 'Default Listen', hint: 'Starts listening', color: '#22c55e' },
  { action: 'sip-dial', shortLabel: 'SIP', name: 'SIP Dial', hint: 'Keypad or speed dial', color: '#38bdf8' },
  { action: 'reply', shortLabel: 'REPLY', name: 'Reply', hint: 'Talk back to last caller', color: '#f43f5e' },
  { action: 'page-prev', shortLabel: 'PG -', name: 'Page Prev', hint: 'Previous bank', color: '#38bdf8' },
  { action: 'page-next', shortLabel: 'PG +', name: 'Page Next', hint: 'Next bank', color: '#38bdf8' },
  { action: 'all-mute', shortLabel: 'MUTE', name: 'All Mute', hint: 'Mute / dim all keys', color: '#ef4444' },
];

export function PanelConfigView({
  state,
  activePanelId,
  setActivePanelId,
  onSetPanelKey,
  onSetPanelLayout,
  onSetPanelPageCount,
  onUpdateChannel,
  onSetPanelProfile,
  onResetPanelLayout,
  onSetHardwareAudio,
  onReportEndpointDetection,
  detectedLocalProfile,
  authToken,
}: PanelConfigViewProps) {
  const panelStations = useMemo(
    () => state.channels.filter((c) => isPanelPort(c)),
    [state.channels]
  );
  const station = state.channels.find((c) => c.id === activePanelId) || panelStations[0];

  const connectedPeersForStation = useMemo(
    () => (station ? state.peers.filter((p) => p.channelId === station.id) : []),
    [state.peers, station]
  );

  // Pick initial profile from live detected peer > assigned profile > local browser detection
  const liveDetectedPeer = connectedPeersForStation.find((p) => p.panelProfileId);
  const assignedProfileId: PanelProfileId =
    (station && state.panelAssignedProfile?.[station.id]) ||
    liveDetectedPeer?.panelProfileId ||
    detectedLocalProfile.profileId ||
    'virtual-desktop';

  const [selectedProfileId, setSelectedProfileId] = useState<PanelProfileId>(assignedProfileId);
  const [activePage, setActivePage] = useState<number>(0);
  const [selectedSlot, setSelectedSlot] = useState<number>(0);
  const [selectedEncoderId, setSelectedEncoderId] = useState<string | null>(null);
  const [swapModeFromSlot, setSwapModeFromSlot] = useState<number | null>(null);
  const [permDropTarget, setPermDropTarget] = useState<'speak' | 'listen' | null>(null);
  const [permAddSpeakId, setPermAddSpeakId] = useState<string>('');
  const [permAddListenId, setPermAddListenId] = useState<string>('');
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [mdnsStatus, setMdnsStatus] = useState<MdnsStatus | null>(null);
  const [mdnsBusy, setMdnsBusy] = useState(false);
  const [mdnsNotice, setMdnsNotice] = useState<string | null>(null);
  const [assignTargets, setAssignTargets] = useState<Record<string, string>>({});
  const [hwAudioDraft, setHwAudioDraft] = useState<HardwareAudioConfig>(() =>
    station?.hardwareAudio ?? createDefaultHardwareAudioConfig(station?.id || 'hw')
  );
  const [hwBusy, setHwBusy] = useState(false);
  const [hwNotice, setHwNotice] = useState<string | null>(null);
  const [draggingSlot, setDraggingSlot] = useState<number | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);
  const [paletteDropActive, setPaletteDropActive] = useState(false);
  const activeDragRef = useRef<PanelDragPayload | null>(null);
  const [updateManifest, setUpdateManifest] = useState<{
    sbc: { latestVersion: string; sha256: string | null; debUrl: string | null; debFilename: string | null };
    esp32: { latestVersion: string; firmwareAvailable: boolean; sha256: string | null; sizeBytes: number };
  } | null>(null);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);
  const [updatingPeerId, setUpdatingPeerId] = useState<string | null>(null);
  const [esp32UploadVer, setEsp32UploadVer] = useState<string>('1.2.1');
  const [showEnclosureModal, setShowEnclosureModal] = useState(false);
  const esp32FileInputRef = useRef<HTMLInputElement | null>(null);

  const authHeaders = useMemo<Record<string, string>>(() => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  }, [authToken]);

  const loadUpdateManifest = async () => {
    try {
      const res = await fetch('/api/panel-updates/manifest', { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setUpdateManifest(data);
        if (data?.esp32?.latestVersion) setEsp32UploadVer(data.esp32.latestVersion);
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    void loadUpdateManifest();
  }, [authToken]);

  const handlePushPanelUpdate = async (peerId: string, label: string) => {
    setUpdatingPeerId(peerId);
    setUpdateNotice(null);
    try {
      const res = await fetch(`/api/panels/${encodeURIComponent(peerId)}/update`, {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setUpdateNotice(data.error || `Failed to trigger update on ${label}.`);
      } else {
        setUpdateNotice(`Update command sent to ${label}. It will verify SHA-256 and restart automatically.`);
      }
    } catch {
      setUpdateNotice(`Network error sending update to ${label}.`);
    } finally {
      setUpdatingPeerId(null);
    }
  };

  const handleUpdateAllPanels = async () => {
    setUpdatingPeerId('all');
    setUpdateNotice(null);
    try {
      const res = await fetch('/api/panels/update-all', { method: 'POST', headers: authHeaders });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setUpdateNotice(data.error || 'Failed to update panels.');
      } else {
        const count = Array.isArray(data.updated) ? data.updated.length : 0;
        const skipped = Array.isArray(data.skipped) ? data.skipped.length : 0;
        setUpdateNotice(`Triggered update on ${count} outdated panel(s)${skipped > 0 ? ` (${skipped} skipped)` : ''}.`);
      }
    } catch {
      setUpdateNotice('Network error triggering batch update.');
    } finally {
      setUpdatingPeerId(null);
    }
  };

  const handleEsp32FirmwareFile = async (file: File | undefined) => {
    if (!file) return;
    setUpdateNotice(null);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      let binStr = '';
      for (let i = 0; i < buf.length; i += 0x8000) {
        binStr += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      }
      const res = await fetch('/api/panel-updates/esp32-p4/upload', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ version: esp32UploadVer.trim() || '1.2.1', firmwareBase64: btoa(binStr) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setUpdateNotice(data.error || 'Failed to upload ESP32-P4 firmware.');
      } else {
        setUpdateNotice(`Uploaded ESP32-P4 firmware v${data.firmware.version} (${(data.firmware.sizeBytes / 1024).toFixed(0)} KB). Ready for OTA.`);
        await loadUpdateManifest();
      }
    } catch {
      setUpdateNotice('Error reading firmware binary.');
    } finally {
      if (esp32FileInputRef.current) esp32FileInputRef.current.value = '';
    }
  };

  useEffect(() => {
    if (!station) return;
    setHwAudioDraft(station.hardwareAudio ?? createDefaultHardwareAudioConfig(station.id));
    setHwNotice(null);
  }, [station?.id, station?.hardwareAudio]);

  const loadMdnsStatus = async () => {
    try {
      const res = await fetch('/api/mdns/config', {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
      });
      if (res.ok) {
        setMdnsStatus((await res.json()) as MdnsStatus);
      }
    } catch {
      // ignore transient errors
    }
  };

  useEffect(() => {
    void loadMdnsStatus();
    const t = window.setInterval(() => {
      void loadMdnsStatus();
    }, 8000);
    return () => clearInterval(t);
  }, [authToken]);

  const updateMdnsConfig = async (patch: Partial<MdnsDiscoveryConfig>) => {
    if (!mdnsStatus) return;
    setMdnsBusy(true);
    setMdnsNotice(null);
    try {
      const res = await fetch('/api/mdns/config', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ ...mdnsStatus.config, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMdnsNotice(data.error || 'Could not update mDNS settings.');
      } else {
        setMdnsStatus(data as MdnsStatus);
        setMdnsNotice('mDNS/DNS-SD discovery settings updated.');
      }
    } catch {
      setMdnsNotice('Network error while updating mDNS settings.');
    } finally {
      setMdnsBusy(false);
    }
  };

  const handleMdnsScan = async () => {
    setMdnsBusy(true);
    setMdnsNotice(null);
    try {
      const res = await fetch('/api/mdns/scan', {
        method: 'POST',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as MdnsStatus;
        setMdnsStatus(data);
        setMdnsNotice(
          data.socketBound
            ? `LAN scan sent for ${data.panelServiceType} (${data.discoveredPanels.length} panels known).`
            : 'mDNS UDP port 5353 unavailable in this host environment — use Avahi XML or HTTP announce on routed VLANs.'
        );
      }
    } finally {
      setMdnsBusy(false);
    }
  };

  const handleAddDiscoveredPanel = async (panelId: string) => {
    setMdnsBusy(true);
    setMdnsNotice(null);
    try {
      const res = await fetch('/api/mdns/add-panel', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ id: panelId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMdnsNotice(data.error || 'Could not add discovered panel.');
      } else {
        setMdnsStatus(data.status as MdnsStatus);
        setMdnsNotice(`Added panel ${data.channel?.label || panelId} to the matrix.`);
      }
    } finally {
      setMdnsBusy(false);
    }
  };

  const handleAssignDiscoveredPanel = async (panelId: string, channelId: string) => {
    if (!channelId) return;
    setMdnsBusy(true);
    setMdnsNotice(null);
    try {
      const res = await fetch('/api/mdns/assign-panel', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ panelId, channelId, updateProfile: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMdnsNotice(data.error || 'Could not assign discovered panel to port.');
      } else {
        setMdnsStatus(data.status as MdnsStatus);
        setActivePanelId(channelId);
        setMdnsNotice(
          `Assigned ${panelId} to port ${data.channel?.label || channelId}` +
            (data.reassignedPeers > 0 ? ' (live panel switched immediately).' : ' (will apply when the panel connects).')
        );
      }
    } finally {
      setMdnsBusy(false);
    }
  };

  const updateHwAudio = (patch: Partial<HardwareAudioConfig>, syncLive = true) => {
    if (!station) return;
    const next: HardwareAudioConfig = { ...hwAudioDraft, ...patch };
    setHwAudioDraft(next);
    if (syncLive) {
      onSetHardwareAudio(station.id, next, false);
    }
  };

  const applyHwPreset = (preset: HardwareAudioDevicePreset) => {
    const p = HARDWARE_AUDIO_PRESETS[preset];
    updateHwAudio(
      {
        devicePreset: preset,
        inputDevice: p.inputDevice,
        outputDevice: p.outputDevice,
        bitDepth: p.bitDepth,
        channels: p.channels,
      },
      true
    );
    setHwNotice(`Switched ${station?.label || 'panel'} audio profile to ${p.label}.`);
  };

  const handleAutoConfigureAes67Server = async () => {
    if (!station) return;
    setHwBusy(true);
    setHwNotice(null);
    try {
      const reportedDevices = connectedPeersForStation.flatMap((p) => p.availableAudioDevices || []);
      const res = await fetch('/api/hardware/auto-configure', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          panelId: station.id,
          label: station.label,
          name: station.name,
          profileId: selectedProfileId,
          hardwareAudio: { ...hwAudioDraft, autoConfigureServer: true },
          availableAudioDevices: reportedDevices.length > 0 ? reportedDevices : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setHwNotice(data.error || 'Server AES67 auto-configuration failed.');
      } else {
        if (data.hardwareAudio) {
          setHwAudioDraft(data.hardwareAudio as HardwareAudioConfig);
        }
        setHwNotice(
          `AES67 TX (${data.hardwareAudio?.aes67TxMulticast}:${data.hardwareAudio?.aes67TxPort}) & RX (${data.hardwareAudio?.aes67RxMulticast}:${data.hardwareAudio?.aes67RxPort}) auto-configured on server.`
        );
      }
    } catch {
      setHwNotice('Network error while auto-configuring AES67 transceiver.');
    } finally {
      setHwBusy(false);
    }
  };

  // When station or its live hardware-detected profile changes, auto-select that profile
  useEffect(() => {
    if (!station) return;
    const peer = state.peers.find((p) => p.channelId === station.id && p.panelProfileId);
    const nextProf =
      (peer?.detectedVia === 'usb-hid' || peer?.detectedVia === 'usb-midi'
        ? peer.panelProfileId
        : undefined) ||
      state.panelAssignedProfile?.[station.id] ||
      peer?.panelProfileId ||
      detectedLocalProfile.profileId;
    if (nextProf) {
      setSelectedProfileId(nextProf);
      setActivePage(0);
      setSelectedSlot(0);
      setSelectedEncoderId(null);
      setSwapModeFromSlot(null);
    }
  }, [station?.id, liveDetectedPeer?.panelProfileId, liveDetectedPeer?.detectedVia]);

  const profile: PanelProfile = getPanelProfile(selectedProfileId);

  const pageCount = Math.max(
    1,
    Math.min(8, (station && state.panelPageCounts?.[station.id]?.[selectedProfileId]) || 1)
  );

  useEffect(() => {
    if (activePage >= pageCount) {
      setActivePage(Math.max(0, pageCount - 1));
    }
  }, [activePage, pageCount]);

  const allKeysForProfile = useMemo<PanelKeyConfig[]>(() => {
    if (!station) return [];
    const saved = state.panelProfileLayouts?.[station.id]?.[selectedProfileId];
    if (saved) return saved;
    const fallbackTargets = state.channels.filter((c) => c.id !== station.id).map((c) => c.id);
    return buildDefaultLayoutForProfile(selectedProfileId, fallbackTargets, state.panelLayouts[station.id]);
  }, [state.panelProfileLayouts, state.panelLayouts, state.channels, station, selectedProfileId]);

  const keysForProfile = useMemo<PanelKeyConfig[]>(() => {
    return allKeysForProfile.filter((k) => (k.page ?? 0) === activePage);
  }, [allKeysForProfile, activePage]);

  const otherPageKeys = useMemo<PanelKeyConfig[]>(() => {
    return allKeysForProfile.filter((k) => (k.page ?? 0) !== activePage);
  }, [allKeysForProfile, activePage]);

  const keyBySlot = useMemo(() => {
    const map = new Map<number, PanelKeyConfig>();
    for (const k of keysForProfile) map.set(k.slot, k);
    return map;
  }, [keysForProfile]);

  const encoderConfig = useMemo<Record<string, string>>(() => {
    if (!station) return {};
    const saved = state.panelEncoderConfigs?.[station.id]?.[selectedProfileId];
    if (saved) return saved;
    const defaults: Record<string, string> = {};
    for (const enc of profile.encoders) defaults[enc.id] = enc.defaultFunction;
    return defaults;
  }, [state.panelEncoderConfigs, station, selectedProfileId, profile.encoders]);

  const selectedKey: PanelKeyConfig = keyBySlot.get(selectedSlot) || {
    slot: selectedSlot,
    targetId: '',
    mode: 'both',
    action: 'empty',
    listenActive: false,
  };

  // Grouped selectable target channels
  const groupedTargets = useMemo(() => {
    const others = state.channels.filter((c) => c.id !== station?.id);
    return {
      panelPorts: others.filter((c) => isPanelPort(c)),
      fourWirePorts: others.filter((c) => isFourWire(c) && c.type !== 'ifb' && c.type !== 'program'),
      buses: others.filter((c) => c.type === 'partyline' || c.type === 'group'),
      ifbs: others.filter((c) => c.type === 'ifb'),
      programs: others.filter((c) => c.type === 'program'),
    };
  }, [state.channels, station?.id]);

  const channelMap = useMemo(() => {
    const map = new Map<string, IntercomChannel>();
    for (const c of state.channels) map.set(c.id, c);
    return map;
  }, [state.channels]);

  const assignedSlotsByChannel = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const k of keysForProfile) {
      if ((k.action === 'channel' || (!k.action && k.targetId)) && k.targetId) {
        const list = map.get(k.targetId) || [];
        list.push(k.slot + 1);
        map.set(k.targetId, list);
      }
    }
    return map;
  }, [keysForProfile]);

  const assignedSlotsByAction = useMemo(() => {
    const map = new Map<PanelKeyAction, number[]>();
    for (const k of keysForProfile) {
      const act: PanelKeyAction = k.action ?? (k.targetId ? 'channel' : 'empty');
      if (act !== 'channel' && act !== 'empty') {
        const list = map.get(act) || [];
        list.push(k.slot + 1);
        map.set(act, list);
      }
    }
    return map;
  }, [keysForProfile]);

  const handleSelectSlot = (slot: number) => {
    setSelectedEncoderId(null);
    if (swapModeFromSlot !== null && swapModeFromSlot !== slot && station) {
      const fromKey = keyBySlot.get(swapModeFromSlot);
      const toKey = keyBySlot.get(slot);
      const nextPageKeys = keysForProfile.filter((k) => k.slot !== swapModeFromSlot && k.slot !== slot);
      if (fromKey && fromKey.action !== 'empty') nextPageKeys.push({ ...fromKey, slot, page: activePage });
      if (toKey && toKey.action !== 'empty') nextPageKeys.push({ ...toKey, slot: swapModeFromSlot, page: activePage });
      onSetPanelLayout(station.id, selectedProfileId, [...otherPageKeys, ...nextPageKeys], encoderConfig, pageCount);
      setSwapModeFromSlot(null);
      setSelectedSlot(slot);
      return;
    }
    setSelectedSlot(slot);
  };

  const clearDragState = () => {
    activeDragRef.current = null;
    setDraggingSlot(null);
    setDragOverSlot(null);
    setPaletteDropActive(false);
  };

  const readDragPayload = (e: DragEvent): PanelDragPayload | null => {
    try {
      const raw = e.dataTransfer.getData('application/x-korsak-dnd') || e.dataTransfer.getData('text/plain');
      if (raw && raw.startsWith('{')) {
        return JSON.parse(raw) as PanelDragPayload;
      }
    } catch {
      // fall through to ref fallback
    }
    return activeDragRef.current;
  };

  const startDrag = (e: DragEvent, payload: PanelDragPayload) => {
    activeDragRef.current = payload;
    const serialized = JSON.stringify(payload);
    e.dataTransfer.setData('application/x-korsak-dnd', serialized);
    e.dataTransfer.setData('text/plain', serialized);
    e.dataTransfer.effectAllowed = payload.kind === 'slot' ? 'move' : 'copy';
    if (payload.kind === 'slot') {
      setDraggingSlot(payload.fromSlot);
    } else {
      setDraggingSlot(null);
    }
  };

  const assignPayloadToSlot = (targetSlot: number, payload: PanelDragPayload) => {
    if (!station) return;
    setSelectedEncoderId(null);
    setSwapModeFromSlot(null);
    if (payload.kind === 'slot') {
      if (payload.fromSlot === targetSlot) return;
      const fromKey = keyBySlot.get(payload.fromSlot);
      if (!fromKey || fromKey.action === 'empty') return;
      const toKey = keyBySlot.get(targetSlot);
      const nextPageKeys = keysForProfile.filter((k) => k.slot !== payload.fromSlot && k.slot !== targetSlot);
      nextPageKeys.push({ ...fromKey, slot: targetSlot, page: activePage });
      if (toKey && toKey.action !== 'empty') {
        nextPageKeys.push({ ...toKey, slot: payload.fromSlot, page: activePage });
      }
      onSetPanelLayout(station.id, selectedProfileId, [...otherPageKeys, ...nextPageKeys], encoderConfig, pageCount);
      setSelectedSlot(targetSlot);
      return;
    }
    if (payload.kind === 'channel') {
      onSetPanelKey(
        station.id,
        {
          slot: targetSlot,
          page: activePage,
          targetId: payload.targetId,
          mode: 'both',
          action: 'channel',
          listenActive: true,
        },
        selectedProfileId
      );
      setSelectedSlot(targetSlot);
      return;
    }
    if (payload.kind === 'action') {
      onSetPanelKey(
        station.id,
        {
          slot: targetSlot,
          page: activePage,
          targetId: '',
          mode: 'momentary',
          action: payload.action,
          customLabel: payload.defaultLabel,
          listenActive: false,
        },
        selectedProfileId
      );
      setSelectedSlot(targetSlot);
    }
  };

  const handleSlotDragOver = (e: DragEvent, slot: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = activeDragRef.current?.kind === 'slot' ? 'move' : 'copy';
    if (dragOverSlot !== slot) setDragOverSlot(slot);
  };

  const handleSlotDrop = (e: DragEvent, slot: number) => {
    e.preventDefault();
    const payload = readDragPayload(e);
    clearDragState();
    if (payload) {
      assignPayloadToSlot(slot, payload);
    }
  };

  const handlePaletteDrop = (e: DragEvent) => {
    e.preventDefault();
    const payload = readDragPayload(e);
    clearDragState();
    if (payload && payload.kind === 'slot' && station) {
      onSetPanelKey(
        station.id,
        { slot: payload.fromSlot, page: activePage, targetId: '', mode: 'momentary', action: 'empty', listenActive: false },
        selectedProfileId
      );
    }
  };

  const handleUpdateSelectedKey = (patch: Partial<PanelKeyConfig>) => {
    if (!station) return;
    const action = patch.action ?? selectedKey.action ?? (selectedKey.targetId ? 'channel' : 'empty');
    const isChannelBound =
      action === 'channel' || action === 'listen-only' || action === 'default-talk' || action === 'default-listen';
    let targetId = patch.targetId !== undefined ? patch.targetId : selectedKey.targetId;
    if (isChannelBound && !targetId) {
      targetId = state.channels.find((c) => c.id !== station.id)?.id || '';
    }
    if (!isChannelBound) {
      targetId = '';
    }
    const updated: PanelKeyConfig = {
      slot: selectedSlot,
      page: activePage,
      targetId,
      mode: patch.mode ?? selectedKey.mode ?? (action === 'listen-only' ? 'listen-only' : action === 'default-talk' ? 'latch' : 'both'),
      action,
      customLabel: patch.customLabel !== undefined ? patch.customLabel : selectedKey.customLabel,
      customColor: patch.customColor !== undefined ? patch.customColor : selectedKey.customColor,
      sipNumber: action === 'sip-dial' ? (patch.sipNumber !== undefined ? patch.sipNumber : selectedKey.sipNumber) : undefined,
      listenActive:
        action === 'listen-only' || action === 'default-listen'
          ? true
          : patch.listenActive !== undefined
          ? patch.listenActive
          : selectedKey.listenActive ?? true,
    };
    onSetPanelKey(station.id, updated, selectedProfileId);
  };

  const handleClearSelectedKey = () => {
    if (!station) return;
    onSetPanelKey(
      station.id,
      { slot: selectedSlot, page: activePage, targetId: '', mode: 'momentary', action: 'empty', listenActive: false },
      selectedProfileId
    );
  };

  const handleEncoderChange = (encoderId: string, fn: EncoderFunction) => {
    if (!station) return;
    const nextEnc = { ...encoderConfig, [encoderId]: fn };
    onSetPanelLayout(station.id, selectedProfileId, allKeysForProfile, nextEnc, pageCount);
  };

  const handleAutoFill = () => {
    if (!station) return;
    const targets = state.channels.filter((c) => c.id !== station.id).map((c) => c.id);
    const autoKeys = buildDefaultLayoutForProfile(selectedProfileId, targets).map((k) => ({ ...k, page: activePage }));
    onSetPanelLayout(station.id, selectedProfileId, [...otherPageKeys, ...autoKeys], encoderConfig, pageCount);
  };

  const handleClearAll = () => {
    if (!station) return;
    onSetPanelLayout(station.id, selectedProfileId, otherPageKeys, encoderConfig, pageCount);
  };

  const handlePageCountChange = (nextCount: number) => {
    if (!station) return;
    const clamped = Math.max(1, Math.min(8, Math.round(nextCount)));
    onSetPanelPageCount(station.id, selectedProfileId, clamped);
    if (activePage >= clamped) setActivePage(clamped - 1);
  };

  const permanentSpeakIds = station?.permanentSpeakIds || [];
  const permanentListenIds = station?.permanentListenIds || [];

  const handleAddPermanent = (kind: 'speak' | 'listen', channelId: string) => {
    if (!station || !channelId || channelId === station.id) return;
    if (kind === 'speak') {
      if (permanentSpeakIds.includes(channelId)) return;
      onUpdateChannel(station.id, { permanentSpeakIds: [...permanentSpeakIds, channelId] });
      setPermAddSpeakId('');
    } else {
      if (permanentListenIds.includes(channelId)) return;
      onUpdateChannel(station.id, { permanentListenIds: [...permanentListenIds, channelId] });
      setPermAddListenId('');
    }
  };

  const handleRemovePermanent = (kind: 'speak' | 'listen', channelId: string) => {
    if (!station) return;
    if (kind === 'speak') {
      onUpdateChannel(station.id, { permanentSpeakIds: permanentSpeakIds.filter((id) => id !== channelId) });
    } else {
      onUpdateChannel(station.id, { permanentListenIds: permanentListenIds.filter((id) => id !== channelId) });
    }
  };

  const handlePermanentDrop = (e: DragEvent, kind: 'speak' | 'listen') => {
    e.preventDefault();
    const payload = readDragPayload(e);
    setPermDropTarget(null);
    clearDragState();
    if (!payload) return;
    if (payload.kind === 'channel') {
      handleAddPermanent(kind, payload.targetId);
    } else if (payload.kind === 'slot') {
      const k = keyBySlot.get(payload.fromSlot);
      if (k?.targetId) handleAddPermanent(kind, k.targetId);
    }
  };

  const handlePinProfile = () => {
    if (!station) return;
    onSetPanelProfile(station.id, selectedProfileId);
  };

  const handleScanLocalEndpoint = async () => {
    const browserDet = detectLocalBrowserPanel();
    setScanMessage(`Browser detected: ${browserDet.hardwareModel} (${browserDet.endpointDetail})`);
    onReportEndpointDetection({
      panelProfileId: browserDet.profileId,
      detectedVia: browserDet.detectedVia,
      hardwareModel: browserDet.hardwareModel,
      endpointDetail: browserDet.endpointDetail,
    });
    setSelectedProfileId(browserDet.profileId);
  };

  const handleProbeUsbHid = async () => {
    if (!supportsWebHid()) {
      setScanMessage('WebHID is not available in this browser (use Chrome/Edge on HTTPS or localhost, or run the Python daemon for auto-detection).');
      return;
    }
    try {
      const det = await probeUsbHidPanel();
      if (!det) {
        setScanMessage('No Stream Deck or X-Keys USB device was selected.');
        return;
      }
      setScanMessage(`Detected USB hardware: ${det.hardwareModel} (${det.endpointDetail})`);
      onReportEndpointDetection({
        panelProfileId: det.profileId,
        detectedVia: det.detectedVia,
        hardwareModel: det.hardwareModel,
        endpointDetail: det.endpointDetail,
      });
      setSelectedProfileId(det.profileId);
    } catch {
      setScanMessage('USB HID permission cancelled or blocked by browser context.');
    }
  };

  const handleProbeMidi = async () => {
    if (!supportsWebMidi()) {
      setScanMessage('WebMIDI is not available in this browser (run korsak_launchpad.py on Linux for automatic ALSA MIDI detection).');
      return;
    }
    try {
      const det = await probeMidiPanel();
      if (!det) {
        setScanMessage('No Launchpad or APC Mini MIDI controller detected on this endpoint.');
        return;
      }
      setScanMessage(`Detected MIDI controller: ${det.hardwareModel} (${det.endpointDetail})`);
      onReportEndpointDetection({
        panelProfileId: det.profileId,
        detectedVia: det.detectedVia,
        hardwareModel: det.hardwareModel,
        endpointDetail: det.endpointDetail,
      });
      setSelectedProfileId(det.profileId);
    } catch {
      setScanMessage('MIDI access denied or unavailable in this browser context.');
    }
  };

  const exportPayload = useMemo(() => {
    if (!station) return '';
    return JSON.stringify(
      {
        panelId: station.id,
        stationLabel: station.label,
        profileId: selectedProfileId,
        pageCount,
        transport: station.transport,
        hardwareAudio: profile.category === 'hardware' || station.hardwareAudio ? hwAudioDraft : undefined,
        permanentSpeakIds: station.permanentSpeakIds || [],
        permanentListenIds: station.permanentListenIds || [],
        layoutGeometry: { rows: profile.rows, cols: profile.cols, totalKeys: profile.totalKeys },
        encoders: encoderConfig,
        keys: allKeysForProfile,
      },
      null,
      2
    );
  }, [station, selectedProfileId, pageCount, profile, encoderConfig, allKeysForProfile, hwAudioDraft]);

  const handleCopyJson = async () => {
    await navigator.clipboard.writeText(exportPayload);
    setCopiedJson(true);
    window.setTimeout(() => setCopiedJson(false), 1600);
  };

  if (!station) {
    return (
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-10 text-center text-xs text-[#8e99a8]">
        Add a Panel Port first to configure hardware or virtual keypanel layouts.
      </div>
    );
  }

  const virtualProfiles = PANEL_PROFILES.filter((p) => p.category === 'virtual');
  const hardwareProfiles = PANEL_PROFILES.filter((p) => p.category === 'hardware');

  // Helper to render an individual physical key cap / LCD cell
  const renderKeySlot = (slot: number, shape: 'square' | 'circle' | 'wide' | 'mobile-row') => {
    const cfg = keyBySlot.get(slot);
    const action: PanelKeyAction = cfg?.action ?? (cfg?.targetId ? 'channel' : 'empty');
    const target = action === 'channel' && cfg?.targetId ? channelMap.get(cfg.targetId) : undefined;
    const isSelected = selectedEncoderId === null && selectedSlot === slot;
    const isSwapSource = swapModeFromSlot === slot;
    const txXp = action === 'channel' && cfg?.targetId ? state.crosspoints[crosspointKey(station.id, cfg.targetId)] : undefined;
    const rxDirect = action === 'channel' && cfg?.targetId ? state.crosspoints[crosspointKey(cfg.targetId, station.id)] : undefined;
    const rxBusActive = Boolean(
      action === 'channel' &&
        target &&
        (target.type === 'partyline' || target.type === 'group') &&
        Object.values(state.crosspoints).some(
          (xp) => xp.destId === target.id && xp.sourceId !== station.id && xp.active && !xp.muted
        )
    );
    const hasTxTally = Boolean(txXp?.active && !txXp.muted && txXp.mode !== 'pgm');
    const hasRxTally = Boolean((rxDirect?.active && !rxDirect.muted && rxDirect.mode !== 'pgm') || rxBusActive);
    const gainPct = txXp
      ? txXp.muted
        ? 0
        : Math.max(0, Math.min(100, ((txXp.gainDb - MIN_GAIN_DB) / (MAX_GAIN_DB - MIN_GAIN_DB)) * 100))
      : 78;
    const accent =
      cfg?.customColor ||
      (action === 'channel' ? target?.color || '#f59e0b' : action === 'empty' ? '#1f2630' : getActionColor(action));

    const label =
      action === 'empty'
        ? 'EMPTY'
        : action === 'channel'
        ? cfg?.customLabel || target?.label || cfg?.targetId.toUpperCase() || '—'
        : getActionShortLabel(action, cfg?.customLabel);

    const isDragOver = dragOverSlot === slot && draggingSlot !== slot;
    const isBeingDragged = draggingSlot === slot;
    const slotDragProps = {
      draggable: action !== 'empty',
      onDragStart: (e: DragEvent<HTMLButtonElement>) => {
        if (action === 'empty') {
          e.preventDefault();
          return;
        }
        startDrag(e, { kind: 'slot', fromSlot: slot });
      },
      onDragOver: (e: DragEvent<HTMLButtonElement>) => handleSlotDragOver(e, slot),
      onDragLeave: () => setDragOverSlot((prev) => (prev === slot ? null : prev)),
      onDrop: (e: DragEvent<HTMLButtonElement>) => handleSlotDrop(e, slot),
      onDragEnd: clearDragState,
    };

    const sublabel =
      action === 'empty'
        ? `#${slot + 1}`
        : action === 'channel'
        ? cfg?.mode === 'smart'
          ? 'SMART'
          : cfg?.mode === 'listen-only'
          ? 'LISTEN'
          : cfg?.mode === 'latch'
          ? 'LATCH'
          : cfg?.mode === 'momentary'
          ? 'MOMENT'
          : 'T/L'
        : action === 'level-mode'
        ? 'MODE'
        : action === 'level-up'
        ? '+1.5dB'
        : action === 'level-down'
        ? '-1.5dB'
        : action === 'volume-up'
        ? '+5% VOL'
        : action === 'volume-down'
        ? '-5% VOL'
        : action === 'listen-only'
        ? 'MON'
        : action === 'default-talk'
        ? 'INIT ON'
        : action === 'default-listen'
        ? 'INIT IN'
        : action === 'sip-dial'
        ? cfg?.sipNumber || 'KEYPAD'
        : action === 'reply'
        ? 'LAST'
        : 'SYS';

    if (shape === 'mobile-row') {
      return (
        <button
          key={slot}
          type="button"
          {...slotDragProps}
          onClick={() => handleSelectSlot(slot)}
          className={`w-full min-h-[52px] px-3.5 py-2 rounded-lg border flex flex-col gap-1.5 text-left transition-all cursor-pointer ${
            isBeingDragged ? 'opacity-45' : ''
          } ${
            isDragOver
              ? 'bg-[#0f2536] border-[#38bdf8] ring-2 ring-[#38bdf8]/70 text-[#f8fafc]'
              : isSwapSource
              ? 'bg-[#3b2e07] border-[#eab308] text-[#fef08a]'
              : isSelected
              ? 'bg-[#2a210d] border-[#f59e0b] text-[#f8fafc]'
              : hasRxTally
              ? 'bg-[#0c2317] border-[#22c55e] text-[#f8fafc]'
              : hasTxTally
              ? 'bg-[#361113] border-[#ef4444] text-[#f8fafc]'
              : action === 'empty'
              ? 'bg-[#0b0e11] border-dashed border-[#232a33] text-[#64748b] hover:border-[#3b4654]'
              : 'bg-[#0e1217] border-[#262e39] text-[#e6ecf2] hover:border-[#475569]'
          }`}
        >
          <div className="flex items-center justify-between gap-3 w-full">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-mono text-[10px] text-[#64748b] w-4 shrink-0 tabular-nums">
                {slot + 1}
              </span>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  hasRxTally ? 'bg-[#22c55e] animate-pulse' : hasTxTally ? 'bg-[#ef4444]' : 'bg-[#334155]'
                }`}
              />
              <div className="min-w-0">
                <div className="font-mono text-xs font-semibold truncate">{label}</div>
                <div className="text-[11px] text-[#8e99a8] truncate">
                  {action === 'channel' ? target?.name || 'Unlinked channel' : KEY_ACTION_LABELS[action]}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[10px] text-[#94a3b8]">{sublabel}</span>
              <span className="w-2 h-5 rounded-sm" style={{ backgroundColor: accent }} />
            </div>
          </div>
          {profile.hasLevelBar && action === 'channel' && (
            <div className="w-full h-1 bg-[#1b222c] rounded-sm overflow-hidden">
              <div
                className="h-full transition-all"
                style={{
                  width: `${hasTxTally || hasRxTally ? Math.max(gainPct, 75) : gainPct}%`,
                  backgroundColor: hasTxTally ? '#ef4444' : hasRxTally ? '#22c55e' : accent,
                }}
              />
            </div>
          )}
        </button>
      );
    }

    if (shape === 'circle') {
      return (
        <button
          key={slot}
          type="button"
          {...slotDragProps}
          onClick={() => handleSelectSlot(slot)}
          className={`aspect-square rounded-full border-2 flex flex-col items-center justify-center p-1 transition-all cursor-pointer min-w-[44px] ${
            isBeingDragged ? 'opacity-45' : ''
          } ${
            isDragOver
              ? 'bg-[#0f2536] border-[#38bdf8] ring-2 ring-[#38bdf8]/70 scale-105'
              : isSwapSource
              ? 'bg-[#3b2e07] border-[#eab308]'
              : isSelected
              ? 'bg-[#2a210d] border-[#f59e0b]'
              : hasRxTally
              ? 'bg-[#0c2317] border-[#22c55e] text-[#f8fafc]'
              : hasTxTally
              ? 'bg-[#361113] border-[#ef4444] text-[#f8fafc]'
              : action === 'empty'
              ? 'bg-[#0c1015] border-[#232a33] text-[#4b5563] hover:border-[#475569]'
              : 'bg-[#161b22] border-[#334155] text-[#f3f6fa] hover:border-[#64748b]'
          }`}
          title={`Slot ${slot + 1}: ${label}`}
        >
          <span
            className={`w-2 h-2 rounded-full mb-1 ${hasRxTally ? 'animate-pulse' : ''}`}
            style={{
              backgroundColor: hasRxTally ? '#22c55e' : hasTxTally ? '#ef4444' : action === 'empty' ? '#1f2937' : accent,
            }}
          />
          <span className="font-mono text-[9px] font-semibold leading-none truncate max-w-full px-0.5">
            {action === 'empty' ? slot + 1 : label}
          </span>
        </button>
      );
    }

    if (shape === 'wide') {
      return (
        <button
          key={slot}
          type="button"
          {...slotDragProps}
          onClick={() => handleSelectSlot(slot)}
          className={`rounded-md border p-3 min-h-[76px] flex flex-col justify-between text-left transition-all cursor-pointer ${
            isBeingDragged ? 'opacity-45' : ''
          } ${
            isDragOver
              ? 'bg-[#0f2536] border-[#38bdf8] ring-2 ring-[#38bdf8]/70'
              : isSwapSource
              ? 'bg-[#3b2e07] border-[#eab308]'
              : isSelected
              ? 'bg-[#2a210d] border-[#f59e0b]'
              : hasRxTally
              ? 'bg-[#0c2317] border-[#22c55e]'
              : hasTxTally
              ? 'bg-[#361113] border-[#ef4444]'
              : action === 'empty'
              ? 'bg-[#0b0e11] border-dashed border-[#232a33] text-[#4b5563] hover:border-[#475569]'
              : 'bg-[#0e1217] border-[#2a3340] text-[#f3f6fa] hover:border-[#64748b]'
          }`}
        >
          <div className="flex items-start justify-between gap-2 w-full">
            <span className="font-mono text-xs font-semibold truncate flex items-center gap-1.5">
              {action === 'channel' && (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    hasRxTally ? 'bg-[#22c55e] animate-pulse' : hasTxTally ? 'bg-[#ef4444]' : 'bg-[#334155]'
                  }`}
                />
              )}
              {label}
            </span>
            <span className="font-mono text-[10px] text-[#64748b] tabular-nums shrink-0">#{slot + 1}</span>
          </div>
          <div className="flex items-center justify-between gap-2 w-full mt-2">
            <span className="text-[11px] text-[#8e99a8] truncate">
              {action === 'channel' ? target?.name || 'Channel' : KEY_ACTION_LABELS[action]}
            </span>
            <span className="font-mono text-[10px] text-[#cbd5e1] shrink-0">{sublabel}</span>
          </div>
          <div className="w-full h-1 bg-[#1b222c] rounded-sm mt-2 overflow-hidden">
            <div
              className="h-full transition-all"
              style={{
                width: action === 'channel' && profile.hasLevelBar ? `${hasTxTally || hasRxTally ? Math.max(gainPct, 75) : gainPct}%` : '100%',
                backgroundColor: hasTxTally ? '#ef4444' : hasRxTally ? '#22c55e' : accent,
              }}
            />
          </div>
        </button>
      );
    }

    // Hardware square LCD / RGB / X-Keys / Cherry MX keycap
    const isPad = profile.keyStyle === 'rgb-pad';
    const isHid = profile.keyStyle === 'backlit-hid';
    const isStudio = profile.id === 'streamdeck-studio-1u';
    return (
      <button
        key={slot}
        type="button"
        {...slotDragProps}
        onClick={() => handleSelectSlot(slot)}
        className={`relative aspect-square rounded-md border-2 flex flex-col items-center justify-between p-1 transition-all cursor-pointer select-none ${
          isStudio ? 'min-w-[44px]' : 'min-w-[42px]'
        } ${isBeingDragged ? 'opacity-45' : ''} ${
          isDragOver
            ? 'bg-[#0f2536] border-[#38bdf8] ring-2 ring-[#38bdf8]/70 scale-105 text-[#f8fafc]'
            : isSwapSource
            ? 'bg-[#3b2e07] border-[#eab308] text-[#fef08a]'
            : isSelected
            ? 'bg-[#2a210d] border-[#f59e0b] text-[#f8fafc]'
            : action === 'empty'
            ? 'bg-[#0b0e11] border-[#1f2630] text-[#4b5563] hover:border-[#3b4654]'
            : 'bg-[#141920] border-[#2e3846] text-[#f3f6fa] hover:border-[#64748b]'
        }`}
        title={`Slot ${slot + 1}: ${label}`}
      >
        <div className="w-full flex items-center justify-between gap-0.5">
          <span className="font-mono text-[8px] text-[#64748b] tabular-nums leading-none">
            {slot + 1}
          </span>
          <span className="flex items-center gap-0.5">
            {hasRxTally && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e] animate-pulse" title="Incoming talk tally" />
            )}
            {hasTxTally && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#ef4444]" title="Outgoing talk tally" />
            )}
            {!hasRxTally && !hasTxTally && isHid && (
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: action === 'empty' ? '#1e293b' : accent }}
              />
            )}
          </span>
        </div>

        <div className="flex flex-col items-center justify-center w-full min-w-0">
          {action !== 'channel' && action !== 'empty' && (
            <ActionGlyph action={action} className="w-3 h-3 mb-0.5 opacity-90" />
          )}
          <span
            className={`font-mono font-semibold leading-tight truncate max-w-full text-center ${
              isPad ? 'text-[8px]' : 'text-[9px]'
            }`}
          >
            {action === 'empty' ? '—' : label}
          </span>
        </div>

        {profile.hasLevelBar && action === 'channel' ? (
          <div className="w-full h-1 bg-[#1b222c] rounded-sm overflow-hidden">
            <div
              className="h-full transition-all"
              style={{
                width: `${hasTxTally || hasRxTally ? Math.max(gainPct, 75) : gainPct}%`,
                backgroundColor: hasTxTally ? '#ef4444' : hasRxTally ? '#22c55e' : accent,
              }}
            />
          </div>
        ) : (
          <div
            className={`w-full rounded-sm ${isPad ? 'h-1.5' : 'h-1'}`}
            style={{ backgroundColor: action === 'empty' ? '#161b22' : hasRxTally ? '#22c55e' : hasTxTally ? '#ef4444' : accent }}
          />
        )}
      </button>
    );
  };

  const renderEncoder = (enc: PanelProfile['encoders'][number]) => {
    const active = selectedEncoderId === enc.id;
    const assignedFn = (encoderConfig[enc.id] || enc.defaultFunction) as EncoderFunction;
    const shortFn =
      assignedFn === 'selected-gain'
        ? 'GAIN'
        : assignedFn === 'master-volume'
        ? 'VOL'
        : assignedFn === 'ifb-dim'
        ? 'DIM'
        : 'PAGE';

    return (
      <button
        key={enc.id}
        type="button"
        onClick={() => {
          setSelectedEncoderId(enc.id);
          setSwapModeFromSlot(null);
        }}
        className="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer group"
        title={`Configure ${enc.label}`}
      >
        <span className="font-mono text-[9px] text-[#8e99a8]">{enc.label}</span>
        <div
          className={`w-14 h-14 rounded-full border-2 flex items-center justify-center relative transition-colors ${
            active
              ? 'bg-[#2a210d] border-[#f59e0b]'
              : 'bg-[#1a2028] border-[#3b4654] group-hover:border-[#64748b]'
          }`}
        >
          <span className="w-1 h-2.5 bg-[#f59e0b] rounded-sm absolute top-1.5" />
          <span className="font-mono text-[10px] font-semibold text-[#e6ecf2] mt-1.5">{shortFn}</span>
        </div>
        <span className="text-[10px] text-[#64748b] max-w-[74px] text-center truncate">
          {shortFn}
        </span>
      </button>
    );
  };

  // Render authentic physical chassis for each panel profile
  const renderPhysicalCanvas = () => {
    if (profile.id === 'streamdeck-studio-1u') {
      const leftEnc = profile.encoders.find((e) => e.position === 'left');
      const rightEnc = profile.encoders.find((e) => e.position === 'right');
      return (
        <div className="bg-[#0d1014] border border-[#323b47] rounded-lg p-3 overflow-x-auto">
          <div className="min-w-[880px] flex items-center gap-3">
            {/* Left 1U Rack Ear */}
            <div className="w-5 self-stretch bg-[#1b2027] border border-[#2d3540] rounded-sm flex flex-col justify-between items-center py-2.5 shrink-0">
              <span className="w-2.5 h-1.5 rounded-full bg-[#0b0e11] border border-[#3b4654]" />
              <span className="w-2.5 h-1.5 rounded-full bg-[#0b0e11] border border-[#3b4654]" />
            </div>

            {leftEnc && renderEncoder(leftEnc)}

            {/* Exact 16×2 LCD Key Bank */}
            <div className="flex-1 bg-[#080a0d] border border-[#232a33] rounded-md p-2.5 flex flex-col gap-2">
              <div className="grid grid-cols-16 gap-1.5" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
                {Array.from({ length: 16 }).map((_, i) => renderKeySlot(i, 'square'))}
              </div>
              <div className="grid grid-cols-16 gap-1.5" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
                {Array.from({ length: 16 }).map((_, i) => renderKeySlot(16 + i, 'square'))}
              </div>
            </div>

            {rightEnc && renderEncoder(rightEnc)}

            {/* Right 1U Rack Ear */}
            <div className="w-5 self-stretch bg-[#1b2027] border border-[#2d3540] rounded-sm flex flex-col justify-between items-center py-2.5 shrink-0">
              <span className="w-2.5 h-1.5 rounded-full bg-[#0b0e11] border border-[#3b4654]" />
              <span className="w-2.5 h-1.5 rounded-full bg-[#0b0e11] border border-[#3b4654]" />
            </div>
          </div>
        </div>
      );
    }

    if (profile.id === 'launchpad-mini-mk3') {
      return (
        <div className="flex justify-center">
          <div className="w-full max-w-[540px] bg-[#0e1116] border border-[#2f3845] rounded-xl p-4 flex flex-col gap-2.5">
            {/* Top 8 circular function pads */}
            <div className="grid gap-1.5 pr-[52px]" style={{ gridTemplateColumns: 'repeat(8, minmax(0, 1fr))' }}>
              {['UP', 'DN', 'LT', 'RT', 'SES', 'DRM', 'KEY', 'USR'].map((lbl) => (
                <div
                  key={lbl}
                  className="h-7 rounded-full border border-[#262e39] bg-[#141920] flex items-center justify-center font-mono text-[8px] text-[#64748b]"
                >
                  {lbl}
                </div>
              ))}
            </div>
            {/* 8×8 RGB Pad Grid + Right Scene Launch Rail */}
            <div className="flex gap-2">
              <div className="flex-1 grid gap-1.5" style={{ gridTemplateColumns: 'repeat(8, minmax(0, 1fr))' }}>
                {Array.from({ length: 64 }).map((_, i) => renderKeySlot(i, 'square'))}
              </div>
              <div className="w-[44px] flex flex-col justify-between gap-1.5 shrink-0">
                {['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'STOP'].map((lbl) => (
                  <div
                    key={lbl}
                    className="flex-1 rounded-full border border-[#262e39] bg-[#141920] flex items-center justify-center font-mono text-[8px] text-[#64748b]"
                  >
                    {lbl}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (profile.id === 'xkeys-xk24') {
      return (
        <div className="flex justify-center">
          <div className="w-full max-w-[330px] bg-[#0e1116] border border-[#303946] rounded-lg p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between text-[10px] font-mono text-[#8e99a8] border-b border-[#232a33] pb-2">
              <span>X-KEYS XK-24</span>
              <span>DUAL RED/BLUE LED</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: 24 }).map((_, i) => renderKeySlot(i, 'square'))}
            </div>
          </div>
        </div>
      );
    }

    if (profile.id === 'esp32-p4-poe') {
      const enc = profile.encoders[0];
      return (
        <div className="flex justify-center">
          <div className="w-full max-w-[500px] bg-[#0e1116] border border-[#323b47] rounded-xl p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between text-[10px] font-mono text-[#8e99a8] border-b border-[#232a33] pb-2">
              <span>WAVESHARE ESP32-P4-ETH · PoE</span>
              <span>
                {hwAudioDraft.devicePreset === 'usb-headset' ? 'USB OTG HEADSET' : 'ES8311 MIC + SPK'}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-5">
              {/* 240x240 IPS Display Module Preview */}
              <div className="w-[152px] h-[152px] rounded-lg bg-[#05080b] border-2 border-[#233242] p-3 flex flex-col justify-between font-mono">
                <div className="flex items-center justify-between text-[10px] text-[#38bdf8]">
                  <span>{station.label}</span>
                  <span>PG {activePage + 1}/{pageCount}</span>
                </div>
                <div className="text-center">
                  <div className="text-sm font-bold text-[#f8fafc]">{station.name.slice(0, 12)}</div>
                  <div className="text-[10px] text-[#86efac] mt-1">AES67 · 48kHz</div>
                </div>
                <div className="flex items-center justify-between text-[10px] text-[#94a3b8]">
                  <span>VOL {hwAudioDraft.masterVolumePct ?? 80}%</span>
                  <span>{hwAudioDraft.adcVolumePotEnabled !== false ? 'ADC16' : 'DIG'}</span>
                </div>
              </div>
              {/* 4 Freely Configurable Buttons (2x2) */}
              <div className="flex-1 min-w-[180px] grid grid-cols-2 gap-2.5">
                {Array.from({ length: 4 }).map((_, i) => renderKeySlot(i, 'square'))}
              </div>
              {enc && renderEncoder(enc)}
            </div>
          </div>
        </div>
      );
    }

    if (profile.id === 'esp32-s3') {
      const enc = profile.encoders[0];
      return (
        <div className="flex justify-center">
          <div className="w-full max-w-[460px] bg-[#0e1116] border border-[#323b47] rounded-xl p-5 flex flex-col gap-4">
            {/* SSD1306 OLED Status Display */}
            <div className="bg-[#05080b] border border-[#233242] rounded px-3.5 py-2.5 flex items-center justify-between font-mono text-[11px] text-[#7dd3fc]">
              <span>KORSAK {station.label}</span>
              <span>ESP32-S3 · 48kHz</span>
            </div>
            <div className="flex items-center gap-5">
              <div className="flex-1 grid grid-cols-3 gap-2.5">
                {Array.from({ length: 6 }).map((_, i) => renderKeySlot(i, 'square'))}
              </div>
              {enc && renderEncoder(enc)}
            </div>
          </div>
        </div>
      );
    }

    if (profile.id === 'rpi-gpio') {
      return (
        <div className="flex justify-center">
          <div className="w-full max-w-[460px] bg-[#0e1116] border border-[#323b47] rounded-xl p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between text-[10px] font-mono text-[#8e99a8]">
              <span>RPI ZERO 2 W · GPIO ARCADE PANEL</span>
              <span>USB HEADSET</span>
            </div>
            <div className="grid grid-cols-4 gap-3.5 py-2">
              {Array.from({ length: 8 }).map((_, i) => renderKeySlot(i, 'circle'))}
            </div>
          </div>
        </div>
      );
    }

    if (profile.id === 'streamdeck-mk2') {
      return (
        <div className="flex justify-center">
          <div className="w-full max-w-[520px] bg-[#0e1116] border border-[#323b47] rounded-xl p-5 flex flex-col gap-3">
            <div className="grid grid-cols-5 gap-2.5">
              {Array.from({ length: 15 }).map((_, i) => renderKeySlot(i, 'square'))}
            </div>
          </div>
        </div>
      );
    }

    if (profile.id === 'streamdeck-xl') {
      return (
        <div className="overflow-x-auto bg-[#0e1116] border border-[#323b47] rounded-xl p-5">
          <div className="min-w-[560px] grid grid-cols-8 gap-2">
            {Array.from({ length: 32 }).map((_, i) => renderKeySlot(i, 'square'))}
          </div>
        </div>
      );
    }

    if (profile.id === 'virtual-mobile') {
      return (
        <div className="flex justify-center">
          <div className="w-full max-w-[380px] bg-[#0d1015] border-2 border-[#2e3846] rounded-[28px] p-4 flex flex-col gap-3">
            <div className="w-20 h-1.5 bg-[#232a33] rounded-full mx-auto" />
            <div className="flex items-center justify-between px-1 pb-1 border-b border-[#1e252e]">
              <span className="font-mono text-xs font-semibold text-[#f3f6fa]">{station.label} Mobile</span>
              <span className="font-mono text-[10px] text-[#8e99a8]">iOS / Android · Opus</span>
            </div>
            <div className="flex flex-col gap-2">
              {Array.from({ length: profile.totalKeys }).map((_, i) => renderKeySlot(i, 'mobile-row'))}
            </div>
            <div className="border-t border-[#1e252e] pt-2.5 flex items-center justify-between text-[11px] font-mono text-[#94a3b8] px-1">
              <span>Fixed Bottom Bar</span>
              <span>Level · Reply</span>
            </div>
          </div>
        </div>
      );
    }

    // Default: Virtual Desktop 4×3 Keypanel
    const masterEnc = profile.encoders[0];
    return (
      <div className="bg-[#0e1116] border border-[#303946] rounded-lg p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232a33] pb-3">
          <div>
            <div className="font-display text-sm font-semibold text-[#f3f6fa]">
              {station.label} Desktop Keypanel
            </div>
            <div className="text-[11px] text-[#8e99a8]">
              PC / Mac / Linux · WebRTC Opus · 4×3 Horizontal Grid
            </div>
          </div>
          {masterEnc && renderEncoder(masterEnc)}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {Array.from({ length: profile.totalKeys }).map((_, i) => renderKeySlot(i, 'wide'))}
        </div>
      </div>
    );
  };

  const selectedAction: PanelKeyAction =
    selectedKey.action ?? (selectedKey.targetId ? 'channel' : 'empty');

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Station Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Panel Layout Configuration
          </h2>
          <p className="text-xs text-[#8e99a8] mt-0.5">
            Customize key assignments and rotary encoders to match each connected hardware or virtual panel’s physical layout.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-[#8e99a8]">
            <span>Station</span>
            <select
              value={station.id}
              onChange={(e) => setActivePanelId(e.target.value)}
              className="bg-[#12161b] border border-[#2b333e] rounded-md px-3 py-1.5 text-xs font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            >
              {panelStations.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {p.name}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={handlePinProfile}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
              assignedProfileId === selectedProfileId
                ? 'bg-[#22c55e]/15 border-[#22c55e] text-[#86efac]'
                : 'bg-[#12161b] border-[#2b333e] text-[#e6ecf2] hover:border-[#f59e0b]'
            }`}
          >
            {assignedProfileId === selectedProfileId ? 'Assigned Default' : 'Set as Station Default'}
          </button>
        </div>
      </div>

      {/* Live Endpoint Detection Strip */}
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <Radar className="w-4 h-4 text-[#f59e0b]" />
            <span className="font-semibold text-[#f3f6fa]">Endpoint Detection</span>
            <span aria-hidden="true" className="text-[#334155]">·</span>
            <span className="text-[#94a3b8]">
              This browser:{' '}
              <span className="font-mono text-[#e6ecf2]">{detectedLocalProfile.hardwareModel}</span>
            </span>
            {liveDetectedPeer && (
              <>
                <span aria-hidden="true" className="text-[#334155]">·</span>
                <span className="text-[#94a3b8]">
                  Active peer on {station.label}:{' '}
                  <span className="font-mono text-[#7dd3fc]">
                    {liveDetectedPeer.hardwareModel || getPanelProfile(liveDetectedPeer.panelProfileId).shortName}
                  </span>{' '}
                  ({DETECTION_SOURCE_LABEL[liveDetectedPeer.detectedVia || 'peer-report']})
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleScanLocalEndpoint()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer whitespace-nowrap"
            >
              <Monitor className="w-3.5 h-3.5" />
              Detect Browser
            </button>
            <button
              type="button"
              onClick={() => void handleProbeUsbHid()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer whitespace-nowrap"
            >
              <Usb className="w-3.5 h-3.5" />
              Probe USB HID
            </button>
            <button
              type="button"
              onClick={() => void handleProbeMidi()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer whitespace-nowrap"
            >
              <Cpu className="w-3.5 h-3.5" />
              Probe MIDI
            </button>
          </div>
        </div>

        {scanMessage && (
          <div className="text-[11px] font-mono text-[#7dd3fc] border-t border-[#1e252e] pt-2">
            {scanMessage}
          </div>
        )}

        {(() => {
          const hwPeers = state.peers.filter((p) => p.clientType === 'streamdeck' || p.clientType === 'aes67-bridge');
          const needsUpdate = (p: (typeof hwPeers)[number]) =>
            p.updateStatus === 'outdated' ||
            (p.updateStatus !== 'up-to-date' &&
              p.updateStatus !== 'updating' &&
              p.updateStatus !== 'restarting' &&
              p.updateStatus !== 'error');
          const outdatedCount = hwPeers.filter(needsUpdate).length;
          return (
            <div className="border-t border-[#1e252e] pt-3 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2 text-[#94a3b8]">
                  <span className="font-semibold text-[#e6ecf2]">Panel Software &amp; OTA Updates</span>
                  {updateManifest && (
                    <>
                      <span aria-hidden="true" className="text-[#334155]">·</span>
                      <span className="font-mono text-[#7dd3fc]">SBC v{updateManifest.sbc.latestVersion}</span>
                      <span aria-hidden="true" className="text-[#334155]">·</span>
                      <span className="font-mono text-[#cbd5e1]">
                        ESP32-P4 v{updateManifest.esp32.latestVersion}{' '}
                        {updateManifest.esp32.firmwareAvailable ? '(bin ready)' : '(no bin uploaded)'}
                      </span>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={esp32UploadVer}
                    onChange={(e) => setEsp32UploadVer(e.target.value)}
                    placeholder="1.2.1"
                    className="w-16 bg-[#0b0e11] border border-[#2b333e] rounded px-1.5 py-1 font-mono text-[10px] text-[#f3f6fa]"
                    title="ESP32-P4 firmware version label"
                  />
                  <input
                    ref={esp32FileInputRef}
                    type="file"
                    accept=".bin"
                    className="hidden"
                    onChange={(e) => void handleEsp32FirmwareFile(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => esp32FileInputRef.current?.click()}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#181d24] border border-[#2b333e] text-[11px] text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3 h-3" />
                    Upload ESP32 .bin
                  </button>
                  {outdatedCount > 0 && (
                    <button
                      type="button"
                      disabled={updatingPeerId === 'all'}
                      onClick={() => void handleUpdateAllPanels()}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#f59e0b] text-[#0b0e11] text-[11px] font-semibold hover:bg-[#fbbf24] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3 h-3 ${updatingPeerId === 'all' ? 'animate-spin' : ''}`} />
                      Update All ({outdatedCount})
                    </button>
                  )}
                </div>
              </div>

              {hwPeers.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {hwPeers.map((peer) => {
                    const pProf = getPanelProfile(peer.panelProfileId);
                    const isEsp = peer.panelProfileId === 'esp32-p4-poe' || peer.panelProfileId === 'esp32-s3';
                    const latestVer =
                      peer.latestVersion ||
                      (isEsp ? updateManifest?.esp32.latestVersion : updateManifest?.sbc.latestVersion);
                    const outdated = needsUpdate(peer);
                    const isUpdating = peer.updateStatus === 'updating' || peer.updateStatus === 'restarting' || updatingPeerId === peer.id;
                    return (
                      <div
                        key={peer.id}
                        className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded border border-[#232a33] bg-[#0b0e11] text-[11px]"
                      >
                        <span className="font-mono font-semibold text-[#e6ecf2]">{peer.channelId.toUpperCase()}</span>
                        <span className="text-[#94a3b8]">{peer.hardwareModel || pProf.shortName}</span>
                        <span className="font-mono text-[#cbd5e1]">
                          {peer.softwareVersion ? `v${peer.softwareVersion}` : 'unreported'}
                        </span>
                        <span
                          className={`font-mono text-[10px] ${
                            peer.updateStatus === 'up-to-date'
                              ? 'text-[#86efac]'
                              : peer.updateStatus === 'error'
                              ? 'text-[#fca5a5]'
                              : outdated
                              ? 'text-[#fde047]'
                              : 'text-[#7dd3fc]'
                          }`}
                        >
                          {peer.updateStatus === 'up-to-date'
                            ? 'Up to date'
                            : peer.updateStatus === 'updating'
                            ? 'Updating…'
                            : peer.updateStatus === 'restarting'
                            ? 'Restarting…'
                            : peer.updateStatus === 'error'
                            ? peer.updateMessage || 'Update error'
                            : `Outdated → v${latestVer || '?'}`}
                        </span>
                        {peer.panelProfileId && peer.channelId === station.id && peer.panelProfileId !== selectedProfileId && (
                          <button
                            type="button"
                            onClick={() => setSelectedProfileId(peer.panelProfileId!)}
                            className="text-[#f59e0b] hover:underline font-medium cursor-pointer"
                          >
                            Edit layout
                          </button>
                        )}
                        {(outdated || peer.updateStatus === 'error') && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => void handlePushPanelUpdate(peer.id, peer.name)}
                            className="px-2 py-0.5 rounded bg-[#f59e0b]/20 border border-[#f59e0b]/60 text-[#fde68a] hover:bg-[#f59e0b]/30 disabled:opacity-50 cursor-pointer"
                          >
                            {isUpdating ? 'Updating…' : 'Update'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[10px] text-[#64748b]">
                  No hardware SBC or ESP32-P4 panels connected yet — versions and one-click OTA/self-update buttons appear automatically when panels check in.
                </div>
              )}

              {updateNotice && (
                <div className="text-[11px] font-mono text-[#7dd3fc]">{updateNotice}</div>
              )}
            </div>
          );
        })()}
      </div>

      {/* mDNS / DNS-SD Auto-Discovery */}
      {mdnsStatus && (
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="font-semibold text-[#f3f6fa]">mDNS / DNS-SD Discovery</span>
              <span aria-hidden="true" className="text-[#334155]">·</span>
              <span className="font-mono text-[11px] text-[#7dd3fc]">{mdnsStatus.serverServiceType}</span>
              <span aria-hidden="true" className="text-[#334155]">·</span>
              <span className="font-mono text-[11px] text-[#86efac]">
                {mdnsStatus.socketBound ? `UDP ${mdnsStatus.multicastAddress}:${mdnsStatus.port} Active` : 'Avahi / HTTP Fallback'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={mdnsStatus.config.enabled}
                  disabled={mdnsBusy}
                  onChange={(e) => void updateMdnsConfig({ enabled: e.target.checked })}
                  className="accent-[#f59e0b]"
                />
                Enable mDNS
              </label>
              <label className="inline-flex items-center gap-1.5 text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={mdnsStatus.config.autoAddPanels}
                  disabled={mdnsBusy}
                  onChange={(e) => void updateMdnsConfig({ autoAddPanels: e.target.checked })}
                  className="accent-[#f59e0b]"
                />
                Auto-add panels
              </label>
              <button
                type="button"
                disabled={mdnsBusy}
                onClick={() => void handleMdnsScan()}
                className="px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] disabled:opacity-50 cursor-pointer"
              >
                Scan LAN
              </button>
              <a
                href="/api/mdns/avahi-server"
                download="korsak-server.service"
                className="px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#cbd5e1] hover:border-[#f59e0b]"
              >
                Avahi XML
              </a>
            </div>
          </div>

          <div className="text-[11px] text-[#8e99a8]">
            Panels browse <span className="font-mono text-[#cbd5e1]">{mdnsStatus.serverServiceType}</span> to locate{' '}
            <span className={`font-mono ${mdnsStatus.serverHost === '127.0.0.1' ? 'text-[#fde047]' : 'text-[#e6ecf2]'}`}>
              {mdnsStatus.serverHost}:{mdnsStatus.serverPort}
            </span>
            , and advertise <span className="font-mono text-[#cbd5e1]">{mdnsStatus.panelServiceType}</span> so you can assign them to any Panel Port or add a new port automatically.
            {mdnsStatus.serverHost === '127.0.0.1' && (
              <span className="block text-[#fde047] mt-1">
                Advertised IP is 127.0.0.1 — set the server LAN IP in General Options → Bind Interface (or pass KORSAK_WS_URL=ws://&lt;server-ip&gt;:3000/ws on the SBC).
              </span>
            )}
          </div>

          {mdnsNotice && (
            <div className="text-[11px] font-mono text-[#7dd3fc] border-t border-[#1e252e] pt-2">
              {mdnsNotice}
            </div>
          )}

          {mdnsStatus.discoveredPanels.length > 0 && (
            <div className="border-t border-[#1e252e] pt-2.5 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[10px] uppercase tracking-wider text-[#64748b]">
                  <tr>
                    <th className="py-1.5 pr-3">Panel</th>
                    <th className="py-1.5 pr-3">Profile</th>
                    <th className="py-1.5 pr-3">Endpoint</th>
                    <th className="py-1.5 pr-3">Assigned Port</th>
                    <th className="py-1.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e252e]">
                  {mdnsStatus.discoveredPanels.map((dp) => {
                    const selectedTarget = assignTargets[dp.id] ?? dp.channelId ?? panelStations[0]?.id ?? '';
                    return (
                      <tr key={dp.id}>
                        <td className="py-2 pr-3 font-mono text-[#f3f6fa]">
                          {dp.label} <span className="text-[#8e99a8] font-sans">({dp.name})</span>
                          <div className="text-[10px] text-[#64748b]">{dp.status}</div>
                        </td>
                        <td className="py-2 pr-3 text-[#cbd5e1]">{getPanelProfile(dp.profileId).shortName}</td>
                        <td className="py-2 pr-3 font-mono text-[#94a3b8]">
                          {dp.host}:{dp.port} · {dp.source}
                        </td>
                        <td className="py-2 pr-3">
                          <div className="flex items-center gap-1.5">
                            <select
                              value={selectedTarget}
                              aria-label={`Assign port for ${dp.label}`}
                              onChange={(e) =>
                                setAssignTargets((prev) => ({ ...prev, [dp.id]: e.target.value }))
                              }
                              className="bg-[#0b0e11] border border-[#2b333e] rounded px-2 py-1 text-[11px] font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
                            >
                              {panelStations.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.label} — {st.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={mdnsBusy || !selectedTarget}
                              onClick={() => void handleAssignDiscoveredPanel(dp.id, selectedTarget)}
                              className="px-2.5 py-1 rounded bg-[#f59e0b] text-[#0b0e11] font-semibold text-[11px] hover:bg-[#fbbf24] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              Assign
                            </button>
                          </div>
                        </td>
                        <td className="py-2 text-right whitespace-nowrap">
                          {dp.channelId ? (
                            <button
                              type="button"
                              onClick={() => {
                                setActivePanelId(dp.channelId!);
                                setSelectedProfileId(dp.profileId);
                              }}
                              className="text-xs text-[#f59e0b] hover:underline cursor-pointer"
                            >
                              Configure
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={mdnsBusy}
                              onClick={() => void handleAddDiscoveredPanel(dp.id)}
                              className="px-2.5 py-1 rounded bg-[#232a33] text-xs text-[#f3f6fa] hover:bg-[#334155] cursor-pointer"
                            >
                              Create Port
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Hardware & Virtual Profile Switcher */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#64748b] w-16 shrink-0">Virtual</span>
          {virtualProfiles.map((p) => {
            const active = p.id === selectedProfileId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedProfileId(p.id);
                  setSelectedSlot(0);
                  setSelectedEncoderId(null);
                  setSwapModeFromSlot(null);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#232a33] border-[#f59e0b] text-[#f8fafc]'
                    : 'bg-[#12161b] border-[#232a33] text-[#94a3b8] hover:text-[#e6ecf2]'
                }`}
              >
                {p.id === 'virtual-mobile' ? <Smartphone className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5" />}
                {p.shortName}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#64748b] w-16 shrink-0">Hardware</span>
          {hardwareProfiles.map((p) => {
            const active = p.id === selectedProfileId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedProfileId(p.id);
                  setSelectedSlot(0);
                  setSelectedEncoderId(null);
                  setSwapModeFromSlot(null);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#232a33] border-[#f59e0b] text-[#f8fafc]'
                    : 'bg-[#12161b] border-[#232a33] text-[#94a3b8] hover:text-[#e6ecf2]'
                }`}
              >
                {p.shortName}
              </button>
            );
          })}
        </div>
      </div>

      {/* SBC / Hardware Audio Device & AES67 Transceiver Configuration */}
      {(profile.category === 'hardware' || Boolean(station.hardwareAudio)) && (
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232a33] pb-3">
            <div className="flex items-start gap-2.5">
              <Radio className="w-4 h-4 text-[#38bdf8] mt-0.5 shrink-0" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                    SBC &amp; Stream Deck Audio Device + AES67 Transceiver
                  </h3>
                  <span className="font-mono text-[11px] text-[#7dd3fc]">
                    {station.transport === 'aes67' ? 'AES67 TX/RX Active' : station.transport}
                  </span>
                </div>
                <p className="text-[11px] text-[#8e99a8] mt-0.5">
                  Configure the SBC audio hardware (USB headset, I2S mic &amp; amp, USB audio interface, or internal codec) and auto-provision the AES67 transmitter &amp; receiver on the server.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onSetHardwareAudio(station.id, hwAudioDraft, false);
                  setHwNotice(`Applied audio device config to ${station.label}.`);
                }}
                className="px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#38bdf8] cursor-pointer whitespace-nowrap"
              >
                Push to Device
              </button>
              <button
                type="button"
                disabled={hwBusy}
                onClick={() => void handleAutoConfigureAes67Server()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#38bdf8] text-[#0b0e11] text-xs font-semibold hover:bg-[#7dd3fc] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {hwBusy ? 'Configuring…' : 'Auto-Configure AES67 on Server'}
              </button>
            </div>
          </div>

          {/* Device Preset Selector */}
          <div className="flex flex-col gap-2">
            <div className="text-[11px] text-[#94a3b8] font-medium">Audio Device Hardware Type</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {(Object.keys(HARDWARE_AUDIO_PRESETS) as HardwareAudioDevicePreset[]).map((presetKey) => {
                const preset = HARDWARE_AUDIO_PRESETS[presetKey];
                const active = hwAudioDraft.devicePreset === presetKey;
                return (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => applyHwPreset(presetKey)}
                    className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0f2536] border-[#38bdf8] text-[#f8fafc]'
                        : 'bg-[#0b0e11] border-[#262e39] text-[#cbd5e1] hover:border-[#475569]'
                    }`}
                  >
                    <div className="text-xs font-semibold">{preset.shortLabel}</div>
                    <div className="text-[10px] text-[#8e99a8] mt-0.5 line-clamp-2">{preset.description}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {profile.id === 'esp32-p4-poe' && (
            <div className="bg-[#0b0e11] border border-[#232a33] rounded-md p-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-[#f3f6fa]">
                  ESP32-P4-ETH Audio &amp; Analog Volume Pot
                </span>
                <span className="text-[11px] text-[#8e99a8]">
                  Choose built-in ES8311 mic + 8Ω speaker header or USB-C OTG headset (GPIO24/25). Optional 10 kΩ linear pot on spare ADC1 pin (GPIO16–23).
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex rounded border border-[#2b333e] overflow-hidden text-[11px]">
                  <button
                    type="button"
                    onClick={() => applyHwPreset('internal-codec')}
                    className={`px-2.5 py-1.5 cursor-pointer ${
                      hwAudioDraft.devicePreset !== 'usb-headset'
                        ? 'bg-[#0f2536] text-[#7dd3fc] font-semibold'
                        : 'bg-[#12161b] text-[#94a3b8]'
                    }`}
                  >
                    Built-in Mic &amp; Spk
                  </button>
                  <button
                    type="button"
                    onClick={() => applyHwPreset('usb-headset')}
                    className={`px-2.5 py-1.5 cursor-pointer ${
                      hwAudioDraft.devicePreset === 'usb-headset'
                        ? 'bg-[#0f2536] text-[#7dd3fc] font-semibold'
                        : 'bg-[#12161b] text-[#94a3b8]'
                    }`}
                  >
                    USB Headset (OTG)
                  </button>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hwAudioDraft.adcVolumePotEnabled !== false}
                    onChange={(e) => updateHwAudio({ adcVolumePotEnabled: e.target.checked })}
                    className="accent-[#f59e0b]"
                  />
                  ADC Volume Pot
                </label>
                {hwAudioDraft.adcVolumePotEnabled !== false && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#94a3b8]">
                    Pin
                    <select
                      value={hwAudioDraft.adcVolumePotGpio ?? 16}
                      onChange={(e) => updateHwAudio({ adcVolumePotGpio: Number(e.target.value) })}
                      className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1 font-mono text-[#f3f6fa]"
                    >
                      {[16, 17, 18, 19, 20, 21, 22, 23].map((gpio) => (
                        <option key={gpio} value={gpio}>
                          GPIO{gpio} (ADC1_CH{gpio - 16})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <div className="w-full pt-3 mt-1 border-t border-[#1e2530] flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <button
                  type="button"
                  onClick={() => setShowEnclosureModal(true)}
                  className="group relative shrink-0 w-full sm:w-[220px] rounded-lg overflow-hidden border border-[#2b333e] bg-[#0e1217] hover:border-[#f59e0b] transition-colors cursor-zoom-in"
                  title="Click to enlarge 3D-printed enclosure render"
                >
                  <img
                    src="/docs/images/esp32-p4-enclosure.jpg"
                    alt="3D-printed Waveshare ESP32-P4-ETH PoE enclosure render"
                    referrerPolicy="no-referrer"
                    className="w-full h-auto block"
                  />
                  <span className="absolute bottom-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0b0e11]/90 border border-[#2b333e] text-[10px] font-mono text-[#e6ecf2]">
                    <Maximize2 className="w-2.5 h-2.5 text-[#f59e0b]" />
                    Enlarge
                  </span>
                </button>
                <div className="flex flex-col gap-1 text-[11px] text-[#94a3b8] leading-relaxed">
                  <span className="font-semibold text-[#f3f6fa]">3D-Printed Desktop Enclosure (118 × 88 × 40 mm)</span>
                  <span>
                    Rounded PLA/PETG shell on a 25° tilt stand with a recessed 240×240 IPS display, MEMS mic pinhole,
                    5-slot speaker grille, 2×2 configurable button grid, optional 10 kΩ ADC1 volume knob (GPIO16),
                    left-side RJ45 PoE jack, and dual bottom USB-C cutouts.
                  </span>
                  <span className="font-mono text-[10px] text-[#64748b]">
                    Parametric OpenSCAD source: <span className="text-[#fbbf24]">korsak_esp32p4_enclosure.scad</span> in Hardware &amp; Code
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Live SBC Reported ALSA / PortAudio Devices */}
          {connectedPeersForStation.some((p) => p.availableAudioDevices && p.availableAudioDevices.length > 0) && (
            <div className="bg-[#0b0e11] border border-[#232a33] rounded-md p-3 flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[11px] text-[#7dd3fc] font-medium">
                <Mic className="w-3.5 h-3.5" />
                Live Audio Devices Reported by {station.label} SBC
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {connectedPeersForStation
                  .flatMap((p) => p.availableAudioDevices || [])
                  .map((dev) => (
                    <div
                      key={`${dev.id}-${dev.kind}`}
                      className="flex items-center justify-between gap-2 bg-[#12161b] border border-[#232a33] rounded px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-[#e6ecf2] truncate">{dev.name}</div>
                        <div className="font-mono text-[10px] text-[#64748b] truncate">
                          {dev.id} · {dev.driver} · {dev.kind}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {(dev.kind === 'input' || dev.kind === 'duplex') && (
                          <button
                            type="button"
                            onClick={() =>
                              updateHwAudio({
                                inputDevice: dev.id,
                                devicePreset: dev.suggestedPreset ?? hwAudioDraft.devicePreset,
                              })
                            }
                            className="px-2 py-0.5 rounded bg-[#181d24] border border-[#2b333e] text-[10px] text-[#cbd5e1] hover:border-[#38bdf8] cursor-pointer"
                          >
                            Use Mic
                          </button>
                        )}
                        {(dev.kind === 'output' || dev.kind === 'duplex') && (
                          <button
                            type="button"
                            onClick={() =>
                              updateHwAudio({
                                outputDevice: dev.id,
                                devicePreset: dev.suggestedPreset ?? hwAudioDraft.devicePreset,
                              })
                            }
                            className="px-2 py-0.5 rounded bg-[#181d24] border border-[#2b333e] text-[10px] text-[#cbd5e1] hover:border-[#22c55e] cursor-pointer"
                          >
                            Use Out
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Device Paths & Audio Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              Capture / Mic Device
              <input
                type="text"
                value={hwAudioDraft.inputDevice}
                onChange={(e) => updateHwAudio({ inputDevice: e.target.value })}
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-1.5 text-xs font-mono text-[#f3f6fa] focus:outline-none focus:border-[#38bdf8]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              Playback / Speaker Device
              <input
                type="text"
                value={hwAudioDraft.outputDevice}
                onChange={(e) => updateHwAudio({ outputDevice: e.target.value })}
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-1.5 text-xs font-mono text-[#f3f6fa] focus:outline-none focus:border-[#38bdf8]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              Input Gain ({hwAudioDraft.inputGainDb > 0 ? '+' : ''}{hwAudioDraft.inputGainDb} dB)
              <input
                type="range"
                min={-24}
                max={24}
                step={1}
                value={hwAudioDraft.inputGainDb}
                onChange={(e) => updateHwAudio({ inputGainDb: Number(e.target.value) })}
                className="accent-[#38bdf8] mt-1.5"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              Output Gain ({hwAudioDraft.outputGainDb > 0 ? '+' : ''}{hwAudioDraft.outputGainDb} dB)
              <input
                type="range"
                min={-36}
                max={12}
                step={1}
                value={hwAudioDraft.outputGainDb}
                onChange={(e) => updateHwAudio({ outputGainDb: Number(e.target.value) })}
                className="accent-[#22c55e] mt-1.5"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              Channels / Bit Depth
              <select
                value={`${hwAudioDraft.channels}-${hwAudioDraft.bitDepth}`}
                onChange={(e) => {
                  const [ch, bd] = e.target.value.split('-').map(Number);
                  updateHwAudio({ channels: (ch === 2 ? 2 : 1), bitDepth: (bd === 16 ? 16 : 24) });
                }}
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-1.5 text-xs font-mono text-[#f3f6fa]"
              >
                <option value="1-24">Mono · L24 / 48 kHz</option>
                <option value="2-24">Stereo · L24 / 48 kHz</option>
                <option value="1-16">Mono · L16 / 48 kHz</option>
                <option value="2-16">Stereo · L16 / 48 kHz</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              AES67 Packet Time
              <select
                value={hwAudioDraft.aes67TxPtimeMs}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  updateHwAudio({ aes67TxPtimeMs: v === 0.125 ? 0.125 : v === 0.25 ? 0.25 : 1 });
                }}
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-1.5 text-xs font-mono text-[#f3f6fa]"
              >
                <option value="1">1.0 ms (48 samples)</option>
                <option value="0.25">0.25 ms (12 samples)</option>
                <option value="0.125">0.125 ms (6 samples)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              PTP Domain
              <input
                type="number"
                min={0}
                max={127}
                value={hwAudioDraft.ptpDomain}
                onChange={(e) => updateHwAudio({ ptpDomain: Math.max(0, Math.min(127, Number(e.target.value) || 0)) })}
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-1.5 text-xs font-mono text-[#f3f6fa]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              SBC Network Interface
              <input
                type="text"
                value={hwAudioDraft.networkInterface}
                onChange={(e) => updateHwAudio({ networkInterface: e.target.value })}
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-2.5 py-1.5 text-xs font-mono text-[#f3f6fa]"
              />
            </label>
          </div>

          {/* AES67 TX (Device -> Server) & RX (Server -> Device) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-[#0b0e11] border border-[#232a33] rounded-md p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#f3f6fa] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hwAudioDraft.aes67TxEnabled}
                    onChange={(e) => updateHwAudio({ aes67TxEnabled: e.target.checked })}
                    className="accent-[#ef4444]"
                  />
                  AES67 Transmitter (Device → Server Mic)
                </label>
                <a
                  href={`/api/sdp/${station.id}/tx`}
                  download={`${station.id}-tx.sdp`}
                  className="font-mono text-[10px] text-[#7dd3fc] hover:underline"
                >
                  TX SDP
                </a>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="text-[#8e99a8]">Send Transport</span>
                <select
                  value={hwAudioDraft.aes67TxMode || 'unicast'}
                  onChange={(e) => updateHwAudio({ aes67TxMode: e.target.value as 'unicast' | 'multicast' })}
                  className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-0.5 text-[11px] text-[#f3f6fa]"
                >
                  <option value="unicast">Unicast (Default — Low Overhead)</option>
                  <option value="multicast">Multicast (Shared Bus / AoIP)</option>
                </select>
              </div>
              <div className="grid grid-cols-[1fr_92px] gap-2">
                {(hwAudioDraft.aes67TxMode || 'unicast') === 'multicast' ? (
                  <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                    TX Multicast IP
                    <input
                      type="text"
                      value={hwAudioDraft.aes67TxMulticast}
                      onChange={(e) => updateHwAudio({ aes67TxMulticast: e.target.value })}
                      className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1 text-xs font-mono text-[#f3f6fa]"
                    />
                  </label>
                ) : (
                  <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                    Server Host (Unicast Dest)
                    <input
                      type="text"
                      value={hwAudioDraft.aes67ServerHost || ''}
                      placeholder="Auto-detected"
                      onChange={(e) => updateHwAudio({ aes67ServerHost: e.target.value })}
                      className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1 text-xs font-mono text-[#f3f6fa]"
                    />
                  </label>
                )}
                <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                  UDP Port
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={(hwAudioDraft.aes67TxMode || 'unicast') === 'multicast' ? hwAudioDraft.aes67TxPort : (hwAudioDraft.aes67ServerRxPort || hwAudioDraft.aes67TxPort)}
                    onChange={(e) => {
                      const p = Number(e.target.value) || 5004;
                      if ((hwAudioDraft.aes67TxMode || 'unicast') === 'multicast') updateHwAudio({ aes67TxPort: p });
                      else updateHwAudio({ aes67ServerRxPort: p });
                    }}
                    className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1 text-xs font-mono text-[#f3f6fa]"
                  />
                </label>
              </div>
            </div>

            <div className="bg-[#0b0e11] border border-[#232a33] rounded-md p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#f3f6fa] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hwAudioDraft.aes67RxEnabled}
                    onChange={(e) => updateHwAudio({ aes67RxEnabled: e.target.checked })}
                    className="accent-[#22c55e]"
                  />
                  AES67 Receiver (Server Mix → Device Out)
                </label>
                <a
                  href={`/api/sdp/${station.id}`}
                  download={`${station.id}-rx.sdp`}
                  className="font-mono text-[10px] text-[#7dd3fc] hover:underline"
                >
                  RX SDP
                </a>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="text-[#8e99a8]">Return Transport</span>
                <select
                  value={hwAudioDraft.aes67RxMode || 'unicast'}
                  onChange={(e) => updateHwAudio({ aes67RxMode: e.target.value as 'unicast' | 'multicast' })}
                  className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-0.5 text-[11px] text-[#f3f6fa]"
                >
                  <option value="unicast">Unicast (Default — Low Overhead)</option>
                  <option value="multicast">Multicast (Shared Bus / AoIP)</option>
                </select>
              </div>
              <div className="grid grid-cols-[1fr_92px_92px] gap-2">
                {(hwAudioDraft.aes67RxMode || 'unicast') === 'multicast' ? (
                  <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                    RX Multicast IP
                    <input
                      type="text"
                      value={hwAudioDraft.aes67RxMulticast}
                      onChange={(e) => updateHwAudio({ aes67RxMulticast: e.target.value })}
                      className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1 text-xs font-mono text-[#f3f6fa]"
                    />
                  </label>
                ) : (
                  <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                    Panel IP (Unicast Target)
                    <input
                      type="text"
                      value={hwAudioDraft.aes67PeerHost || ''}
                      placeholder="Auto from panel WS"
                      onChange={(e) => updateHwAudio({ aes67PeerHost: e.target.value })}
                      className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1 text-xs font-mono text-[#f3f6fa]"
                    />
                  </label>
                )}
                <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                  UDP Port
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={hwAudioDraft.aes67RxPort}
                    onChange={(e) => updateHwAudio({ aes67RxPort: Number(e.target.value) || 5004 })}
                    className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1 text-xs font-mono text-[#f3f6fa]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                  Jitter (ms)
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={hwAudioDraft.aes67RxJitterMs}
                    onChange={(e) => updateHwAudio({ aes67RxJitterMs: Math.max(1, Math.min(50, Number(e.target.value) || 6)) })}
                    className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1 text-xs font-mono text-[#f3f6fa]"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Optional Audio Stream Encryption (AES-128-GCM / ChaCha20-Poly1305) */}
          <div className="bg-[#0b0e11] border border-[#232a33] rounded-md p-3.5 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#f3f6fa]">
                <Lock className="w-3.5 h-3.5 text-[#f59e0b]" />
                Optional Audio Encryption (Korsak AEAD RTP)
              </div>
              <span className="text-[10px] text-[#8e99a8]">
                AES67 / ST 2110-30 are unencrypted by default (industry standard is SRTP RFC 3711 + AMWA BCP-003).
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-2.5">
              <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                Cipher Mode
                <select
                  value={hwAudioDraft.audioEncryptionMode || 'none'}
                  onChange={(e) =>
                    updateHwAudio({
                      audioEncryptionMode: e.target.value as 'none' | 'aes-128-gcm' | 'chacha20-poly1305',
                    })
                  }
                  className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1.5 text-xs text-[#f3f6fa]"
                >
                  <option value="none">None (Standard Clear AES67)</option>
                  <option value="aes-128-gcm">AES-128-GCM (HW-accel on ESP32-P4)</option>
                  <option value="chacha20-poly1305">ChaCha20-Poly1305 (Fast on Pi 2 / NEO2)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[10px] text-[#8e99a8]">
                Shared Passphrase (PSK)
                <input
                  type="password"
                  disabled={!hwAudioDraft.audioEncryptionMode || hwAudioDraft.audioEncryptionMode === 'none'}
                  value={hwAudioDraft.audioEncryptionKey || ''}
                  onChange={(e) => updateHwAudio({ audioEncryptionKey: e.target.value })}
                  placeholder={
                    hwAudioDraft.audioEncryptionMode && hwAudioDraft.audioEncryptionMode !== 'none'
                      ? 'Shared key for server & panel'
                      : 'Encryption disabled — third-party AoIP compatible'
                  }
                  className="bg-[#12161b] border border-[#2b333e] rounded px-2 py-1.5 text-xs font-mono text-[#f3f6fa] disabled:opacity-40"
                />
              </label>
            </div>
            <p className="text-[10px] text-[#8e99a8]">
              CPU note: One mono 48 kHz L24 stream is only 1.15 Mbps (~144 KB/s). Pi 2 &amp; NanoPi NEO2 handle ChaCha20-Poly1305 easily (~2–6% of one core), and ESP32-P4 includes a dedicated hardware AES-128/256 DMA accelerator (&lt;5% load).
            </p>
          </div>

          {hwNotice && (
            <div className="text-[11px] font-mono text-[#86efac] border-t border-[#1e252e] pt-2">
              {hwNotice}
            </div>
          )}
        </div>
      )}

      {/* Physical Geometry Overview + Page Controls + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#94a3b8]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#f3f6fa]">{profile.name}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{profile.cols}×{profile.rows} ({profile.totalKeys} keys)</span>
          {profile.encoders.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{profile.encoders.length} {profile.encoders.length === 1 ? 'encoder' : 'encoders'}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>{profile.dimensionsLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[11px] text-[#86efac]">
            {profile.hasLevelBar ? 'On-button level bar' : 'Tally LED only (no bar space)'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#12161b] border border-[#2b333e] text-[11px] text-[#cbd5e1]">
            <span>Pages</span>
            <select
              value={pageCount}
              onChange={(e) => handlePageCountChange(Number(e.target.value))}
              className="bg-[#0b0e11] border border-[#232a33] rounded px-1.5 py-0.5 font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleAutoFill}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#12161b] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer whitespace-nowrap"
          >
            <Wand2 className="w-3.5 h-3.5" />
            Auto-Fill Page
          </button>
          <button
            type="button"
            onClick={() => onResetPanelLayout(station.id, selectedProfileId)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#12161b] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#4b5563] cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default
          </button>
          <button
            type="button"
            onClick={handleClearAll}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#12161b] border border-[#2b333e] text-xs text-[#fca5a5] hover:border-[#ef4444]/60 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Page
          </button>
        </div>
      </div>

      {/* Page Selector Tabs (shown when multi-page panel or editing) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#8e99a8] mr-1">Editing Page:</span>
          {Array.from({ length: pageCount }).map((_, idx) => {
            const countOnPage = allKeysForProfile.filter((k) => (k.page ?? 0) === idx).length;
            const active = activePage === idx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setActivePage(idx);
                  setSelectedSlot(0);
                  setSwapModeFromSlot(null);
                }}
                className={`px-3 py-1 rounded text-xs font-mono border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#fde68a] font-semibold'
                    : 'bg-[#12161b] border-[#232a33] text-[#94a3b8] hover:text-[#e6ecf2]'
                }`}
              >
                Page {idx + 1} ({countOnPage})
              </button>
            );
          })}
        </div>
        {pageCount > 1 && (
          <span className="text-[11px] text-[#8e99a8]">
            Add <span className="font-mono text-[#7dd3fc]">PG -</span> / <span className="font-mono text-[#7dd3fc]">PG +</span> keys to switch pages from the panel.
          </span>
        )}
      </div>

      {/* Compact Key Panel (Left) + Available Buttons Palette (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(310px,470px)_minmax(0,1fr)] gap-4 items-start">
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-3.5 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8e99a8]">
            <span>
              {swapModeFromSlot !== null
                ? `Swap: click target slot for Key #${swapModeFromSlot + 1}.`
                : `Page ${activePage + 1} of ${pageCount} — drag tiles from right or between slots.`}
            </span>
            <span className="font-mono text-[10px]">{profile.cols}×{profile.rows}</span>
          </div>
          <div className="overflow-x-auto flex justify-center">
            <div className="w-full origin-top">
              {renderPhysicalCanvas()}
            </div>
          </div>
        </div>

        {/* Drag & Drop Palette: Available Buttons (to the right of Key Panel) */}
        <div
          onDragOver={(e) => {
            if (activeDragRef.current?.kind === 'slot') {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setPaletteDropActive(true);
            }
          }}
          onDragLeave={() => setPaletteDropActive(false)}
          onDrop={handlePaletteDrop}
          className={`bg-[#12161b] border rounded-lg p-3.5 flex flex-col gap-3 transition-colors max-h-[540px] overflow-y-auto ${
            paletteDropActive ? 'border-[#ef4444] bg-[#2a1215]/40' : 'border-[#232a33]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232a33] pb-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                Available Buttons
              </h3>
              <p className="text-[11px] text-[#8e99a8] mt-0.5">
                {draggingSlot !== null
                  ? `Drop Key #${draggingSlot + 1} here to unassign.`
                  : `Drag onto a key or click to assign to Key #${selectedSlot + 1}.`}
              </p>
            </div>
            {draggingSlot !== null && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-dashed border-[#ef4444] text-[11px] text-[#fca5a5]">
                <Trash2 className="w-3 h-3" />
                Clear Key #{draggingSlot + 1}
              </div>
            )}
          </div>

          {/* Level & Panel Control Buttons */}
          <div className="flex flex-col gap-1.5">
            <div className="text-[10px] font-medium text-[#eab308] uppercase tracking-wider">
              Control Keys
              {profile.encoders.length === 0 && (
                <span className="text-[#8e99a8] font-normal normal-case ml-1.5">
                  (No encoders on {profile.shortName})
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PANEL_CONTROL_PALETTE.map((item) => {
                const slots = assignedSlotsByAction.get(item.action);
                return (
                  <button
                    key={item.action}
                    type="button"
                    draggable
                    onDragStart={(e) =>
                      startDrag(e, { kind: 'action', action: item.action, defaultLabel: item.shortLabel })
                    }
                    onDragEnd={clearDragState}
                    onClick={() =>
                      assignPayloadToSlot(selectedSlot, {
                        kind: 'action',
                        action: item.action,
                        defaultLabel: item.shortLabel,
                      })
                    }
                    className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-[#0b0e11] border border-[#2b333e] hover:border-[#eab308] text-left cursor-grab active:cursor-grabbing transition-colors"
                    title={`${item.name}: ${item.hint}`}
                  >
                    <GripVertical className="w-3 h-3 text-[#475569] shrink-0" />
                    <span
                      className="w-5 h-5 rounded flex items-center justify-center shrink-0 border border-[#2b333e]"
                      style={{ backgroundColor: `${item.color}18`, color: item.color }}
                    >
                      <ActionGlyph action={item.action} className="w-3 h-3" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="font-mono text-[11px] font-semibold text-[#f3f6fa]">{item.shortLabel}</span>
                        {slots && slots.length > 0 && (
                          <span className="font-mono text-[9px] text-[#86efac]">#{slots.join(',#')}</span>
                        )}
                      </div>
                      <div className="text-[9px] text-[#8e99a8] whitespace-nowrap">{item.hint}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Available Channel Buttons grouped by Port Class */}
          <div className="flex flex-col gap-2.5">
            {[
              { title: 'Panel Stations', items: groupedTargets.panelPorts },
              { title: 'Partyline & Group Buses', items: groupedTargets.buses },
              { title: '4-Wire & AES67 Ports', items: groupedTargets.fourWirePorts },
              { title: 'IFB Outputs', items: groupedTargets.ifbs },
              { title: 'Program Feeds', items: groupedTargets.programs },
            ]
              .filter((g) => g.items.length > 0)
              .map((group) => (
                <div key={group.title} className="flex flex-col gap-1">
                  <div className="text-[10px] font-medium text-[#94a3b8] uppercase tracking-wider">{group.title}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.items.map((ch) => {
                      const slots = assignedSlotsByChannel.get(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          draggable
                          onDragStart={(e) => startDrag(e, { kind: 'channel', targetId: ch.id })}
                          onDragEnd={clearDragState}
                          onClick={() => assignPayloadToSlot(selectedSlot, { kind: 'channel', targetId: ch.id })}
                          className={`flex items-center gap-1.5 px-2 py-1 rounded border text-left cursor-grab active:cursor-grabbing transition-colors ${
                            slots && slots.length > 0
                              ? 'bg-[#101820] border-[#2f4156] hover:border-[#f59e0b]'
                              : 'bg-[#0b0e11] border-[#262e39] hover:border-[#f59e0b]'
                          }`}
                          title={`Drag ${ch.label} (${ch.name}) onto any slot`}
                        >
                          <GripVertical className="w-3 h-3 text-[#475569] shrink-0" />
                          <span
                            className="w-1.5 h-4 rounded-sm shrink-0"
                            style={{ backgroundColor: ch.color || '#f59e0b' }}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-[11px] font-semibold text-[#f3f6fa]">{ch.label}</span>
                              {slots && slots.length > 0 && (
                                <span className="font-mono text-[9px] text-[#7dd3fc]">#{slots.join(',#')}</span>
                              )}
                            </div>
                            <div className="text-[9px] text-[#8e99a8] truncate max-w-[115px]">{ch.name}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>

      {/* Directly Below: Key Slot / Encoder Inspector */}
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3.5">
        {selectedEncoderId ? (
          <>
            <div className="flex items-center justify-between border-b border-[#232a33] pb-2.5">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                  Rotary Encoder {profile.encoders.find((e) => e.id === selectedEncoderId)?.label}
                </h3>
                <p className="text-[11px] text-[#8e99a8] mt-0.5">
                  Assigned physical turn action on {profile.shortName}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEncoderId(null)}
                className="text-xs text-[#94a3b8] hover:text-[#f3f6fa] cursor-pointer"
              >
                Back to Key #{selectedSlot + 1}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(Object.keys(ENCODER_FUNCTION_LABELS) as EncoderFunction[]).map((fn) => {
                const active = (encoderConfig[selectedEncoderId] || 'selected-gain') === fn;
                return (
                  <button
                    key={fn}
                    type="button"
                    onClick={() => handleEncoderChange(selectedEncoderId, fn)}
                    className={`p-3 rounded-md border text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#2a210d] border-[#f59e0b] text-[#f8fafc]'
                        : 'bg-[#0b0e11] border-[#262e39] text-[#cbd5e1] hover:border-[#4b5563]'
                    }`}
                  >
                    <div className="font-medium">{ENCODER_FUNCTION_LABELS[fn]}</div>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232a33] pb-2.5">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                  Key Slot #{selectedSlot + 1}
                  <span className="font-mono text-xs text-[#8e99a8] ml-2">
                    Row {Math.floor(selectedSlot / profile.cols) + 1}, Col {(selectedSlot % profile.cols) + 1}
                  </span>
                </h3>
                <p className="text-[11px] text-[#8e99a8] mt-0.5">
                  Physical key on {profile.shortName} for station {station.label}.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSwapModeFromSlot(swapModeFromSlot === selectedSlot ? null : selectedSlot)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded border text-xs cursor-pointer ${
                    swapModeFromSlot === selectedSlot
                      ? 'bg-[#eab308]/15 border-[#eab308] text-[#fde047]'
                      : 'bg-[#0b0e11] border-[#2b333e] text-[#cbd5e1] hover:border-[#f59e0b]'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  {swapModeFromSlot === selectedSlot ? 'Cancel Swap' : 'Swap Slot'}
                </button>
                <button
                  type="button"
                  onClick={handleClearSelectedKey}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#2b333e] bg-[#0b0e11] text-xs text-[#fca5a5] hover:border-[#ef4444]/60 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Key
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
                Key Function
                <select
                  value={selectedAction}
                  onChange={(e) => handleUpdateSelectedKey({ action: e.target.value as PanelKeyAction })}
                  className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
                >
                  {(Object.keys(KEY_ACTION_LABELS) as PanelKeyAction[]).map((act) => (
                    <option key={act} value={act}>
                      {KEY_ACTION_LABELS[act]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
                Custom OLED / Key Label
                <input
                  type="text"
                  maxLength={10}
                  value={selectedKey.customLabel || ''}
                  onChange={(e) => handleUpdateSelectedKey({ customLabel: e.target.value })}
                  placeholder={selectedAction === 'channel' ? channelMap.get(selectedKey.targetId)?.label || 'Auto' : 'Auto'}
                  className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
                />
              </label>

              {selectedAction === 'sip-dial' && (
                <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
                  Preset SIP Number (optional)
                  <input
                    type="text"
                    maxLength={32}
                    value={selectedKey.sipNumber || ''}
                    onChange={(e) => handleUpdateSelectedKey({ sipNumber: e.target.value })}
                    placeholder="Blank opens keypad"
                    className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa] focus:outline-none focus:border-[#38bdf8]"
                  />
                </label>
              )}

              {(selectedAction === 'channel' ||
                selectedAction === 'listen-only' ||
                selectedAction === 'default-talk' ||
                selectedAction === 'default-listen') && (
                <>
                  <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
                    Target Channel
                    <select
                      value={selectedKey.targetId}
                      onChange={(e) => handleUpdateSelectedKey({ targetId: e.target.value, action: selectedAction })}
                      className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
                    >
                      <option value="">Choose channel...</option>
                      {groupedTargets.panelPorts.length > 0 && (
                        <optgroup label="Panel Ports">
                          {groupedTargets.panelPorts.map((c) => (
                            <option key={c.id} value={c.id}>{c.label} — {c.name}</option>
                          ))}
                        </optgroup>
                      )}
                      {groupedTargets.fourWirePorts.length > 0 && (
                        <optgroup label="4-Wire Ports">
                          {groupedTargets.fourWirePorts.map((c) => (
                            <option key={c.id} value={c.id}>{c.label} — {c.name}</option>
                          ))}
                        </optgroup>
                      )}
                      {groupedTargets.buses.length > 0 && (
                        <optgroup label="Partyline & Group Buses">
                          {groupedTargets.buses.map((c) => (
                            <option key={c.id} value={c.id}>{c.label} — {c.name}</option>
                          ))}
                        </optgroup>
                      )}
                      {groupedTargets.ifbs.length > 0 && (
                        <optgroup label="IFB Outputs">
                          {groupedTargets.ifbs.map((c) => (
                            <option key={c.id} value={c.id}>{c.label} — {c.name}</option>
                          ))}
                        </optgroup>
                      )}
                      {groupedTargets.programs.length > 0 && (
                        <optgroup label="Program Feeds">
                          {groupedTargets.programs.map((c) => (
                            <option key={c.id} value={c.id}>{c.label} — {c.name}</option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs text-[#94a3b8]">
                    Talk / Listen Mode
                    <select
                      value={selectedKey.mode}
                      onChange={(e) => handleUpdateSelectedKey({ mode: e.target.value as PanelKeyMode })}
                      className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-3 py-2 text-xs text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
                    >
                      <option value="both">Both (Talk + Latch)</option>
                      <option value="smart">Smart (Tap Latch / 2× Listen / Hold &gt;1s Mom)</option>
                      <option value="momentary">Momentary (Push-to-Talk)</option>
                      <option value="latch">Latch Toggle</option>
                      <option value="listen-only">Listen Only</option>
                    </select>
                  </label>
                </>
              )}
            </div>

            {selectedAction !== 'empty' && (
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#1e252e] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-[#94a3b8]">Key Color</span>
                  {KEY_COLOR_SWATCHES.map((sw) => {
                    const active = (selectedKey.customColor || '') === sw.value;
                    return (
                      <button
                        key={sw.label}
                        type="button"
                        onClick={() => handleUpdateSelectedKey({ customColor: sw.value })}
                        className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1.5 cursor-pointer ${
                          active ? 'border-[#f59e0b] bg-[#2a210d] text-[#f8fafc]' : 'border-[#262e39] bg-[#0b0e11] text-[#94a3b8]'
                        }`}
                      >
                        {sw.value && <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: sw.value }} />}
                        {sw.label}
                      </button>
                    );
                  })}
                </div>

                {selectedAction === 'channel' && (
                  <label className="flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedKey.listenActive}
                      onChange={(e) => handleUpdateSelectedKey({ listenActive: e.target.checked })}
                      className="accent-[#f59e0b]"
                    />
                    Listen active by default
                  </label>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Directly Below Key Slot: Permanent Speak & Permanent Listen Drop Zones */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(
          [
            {
              kind: 'speak' as const,
              title: 'Permanent Speak',
              subtitle: 'Channels dropped here stay always talking from this panel (no key press required).',
              accent: '#ef4444',
              ids: permanentSpeakIds,
              addVal: permAddSpeakId,
              setAddVal: setPermAddSpeakId,
            },
            {
              kind: 'listen' as const,
              title: 'Permanent Listen',
              subtitle: 'Channels dropped here stay always audible in this panel’s headset/speaker.',
              accent: '#22c55e',
              ids: permanentListenIds,
              addVal: permAddListenId,
              setAddVal: setPermAddListenId,
            },
          ]
        ).map((zone) => {
          const isOver = permDropTarget === zone.kind;
          const avail = state.channels.filter(
            (c) => c.id !== station.id && !zone.ids.includes(c.id)
          );
          return (
            <div
              key={zone.kind}
              onDragOver={(e) => {
                if (activeDragRef.current?.kind === 'channel' || activeDragRef.current?.kind === 'slot') {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  setPermDropTarget(zone.kind);
                }
              }}
              onDragLeave={() => setPermDropTarget((prev) => (prev === zone.kind ? null : prev))}
              onDrop={(e) => handlePermanentDrop(e, zone.kind)}
              className={`bg-[#12161b] border-2 border-dashed rounded-lg p-4 flex flex-col gap-3 transition-colors ${
                isOver
                  ? zone.kind === 'speak'
                    ? 'border-[#ef4444] bg-[#2a1215]/40'
                    : 'border-[#22c55e] bg-[#0c2317]/40'
                  : 'border-[#2b333e]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: zone.accent }} />
                    <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">{zone.title}</h3>
                  </div>
                  <p className="text-[11px] text-[#8e99a8] mt-0.5">{zone.subtitle}</p>
                </div>
                <span className="font-mono text-[10px] text-[#94a3b8]">{zone.ids.length} active</span>
              </div>

              {zone.ids.length === 0 ? (
                <div className="text-[11px] font-mono text-[#64748b] py-2 text-center border border-[#1e252e] rounded bg-[#0b0e11]">
                  Drag a channel tile here or choose below
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {zone.ids.map((id) => {
                    const ch = channelMap.get(id);
                    return (
                      <span
                        key={id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-mono text-[#f8fafc] bg-[#0b0e11]"
                        style={{ borderColor: `${zone.accent}88` }}
                      >
                        <span className="w-1.5 h-3.5 rounded-sm" style={{ backgroundColor: ch?.color || zone.accent }} />
                        <span>{ch?.label || id}</span>
                        <button
                          type="button"
                          onClick={() => handleRemovePermanent(zone.kind, id)}
                          className="ml-1 text-[#94a3b8] hover:text-[#fca5a5] cursor-pointer"
                          title={`Remove ${ch?.label || id} from ${zone.title}`}
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {avail.length > 0 && (
                <div className="flex items-center gap-2 pt-1">
                  <select
                    value={zone.addVal}
                    onChange={(e) => zone.setAddVal(e.target.value)}
                    className="flex-1 bg-[#0b0e11] border border-[#2b333e] rounded px-2 py-1 text-[11px] font-mono text-[#f3f6fa]"
                  >
                    <option value="">Select channel to add…</option>
                    {avail.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} — {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!zone.addVal}
                    onClick={() => handleAddPermanent(zone.kind, zone.addVal)}
                    className="px-2.5 py-1 rounded bg-[#181d24] border border-[#2b333e] text-[11px] text-[#e6ecf2] hover:border-[#f59e0b] disabled:opacity-40 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Hardware Bridge Layout JSON API Preview */}
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden flex flex-col">
        <div className="p-4 border-b border-[#232a33] flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">Hardware Bridge JSON</h3>
            <p className="font-mono text-[10px] text-[#8e99a8] mt-0.5">
              GET /api/panel-config/{station.id}/{selectedProfileId}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyJson()}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
            >
              {copiedJson ? <Check className="w-3.5 h-3.5 text-[#22c55e]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedJson ? 'Copied' : 'Copy'}
            </button>
            <a
              href={`/api/panel-config/${station.id}/${selectedProfileId}`}
              download={`korsak-${station.id}-${selectedProfileId}.json`}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24]"
            >
              <Download className="w-3.5 h-3.5" />
              JSON
            </a>
          </div>
        </div>
        <pre className="p-4 text-[11px] font-mono leading-relaxed text-[#cbd5e1] bg-[#0b0e11] overflow-auto max-h-[240px]">
          {exportPayload}
        </pre>
      </div>

      {/* ESP32-P4 3D Enclosure Lightbox */}
      {showEnclosureModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowEnclosureModal(false)}
        >
          <div
            className="relative max-w-4xl w-full rounded-xl overflow-hidden border border-[#2b333e] bg-[#0b0e11] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#232a33] bg-[#12161b]">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                  Waveshare ESP32-P4-ETH PoE — 3D-Printed Enclosure Render
                </h3>
                <p className="font-mono text-[10px] text-[#8e99a8]">
                  118 × 88 × 40 mm · 25° desk stand · 240×240 IPS · 4 buttons · opt. GPIO16 ADC volume pot
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEnclosureModal(false)}
                className="p-1.5 rounded hover:bg-[#1e2530] text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
                aria-label="Close enclosure preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src="/docs/images/esp32-p4-enclosure.jpg"
              alt="3D-printed Waveshare ESP32-P4-ETH PoE enclosure render"
              referrerPolicy="no-referrer"
              className="w-full h-auto block"
            />
          </div>
        </div>
      )}
    </div>
  );
}
