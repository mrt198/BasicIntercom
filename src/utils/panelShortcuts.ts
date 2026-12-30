import type { IntercomChannel, PanelKeyConfig } from '../types/intercom';

export type ShortcutPreset = 'numpad' | 'first-char' | 'custom';

export interface PanelShortcutConfig {
  enabled: boolean;
  preset: ShortcutPreset;
  /** Maps canonical actionId -> KeyboardEvent.code (guaranteed unique values). */
  bindings: Record<string, string>;
}

export interface ShortcutTargetItem {
  actionId: string;
  label: string;
  detail: string;
  kind: 'channel' | 'action' | 'builtin';
  slot?: number;
  keyConfig?: PanelKeyConfig;
  target?: IntercomChannel;
}

const STORAGE_PREFIX = 'korsak.panelShortcuts.v1:';

const MODIFIER_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

export function isModifierCode(code: string): boolean {
  return MODIFIER_CODES.has(code);
}

/** Human-readable short keycap label for a KeyboardEvent.code. */
export function formatShortcutCode(code: string | undefined): string {
  if (!code) return '';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) {
    const rest = code.slice(6);
    const map: Record<string, string> = {
      Add: 'Num +',
      Subtract: 'Num -',
      Multiply: 'Num *',
      Divide: 'Num /',
      Decimal: 'Num .',
      Enter: 'Num Ent',
    };
    return map[rest] || `Num ${rest}`;
  }
  const specials: Record<string, string> = {
    Space: 'Space',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Tab: 'Tab',
    Enter: 'Enter',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
  };
  return specials[code] || code;
}

/** Compact badge label for rendering on intercom keys. */
export function formatShortcutBadge(code: string | undefined): string {
  if (!code) return '';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) {
    const rest = code.slice(6);
    const map: Record<string, string> = {
      Add: 'N+',
      Subtract: 'N-',
      Multiply: 'N*',
      Divide: 'N/',
      Decimal: 'N.',
      Enter: 'NE',
    };
    return map[rest] || `N${rest}`;
  }
  return formatShortcutCode(code).slice(0, 4);
}

export function getKeyActionId(k: PanelKeyConfig): string {
  const action = k.action ?? (k.targetId ? 'channel' : 'empty');
  if (
    k.targetId &&
    (action === 'channel' || action === 'listen-only' || action === 'default-talk' || action === 'default-listen')
  ) {
    return `key:${k.slot}:${k.targetId}`;
  }
  return `key:${k.slot}:${action}`;
}

export function buildShortcutTargets(
  keys: PanelKeyConfig[],
  channels: IntercomChannel[]
): ShortcutTargetItem[] {
  const items: ShortcutTargetItem[] = [];
  const sorted = [...keys].sort((a, b) => a.slot - b.slot);

  for (const k of sorted) {
    const action = k.action ?? (k.targetId ? 'channel' : 'empty');
    if (action === 'empty') continue;

    if (
      action === 'channel' ||
      action === 'listen-only' ||
      action === 'default-talk' ||
      action === 'default-listen'
    ) {
      const target = channels.find((c) => c.id === k.targetId);
      if (!target) continue;
      const modeHint =
        action === 'listen-only'
          ? 'Listen-Only toggle'
          : action === 'default-talk'
          ? 'Default Talk latch'
          : k.mode === 'latch'
          ? 'Latch talk'
          : k.mode === 'smart'
          ? 'Smart key'
          : 'Hold to talk';
      items.push({
        actionId: getKeyActionId(k),
        label: k.customLabel || target.label,
        detail: `${target.name} · ${modeHint}`,
        kind: 'channel',
        slot: k.slot,
        keyConfig: k,
        target,
      });
    } else if (action === 'volume-up') {
      items.push({
        actionId: getKeyActionId(k),
        label: k.customLabel || 'VOL +',
        detail: 'Master volume +5%',
        kind: 'action',
        slot: k.slot,
        keyConfig: k,
      });
    } else if (action === 'volume-down') {
      items.push({
        actionId: getKeyActionId(k),
        label: k.customLabel || 'VOL -',
        detail: 'Master volume -5%',
        kind: 'action',
        slot: k.slot,
        keyConfig: k,
      });
    } else if (action === 'sip-dial') {
      items.push({
        actionId: getKeyActionId(k),
        label: k.customLabel || (k.sipNumber ? `DIAL ${k.sipNumber}` : 'SIP DIAL'),
        detail: k.sipNumber ? `Dial ${k.sipNumber}` : 'Open SIP keypad',
        kind: 'action',
        slot: k.slot,
        keyConfig: k,
      });
    }
  }

  items.push(
    {
      actionId: 'builtin:reply',
      label: 'Reply',
      detail: 'Hold to reply to last caller',
      kind: 'builtin',
    },
    {
      actionId: 'builtin:level-mode',
      label: 'Level Mode',
      detail: 'Toggle Level Mode',
      kind: 'builtin',
    },
    {
      actionId: 'builtin:mic-toggle',
      label: 'Mic Toggle',
      detail: 'Toggle local microphone',
      kind: 'builtin',
    }
  );

  return items;
}

/** Ensure no two actionIds share the same KeyboardEvent.code. */
export function deduplicateBindings(bindings: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  const used = new Set<string>();
  for (const [actionId, code] of Object.entries(bindings)) {
    if (!code || used.has(code)) continue;
    clean[actionId] = code;
    used.add(code);
  }
  return clean;
}

function charToKeyCode(ch: string): string | null {
  const up = ch.toUpperCase();
  if (up >= 'A' && up <= 'Z') return `Key${up}`;
  if (up >= '0' && up <= '9') return `Digit${up}`;
  return null;
}

const NUMPAD_CHANNEL_ORDER = [
  'Numpad1',
  'Numpad2',
  'Numpad3',
  'Numpad4',
  'Numpad5',
  'Numpad6',
  'Numpad7',
  'Numpad8',
  'Numpad9',
  'Numpad0',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
  'Digit9',
  'Digit0',
];

const FALLBACK_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => `Key${c}`);

export function generatePresetBindings(
  preset: 'numpad' | 'first-char',
  items: ShortcutTargetItem[]
): Record<string, string> {
  const bindings: Record<string, string> = {};
  const used = new Set<string>();

  const tryAssign = (actionId: string, candidates: string[]): boolean => {
    for (const code of candidates) {
      if (code && !used.has(code)) {
        bindings[actionId] = code;
        used.add(code);
        return true;
      }
    }
    return false;
  };

  if (preset === 'numpad') {
    // Reserve Volume +/- Numpad keys if those actions are present on the panel
    for (const item of items) {
      const act = item.keyConfig?.action;
      if (act === 'volume-up') tryAssign(item.actionId, ['NumpadAdd']);
      if (act === 'volume-down') tryAssign(item.actionId, ['NumpadSubtract']);
    }
    // Assign channels & other keys sequentially to Numpad 1..9, 0, then top-row 1..0
    for (const item of items) {
      if (item.kind === 'builtin' || bindings[item.actionId]) continue;
      tryAssign(item.actionId, NUMPAD_CHANNEL_ORDER);
    }
    // Assign built-ins to remaining dedicated Numpad function keys
    tryAssign('builtin:reply', ['NumpadEnter', 'KeyR']);
    tryAssign('builtin:level-mode', ['NumpadDecimal', 'NumpadMultiply', 'KeyL']);
    tryAssign('builtin:mic-toggle', ['NumpadDivide', 'NumpadMultiply', 'KeyM']);
    return bindings;
  }

  // First-character preset: prioritize channels/partylines so they get their own initial
  const channelsFirst = items.filter((i) => i.kind !== 'builtin');
  for (const item of channelsFirst) {
    const sourceText = `${item.label} ${item.target?.name || ''}`;
    const candidates: string[] = [];
    for (const ch of sourceText) {
      const code = charToKeyCode(ch);
      if (code && !candidates.includes(code)) candidates.push(code);
    }
    // If every character in the label/name is taken, fall back to the next unused letter
    for (const code of FALLBACK_LETTERS) {
      if (!candidates.includes(code)) candidates.push(code);
    }
    tryAssign(item.actionId, candidates);
  }

  // Built-ins take intuitive initials if still free, otherwise function keys
  tryAssign('builtin:reply', ['KeyR', 'F9', ...FALLBACK_LETTERS]);
  tryAssign('builtin:level-mode', ['KeyL', 'F10', ...FALLBACK_LETTERS]);
  tryAssign('builtin:mic-toggle', ['KeyM', 'F11', ...FALLBACK_LETTERS]);

  return bindings;
}

export function loadPanelShortcuts(
  panelId: string,
  items: ShortcutTargetItem[]
): PanelShortcutConfig {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${panelId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PanelShortcutConfig>;
      const preset: ShortcutPreset =
        parsed.preset === 'numpad' || parsed.preset === 'first-char' || parsed.preset === 'custom'
          ? parsed.preset
          : 'custom';
      const bindings =
        parsed.bindings && typeof parsed.bindings === 'object'
          ? deduplicateBindings(parsed.bindings)
          : {};
      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
        preset,
        bindings,
      };
    }
  } catch {
    // ignore storage read failures
  }
  return {
    enabled: false,
    preset: 'numpad',
    bindings: generatePresetBindings('numpad', items),
  };
}

export function savePanelShortcuts(panelId: string, cfg: PanelShortcutConfig): void {
  try {
    const payload: PanelShortcutConfig = {
      enabled: Boolean(cfg.enabled),
      preset: cfg.preset,
      bindings: deduplicateBindings(cfg.bindings),
    };
    window.localStorage.setItem(`${STORAGE_PREFIX}${panelId}`, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}
