import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Monitor,
  Smartphone,
  Sliders,
  CornerUpLeft,
  Volume2,
  VolumeX,
  Plus,
  Minus,
  Headphones,
  Lock,
  LogOut,
  RefreshCw,
  Speaker,
  AlertTriangle,
  Copy,
  Check,
  Phone,
  PhoneCall,
  PhoneOff,
  Delete,
  X,
  Keyboard,
} from 'lucide-react';
import {
  type AuthSession,
  type CrosspointMode,
  type IntercomState,
  type PanelKeyConfig,
  type PanelProfileId,
  type SecuritySettings,
  type SipState,
  type SystemAudioInputMode,
  crosspointKey,
  formatGainDb,
  isPanelPort,
  MIN_GAIN_DB,
  MAX_GAIN_DB,
} from '../types/intercom';
import { audioEngine } from '../utils/audioUtils';
import type { EndpointDetectionResult } from '../utils/panelDetect';
import {
  type PanelShortcutConfig,
  buildShortcutTargets,
  deduplicateBindings,
  formatShortcutBadge,
  formatShortcutCode,
  generatePresetBindings,
  getKeyActionId,
  isModifierCode,
  loadPanelShortcuts,
  savePanelShortcuts,
} from '../utils/panelShortcuts';

interface VirtualPanelProps {
  state: IntercomState;
  activePanelId: string;
  setActivePanelId: (id: string) => void;
  onSetTalk: (sourceId: string, destId: string, active: boolean) => void;
  onSetCrosspoint: (params: {
    sourceId: string;
    destId: string;
    gainDb?: number;
    muted?: boolean;
    active?: boolean;
    mode?: CrosspointMode;
  }) => void;
  onSetPanelKey: (panelId: string, key: PanelKeyConfig, profileId?: PanelProfileId) => void;
  soundEnabled: boolean;
  setSoundEnabled: (v: boolean) => void;
  opusBitrateKbps: number;
  setOpusBitrateKbps: (v: number) => void;
  micActive: boolean;
  onToggleMic: (deviceId?: string, inputMode?: SystemAudioInputMode) => Promise<void>;
  activeInputLabel?: string;
  outputDeviceId?: string;
  onSetOutputDevice?: (deviceId: string) => Promise<{ ok: boolean; error?: string }>;
  audioError?: string | null;
  connectedAudioPeers: number;
  detectedLocalProfile?: EndpointDetectionResult;
  masterVolumePct?: number;
  onSetMasterVolumePct?: (pct: number) => void;
  sipState?: SipState | null;
  onSipCall?: (number: string, bridgeChannelId?: string, originPanelId?: string) => void;
  onSipHangup?: (callId?: string) => void;
  onSipDtmf?: (callId: string, digit: string) => void;
  onOpenPanelConfig?: () => void;
  externalAuthSession?: AuthSession | null;
  onAuthSessionChange?: (session: AuthSession | null) => void;
  panelOnly?: boolean;
}

export function VirtualPanel({
  state,
  activePanelId,
  setActivePanelId,
  onSetTalk,
  onSetCrosspoint,
  onSetPanelKey,
  soundEnabled,
  setSoundEnabled,
  opusBitrateKbps,
  setOpusBitrateKbps,
  micActive,
  onToggleMic,
  activeInputLabel,
  outputDeviceId = '',
  onSetOutputDevice,
  audioError,
  connectedAudioPeers,
  detectedLocalProfile,
  masterVolumePct = 85,
  onSetMasterVolumePct,
  sipState,
  onSipCall,
  onSipHangup,
  onSipDtmf,
  onOpenPanelConfig,
  externalAuthSession,
  onAuthSessionChange,
  panelOnly = false,
}: VirtualPanelProps) {
  const [formFactor, setFormFactor] = useState<'desktop' | 'mobile'>(
    detectedLocalProfile?.profileId === 'virtual-mobile' ? 'mobile' : 'desktop'
  );
  const [levelMode, setLevelMode] = useState(false);
  const [latchedTargets, setLatchedTargets] = useState<Set<string>>(new Set());
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedInput, setSelectedInput] = useState<string>('');
  const [inputMode, setInputMode] = useState<SystemAudioInputMode>('headset');
  const [refreshingDevices, setRefreshingDevices] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [pgmAudition, setPgmAudition] = useState(false);
  const [sipModalOpen, setSipModalOpen] = useState(false);
  const [sipDialText, setSipDialText] = useState('');
  const [sipBridgeId, setSipBridgeId] = useState('');
  const initAppliedForPanelRef = useRef<string | null>(null);
  const [assignTargetId, setAssignTargetId] = useState<string>('');
  const [smartHoldingId, setSmartHoldingId] = useState<string | null>(null);
  const [smartMomentaryIds, setSmartMomentaryIds] = useState<Set<string>>(new Set());
  const [smartStatusToast, setSmartStatusToast] = useState<Record<string, string>>({});
  const smartDownAtRef = useRef<Record<string, number>>({});
  const smartHoldTimerRef = useRef<Record<string, number>>({});
  const smartTapTimerRef = useRef<Record<string, number>>({});
  const smartLatchedBeforeDownRef = useRef<Record<string, boolean>>({});
  const smartIgnoreNextUpRef = useRef<Record<string, boolean>>({});
  const observedActiveLatchesRef = useRef<Set<string>>(new Set());

  // Configurable per-panel keyboard shortcuts (persisted in localStorage)
  const [shortcutCfg, setShortcutCfg] = useState<PanelShortcutConfig>({
    enabled: false,
    preset: 'numpad',
    bindings: {},
  });
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [capturingActionId, setCapturingActionId] = useState<string | null>(null);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const activeKbHoldRef = useRef<Map<string, () => void>>(new Map());
  const shortcutsLoadedForRef = useRef<string | null>(null);

  // Panel Authentication & Encryption state (Bearer token kept strictly in React memory)
  const [security, setSecurity] = useState<SecuritySettings | null>(null);
  const [transportEncrypted, setTransportEncrypted] = useState(false);
  const [localAuthSession, setLocalAuthSession] = useState<AuthSession | null>(null);
  const authSession = externalAuthSession !== undefined ? externalAuthSession : localAuthSession;
  const setAuthSession = (s: AuthSession | null) => {
    setLocalAuthSession(s);
    onAuthSessionChange?.(s);
  };
  const [showSignIn, setShowSignIn] = useState(false);
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const mediaDiag = useMemo(() => audioEngine.getMediaDevicesDiagnostics(), []);

  const copyDiagnosticText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
    });
  };

  useEffect(() => {
    void fetch('/api/security')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { settings: SecuritySettings; currentTransportEncrypted: boolean } | null) => {
        if (d) {
          setSecurity(d.settings);
          setTransportEncrypted(d.currentTransportEncrypted);
          if (d.settings.requirePanelAuth && !externalAuthSession) setShowSignIn(true);
        }
      })
      .catch(() => undefined);

    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get('invite');
    const panelHint = params.get('panel');
    const userHint = params.get('user');
    if (panelHint) setActivePanelId(panelHint);
    if (userHint) setLoginUser(userHint);

    if (inviteToken) {
      void fetch('/api/auth/verify-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: inviteToken }),
      })
        .then((r) => r.json())
        .then((res: { valid: boolean; panelId?: string; label?: string; usernameHint?: string; reason?: string }) => {
          if (res.valid) {
            if (res.panelId) setActivePanelId(res.panelId);
            if (res.usernameHint) setLoginUser(res.usernameHint);
            setInviteStatus(`Invite verified: ${res.label || res.panelId}. Sign in below to connect securely.`);
            setShowSignIn(true);
          } else {
            setInviteStatus(res.reason || 'Invite link could not be verified.');
          }
        })
        .catch(() => undefined);
    }
  }, [setActivePanelId]);

  const handlePanelLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: loginUser, password: loginPass }),
    });
    const data = (await res.json()) as AuthSession & { error?: string };
    if (!res.ok || !data.token) {
      setLoginError(data.error || 'Sign-in failed.');
      return;
    }
    setAuthSession(data);
    setLoginPass('');
    setShowSignIn(false);
  };

  const handlePanelLogout = async () => {
    if (authSession) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authSession.token}` },
      }).catch(() => undefined);
    }
    setAuthSession(null);
  };

  const authRequiredAndLocked = Boolean(security?.requirePanelAuth && !authSession);

  const panelChannels = useMemo(
    () => state.channels.filter((c) => isPanelPort(c)),
    [state.channels]
  );

  const activeProfileId: PanelProfileId = formFactor === 'mobile' ? 'virtual-mobile' : 'virtual-desktop';
  const activePanel = state.channels.find((c) => c.id === activePanelId) || panelChannels[0];
  const allKeys =
    (activePanel && state.panelProfileLayouts?.[activePanel.id]?.[activeProfileId]) ||
    (activePanel && state.panelLayouts[activePanel.id]) ||
    [];
  const pageCount = Math.max(
    1,
    Math.min(8, (activePanel && state.panelPageCounts?.[activePanel.id]?.[activeProfileId]) || 1)
  );
  const [activePage, setActivePage] = useState(0);
  useEffect(() => {
    setActivePage(0);
  }, [activePanel?.id, activeProfileId]);
  useEffect(() => {
    if (activePage >= pageCount) setActivePage(Math.max(0, pageCount - 1));
  }, [activePage, pageCount]);
  const keys = useMemo(
    () => allKeys.filter((k) => (k.page ?? 0) === activePage),
    [allKeys, activePage]
  );
  const replyRecord = activePanel ? state.replyHistory[activePanel.id] : undefined;

  // Detect whether any IFB crosspoint is actively dimming PGM-1
  const ifbDimmed = useMemo(() => {
    return Object.values(state.crosspoints).some((xp) => xp.mode === 'pgm' && xp.isDimmed);
  }, [state.crosspoints]);

  useEffect(() => {
    audioEngine.updateProgramBedGain(-18, ifbDimmed, -18);
  }, [ifbDimmed]);

  useEffect(() => {
    return () => {
      audioEngine.toggleProgramBed(false);
    };
  }, []);

  // Auto-activate default-talk (latched ON) and default-listen keys once when switching to a panel
  useEffect(() => {
    if (!activePanel || initAppliedForPanelRef.current === activePanel.id) return;
    initAppliedForPanelRef.current = activePanel.id;
    const defaultTalkIds: string[] = [];
    for (const k of keys) {
      if (!k.targetId) continue;
      if (k.action === 'default-talk') {
        defaultTalkIds.push(k.targetId);
        onSetTalk(activePanel.id, k.targetId, true);
      } else if (k.action === 'default-listen' || k.action === 'listen-only') {
        onSetCrosspoint({ sourceId: k.targetId, destId: activePanel.id, muted: false, active: true });
      }
    }
    if (defaultTalkIds.length > 0) {
      setLatchedTargets((prev) => {
        const next = new Set(prev);
        defaultTalkIds.forEach((id) => next.add(id));
        return next;
      });
    }
  }, [activePanel, keys, onSetCrosspoint, onSetTalk]);

  useEffect(() => {
    void audioEngine.listAudioDevices().then((d) => {
      setInputs(d.inputs);
      setOutputs(d.outputs);
    });
  }, [micActive]);

  const handleRefreshAudioDevices = async () => {
    setRefreshingDevices(true);
    try {
      const d = await audioEngine.refreshAudioDevicesWithLabels();
      setInputs(d.inputs);
      setOutputs(d.outputs);
    } finally {
      setRefreshingDevices(false);
    }
  };

  useEffect(() => {
    if (!micActive) {
      setMicLevel(0);
      return;
    }
    const id = window.setInterval(() => setMicLevel(audioEngine.getMicLevel()), 60);
    return () => clearInterval(id);
  }, [micActive]);

  const handleTogglePgmBed = () => {
    const next = !pgmAudition;
    setPgmAudition(next);
    audioEngine.toggleProgramBed(next, -18, ifbDimmed, -18);
  };

  const adjustKeyGain = (targetId: string, delta: number) => {
    if (!activePanel) return;
    const xp = state.crosspoints[crosspointKey(activePanel.id, targetId)];
    const current = xp ? xp.gainDb : 0;
    const next = Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, current + delta));
    onSetCrosspoint({
      sourceId: activePanel.id,
      destId: targetId,
      gainDb: next,
      muted: next <= MIN_GAIN_DB,
    });
    if (soundEnabled) audioEngine.playDetentClick(next);
  };

  // Clear local latch state when switching stations
  useEffect(() => {
    setLatchedTargets(new Set());
    observedActiveLatchesRef.current.clear();
  }, [activePanelId]);

  // Drop stale local latches once a previously active crosspoint is deactivated/cleared remotely
  useEffect(() => {
    if (!activePanelId || latchedTargets.size === 0) return;
    let changed = false;
    const next = new Set(latchedTargets);
    for (const targetId of latchedTargets) {
      const xp = state.crosspoints[crosspointKey(activePanelId, targetId)];
      if (xp?.active) {
        observedActiveLatchesRef.current.add(targetId);
      } else if (observedActiveLatchesRef.current.has(targetId)) {
        next.delete(targetId);
        observedActiveLatchesRef.current.delete(targetId);
        changed = true;
      }
    }
    if (changed) setLatchedTargets(next);
  }, [activePanelId, latchedTargets, state.crosspoints]);

  const handleLatchToggle = (targetId: string) => {
    if (!activePanel) return;
    const next = new Set(latchedTargets);
    const xp = state.crosspoints[crosspointKey(activePanel.id, targetId)];
    if (next.has(targetId)) {
      next.delete(targetId);
      observedActiveLatchesRef.current.delete(targetId);
      onSetTalk(activePanel.id, targetId, false);
    } else {
      next.add(targetId);
      onSetTalk(activePanel.id, targetId, true);
      if (xp?.muted) flashSmartStatus(targetId, 'TX muted in Matrix');
    }
    setLatchedTargets(next);
  };

  const flashSmartStatus = (targetId: string, label: string) => {
    setSmartStatusToast((prev) => ({ ...prev, [targetId]: label }));
    window.setTimeout(() => {
      setSmartStatusToast((prev) => {
        if (prev[targetId] !== label) return prev;
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
    }, 1100);
  };

  const toggleListenOnKey = (k: PanelKeyConfig, targetId: string) => {
    if (!activePanel) return;
    const revXp = state.crosspoints[crosspointKey(targetId, activePanel.id)];
    const currentlyListening = revXp
      ? !revXp.muted && Boolean(revXp.active || revXp.mode === 'pgm')
      : Boolean(k.listenActive);
    const nextListen = !currentlyListening;
    const nextMuted = !nextListen;
    // Listening always routes the opposite crosspoint: target -> this panel
    // (for panel sources e.g. DIR listens to PROD => PROD -> DIR; for 4-wire ports => 4W -> DIR)
    onSetCrosspoint({
      sourceId: targetId,
      destId: activePanel.id,
      muted: nextMuted,
      active: nextListen,
    });
    onSetPanelKey(
      activePanel.id,
      { ...k, listenActive: nextListen },
      activeProfileId
    );
    flashSmartStatus(targetId, nextListen ? 'Listen On' : 'Listen Off');
  };

  const getIncomingTally = (targetId: string): { active: boolean; callers: string[] } => {
    if (!activePanel) return { active: false, callers: [] };
    const callers: string[] = [];
    const directXp = state.crosspoints[crosspointKey(targetId, activePanel.id)];
    const targetCh = state.channels.find((c) => c.id === targetId);
    if (directXp?.active && !directXp.muted && directXp.mode !== 'pgm') {
      callers.push(targetCh?.label || targetId.toUpperCase());
    }
    if (targetCh && (targetCh.type === 'partyline' || targetCh.type === 'group')) {
      for (const xp of Object.values(state.crosspoints)) {
        if (xp.destId === targetId && xp.sourceId !== activePanel.id && xp.active && !xp.muted && xp.mode !== 'pgm') {
          const caller = state.channels.find((c) => c.id === xp.sourceId);
          const lbl = caller?.label || xp.sourceId.toUpperCase();
          if (!callers.includes(lbl)) callers.push(lbl);
        }
      }
    }
    return { active: callers.length > 0, callers };
  };

  const handleSmartDown = (targetId: string) => {
    if (!activePanel) return;
    if (smartDownAtRef.current[targetId]) return; // guard duplicate touch/mouse events
    const isAlreadyLatched = latchedTargets.has(targetId);
    smartDownAtRef.current[targetId] = Date.now();
    smartLatchedBeforeDownRef.current[targetId] = isAlreadyLatched;
    smartIgnoreNextUpRef.current[targetId] = false;
    setSmartHoldingId(targetId);

    // Start talking immediately for zero-lag momentary response
    if (!isAlreadyLatched) {
      onSetTalk(activePanel.id, targetId, true);
    }

    // Mark >1s threshold as momentary talk
    if (smartHoldTimerRef.current[targetId]) clearTimeout(smartHoldTimerRef.current[targetId]);
    smartHoldTimerRef.current[targetId] = window.setTimeout(() => {
      setSmartMomentaryIds((prev) => new Set(prev).add(targetId));
      flashSmartStatus(targetId, 'Momentary');
    }, 1000);
  };

  const handleSmartUp = (k: PanelKeyConfig, targetId: string) => {
    if (!activePanel) return;
    const downAt = smartDownAtRef.current[targetId];
    if (!downAt || smartIgnoreNextUpRef.current[targetId]) return;
    delete smartDownAtRef.current[targetId];
    setSmartHoldingId((cur) => (cur === targetId ? null : cur));
    if (smartHoldTimerRef.current[targetId]) {
      clearTimeout(smartHoldTimerRef.current[targetId]);
      delete smartHoldTimerRef.current[targetId];
    }

    const durationMs = Date.now() - downAt;
    if (durationMs >= 1000) {
      // Hold > 1s -> Momentary: release stops talking & clears latch
      setSmartMomentaryIds((prev) => {
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
      setLatchedTargets((prev) => {
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
      onSetTalk(activePanel.id, targetId, false);
      return;
    }

    // Short tap (< 1s): detect double-tap (280 ms window) vs single-tap
    if (smartTapTimerRef.current[targetId]) {
      clearTimeout(smartTapTimerRef.current[targetId]);
      delete smartTapTimerRef.current[targetId];
      // Double tap -> toggle LISTEN, cancel talk/latch
      setLatchedTargets((prev) => {
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
      onSetTalk(activePanel.id, targetId, false);
      toggleListenOnKey(k, targetId);
      return;
    }

    // First tap: wait 280ms to see if a second tap arrives
    const wasLatched = Boolean(smartLatchedBeforeDownRef.current[targetId]);
    smartTapTimerRef.current[targetId] = window.setTimeout(() => {
      delete smartTapTimerRef.current[targetId];
      if (wasLatched) {
        setLatchedTargets((prev) => {
          const next = new Set(prev);
          next.delete(targetId);
          return next;
        });
        onSetTalk(activePanel.id, targetId, false);
        flashSmartStatus(targetId, 'Unlatched');
      } else {
        setLatchedTargets((prev) => new Set(prev).add(targetId));
        onSetTalk(activePanel.id, targetId, true);
        flashSmartStatus(targetId, 'Latched');
      }
    }, 280);
  };

  useEffect(() => {
    return () => {
      Object.values(smartHoldTimerRef.current).forEach((t) => clearTimeout(t));
      Object.values(smartTapTimerRef.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  const handleAddKeyToPanel = () => {
    if (!activePanel || !assignTargetId) return;
    const nextSlot = keys.length > 0 ? Math.max(...keys.map((k) => k.slot)) + 1 : 0;
    onSetPanelKey(
      activePanel.id,
      {
        slot: nextSlot,
        targetId: assignTargetId,
        mode: 'both',
        action: 'channel',
        listenActive: true,
      },
      activeProfileId
    );
    setAssignTargetId('');
  };

  const handleSimulateIncomingCall = () => {
    if (!activePanel) return;
    const other = state.channels.find((c) => c.id !== activePanel.id && c.type !== 'program' && c.type !== 'ifb');
    if (!other) return;
    onSetTalk(other.id, activePanel.id, true);
    window.setTimeout(() => onSetTalk(other.id, activePanel.id, false), 1400);
  };

  const shortcutTargets = useMemo(
    () => buildShortcutTargets(keys, state.channels),
    [keys, state.channels]
  );

  // Reverse map: KeyboardEvent.code -> actionId (guaranteed unique)
  const codeToActionId = useMemo(() => {
    const map = new Map<string, string>();
    for (const [actionId, code] of Object.entries(shortcutCfg.bindings)) {
      if (code && !map.has(code)) map.set(code, actionId);
    }
    return map;
  }, [shortcutCfg.bindings]);

  // Load shortcuts whenever the active panel changes
  useEffect(() => {
    if (!activePanel) return;
    if (shortcutsLoadedForRef.current === activePanel.id) return;
    shortcutsLoadedForRef.current = activePanel.id;
    setShortcutCfg(loadPanelShortcuts(activePanel.id, shortcutTargets));
    setCapturingActionId(null);
    setShortcutError(null);
  }, [activePanel, shortcutTargets]);

  const updateShortcutCfg = (next: PanelShortcutConfig) => {
    const clean: PanelShortcutConfig = {
      enabled: next.enabled,
      preset: next.preset,
      bindings: deduplicateBindings(next.bindings),
    };
    setShortcutCfg(clean);
    if (activePanel) savePanelShortcuts(activePanel.id, clean);
  };

  const applyShortcutPreset = (preset: 'numpad' | 'first-char') => {
    setShortcutError(null);
    setCapturingActionId(null);
    updateShortcutCfg({
      ...shortcutCfg,
      preset,
      bindings: generatePresetBindings(preset, shortcutTargets),
    });
  };

  const clearAllShortcuts = () => {
    setShortcutError(null);
    setCapturingActionId(null);
    updateShortcutCfg({
      ...shortcutCfg,
      preset: 'custom',
      bindings: {},
    });
  };

  // Key capture mode inside Keyboard Shortcuts modal (strict duplicate rejection)
  useEffect(() => {
    if (!shortcutsModalOpen || !capturingActionId) return;
    const onCaptureKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturingActionId(null);
        setShortcutError(null);
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        const nextBindings = { ...shortcutCfg.bindings };
        delete nextBindings[capturingActionId];
        updateShortcutCfg({ ...shortcutCfg, preset: 'custom', bindings: nextBindings });
        setCapturingActionId(null);
        setShortcutError(null);
        return;
      }
      if (isModifierCode(e.code)) return;

      const existingOwner = Object.entries(shortcutCfg.bindings).find(
        ([aid, code]) => code === e.code && aid !== capturingActionId
      );
      if (existingOwner) {
        const ownerItem = shortcutTargets.find((t) => t.actionId === existingOwner[0]);
        const ownerName = ownerItem ? ownerItem.label : existingOwner[0];
        setShortcutError(
          `"${formatShortcutCode(e.code)}" is already assigned to ${ownerName}. Choose a different key or clear it first.`
        );
        return;
      }

      updateShortcutCfg({
        ...shortcutCfg,
        preset: 'custom',
        bindings: { ...shortcutCfg.bindings, [capturingActionId]: e.code },
      });
      setCapturingActionId(null);
      setShortcutError(null);
    };
    window.addEventListener('keydown', onCaptureKey, true);
    return () => window.removeEventListener('keydown', onCaptureKey, true);
  });

  // Live keyboard shortcut execution (PTT hold, Latch toggle, Listen-Only, Vol +/-, Reply, Level, Mic)
  useEffect(() => {
    if (!activePanel || !shortcutCfg.enabled || shortcutsModalOpen || capturingActionId || sipModalOpen || authRequiredAndLocked) {
      if (activeKbHoldRef.current.size > 0) {
        activeKbHoldRef.current.forEach((release) => release());
        activeKbHoldRef.current.clear();
      }
      return;
    }

    const isEditableElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      return el.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (isEditableElement(e.target)) return;
      const actionId = codeToActionId.get(e.code);
      if (!actionId) return;

      e.preventDefault();

      if (actionId === 'builtin:level-mode') {
        setLevelMode((v) => !v);
        return;
      }
      if (actionId === 'builtin:mic-toggle') {
        void onToggleMic(selectedInput || undefined, inputMode);
        return;
      }
      if (actionId === 'builtin:reply') {
        if (!replyRecord) return;
        const callerId = replyRecord.lastCallerId;
        onSetTalk(activePanel.id, callerId, true);
        activeKbHoldRef.current.set(e.code, () => onSetTalk(activePanel.id, callerId, false));
        return;
      }

      const item = shortcutTargets.find((t) => t.actionId === actionId);
      if (!item || !item.keyConfig) return;
      const k = item.keyConfig;
      const act = k.action ?? (k.targetId ? 'channel' : 'empty');

      if (act === 'volume-up' || act === 'volume-down') {
        const delta = act === 'volume-up' ? 5 : -5;
        onSetMasterVolumePct?.(Math.max(0, Math.min(100, masterVolumePct + delta)));
        return;
      }
      if (act === 'sip-dial') {
        if (k.sipNumber && onSipCall) {
          onSipCall(k.sipNumber, activePanel.id, activePanel.id);
        } else {
          setSipBridgeId(activePanel.id);
          setSipModalOpen(true);
        }
        return;
      }
      if (!k.targetId) return;
      const tid = k.targetId;

      if (act === 'listen-only') {
        toggleListenOnKey(k, tid);
        return;
      }
      if (act === 'default-talk' || k.mode === 'latch') {
        handleLatchToggle(tid);
        return;
      }
      if (k.mode === 'smart') {
        handleSmartDown(tid);
        activeKbHoldRef.current.set(e.code, () => handleSmartUp(k, tid));
        return;
      }
      // Momentary / Both / Default-Listen -> crisp hold-to-talk from keyboard
      onSetTalk(activePanel.id, tid, true);
      activeKbHoldRef.current.set(e.code, () => onSetTalk(activePanel.id, tid, false));
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const release = activeKbHoldRef.current.get(e.code);
      if (release) {
        activeKbHoldRef.current.delete(e.code);
        release();
      }
    };

    const onBlur = () => {
      activeKbHoldRef.current.forEach((release) => release());
      activeKbHoldRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  });

  const isReplying = Boolean(
    activePanel &&
      replyRecord &&
      state.crosspoints[crosspointKey(activePanel.id, replyRecord.lastCallerId)]?.active
  );

  if (!activePanel) return null;

  return (
    <div className="flex flex-col gap-5">
      {/* Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#8e99a8]">Panel Station</span>
            <select
              value={activePanel.id}
              onChange={(e) => setActivePanelId(e.target.value)}
              className="bg-[#12161b] border border-[#2b333e] rounded-md px-3 py-1.5 text-xs font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            >
              {panelChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} — {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#12161b] border border-[#232a33] rounded-md">
            <button
              onClick={() => setFormFactor('desktop')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                formFactor === 'desktop' ? 'bg-[#232a33] text-[#f3f6fa]' : 'text-[#8e99a8] hover:text-[#e6ecf2]'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              Desktop (PC/Mac/Linux)
            </button>
            <button
              onClick={() => setFormFactor('mobile')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                formFactor === 'mobile' ? 'bg-[#232a33] text-[#f3f6fa]' : 'text-[#8e99a8] hover:text-[#e6ecf2]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Mobile (iOS/Android)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onSetMasterVolumePct && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-[#2b333e] bg-[#12161b] text-xs">
              <button
                type="button"
                onClick={() => onSetMasterVolumePct(masterVolumePct > 0 ? 0 : 85)}
                className="text-[#cbd5e1] hover:text-[#f59e0b] cursor-pointer"
                title="Mute / Unmute Master Output Volume"
              >
                {masterVolumePct > 0 ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#f59e0b]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-[#ef4444]" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={masterVolumePct}
                onChange={(e) => onSetMasterVolumePct(Number(e.target.value))}
                className="w-20 accent-[#f59e0b] cursor-pointer"
                aria-label="Master Volume"
              />
              <span className="font-mono text-[10px] tabular-nums text-[#e6ecf2] w-7 text-right">
                {masterVolumePct}%
              </span>
            </div>
          )}

          <button
            onClick={() => setLevelMode((v) => !v)}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              levelMode
                ? 'bg-[#eab308]/15 border-[#eab308] text-[#fde047]'
                : 'bg-[#12161b] border-[#2b333e] text-[#cbd5e1] hover:border-[#4b5563]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            {levelMode ? 'Level Mode On' : 'Level Mode'}
          </button>

          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[#2b333e] bg-[#12161b] text-[#cbd5e1] hover:border-[#4b5563] transition-colors cursor-pointer"
            title="Toggle console chime and detent audio"
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#22c55e]" /> : <VolumeX className="w-3.5 h-3.5 text-[#64748b]" />}
            Audio Cue
          </button>

          <button
            type="button"
            onClick={() => {
              setShortcutError(null);
              setCapturingActionId(null);
              setShortcutsModalOpen(true);
            }}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              shortcutCfg.enabled
                ? 'bg-[#38bdf8]/12 border-[#38bdf8]/70 text-[#bae6fd]'
                : 'bg-[#12161b] border-[#2b333e] text-[#cbd5e1] hover:border-[#4b5563]'
            }`}
            title="Configure keyboard shortcuts (Numpad or First-Character presets, or turn off)"
          >
            <Keyboard className="w-3.5 h-3.5" />
            {shortcutCfg.enabled ? 'Keys On' : 'Keys Off'}
          </button>

          {onOpenPanelConfig && !panelOnly && (
            <button
              onClick={onOpenPanelConfig}
              className="px-3 py-2 text-xs font-medium rounded-md border border-[#2b333e] bg-[#12161b] text-[#cbd5e1] hover:border-[#f59e0b] hover:text-[#f8fafc] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Configure Layout
            </button>
          )}
        </div>
      </div>

      {/* Security, Encryption & Optional Sign-In Strip */}
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg px-4 py-3 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#86efac]">
              <Lock className="w-3.5 h-3.5" />
              {transportEncrypted || window.location.protocol === 'https:'
                ? 'TLS/WSS + DTLS-SRTP Opus'
                : 'DTLS-SRTP Opus (Local HTTP)'}
            </span>
            <span aria-hidden="true" className="text-[#334155]">·</span>
            {authSession ? (
              <span className="inline-flex items-center gap-1.5 text-[#cbd5e1]">
                <Lock className="w-3.5 h-3.5 text-[#22c55e]" />
                Signed in as <strong className="font-mono text-[#f8fafc]">{authSession.user.username}</strong>
                <span className="font-mono text-[10px] uppercase text-[#fde047]">({authSession.user.role})</span>
              </span>
            ) : (
              <span className="text-[#94a3b8]">
                {security?.requirePanelAuth ? 'Sign-in required for this panel' : 'Open local session (authentication optional)'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {authSession ? (
              <button
                onClick={() => void handlePanelLogout()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#cbd5e1] hover:border-[#f43f5e]/60 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            ) : (
              <button
                onClick={() => setShowSignIn((v) => !v)}
                className="px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#f3f6fa] hover:border-[#f59e0b] cursor-pointer"
              >
                {showSignIn ? 'Hide Sign-In' : 'Panel Sign-In'}
              </button>
            )}
          </div>
        </div>

        {inviteStatus && (
          <div className="text-[11px] font-mono text-[#7dd3fc] border-t border-[#232a33] pt-2">
            {inviteStatus}
          </div>
        )}

        {(showSignIn || authRequiredAndLocked) && !authSession && (
          <form onSubmit={(e) => void handlePanelLogin(e)} className="border-t border-[#232a33] pt-3 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              Username
              <input
                type="text"
                required
                value={loginUser}
                onChange={(e) => setLoginUser(e.target.value)}
                placeholder="operator"
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-3 py-1.5 text-xs font-mono text-[#f3f6fa] w-[170px]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-[#94a3b8]">
              Password
              <input
                type="password"
                required
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                placeholder="••••••••"
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-3 py-1.5 text-xs text-[#f3f6fa] w-[170px]"
              />
            </label>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] cursor-pointer"
            >
              Sign In
            </button>
            {loginError && <span className="text-xs text-[#fca5a5]">{loginError}</span>}
          </form>
        )}
      </div>

      {authRequiredAndLocked ? (
        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-10 text-center text-xs text-[#8e99a8]">
          Enter your panel username and password above to unlock audio and talk keys for <span className="font-mono text-[#f3f6fa]">{activePanel.label}</span>.
        </div>
      ) : (
        <>
      {/* System Audio / Headset & Opus Configuration Bar */}
      <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-4 flex flex-col gap-3.5">
        <div className="grid grid-cols-1 xl:grid-cols-[1.3fr_1fr_auto] gap-3.5 items-center">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => void onToggleMic(selectedInput || undefined, inputMode)}
              className={`flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                micActive
                  ? 'bg-[#ef4444]/15 border-[#ef4444] text-[#fca5a5]'
                  : 'bg-[#181d24] border-[#2b333e] text-[#e6ecf2] hover:border-[#4b5563]'
              }`}
            >
              {micActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
              {micActive
                ? inputMode === 'system-capture'
                  ? 'System Audio Live'
                  : inputMode === 'system-device'
                  ? 'System Device Live'
                  : 'Live Opus Mic On'
                : inputMode === 'system-capture'
                ? 'Capture System Audio'
                : inputMode === 'system-device'
                ? 'Enable System Audio'
                : 'Enable Mic / Headset'}
            </button>

            <div className="flex items-center gap-2 min-w-[110px]">
              <div className="w-20 h-2 bg-[#0b0e11] border border-[#232a33] rounded-sm overflow-hidden">
                <div
                  className="h-full bg-[#22c55e] transition-all duration-75"
                  style={{ width: `${Math.round(micLevel * 100)}%` }}
                />
              </div>
              <span className="font-mono text-[10px] text-[#8e99a8] tabular-nums truncate max-w-[150px]">
                {micActive ? (activeInputLabel || `${connectedAudioPeers} peers`) : 'Idle'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Headphones className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span className="text-[#8e99a8]">Opus</span>
              <select
                value={opusBitrateKbps}
                onChange={(e) => setOpusBitrateKbps(Number(e.target.value))}
                className="bg-[#0b0e11] border border-[#2b333e] rounded px-2 py-1 text-xs font-mono text-[#e6ecf2]"
              >
                <option value={16}>16 kbps (Low BW)</option>
                <option value={24}>24 kbps (Mobile)</option>
                <option value={32}>32 kbps (Broadcast)</option>
                <option value={64}>64 kbps (Wideband)</option>
              </select>
            </div>

            <button
              onClick={handleTogglePgmBed}
              className={`px-3 py-1.5 rounded border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                pgmAudition
                  ? ifbDimmed
                    ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#7dd3fc]'
                    : 'bg-[#a78bfa]/15 border-[#a78bfa] text-[#ddd6fe]'
                  : 'bg-[#0b0e11] border-[#2b333e] text-[#94a3b8] hover:text-[#e6ecf2]'
              }`}
            >
              {pgmAudition ? (ifbDimmed ? 'PGM (Dimmed -18 dB)' : 'PGM Audition On') : 'Audition IFB'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRefreshAudioDevices()}
              disabled={refreshingDevices}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#cbd5e1] border border-[#2b333e] bg-[#0b0e11] hover:border-[#f59e0b] rounded-md whitespace-nowrap cursor-pointer"
              title="Refresh available PC/Mac/Linux audio inputs and outputs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingDevices ? 'animate-spin' : ''}`} />
              Refresh Audio
            </button>
            <button
              onClick={handleSimulateIncomingCall}
              className="px-3 py-1.5 text-xs text-[#cbd5e1] border border-[#2b333e] bg-[#0b0e11] hover:border-[#f43f5e]/60 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              Test Call
            </button>
          </div>
        </div>

        {/* PC / Mac / Linux System Audio Input & Output Device Selection */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-[#1e252e] text-xs">
          <label className="flex flex-col gap-1 text-[#94a3b8]">
            <span>Audio Input Mode (PC/Mac/Linux)</span>
            <select
              value={inputMode}
              onChange={(e) => setInputMode(e.target.value as SystemAudioInputMode)}
              className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-2.5 py-2 text-xs text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            >
              <option value="headset">USB Headset / Microphone (AEC optional)</option>
              <option value="system-device">System Audio Device (Line-In / Loopback / Monitor)</option>
              <option value="system-capture">OS System Audio Capture (App / Desktop Audio)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[#94a3b8]">
            <span>{inputMode === 'system-capture' ? 'System Capture Source' : 'Input Device Selection'}</span>
            {inputMode === 'system-capture' ? (
              <div className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-2.5 py-2 text-[11px] text-[#7dd3fc]">
                Uses browser OS audio picker (tick “Share system audio”)
              </div>
            ) : (
              <select
                value={selectedInput}
                onChange={(e) => setSelectedInput(e.target.value)}
                className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-2.5 py-2 text-xs text-[#f3f6fa] truncate focus:outline-none focus:border-[#f59e0b]"
              >
                <option value="">
                  {inputMode === 'system-device' ? 'Default System Audio Input' : 'Default Mic / USB Headset'}
                </option>
                {inputs.map((dev, idx) => (
                  <option key={dev.deviceId || idx} value={dev.deviceId}>
                    {dev.label || `Audio Input ${idx + 1} (click Refresh Audio)`}
                  </option>
                ))}
              </select>
            )}
          </label>

          <label className="flex flex-col gap-1 text-[#94a3b8]">
            <span className="flex items-center gap-1.5">
              <Speaker className="w-3.5 h-3.5 text-[#22c55e]" />
              System Audio Output (Speakers / Headset)
            </span>
            <select
              value={outputDeviceId}
              onChange={(e) => void onSetOutputDevice?.(e.target.value)}
              className="bg-[#0b0e11] border border-[#2b333e] rounded-md px-2.5 py-2 text-xs text-[#f3f6fa] truncate focus:outline-none focus:border-[#f59e0b]"
            >
              <option value="">System Default Output</option>
              {outputs.map((dev, idx) => (
                <option key={dev.deviceId || idx} value={dev.deviceId}>
                  {dev.label || `Audio Output ${idx + 1} (click Refresh Audio)`}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!mediaDiag.available && (
          <div className="text-[11px] text-[#fde68a] bg-[#241c0d] border border-[#92400e] rounded-md p-3 flex flex-col gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#f59e0b] shrink-0 mt-0.5" />
              <div className="flex flex-col gap-1">
                <div className="font-semibold text-[#fef3c7]">
                  Microphone / Audio API unavailable in this browser context
                </div>
                <div className="text-[#fcd34d]/90 leading-relaxed">{mediaDiag.reason}</div>
              </div>
            </div>
            {!mediaDiag.isSecureContext && mediaDiag.protocol === 'http:' && (
              <div className="flex flex-col gap-1.5 pl-6 text-[#e6ecf2]">
                <div>
                  1. Preferred: access this panel over <span className="font-mono text-[#7dd3fc]">https://</span> (TLS reverse proxy / tunnel) or{' '}
                  <span className="font-mono text-[#7dd3fc]">http://localhost:{window.location.port || '3080'}</span>.
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span>2. Quick LAN workaround in Windows Edge / Chrome — open flag:</span>
                  <button
                    type="button"
                    onClick={() => copyDiagnosticText('edge', 'edge://flags/#unsafely-treat-insecure-origin-as-secure')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0b0e11] border border-[#475569] font-mono text-[10px] hover:border-[#f59e0b] cursor-pointer"
                  >
                    {copiedKey === 'edge' ? <Check className="w-3 h-3 text-[#22c55e]" /> : <Copy className="w-3 h-3" />}
                    edge://flags
                  </button>
                  <button
                    type="button"
                    onClick={() => copyDiagnosticText('chrome', 'chrome://flags/#unsafely-treat-insecure-origin-as-secure')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0b0e11] border border-[#475569] font-mono text-[10px] hover:border-[#f59e0b] cursor-pointer"
                  >
                    {copiedKey === 'chrome' ? <Check className="w-3 h-3 text-[#22c55e]" /> : <Copy className="w-3 h-3" />}
                    chrome://flags
                  </button>
                  <button
                    type="button"
                    onClick={() => copyDiagnosticText('origin', mediaDiag.origin)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0b0e11] border border-[#475569] font-mono text-[10px] text-[#7dd3fc] hover:border-[#f59e0b] cursor-pointer"
                  >
                    {copiedKey === 'origin' ? <Check className="w-3 h-3 text-[#22c55e]" /> : <Copy className="w-3 h-3" />}
                    Copy {mediaDiag.origin}
                  </button>
                </div>
                <div className="text-[10px] text-[#fcd34d]/80">
                  Enable the flag, paste <span className="font-mono">{mediaDiag.origin}</span> into the text box, and click Relaunch.
                </div>
              </div>
            )}
          </div>
        )}

        {audioError && (
          <div className="text-[11px] text-[#fca5a5] bg-[#2a1518] border border-[#7f1d1d] rounded px-3 py-2">
            {audioError}
          </div>
        )}
      </div>

      {/* Hardware-Inspired Panel Chassis */}
      {formFactor === 'desktop' ? (
        <div className="bg-[#12161b] border border-[#2b333e] rounded-lg p-5">
          {/* Top Panel Rail */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4 mb-5">
            <div className="flex items-center gap-4">
              <div>
                <div className="font-display text-base font-semibold text-[#f3f6fa]">
                  {activePanel.label} Keypanel
                </div>
                <div className="text-xs text-[#8e99a8]">
                  {activePanel.name} · {activePanel.transport === 'aes67' ? 'AES67 L24/48kHz' : `Opus ${opusBitrateKbps} kbps / 20ms FEC`}
                </div>
              </div>
            </div>

            {/* Dedicated REPLY Button */}
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-[11px] text-[#8e99a8]">Last Caller</div>
                <div className="font-mono text-xs font-semibold text-[#fda4af]">
                  {replyRecord ? `${replyRecord.lastCallerLabel} (${replyRecord.lastCallerName})` : 'No recent call'}
                </div>
              </div>

              <button
                type="button"
                disabled={!replyRecord}
                aria-pressed={isReplying}
                onPointerDown={(e) => {
                  if (!replyRecord || (e.pointerType === 'mouse' && e.button !== 0)) return;
                  e.preventDefault();
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore capture failure
                  }
                  onSetTalk(activePanel.id, replyRecord.lastCallerId, true);
                }}
                onPointerUp={(e) => {
                  try {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  } catch {
                    // ignore capture failure
                  }
                  if (replyRecord) onSetTalk(activePanel.id, replyRecord.lastCallerId, false);
                }}
                onPointerCancel={() => {
                  if (replyRecord) onSetTalk(activePanel.id, replyRecord.lastCallerId, false);
                }}
                className={`flex items-center gap-2 px-5 py-3 rounded-md border font-display text-xs font-semibold transition-colors whitespace-nowrap select-none touch-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isReplying
                    ? 'bg-[#f43f5e] border-[#f43f5e] text-white'
                    : replyRecord
                    ? 'bg-[#3b121c] border-[#f43f5e] text-[#fecdd3] hover:bg-[#4d1725]'
                    : 'bg-[#0b0e11] border-[#232a33] text-[#64748b]'
                }`}
              >
                <CornerUpLeft className="w-4 h-4" />
                {isReplying ? `Replying to ${replyRecord?.lastCallerLabel}` : 'Reply'}
                {shortcutCfg.enabled && shortcutCfg.bindings['builtin:reply'] && (
                  <kbd className="ml-1 px-1.5 py-0.5 rounded border border-[#f43f5e]/50 bg-black/30 font-mono text-[10px] leading-none text-[#fecdd3]">
                    {formatShortcutBadge(shortcutCfg.bindings['builtin:reply'])}
                  </kbd>
                )}
              </button>
            </div>
          </div>

          {/* Permanent Speak/Listen indicators & Multi-Page Tabs */}
          {((activePanel.permanentSpeakIds?.length || 0) > 0 ||
            (activePanel.permanentListenIds?.length || 0) > 0 ||
            pageCount > 1) && (
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-[#1e252e]">
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
                {(activePanel.permanentSpeakIds || []).map((id) => {
                  const ch = state.channels.find((c) => c.id === id);
                  return (
                    <span key={`ps-${id}`} className="px-2 py-0.5 rounded border border-[#ef4444]/60 bg-[#2a1215] text-[#fca5a5]">
                      PERM TALK · {ch?.label || id}
                    </span>
                  );
                })}
                {(activePanel.permanentListenIds || []).map((id) => {
                  const ch = state.channels.find((c) => c.id === id);
                  return (
                    <span key={`pl-${id}`} className="px-2 py-0.5 rounded border border-[#22c55e]/60 bg-[#0c2317] text-[#86efac]">
                      PERM LISTEN · {ch?.label || id}
                    </span>
                  );
                })}
              </div>
              {pageCount > 1 && (
                <div className="flex items-center gap-1.5">
                  {Array.from({ length: pageCount }).map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActivePage(idx)}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                        activePage === idx
                          ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#fde68a] font-semibold'
                          : 'bg-[#0b0e11] border-[#232a33] text-[#94a3b8] hover:text-[#f8fafc]'
                      }`}
                    >
                      PG {idx + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* OLED Key Grid (Riedel RSP-1216HL style) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
            {keys.map((k) => {
              const action = k.action ?? (k.targetId ? 'channel' : 'empty');
              if (action === 'page-prev' || action === 'page-next') {
                const delta = action === 'page-next' ? 1 : -1;
                return (
                  <button
                    key={`sys-${k.slot}`}
                    type="button"
                    onClick={() => setActivePage((p) => (p + delta + pageCount) % pageCount)}
                    className="relative flex flex-col items-center justify-center gap-2 rounded-md border border-[#38bdf8]/60 bg-[#0d2231] hover:bg-[#123045] p-4 cursor-pointer text-[#bae6fd]"
                  >
                    <div className="font-mono text-sm font-bold">
                      {k.customLabel || (action === 'page-next' ? 'PAGE +' : 'PAGE -')}
                    </div>
                    <div className="font-mono text-[11px] opacity-80">
                      Page {activePage + 1} / {pageCount}
                    </div>
                  </button>
                );
              }
              if (action === 'volume-up' || action === 'volume-down') {
                const delta = action === 'volume-up' ? 5 : -5;
                const scBadge = shortcutCfg.enabled ? formatShortcutBadge(shortcutCfg.bindings[getKeyActionId(k)]) : '';
                return (
                  <button
                    key={`sys-${k.slot}`}
                    type="button"
                    onClick={() => onSetMasterVolumePct?.(Math.max(0, Math.min(100, masterVolumePct + delta)))}
                    className="relative flex flex-col items-center justify-center gap-2 rounded-md border border-[#f59e0b]/60 bg-[#241b09] hover:bg-[#33250c] p-4 cursor-pointer"
                  >
                    {scBadge && (
                      <kbd className="absolute top-2 right-2 px-1.5 py-0.5 rounded border border-[#f59e0b]/50 bg-[#0b0e11] font-mono text-[10px] leading-none text-[#fde047]">
                        {scBadge}
                      </kbd>
                    )}
                    <Volume2 className="w-5 h-5 text-[#f59e0b]" />
                    <div className="font-mono text-sm font-bold text-[#fef3c7]">
                      {k.customLabel || (action === 'volume-up' ? 'VOL +' : 'VOL -')}
                    </div>
                    <div className="font-mono text-[11px] text-[#fbbf24] tabular-nums">
                      Master {masterVolumePct}%
                    </div>
                  </button>
                );
              }
              if (action === 'sip-dial') {
                const activeCount = sipState?.activeCalls?.length || 0;
                const scBadge = shortcutCfg.enabled ? formatShortcutBadge(shortcutCfg.bindings[getKeyActionId(k)]) : '';
                return (
                  <button
                    key={`sys-${k.slot}`}
                    type="button"
                    onClick={() => {
                      if (k.sipNumber && onSipCall) {
                        onSipCall(k.sipNumber, activePanel.id, activePanel.id);
                      } else {
                        setSipBridgeId(activePanel.id);
                        setSipModalOpen(true);
                      }
                    }}
                    className={`relative flex flex-col items-center justify-center gap-2 rounded-md border p-4 cursor-pointer ${
                      activeCount > 0
                        ? 'border-[#22c55e] bg-[#0c2317] text-[#86efac]'
                        : 'border-[#38bdf8]/70 bg-[#0d2231] hover:bg-[#123045] text-[#bae6fd]'
                    }`}
                  >
                    {scBadge && (
                      <kbd className="absolute top-2 right-2 px-1.5 py-0.5 rounded border border-[#38bdf8]/50 bg-[#0b0e11] font-mono text-[10px] leading-none text-[#bae6fd]">
                        {scBadge}
                      </kbd>
                    )}
                    <Phone className="w-5 h-5" />
                    <div className="font-mono text-sm font-bold">
                      {k.customLabel || (k.sipNumber ? `DIAL ${k.sipNumber}` : 'SIP DIAL')}
                    </div>
                    <div className="font-mono text-[10px] opacity-80">
                      {k.sipNumber || (activeCount > 0 ? `${activeCount} active call(s)` : 'Open keypad')}
                    </div>
                  </button>
                );
              }
              const isChannelAction =
                action === 'channel' ||
                action === 'listen-only' ||
                action === 'default-talk' ||
                action === 'default-listen';
              if (!isChannelAction) {
                return null;
              }
              const effectiveMode = action === 'listen-only' ? 'listen-only' : action === 'default-talk' ? 'latch' : k.mode;
              const target = state.channels.find((c) => c.id === k.targetId);
              if (!target) return null;
              const xp = state.crosspoints[crosspointKey(activePanel.id, target.id)];
              const revXp = state.crosspoints[crosspointKey(target.id, activePanel.id)];
              const incoming = getIncomingTally(target.id);
              const isTalking = Boolean(xp?.active && xp?.mode !== 'pgm');
              const isMutedTx = Boolean(xp?.muted);
              const isLatched = Boolean(latchedTargets.has(target.id) && (isTalking || !observedActiveLatchesRef.current.has(target.id)));
              const isSmartHolding = smartHoldingId === target.id;
              const isSmartMomentary = smartMomentaryIds.has(target.id);
              const smartToast = smartStatusToast[target.id];
              const isListening = revXp ? !revXp.muted && Boolean(revXp.active || revXp.mode === 'pgm') : k.listenActive;
              const gainDb = xp ? xp.gainDb : 0;
              const pct = Math.max(0, Math.min(100, ((gainDb - MIN_GAIN_DB) / (MAX_GAIN_DB - MIN_GAIN_DB)) * 100));
              const signalPct = isMutedTx
                ? isTalking
                  ? 28
                  : 0
                : isTalking || incoming.active
                ? Math.max(pct, 68)
                : pct;

              return (
                <div
                  key={`${k.slot}-${k.targetId}`}
                  className={`flex flex-col justify-between rounded-md border p-3.5 transition-colors relative overflow-hidden ${
                    isTalking && incoming.active
                      ? isMutedTx
                        ? 'bg-[#2a1f0b] border-[#f59e0b] ring-1 ring-[#22c55e]'
                        : 'bg-[#361113] border-[#ef4444] ring-1 ring-[#22c55e]'
                      : isTalking
                      ? isMutedTx
                        ? 'bg-[#2a1f0b] border-[#f59e0b]'
                        : 'bg-[#361113] border-[#ef4444]'
                      : incoming.active
                      ? 'bg-[#0c2317] border-[#22c55e]'
                      : levelMode
                      ? 'bg-[#281f07] border-[#eab308]'
                      : 'bg-[#0b0e11] border-[#262e39]'
                  }`}
                >
                  {/* OLED Readout + Incoming/Outgoing Tally */}
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <div className="min-w-0">
                      <div className="font-mono text-sm font-semibold text-[#f8fafc] truncate flex items-center gap-1.5">
                        {isTalking && (
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isMutedTx ? 'bg-[#f59e0b]' : 'bg-[#ef4444]'
                            }`}
                            title={isMutedTx ? 'Transmitting (muted in Crosspoint Matrix)' : 'Transmitting'}
                          />
                        )}
                        {incoming.active && (
                          <span
                            className="w-2 h-2 rounded-full shrink-0 bg-[#22c55e] animate-pulse"
                            title={`Incoming talk from ${incoming.callers.join(', ')}`}
                          />
                        )}
                        {!isTalking && !incoming.active && (
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isListening ? 'bg-[#38bdf8]' : 'bg-[#334155]'
                            }`}
                            title={isListening ? 'Listen active' : 'Idle'}
                          />
                        )}
                        {k.customColor && (
                          <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: k.customColor }} />
                        )}
                        <span className="truncate">{k.customLabel || target.label}</span>
                      </div>
                      <div className="text-[11px] truncate flex items-center flex-wrap gap-1 mt-0.5">
                        {isTalking && (
                          <span
                            className={`font-mono text-[9px] font-bold px-1.5 py-0.5 rounded uppercase leading-none ${
                              isMutedTx
                                ? 'bg-[#f59e0b]/25 text-[#fde047] border border-[#f59e0b]/60'
                                : 'bg-[#ef4444] text-white'
                            }`}
                          >
                            {isMutedTx ? 'TX MUTED' : 'TX'}
                          </span>
                        )}
                        {incoming.active && (
                          <span className="font-mono text-[9px] font-bold px-1.5 py-0.5 rounded uppercase leading-none bg-[#22c55e]/20 text-[#86efac] border border-[#22c55e]/60 animate-pulse">
                            RX {incoming.callers.join(', ')}
                          </span>
                        )}
                        {!isTalking && !incoming.active && (
                          <span className="text-[#94a3b8] truncate">{target.name}</span>
                        )}
                      </div>
                    </div>
                    <div className="font-mono text-[11px] tabular-nums shrink-0 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {shortcutCfg.enabled && shortcutCfg.bindings[getKeyActionId(k)] && (
                          <kbd
                            className="px-1.5 py-0.5 rounded border border-[#38bdf8]/50 bg-[#0b0e11] font-mono text-[9px] font-semibold leading-none text-[#7dd3fc]"
                            title={`Keyboard shortcut: ${formatShortcutCode(shortcutCfg.bindings[getKeyActionId(k)])}`}
                          >
                            {formatShortcutBadge(shortcutCfg.bindings[getKeyActionId(k)])}
                          </kbd>
                        )}
                        <span className={levelMode ? 'text-[#fde047] font-semibold' : 'text-[#8e99a8]'}>
                          {formatGainDb(gainDb, xp?.muted)} dB
                        </span>
                      </div>
                      <div className="text-[10px] text-[#64748b] capitalize">
                        {smartToast || (k.mode === 'smart' ? 'Smart Key' : target.type)}
                      </div>
                    </div>
                  </div>

                  {/* On-Button Crosspoint Level - / Meter / + */}
                  <div className="flex items-center gap-1.5 mb-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        adjustKeyGain(target.id, -1.5);
                      }}
                      className="w-6 h-5 shrink-0 flex items-center justify-center rounded bg-[#181d24] border border-[#2b333e] text-[#cbd5e1] hover:border-[#eab308] hover:text-[#fde047] cursor-pointer"
                      title="Decrease crosspoint level (-1.5 dB)"
                      aria-label={`Decrease ${target.label} level`}
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <div className="flex-1 h-2 bg-[#1a2028] rounded-sm overflow-hidden">
                      <div
                        className={`h-full transition-all duration-100 ${
                          isTalking
                            ? isMutedTx
                              ? 'bg-[#f59e0b]/70'
                              : 'bg-[#ef4444]'
                            : incoming.active
                            ? 'bg-[#22c55e] animate-pulse'
                            : levelMode
                            ? 'bg-[#eab308]'
                            : 'bg-[#22c55e]/70'
                        }`}
                        style={{ width: `${signalPct}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        adjustKeyGain(target.id, +1.5);
                      }}
                      className="w-6 h-5 shrink-0 flex items-center justify-center rounded bg-[#181d24] border border-[#2b333e] text-[#cbd5e1] hover:border-[#eab308] hover:text-[#fde047] cursor-pointer"
                      title="Increase crosspoint level (+1.5 dB)"
                      aria-label={`Increase ${target.label} level`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Action Controls: Normal Talk/Latch/Smart vs Level Mode Rotary Step */}
                  {levelMode ? (
                    <div className="flex flex-col gap-2">
                      <input
                        type="range"
                        min={MIN_GAIN_DB}
                        max={MAX_GAIN_DB}
                        step={0.5}
                        value={gainDb}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          onSetCrosspoint({
                            sourceId: activePanel.id,
                            destId: target.id,
                            gainDb: v,
                            muted: v <= MIN_GAIN_DB,
                          });
                        }}
                        className="console-slider console-slider-amber w-full"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          onClick={() => adjustKeyGain(target.id, -1.5)}
                          className="flex items-center justify-center gap-1 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs font-mono text-[#e6ecf2] hover:border-[#eab308] cursor-pointer"
                        >
                          <Minus className="w-3 h-3" /> 1.5
                        </button>
                        <button
                          onClick={() => adjustKeyGain(target.id, +1.5)}
                          className="flex items-center justify-center gap-1 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs font-mono text-[#e6ecf2] hover:border-[#eab308] cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> 1.5
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5">
                      {effectiveMode === 'listen-only' ? (
                        <button
                          onClick={() => toggleListenOnKey(k, target.id)}
                          className={`col-span-2 py-2.5 rounded border text-xs font-medium cursor-pointer ${
                            isListening
                              ? 'border-[#38bdf8] bg-[#0d2a3d] text-[#bae6fd]'
                              : 'border-[#2b333e] bg-[#151a22] text-[#7dd3fc] hover:border-[#38bdf8]'
                          }`}
                        >
                          {isListening ? 'Listening' : 'Listen Monitor'}
                        </button>
                      ) : k.mode === 'smart' ? (
                        <button
                          type="button"
                          aria-pressed={isTalking}
                          onPointerDown={(e) => {
                            if (e.pointerType === 'mouse' && e.button !== 0) return;
                            try {
                              e.currentTarget.setPointerCapture(e.pointerId);
                            } catch {
                              // ignore capture failure
                            }
                            handleSmartDown(target.id);
                          }}
                          onPointerUp={(e) => {
                            try {
                              e.currentTarget.releasePointerCapture(e.pointerId);
                            } catch {
                              // ignore capture failure
                            }
                            handleSmartUp(k, target.id);
                          }}
                          onPointerCancel={() => {
                            if (smartDownAtRef.current[target.id]) handleSmartUp(k, target.id);
                          }}
                          className={`col-span-2 relative py-2.5 px-2 rounded border text-xs font-semibold transition-colors cursor-pointer select-none touch-none overflow-hidden ${
                            isTalking
                              ? isSmartMomentary
                                ? 'bg-[#ef4444] border-[#ef4444] text-white'
                                : 'bg-[#f59e0b] border-[#f59e0b] text-[#0b0e11]'
                              : isListening
                              ? 'bg-[#0e2636] border-[#38bdf8]/70 text-[#bae6fd]'
                              : 'bg-[#181d24] border-[#334155] text-[#f3f6fa] hover:border-[#f59e0b]'
                          }`}
                          title="Single tap: Latch · Double tap: Listen · Hold >1s: Momentary"
                        >
                          <span className="relative z-10">
                            {isSmartHolding && !isSmartMomentary
                              ? 'Hold >1s Mom…'
                              : isSmartMomentary
                              ? 'Momentary Talk'
                              : isLatched
                              ? 'Latched (Tap Off)'
                              : isListening
                              ? 'Smart · Listen On'
                              : 'Tap Latch · 2× Lsn'}
                          </span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            aria-pressed={isTalking}
                            onPointerDown={(e) => {
                              if (e.pointerType === 'mouse' && e.button !== 0) return;
                              e.preventDefault();
                              try {
                                e.currentTarget.setPointerCapture(e.pointerId);
                              } catch {
                                // ignore capture failure
                              }
                              onSetTalk(activePanel.id, target.id, true);
                              if (isMutedTx) flashSmartStatus(target.id, 'TX muted in Matrix');
                            }}
                            onPointerUp={(e) => {
                              try {
                                e.currentTarget.releasePointerCapture(e.pointerId);
                              } catch {
                                // ignore capture failure
                              }
                              if (!isLatched) onSetTalk(activePanel.id, target.id, false);
                            }}
                            onPointerCancel={() => {
                              if (!isLatched) onSetTalk(activePanel.id, target.id, false);
                            }}
                            className={`py-2.5 rounded border text-xs font-semibold transition-colors select-none touch-none cursor-pointer ${
                              isTalking
                                ? isMutedTx
                                  ? 'bg-[#f59e0b] border-[#f59e0b] text-[#0b0e11]'
                                  : 'bg-[#ef4444] border-[#ef4444] text-white'
                                : 'bg-[#181d24] border-[#334155] text-[#f3f6fa] hover:border-[#f59e0b]'
                            }`}
                          >
                            {isTalking ? (isMutedTx ? 'Muted TX' : 'Talking') : 'Talk'}
                          </button>
                          <button
                            type="button"
                            aria-pressed={isLatched}
                            onClick={() => handleLatchToggle(target.id)}
                            className={`py-2.5 rounded border text-xs font-medium transition-colors cursor-pointer ${
                              isLatched
                                ? 'bg-[#f59e0b] border-[#f59e0b] text-[#0b0e11]'
                                : 'bg-[#12161b] border-[#262e39] text-[#94a3b8] hover:text-[#e6ecf2]'
                            }`}
                          >
                            {isLatched ? 'Latched' : 'Latch'}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Add Key to Panel Slot */}
            <div className="flex flex-col justify-center gap-2.5 rounded-md border border-dashed border-[#2b333e] bg-[#0e1216] p-3.5 min-h-[148px]">
              <div className="text-xs text-[#8e99a8] font-medium">Assign Panel Key</div>
              <select
                value={assignTargetId}
                onChange={(e) => setAssignTargetId(e.target.value)}
                className="bg-[#12161b] border border-[#2b333e] rounded px-2.5 py-2 text-xs text-[#e6ecf2]"
              >
                <option value="">Choose channel...</option>
                {state.channels
                  .filter((c) => c.id !== activePanel.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.type})
                    </option>
                  ))}
              </select>
              <button
                onClick={handleAddKeyToPanel}
                disabled={!assignTargetId}
                className="py-2 rounded bg-[#232a33] text-xs font-medium text-[#f3f6fa] hover:bg-[#323c49] disabled:opacity-40 cursor-pointer"
              >
                Add to Keypanel
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* iOS / Android Unity-style Portrait Virtual Panel */
        <div className="flex justify-center py-2">
          <div className="w-full max-w-[390px] bg-[#12161b] border border-[#2b333e] rounded-2xl p-4 flex flex-col gap-3.5">
            <div className="flex items-center justify-between border-b border-[#232a33] pb-3">
              <div>
                <div className="font-display text-sm font-semibold text-[#f3f6fa]">
                  {activePanel.label} Mobile
                </div>
                <div className="text-[11px] font-mono text-[#8e99a8]">
                  Opus {opusBitrateKbps} kbps · 20ms · FEC
                </div>
              </div>
              <button
                onClick={() => setLevelMode((v) => !v)}
                className={`px-3 py-1.5 rounded text-xs font-semibold border cursor-pointer ${
                  levelMode
                    ? 'bg-[#eab308]/20 border-[#eab308] text-[#fde047]'
                    : 'bg-[#0b0e11] border-[#2b333e] text-[#cbd5e1]'
                }`}
              >
                {levelMode ? 'Levels' : 'Talk'}
              </button>
            </div>

            {pageCount > 1 && (
              <div className="flex items-center gap-1.5 pb-1">
                {Array.from({ length: pageCount }).map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActivePage(idx)}
                    className={`flex-1 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                      activePage === idx
                        ? 'bg-[#f59e0b]/20 border-[#f59e0b] text-[#fde68a] font-semibold'
                        : 'bg-[#0b0e11] border-[#232a33] text-[#94a3b8]'
                    }`}
                  >
                    PG {idx + 1}
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-2.5 max-h-[420px] overflow-y-auto pr-0.5">
              {keys.map((k) => {
                const action = k.action ?? (k.targetId ? 'channel' : 'empty');
                if (action === 'page-prev' || action === 'page-next') {
                  const delta = action === 'page-next' ? 1 : -1;
                  return (
                    <button
                      key={`mob-sys-${k.slot}`}
                      type="button"
                      onClick={() => setActivePage((p) => (p + delta + pageCount) % pageCount)}
                      className="w-full min-h-[48px] px-3.5 py-2.5 rounded-lg border border-[#38bdf8]/60 bg-[#0d2231] flex items-center justify-between text-xs font-mono font-bold text-[#bae6fd] cursor-pointer"
                    >
                      <span>{k.customLabel || (action === 'page-next' ? 'PAGE +' : 'PAGE -')}</span>
                      <span>
                        {activePage + 1} / {pageCount}
                      </span>
                    </button>
                  );
                }
                if (action === 'volume-up' || action === 'volume-down') {
                  const delta = action === 'volume-up' ? 5 : -5;
                  return (
                    <button
                      key={`mob-sys-${k.slot}`}
                      type="button"
                      onClick={() => onSetMasterVolumePct?.(Math.max(0, Math.min(100, masterVolumePct + delta)))}
                      className="w-full min-h-[48px] px-3.5 py-2.5 rounded-lg border border-[#f59e0b]/60 bg-[#241b09] flex items-center justify-between text-xs font-mono font-bold text-[#fef3c7] cursor-pointer"
                    >
                      <span>{k.customLabel || (action === 'volume-up' ? 'VOLUME +' : 'VOLUME -')}</span>
                      <span>{masterVolumePct}%</span>
                    </button>
                  );
                }
                if (action === 'sip-dial') {
                  return (
                    <button
                      key={`mob-sys-${k.slot}`}
                      type="button"
                      onClick={() => {
                        if (k.sipNumber && onSipCall) {
                          onSipCall(k.sipNumber, activePanel.id, activePanel.id);
                        } else {
                          setSipBridgeId(activePanel.id);
                          setSipModalOpen(true);
                        }
                      }}
                      className="w-full min-h-[48px] px-3.5 py-2.5 rounded-lg border border-[#38bdf8]/70 bg-[#0d2231] flex items-center justify-between text-xs font-mono font-bold text-[#bae6fd] cursor-pointer"
                    >
                      <span>{k.customLabel || (k.sipNumber ? `DIAL ${k.sipNumber}` : 'SIP DIAL')}</span>
                      <span>Keypad</span>
                    </button>
                  );
                }
                const isChannelAction =
                  action === 'channel' ||
                  action === 'listen-only' ||
                  action === 'default-talk' ||
                  action === 'default-listen';
                if (!isChannelAction) return null;
                const target = state.channels.find((c) => c.id === k.targetId);
                if (!target) return null;
                const xp = state.crosspoints[crosspointKey(activePanel.id, target.id)];
                const revXp = state.crosspoints[crosspointKey(target.id, activePanel.id)];
                const incoming = getIncomingTally(target.id);
                const isTalking = Boolean(xp?.active && xp?.mode !== 'pgm');
                const isMutedTx = Boolean(xp?.muted);
                const isLatched = Boolean(latchedTargets.has(target.id) && (isTalking || !observedActiveLatchesRef.current.has(target.id)));
                const isListening = revXp ? !revXp.muted && Boolean(revXp.active || revXp.mode === 'pgm') : k.listenActive;
                const gainDb = xp ? xp.gainDb : 0;
                const pct = Math.max(0, Math.min(100, ((gainDb - MIN_GAIN_DB) / (MAX_GAIN_DB - MIN_GAIN_DB)) * 100));
                const signalPct = isMutedTx
                  ? isTalking
                    ? 28
                    : 0
                  : isTalking || incoming.active
                  ? Math.max(pct, 68)
                  : pct;
                const smartToast = smartStatusToast[target.id];

                return (
                  <div
                    key={k.slot}
                    className={`rounded-lg border p-3 transition-colors ${
                      isTalking && incoming.active
                        ? isMutedTx
                          ? 'bg-[#2a1f0b] border-[#f59e0b] ring-1 ring-[#22c55e]'
                          : 'bg-[#361113] border-[#ef4444] ring-1 ring-[#22c55e]'
                        : isTalking
                        ? isMutedTx
                          ? 'bg-[#2a1f0b] border-[#f59e0b]'
                          : 'bg-[#361113] border-[#ef4444]'
                        : incoming.active
                        ? 'bg-[#0c2317] border-[#22c55e]'
                        : levelMode
                        ? 'bg-[#281f07] border-[#eab308]'
                        : 'bg-[#0b0e11] border-[#232a33]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-sm font-semibold text-[#f8fafc] flex items-center gap-1.5">
                          {isTalking && (
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isMutedTx ? 'bg-[#f59e0b]' : 'bg-[#ef4444]'
                              }`}
                            />
                          )}
                          {incoming.active && (
                            <span className="w-2 h-2 rounded-full shrink-0 bg-[#22c55e] animate-pulse" />
                          )}
                          {!isTalking && !incoming.active && (
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                isListening ? 'bg-[#38bdf8]' : 'bg-[#334155]'
                              }`}
                            />
                          )}
                          {k.customColor && (
                            <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: k.customColor }} />
                          )}
                          <span className="truncate">{k.customLabel || target.label}</span>
                          {shortcutCfg.enabled && shortcutCfg.bindings[getKeyActionId(k)] && (
                            <kbd className="px-1 py-0.5 rounded border border-[#38bdf8]/50 bg-[#0b0e11] font-mono text-[9px] leading-none text-[#7dd3fc] shrink-0">
                              {formatShortcutBadge(shortcutCfg.bindings[getKeyActionId(k)])}
                            </kbd>
                          )}
                        </div>
                        <div className="text-[11px] truncate flex items-center flex-wrap gap-1 mt-0.5">
                          {isTalking && (
                            <span
                              className={`font-mono text-[9px] font-bold px-1.5 py-0.5 rounded uppercase leading-none ${
                                isMutedTx
                                  ? 'bg-[#f59e0b]/25 text-[#fde047] border border-[#f59e0b]/60'
                                  : 'bg-[#ef4444] text-white'
                              }`}
                            >
                              {isMutedTx ? 'TX MUTED' : 'TX'}
                            </span>
                          )}
                          {incoming.active && (
                            <span className="font-mono text-[9px] font-bold px-1.5 py-0.5 rounded uppercase leading-none bg-[#22c55e]/20 text-[#86efac] border border-[#22c55e]/60 animate-pulse">
                              RX {incoming.callers.join(', ')}
                            </span>
                          )}
                          {!isTalking && !incoming.active && (
                            <span className="text-[#8e99a8]">{smartToast || target.name}</span>
                          )}
                        </div>
                      </div>
                      {levelMode ? (
                        <span className="font-mono text-xs tabular-nums text-[#fde047] shrink-0">
                          {formatGainDb(gainDb, xp?.muted)} dB
                        </span>
                      ) : k.mode === 'smart' ? (
                        <button
                          type="button"
                          aria-pressed={isTalking}
                          onPointerDown={(e) => {
                            if (e.pointerType === 'mouse' && e.button !== 0) return;
                            try {
                              e.currentTarget.setPointerCapture(e.pointerId);
                            } catch {
                              // ignore capture failure
                            }
                            handleSmartDown(target.id);
                          }}
                          onPointerUp={(e) => {
                            try {
                              e.currentTarget.releasePointerCapture(e.pointerId);
                            } catch {
                              // ignore capture failure
                            }
                            handleSmartUp(k, target.id);
                          }}
                          onPointerCancel={() => {
                            if (smartDownAtRef.current[target.id]) handleSmartUp(k, target.id);
                          }}
                          className={`min-w-[104px] min-h-[44px] px-2.5 rounded-md font-semibold text-[11px] border cursor-pointer select-none touch-none shrink-0 ${
                            isTalking
                              ? smartMomentaryIds.has(target.id)
                                ? 'bg-[#ef4444] border-[#ef4444] text-white'
                                : 'bg-[#f59e0b] border-[#f59e0b] text-[#0b0e11]'
                              : isListening
                              ? 'bg-[#0e2636] border-[#38bdf8]/70 text-[#bae6fd]'
                              : 'bg-[#181d24] border-[#334155] text-[#f3f6fa]'
                          }`}
                        >
                          {isLatched ? 'Latched' : smartMomentaryIds.has(target.id) ? 'Momentary' : 'Smart Key'}
                        </button>
                      ) : k.mode === 'latch' ? (
                        <button
                          type="button"
                          aria-pressed={isLatched}
                          onClick={() => handleLatchToggle(target.id)}
                          className={`min-w-[92px] min-h-[44px] rounded-md font-semibold text-xs border cursor-pointer shrink-0 ${
                            isLatched
                              ? 'bg-[#f59e0b] border-[#f59e0b] text-[#0b0e11]'
                              : 'bg-[#181d24] border-[#334155] text-[#f3f6fa]'
                          }`}
                        >
                          {isLatched ? 'Latched' : 'Tap Latch'}
                        </button>
                      ) : k.mode === 'listen-only' ? (
                        <button
                          type="button"
                          onClick={() => toggleListenOnKey(k, target.id)}
                          className={`min-w-[92px] min-h-[44px] rounded-md font-semibold text-xs border cursor-pointer shrink-0 ${
                            isListening
                              ? 'bg-[#0d2a3d] border-[#38bdf8] text-[#bae6fd]'
                              : 'bg-[#181d24] border-[#334155] text-[#7dd3fc]'
                          }`}
                        >
                          {isListening ? 'Listening' : 'Listen'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-pressed={isTalking}
                          onPointerDown={(e) => {
                            if (e.pointerType === 'mouse' && e.button !== 0) return;
                            e.preventDefault();
                            try {
                              e.currentTarget.setPointerCapture(e.pointerId);
                            } catch {
                              // ignore capture failure
                            }
                            onSetTalk(activePanel.id, target.id, true);
                            if (isMutedTx) flashSmartStatus(target.id, 'TX muted in Matrix');
                          }}
                          onPointerUp={(e) => {
                            try {
                              e.currentTarget.releasePointerCapture(e.pointerId);
                            } catch {
                              // ignore capture failure
                            }
                            onSetTalk(activePanel.id, target.id, false);
                          }}
                          onPointerCancel={() => onSetTalk(activePanel.id, target.id, false)}
                          className={`min-w-[88px] min-h-[44px] rounded-md font-semibold text-xs border select-none touch-none cursor-pointer shrink-0 ${
                            isTalking
                              ? isMutedTx
                                ? 'bg-[#f59e0b] border-[#f59e0b] text-[#0b0e11]'
                                : 'bg-[#ef4444] border-[#ef4444] text-white'
                              : 'bg-[#181d24] border-[#334155] text-[#f3f6fa]'
                          }`}
                        >
                          {isTalking ? (isMutedTx ? 'Muted TX' : 'Talking') : 'Hold Talk'}
                        </button>
                      )}
                    </div>

                    {/* Compact inline level bar flanked by - / + crosspoint buttons on mobile */}
                    <div className="flex items-center gap-1.5 mt-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          adjustKeyGain(target.id, -1.5);
                        }}
                        className="w-7 h-6 shrink-0 flex items-center justify-center rounded bg-[#181d24] border border-[#2b333e] text-[#cbd5e1] active:border-[#eab308] cursor-pointer"
                        aria-label={`Decrease ${target.label} level`}
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <div className="flex-1 h-1.5 bg-[#1a2028] rounded-sm overflow-hidden">
                        <div
                          className={`h-full transition-all duration-100 ${
                            isTalking
                              ? isMutedTx
                                ? 'bg-[#f59e0b]/70'
                                : 'bg-[#ef4444]'
                              : incoming.active
                              ? 'bg-[#22c55e] animate-pulse'
                              : levelMode
                              ? 'bg-[#eab308]'
                              : 'bg-[#22c55e]/70'
                          }`}
                          style={{ width: `${signalPct}%` }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          adjustKeyGain(target.id, +1.5);
                        }}
                        className="w-7 h-6 shrink-0 flex items-center justify-center rounded bg-[#181d24] border border-[#2b333e] text-[#cbd5e1] active:border-[#eab308] cursor-pointer"
                        aria-label={`Increase ${target.label} level`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    {levelMode && (
                      <input
                        type="range"
                        min={MIN_GAIN_DB}
                        max={MAX_GAIN_DB}
                        step={0.5}
                        value={gainDb}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          onSetCrosspoint({
                            sourceId: activePanel.id,
                            destId: target.id,
                            gainDb: v,
                            muted: v <= MIN_GAIN_DB,
                          });
                        }}
                        className="console-slider console-slider-amber w-full mt-3"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Bottom Thumb-Friendly Reply Button */}
            <button
              type="button"
              disabled={!replyRecord}
              aria-pressed={isReplying}
              onPointerDown={(e) => {
                if (!replyRecord || (e.pointerType === 'mouse' && e.button !== 0)) return;
                e.preventDefault();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore capture failure
                }
                onSetTalk(activePanel.id, replyRecord.lastCallerId, true);
              }}
              onPointerUp={(e) => {
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // ignore capture failure
                }
                if (replyRecord) onSetTalk(activePanel.id, replyRecord.lastCallerId, false);
              }}
              onPointerCancel={() => {
                if (replyRecord) onSetTalk(activePanel.id, replyRecord.lastCallerId, false);
              }}
              className={`w-full min-h-[52px] rounded-lg border font-display text-sm font-semibold flex items-center justify-center gap-2 select-none touch-none cursor-pointer disabled:opacity-40 ${
                isReplying
                  ? 'bg-[#f43f5e] border-[#f43f5e] text-white'
                  : 'bg-[#3b121c] border-[#f43f5e] text-[#fecdd3]'
              }`}
            >
              <CornerUpLeft className="w-4 h-4" />
              {replyRecord ? `Reply to ${replyRecord.lastCallerLabel}` : 'No Incoming Call'}
            </button>
          </div>
        </div>
      )}
        </>
      )}
      {sipModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setSipModalOpen(false)}
        >
          <div
            className="w-full max-w-[320px] bg-[#11161d] border border-[#2a3340] rounded-lg p-4 flex flex-col gap-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#f8fafc]">
                <Phone className="w-4 h-4 text-[#38bdf8]" />
                SIP Telephone Keypad
              </div>
              <button
                type="button"
                onClick={() => setSipModalOpen(false)}
                className="p-1 text-[#94a3b8] hover:text-white cursor-pointer"
                aria-label="Close keypad"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={sipDialText}
                onChange={(e) => setSipDialText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && sipDialText.trim() && onSipCall) {
                    onSipCall(sipDialText.trim(), sipBridgeId || activePanel?.id, activePanel?.id);
                    setSipDialText('');
                  }
                }}
                placeholder="Number or extension…"
                className="flex-1 bg-[#0b0e11] border border-[#2a3340] rounded px-3 py-2 font-mono text-sm text-[#f8fafc]"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setSipDialText((p) => p.slice(0, -1))}
                className="p-2 rounded border border-[#2a3340] bg-[#161c24] text-[#cbd5e1] cursor-pointer"
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    const activeCall = sipState?.activeCalls?.[0];
                    if (activeCall && activeCall.status === 'active' && onSipDtmf) {
                      onSipDtmf(activeCall.id, d);
                    } else {
                      setSipDialText((p) => (p + d).slice(0, 32));
                    }
                  }}
                  className="h-11 rounded border border-[#2a3340] bg-[#161c24] hover:border-[#38bdf8] font-mono text-base font-bold text-[#f8fafc] cursor-pointer"
                >
                  {d}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!sipDialText.trim()}
                onClick={() => {
                  if (onSipCall && sipDialText.trim()) {
                    onSipCall(sipDialText.trim(), sipBridgeId || activePanel?.id, activePanel?.id);
                    setSipDialText('');
                  }
                }}
                className="flex items-center justify-center gap-1.5 py-2 rounded bg-[#22c55e] text-[#0b0e11] text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                Dial
              </button>
              <button
                type="button"
                disabled={!sipState?.activeCalls?.length}
                onClick={() => onSipHangup?.(sipState?.activeCalls?.[0]?.id)}
                className="flex items-center justify-center gap-1.5 py-2 rounded bg-[#ef4444] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                Hang Up
              </button>
            </div>
          </div>
        </div>
      )}
      {shortcutsModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => {
            setCapturingActionId(null);
            setShortcutError(null);
            setShortcutsModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-[540px] max-h-[85vh] bg-[#11161d] border border-[#2a3340] rounded-lg p-5 flex flex-col gap-4 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-[#f8fafc]">
                  <Keyboard className="w-4 h-4 text-[#38bdf8]" />
                  Keyboard Shortcuts — {activePanel.label}
                </div>
                <p className="text-xs text-[#8e99a8] mt-0.5">
                  Shortcuts are saved per panel station in this browser. Duplicate key bindings are blocked automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCapturingActionId(null);
                  setShortcutError(null);
                  setShortcutsModalOpen(false);
                }}
                className="p-1 text-[#94a3b8] hover:text-white cursor-pointer"
                aria-label="Close keyboard shortcuts"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Enable Toggle & Presets */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#232a33]">
              <label className="flex items-center gap-2 text-xs text-[#e6ecf2] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={shortcutCfg.enabled}
                  onChange={(e) => updateShortcutCfg({ ...shortcutCfg, enabled: e.target.checked })}
                  className="accent-[#38bdf8] cursor-pointer"
                />
                Enable Keyboard Shortcuts
              </label>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyShortcutPreset('numpad')}
                  className={`px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer ${
                    shortcutCfg.preset === 'numpad'
                      ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#bae6fd]'
                      : 'bg-[#181d24] border-[#2b333e] text-[#cbd5e1] hover:border-[#4b5563]'
                  }`}
                >
                  Numberpad Preset
                </button>
                <button
                  type="button"
                  onClick={() => applyShortcutPreset('first-char')}
                  className={`px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer ${
                    shortcutCfg.preset === 'first-char'
                      ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#bae6fd]'
                      : 'bg-[#181d24] border-[#2b333e] text-[#cbd5e1] hover:border-[#4b5563]'
                  }`}
                >
                  First-Char Preset
                </button>
                <button
                  type="button"
                  onClick={clearAllShortcuts}
                  className="px-2.5 py-1.5 rounded border border-[#2b333e] bg-[#181d24] text-xs text-[#94a3b8] hover:text-[#fca5a5] hover:border-[#ef4444]/60 cursor-pointer"
                >
                  Clear All
                </button>
              </div>
            </div>

            {shortcutError && (
              <div className="px-3 py-2 rounded border border-[#ef4444]/60 bg-[#2a1215] text-xs text-[#fca5a5]">
                {shortcutError}
              </div>
            )}

            {/* Binding Rows */}
            <div className="flex flex-col gap-1.5 overflow-y-auto pr-1 min-h-0">
              {shortcutTargets.map((item) => {
                const boundCode = shortcutCfg.bindings[item.actionId];
                const isCapturing = capturingActionId === item.actionId;
                return (
                  <div
                    key={item.actionId}
                    className={`flex items-center justify-between gap-3 px-3 py-2 rounded border ${
                      isCapturing
                        ? 'bg-[#0e2235] border-[#38bdf8]'
                        : 'bg-[#0b0e11] border-[#1f2630]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#f3f6fa] truncate">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-[#8e99a8] truncate">{item.detail}</div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setShortcutError(null);
                          setCapturingActionId(isCapturing ? null : item.actionId);
                        }}
                        className={`min-w-[104px] px-2.5 py-1.5 rounded border font-mono text-xs cursor-pointer ${
                          isCapturing
                            ? 'bg-[#38bdf8] border-[#38bdf8] text-[#0b0e11] font-semibold'
                            : boundCode
                            ? 'bg-[#181d24] border-[#334155] text-[#7dd3fc] hover:border-[#38bdf8]'
                            : 'bg-[#12161b] border-dashed border-[#334155] text-[#64748b] hover:text-[#cbd5e1]'
                        }`}
                      >
                        {isCapturing ? 'Press key…' : boundCode ? formatShortcutCode(boundCode) : 'Unassigned'}
                      </button>
                      {boundCode && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextBindings = { ...shortcutCfg.bindings };
                            delete nextBindings[item.actionId];
                            updateShortcutCfg({ ...shortcutCfg, preset: 'custom', bindings: nextBindings });
                            setShortcutError(null);
                          }}
                          className="p-1.5 rounded border border-[#232a33] text-[#64748b] hover:text-[#fca5a5] hover:border-[#ef4444]/60 cursor-pointer"
                          title="Remove shortcut"
                          aria-label={`Clear shortcut for ${item.label}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="text-[11px] text-[#64748b] pt-2 border-t border-[#232a33]">
              Click any key box to rebind · <span className="font-mono text-[#94a3b8]">Backspace/Delete</span> clears · <span className="font-mono text-[#94a3b8]">Esc</span> cancels. Ignored while typing in inputs or when the SIP keypad is open.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
