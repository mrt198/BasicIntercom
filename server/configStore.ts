import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  SavedConfigData,
  SavedConfigSnapshot,
  SavedConfigSummary,
} from '../src/types/intercom';

const CONFIG_DIR = path.resolve(process.cwd(), 'saved-configs');
const VALID_CONFIG_ID_RE = /^[a-zA-Z0-9_-]{4,48}$/;
const MAX_SAVED_CONFIGS = 50;

function ensureDir() {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

function resolveConfigPath(id: string): string | null {
  if (!VALID_CONFIG_ID_RE.test(id)) return null;
  const resolved = path.resolve(CONFIG_DIR, `${path.basename(id)}.json`);
  if (!resolved.startsWith(CONFIG_DIR + path.sep)) return null;
  return resolved;
}

function sanitizeLabel(raw: unknown, maxLen: number, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen) || fallback;
}

function toSummary(snap: SavedConfigSnapshot): SavedConfigSummary {
  return {
    id: snap.id,
    name: snap.name,
    description: snap.description,
    savedAt: snap.savedAt,
    channelCount: snap.channelCount,
    crosspointCount: snap.crosspointCount,
    panelCount: snap.panelCount,
    graphVersion: snap.graphVersion,
  };
}

export function listSavedConfigs(): SavedConfigSummary[] {
  ensureDir();
  const files = fs.readdirSync(CONFIG_DIR).filter((f) => f.endsWith('.json'));
  const summaries: SavedConfigSummary[] = [];
  for (const file of files) {
    const id = file.slice(0, -5);
    const full = resolveConfigPath(id);
    if (!full) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as SavedConfigSnapshot;
      if (parsed && parsed.id && parsed.name && parsed.data) {
        summaries.push(toSummary(parsed));
      }
    } catch {
      // Skip malformed files safely
    }
  }
  return summaries.sort((a, b) => b.savedAt - a.savedAt);
}

export function saveConfigSnapshot(params: {
  name: string;
  description?: string;
  graphVersion: number;
  data: SavedConfigData;
}): { ok: true; summary: SavedConfigSummary; snapshot: SavedConfigSnapshot } | { ok: false; error: string } {
  ensureDir();
  const existing = listSavedConfigs();
  if (existing.length >= MAX_SAVED_CONFIGS) {
    return { ok: false, error: `Maximum of ${MAX_SAVED_CONFIGS} saved configurations reached. Delete an older configuration first.` };
  }

  const name = sanitizeLabel(params.name, 64, '');
  if (!name) {
    return { ok: false, error: 'Configuration name is required.' };
  }
  const description = sanitizeLabel(params.description, 180, '');
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'cfg';
  const id = `${slug}-${crypto.randomBytes(4).toString('hex')}`;
  const full = resolveConfigPath(id);
  if (!full) return { ok: false, error: 'Could not generate a safe configuration filename.' };

  const channels = Array.isArray(params.data.channels) ? params.data.channels : [];
  const crosspoints = params.data.crosspoints && typeof params.data.crosspoints === 'object' ? params.data.crosspoints : {};
  const panelCount = channels.filter((c) => c.type === 'panel' || c.portClass === 'panel-port').length;

  const snapshot: SavedConfigSnapshot = {
    id,
    name,
    description,
    savedAt: Date.now(),
    channelCount: channels.length,
    crosspointCount: Object.keys(crosspoints).length,
    panelCount,
    graphVersion: Number.isFinite(params.graphVersion) ? params.graphVersion : 1,
    data: params.data,
  };

  fs.writeFileSync(full, JSON.stringify(snapshot, null, 2), 'utf8');
  return { ok: true, summary: toSummary(snapshot), snapshot };
}

export function loadConfigSnapshot(id: string): SavedConfigSnapshot | null {
  const full = resolveConfigPath(id);
  if (!full || !fs.existsSync(full)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as SavedConfigSnapshot;
    if (!parsed || !parsed.data || !Array.isArray(parsed.data.channels)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function deleteConfigSnapshot(id: string): boolean {
  const full = resolveConfigPath(id);
  if (!full || !fs.existsSync(full)) return false;
  fs.unlinkSync(full);
  return true;
}
