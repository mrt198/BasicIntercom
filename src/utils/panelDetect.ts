import type { PanelProfileId } from '../types/intercom';

export interface EndpointDetectionResult {
  profileId: PanelProfileId;
  detectedVia: 'browser-ua' | 'usb-hid' | 'usb-midi';
  hardwareModel: string;
  endpointDetail: string;
}

/**
 * Detects whether this browser endpoint is a mobile (iOS/Android) or desktop
 * (PC/Mac/Linux) virtual intercom panel using real browser signals only.
 */
export function detectLocalBrowserPanel(): EndpointDetectionResult {
  if (typeof navigator === 'undefined') {
    return {
      profileId: 'virtual-desktop',
      detectedVia: 'browser-ua',
      hardwareModel: 'Desktop Browser',
      endpointDetail: 'Default landscape viewport',
    };
  }

  const ua = navigator.userAgent || '';
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } }).userAgentData?.platform ||
    navigator.platform ||
    '';
  const uaMobile =
    (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile ?? false;

  const isIOS = /iPhone|iPod/i.test(ua);
  const isIPad = /iPad/i.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroidPhone = /Android/i.test(ua) && /Mobile/i.test(ua);
  const isAndroidTablet = /Android/i.test(ua) && !/Mobile/i.test(ua);
  const coarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const narrowScreen = typeof window !== 'undefined' && window.innerWidth <= 560;

  if (isIOS || isAndroidPhone || uaMobile || (coarsePointer && narrowScreen)) {
    const osName = isIOS ? 'iOS' : isAndroidPhone ? 'Android' : 'Mobile';
    return {
      profileId: 'virtual-mobile',
      detectedVia: 'browser-ua',
      hardwareModel: `${osName} Touch Panel`,
      endpointDetail: `${osName} · ${window.innerWidth}×${window.innerHeight}px · Opus WebRTC`,
    };
  }

  const osLabel = isIPad
    ? 'iPadOS'
    : isAndroidTablet
    ? 'Android Tablet'
    : /Mac/i.test(ua)
    ? 'macOS'
    : /Linux/i.test(ua)
    ? 'Linux'
    : /Win/i.test(ua)
    ? 'Windows'
    : platform || 'Desktop';

  return {
    profileId: 'virtual-desktop',
    detectedVia: 'browser-ua',
    hardwareModel: `${osLabel} Desktop Panel`,
    endpointDetail: `${osLabel} · ${window.innerWidth}×${window.innerHeight}px · Opus WebRTC`,
  };
}

/**
 * Probes attached USB HID devices (Elgato Stream Deck / P.I. Engineering X-Keys)
 * via the browser WebHID API when supported (requires user gesture).
 */
export async function probeUsbHidPanel(): Promise<EndpointDetectionResult | null> {
  const nav = navigator as Navigator & {
    hid?: {
      requestDevice: (opts: { filters: Array<{ vendorId: number }> }) => Promise<Array<{
        vendorId: number;
        productId: number;
        productName?: string;
      }>>;
    };
  };

  if (!nav.hid) return null;

  const devices = await nav.hid.requestDevice({
    filters: [{ vendorId: 0x0fd9 }, { vendorId: 0x05f3 }],
  });
  const dev = devices[0];
  if (!dev) return null;

  const vidHex = dev.vendorId.toString(16).padStart(4, '0').toUpperCase();
  const pidHex = dev.productId.toString(16).padStart(4, '0').toUpperCase();
  const name = dev.productName || `USB HID ${vidHex}:${pidHex}`;

  if (dev.vendorId === 0x05f3) {
    return {
      profileId: 'xkeys-xk24',
      detectedVia: 'usb-hid',
      hardwareModel: name,
      endpointDetail: `WebHID VID:${vidHex} PID:${pidHex}`,
    };
  }

  // Elgato Stream Deck product ID map
  let profileId: PanelProfileId = 'streamdeck-mk2';
  if (dev.productId === 0x00aa || /studio/i.test(name)) {
    profileId = 'streamdeck-studio-1u';
  } else if (dev.productId === 0x006c || dev.productId === 0x008f || /\bxl\b/i.test(name)) {
    profileId = 'streamdeck-xl';
  }

  return {
    profileId,
    detectedVia: 'usb-hid',
    hardwareModel: name,
    endpointDetail: `WebHID VID:${vidHex} PID:${pidHex}`,
  };
}

/**
 * Probes attached MIDI controllers (Novation Launchpad / Akai APC Mini)
 * via the browser WebMIDI API when supported.
 */
export async function probeMidiPanel(): Promise<EndpointDetectionResult | null> {
  const nav = navigator as Navigator & {
    requestMIDIAccess?: () => Promise<{
      inputs: Map<string, { name?: string; manufacturer?: string }>;
    }>;
  };

  if (!nav.requestMIDIAccess) return null;

  const access = await nav.requestMIDIAccess();
  for (const input of access.inputs.values()) {
    const label = `${input.manufacturer || ''} ${input.name || ''}`.trim();
    if (/launchpad|apc\s*mini/i.test(label)) {
      return {
        profileId: 'launchpad-mini-mk3',
        detectedVia: 'usb-midi',
        hardwareModel: input.name || 'MIDI Grid Controller',
        endpointDetail: `WebMIDI Input (${label})`,
      };
    }
  }
  return null;
}

export function supportsWebHid(): boolean {
  return typeof navigator !== 'undefined' && 'hid' in navigator;
}

export function supportsWebMidi(): boolean {
  return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
}
