import type { PanelKeyAction, PanelKeyConfig, PanelProfileId } from '../types/intercom';

export interface EncoderDef {
  id: string;
  label: string;
  position: 'left' | 'right' | 'top';
  defaultFunction: EncoderFunction;
}

export type EncoderFunction =
  | 'selected-gain'
  | 'master-volume'
  | 'ifb-dim'
  | 'page-scroll';

export const ENCODER_FUNCTION_LABELS: Record<EncoderFunction, string> = {
  'selected-gain': 'Selected Key Crosspoint Gain',
  'master-volume': 'Master Headset / Speaker Volume',
  'ifb-dim': 'IFB Program Dim Depth',
  'page-scroll': 'Panel Page / Bank Scroll',
};

export interface PanelProfile {
  id: PanelProfileId;
  name: string;
  shortName: string;
  category: 'hardware' | 'virtual';
  manufacturer: string;
  rows: number;
  cols: number;
  totalKeys: number;
  dimensionsLabel: string;
  keyStyle: 'lcd' | 'rgb-pad' | 'backlit-hid' | 'cherry-mx' | 'arcade' | 'touch-desktop' | 'touch-mobile';
  detectionHint: string;
  usbVendorIds?: number[];
  midiMatch?: string[];
  encoders: EncoderDef[];
  hasOledStrip?: boolean;
  hasTopCircleRow?: boolean;
  hasRightCircleCol?: boolean;
  hasLevelBar: boolean;
  description: string;
}

export const PANEL_PROFILES: PanelProfile[] = [
  {
    id: 'virtual-desktop',
    name: 'Desktop Virtual Panel (PC / Mac / Linux)',
    shortName: 'Desktop Virtual',
    category: 'virtual',
    manufacturer: 'Browser / WebRTC Opus',
    rows: 3,
    cols: 4,
    totalKeys: 12,
    dimensionsLabel: 'Landscape viewport (≥ 768 px)',
    keyStyle: 'touch-desktop',
    detectionHint: 'Auto-detected via browser User-Agent & desktop pointer',
    encoders: [
      { id: 'master', label: 'VOL', position: 'right', defaultFunction: 'master-volume' },
    ],
    hasLevelBar: true,
    description: 'Horizontal broadcast keypanel layout for desktop browsers and Electron clients running Opus over WebRTC.',
  },
  {
    id: 'virtual-mobile',
    name: 'Mobile Virtual Panel (iOS / Android)',
    shortName: 'Mobile Virtual',
    category: 'virtual',
    manufacturer: 'iOS / Android WebRTC Opus',
    rows: 8,
    cols: 1,
    totalKeys: 8,
    dimensionsLabel: 'Portrait touch (≤ 430 px)',
    keyStyle: 'touch-mobile',
    detectionHint: 'Auto-detected via mobile OS User-Agent & coarse touch pointer',
    encoders: [],
    hasLevelBar: true,
    description: 'Thumb-friendly portrait intercom panel with large hold-to-talk targets and bottom Reply / Level Mode rail.',
  },
  {
    id: 'streamdeck-studio-1u',
    name: 'Elgato Stream Deck Studio 1U',
    shortName: 'Stream Deck Studio 1U',
    category: 'hardware',
    manufacturer: 'Elgato',
    rows: 2,
    cols: 16,
    totalKeys: 32,
    dimensionsLabel: '1U Rack · 482 × 44 mm',
    keyStyle: 'lcd',
    detectionHint: 'USB VID 0x0FD9 · PoE/USB-C Studio 1U bridge report',
    usbVendorIds: [0x0fd9],
    encoders: [
      { id: 'enc-left', label: 'ENC L', position: 'left', defaultFunction: 'selected-gain' },
      { id: 'enc-right', label: 'ENC R', position: 'right', defaultFunction: 'master-volume' },
    ],
    hasLevelBar: true,
    description: '19-inch 1U rack intercom panel with 32 full-color LCD keys in a 16×2 bank flanked by two dual-detent rotary encoders.',
  },
  {
    id: 'streamdeck-mk2',
    name: 'Elgato Stream Deck MK.2 (15-Key)',
    shortName: 'Stream Deck MK.2',
    category: 'hardware',
    manufacturer: 'Elgato',
    rows: 3,
    cols: 5,
    totalKeys: 15,
    dimensionsLabel: '118 × 84 × 25 mm',
    keyStyle: 'lcd',
    detectionHint: 'USB VID 0x0FD9 · PID 0x0080 (SBC daemon)',
    usbVendorIds: [0x0fd9],
    encoders: [],
    hasLevelBar: true,
    description: 'Compact 5×3 angled desktop LCD keypad paired with a Raspberry Pi or mini-PC and USB headset.',
  },
  {
    id: 'streamdeck-xl',
    name: 'Elgato Stream Deck XL (32-Key)',
    shortName: 'Stream Deck XL',
    category: 'hardware',
    manufacturer: 'Elgato',
    rows: 4,
    cols: 8,
    totalKeys: 32,
    dimensionsLabel: '182 × 112 × 34 mm',
    keyStyle: 'lcd',
    detectionHint: 'USB VID 0x0FD9 · PID 0x006C (SBC daemon)',
    usbVendorIds: [0x0fd9],
    encoders: [],
    hasLevelBar: true,
    description: 'High-density 8×4 LCD keypanel for gallery producers, directors, and technical directors.',
  },
  {
    id: 'launchpad-mini-mk3',
    name: 'Novation Launchpad Mini MK3',
    shortName: 'Launchpad Mini',
    category: 'hardware',
    manufacturer: 'Novation',
    rows: 8,
    cols: 8,
    totalKeys: 64,
    dimensionsLabel: '180 × 180 × 14 mm',
    keyStyle: 'rgb-pad',
    detectionHint: 'ALSA / WebMIDI device name "Launchpad Mini MK3"',
    midiMatch: ['launchpad', 'apc mini'],
    encoders: [],
    hasTopCircleRow: true,
    hasRightCircleCol: true,
    hasLevelBar: false,
    description: '64-pad 8×8 RGB MIDI matrix with circular top function row and right scene rail for low-cost multi-channel intercom.',
  },
  {
    id: 'xkeys-xk24',
    name: 'P.I. Engineering X-Keys XK-24',
    shortName: 'X-Keys XK-24',
    category: 'hardware',
    manufacturer: 'P.I. Engineering',
    rows: 6,
    cols: 4,
    totalKeys: 24,
    dimensionsLabel: '147 × 97 × 24 mm',
    keyStyle: 'backlit-hid',
    detectionHint: 'USB VID 0x05F3 (HID keypad)',
    usbVendorIds: [0x05f3],
    encoders: [],
    hasLevelBar: false,
    description: 'Broadcast-grade 4×6 vertical keypad with dual Red/Blue backlit keys and printed legend tiles.',
  },
  {
    id: 'esp32-s3',
    name: 'ESP32-S3 Custom Desktop / Beltpack',
    shortName: 'ESP32-S3 Panel',
    category: 'hardware',
    manufacturer: 'Open Hardware',
    rows: 2,
    cols: 3,
    totalKeys: 6,
    dimensionsLabel: '112 × 76 × 38 mm',
    keyStyle: 'cherry-mx',
    detectionHint: 'Wi-Fi / WebSocket peer:hello firmware identifier',
    hasOledStrip: true,
    encoders: [
      { id: 'ec11', label: 'EC11', position: 'right', defaultFunction: 'selected-gain' },
    ],
    hasLevelBar: true,
    description: 'DIY 6-key Cherry MX switch panel with SSD1306 OLED strip, EC11 rotary encoder, I2S mic, and speaker amp.',
  },
  {
    id: 'esp32-p4-poe',
    name: 'Waveshare ESP32-P4-ETH PoE Panel (240×240)',
    shortName: 'ESP32-P4 PoE',
    category: 'hardware',
    manufacturer: 'Waveshare / Open Hardware',
    rows: 2,
    cols: 2,
    totalKeys: 4,
    dimensionsLabel: '118 × 88 × 40 mm · 240×240 IPS',
    keyStyle: 'lcd',
    detectionHint: 'PoE Ethernet · mDNS _korsak-panel._tcp (ES8311 or USB Headset)',
    hasOledStrip: true,
    encoders: [
      { id: 'adc-pot', label: 'ADC POT', position: 'right', defaultFunction: 'master-volume' },
    ],
    hasLevelBar: true,
    description: 'PoE Ethernet desktop intercom on Waveshare ESP32-P4-ETH with 4 fully reconfigurable buttons, optional GPIO16 (ADC1_CH0) volume pot, onboard ES8311 mic/speaker OR USB-C OTG headset, 240×240 ST7789 IPS display, and hardware AES-128-GCM.',
  },
  {
    id: 'rpi-gpio',
    name: 'RPi Zero 2 W GPIO + USB Headset',
    shortName: 'RPi GPIO Panel',
    category: 'hardware',
    manufacturer: 'Raspberry Pi',
    rows: 2,
    cols: 4,
    totalKeys: 8,
    dimensionsLabel: '140 × 85 × 45 mm',
    keyStyle: 'arcade',
    detectionHint: 'Linux GPIO daemon peer:hello identifier',
    encoders: [],
    hasLevelBar: false,
    description: 'Rugged 4×2 illuminated arcade button intercom station wired directly to Raspberry Pi GPIO pins with USB headset.',
  },
];

export const PANEL_PROFILE_MAP: Record<PanelProfileId, PanelProfile> = Object.fromEntries(
  PANEL_PROFILES.map((p) => [p.id, p])
) as Record<PanelProfileId, PanelProfile>;

export function getPanelProfile(id?: string): PanelProfile {
  if (id && id in PANEL_PROFILE_MAP) {
    return PANEL_PROFILE_MAP[id as PanelProfileId];
  }
  return PANEL_PROFILE_MAP['virtual-desktop'];
}

export const KEY_ACTION_LABELS: Record<PanelKeyAction, string> = {
  channel: 'Channel Talk / Listen',
  'level-mode': 'Level Mode Toggle',
  'level-up': 'Level + (+1.5 dB)',
  'level-down': 'Level - (-1.5 dB)',
  'volume-up': 'Volume + (+5% Master)',
  'volume-down': 'Volume - (-5% Master)',
  'listen-only': 'Listen Only (Monitor)',
  'default-talk': 'Default Talk (Starts ON)',
  'default-listen': 'Default Listen (Starts ON)',
  'sip-dial': 'SIP Dial / Keypad',
  reply: 'Reply (Last Caller)',
  'page-next': 'Next Page / Bank',
  'page-prev': 'Previous Page / Bank',
  'all-mute': 'All Mute / Dim',
  empty: 'Unassigned / Blank',
};

export const KEY_COLOR_SWATCHES = [
  { label: 'Default', value: '' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Crimson', value: '#ef4444' },
  { label: 'Emerald', value: '#22c55e' },
  { label: 'Sky', value: '#38bdf8' },
  { label: 'Rose', value: '#f43f5e' },
  { label: 'Violet', value: '#a78bfa' },
];

export function buildDefaultLayoutForProfile(
  profileId: PanelProfileId,
  availableTargets: string[],
  seedKeys?: PanelKeyConfig[]
): PanelKeyConfig[] {
  const profile = getPanelProfile(profileId);
  const keys: PanelKeyConfig[] = [];

  const sourceTargets: PanelKeyConfig[] = (seedKeys && seedKeys.length > 0
    ? seedKeys.filter((k) => !k.action || k.action === 'channel').map((k) => k)
    : availableTargets.map((targetId, idx) => ({
        slot: idx,
        targetId,
        mode: 'both',
        listenActive: true,
        action: 'channel',
      })));

  // Place special physical function buttons in natural ergonomic corners
  const total = profile.totalKeys;
  const maxChannelSlots = Math.max(0, total - (profileId === 'virtual-mobile' ? 0 : 2));

  sourceTargets.slice(0, maxChannelSlots).forEach((k, idx) => {
    keys.push({
      slot: idx,
      targetId: k.targetId,
      mode: k.mode,
      customLabel: k.customLabel,
      customColor: k.customColor,
      listenActive: k.listenActive,
      action: 'channel',
    });
  });

  if (profileId === 'streamdeck-studio-1u') {
    // Bottom-right corner of 16x2 bank: slot 30 = LEVEL, slot 31 = REPLY
    keys.push({ slot: 30, targetId: '', mode: 'momentary', listenActive: false, action: 'level-mode', customLabel: 'LEVEL' });
    keys.push({ slot: 31, targetId: '', mode: 'momentary', listenActive: false, action: 'reply', customLabel: 'REPLY' });
    // Put bank navigation on top-right slots 14 & 15
    if (!keys.some((k) => k.slot === 14)) {
      keys.push({ slot: 14, targetId: '', mode: 'momentary', listenActive: false, action: 'page-prev', customLabel: 'PG -' });
    }
    if (!keys.some((k) => k.slot === 15)) {
      keys.push({ slot: 15, targetId: '', mode: 'momentary', listenActive: false, action: 'page-next', customLabel: 'PG +' });
    }
  } else if (profileId === 'streamdeck-mk2') {
    keys.push({ slot: 13, targetId: '', mode: 'momentary', listenActive: false, action: 'level-mode', customLabel: 'LEVEL' });
    keys.push({ slot: 14, targetId: '', mode: 'momentary', listenActive: false, action: 'reply', customLabel: 'REPLY' });
  } else if (profileId === 'streamdeck-xl') {
    keys.push({ slot: 30, targetId: '', mode: 'momentary', listenActive: false, action: 'level-mode', customLabel: 'LEVEL' });
    keys.push({ slot: 31, targetId: '', mode: 'momentary', listenActive: false, action: 'reply', customLabel: 'REPLY' });
  } else if (profileId === 'launchpad-mini-mk3') {
    keys.push({ slot: 62, targetId: '', mode: 'momentary', listenActive: false, action: 'level-mode', customLabel: 'LEVEL' });
    keys.push({ slot: 63, targetId: '', mode: 'momentary', listenActive: false, action: 'reply', customLabel: 'REPLY' });
  } else if (profileId === 'xkeys-xk24') {
    keys.push({ slot: 22, targetId: '', mode: 'momentary', listenActive: false, action: 'level-mode', customLabel: 'LEVEL' });
    keys.push({ slot: 23, targetId: '', mode: 'momentary', listenActive: false, action: 'reply', customLabel: 'REPLY' });
  } else if (profileId === 'esp32-s3') {
    keys.push({ slot: 4, targetId: '', mode: 'momentary', listenActive: false, action: 'volume-down', customLabel: 'VOL -' });
    keys.push({ slot: 5, targetId: '', mode: 'momentary', listenActive: false, action: 'volume-up', customLabel: 'VOL +' });
  } else if (profileId === 'esp32-p4-poe') {
    // All 4 tactile buttons are freely reconfigurable in Panel Config
    keys.push({ slot: 2, targetId: '', mode: 'momentary', listenActive: false, action: 'reply', customLabel: 'REPLY' });
    keys.push({ slot: 3, targetId: '', mode: 'momentary', listenActive: false, action: 'sip-dial', customLabel: 'SIP' });
  } else if (profileId === 'rpi-gpio') {
    keys.push({ slot: 6, targetId: '', mode: 'momentary', listenActive: false, action: 'level-mode', customLabel: 'LEVEL' });
    keys.push({ slot: 7, targetId: '', mode: 'momentary', listenActive: false, action: 'reply', customLabel: 'REPLY' });
  } else if (profileId === 'virtual-desktop') {
    keys.push({ slot: 10, targetId: '', mode: 'momentary', listenActive: false, action: 'level-mode', customLabel: 'LEVEL' });
    keys.push({ slot: 11, targetId: '', mode: 'momentary', listenActive: false, action: 'reply', customLabel: 'REPLY' });
  }

  return keys.sort((a, b) => a.slot - b.slot);
}
