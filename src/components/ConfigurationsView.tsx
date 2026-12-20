import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  FilePlus2,
  FolderOpen,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type { IntercomState, SavedConfigSummary } from '../types/intercom';

interface ConfigurationsViewProps {
  state: IntercomState;
  onResetPreset: () => void;
  authToken?: string | null;
}

export function ConfigurationsView({
  state,
  onResetPreset,
  authToken,
}: ConfigurationsViewProps) {
  const [configs, setConfigs] = useState<SavedConfigSummary[]>([]);
  const [saveName, setSaveName] = useState('');
  const [saveDesc, setSaveDesc] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmBlank, setConfirmBlank] = useState(false);
  const [confirmDefault, setConfirmDefault] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const authHeaders = (json = true): HeadersInit => {
    const h: Record<string, string> = {};
    if (json) h['Content-Type'] = 'application/json';
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  };

  const flash = (msg: string) => {
    setFeedback(msg);
    setErrorMsg(null);
    window.setTimeout(() => setFeedback(null), 3200);
  };

  const fetchList = async () => {
    try {
      const res = await fetch('/api/configs', { headers: authHeaders(false) });
      if (res.ok) {
        const d = (await res.json()) as { configs: SavedConfigSummary[] };
        setConfigs(d.configs);
      }
    } catch {
      setErrorMsg('Unable to load saved configurations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchList();
  }, [authToken]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/configs/save', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ name: saveName.trim(), description: saveDesc.trim() }),
      });
      const data = (await res.json()) as { config?: SavedConfigSummary; error?: string };
      if (!res.ok || !data.config) {
        setErrorMsg(data.error || 'Could not save configuration.');
        return;
      }
      setConfigs((prev) => [data.config!, ...prev]);
      setSaveName('');
      setSaveDesc('');
      flash(`Saved "${data.config.name}" to the server library.`);
    } finally {
      setBusy(false);
    }
  };

  const handleLoad = async (cfg: SavedConfigSummary) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/configs/load/${encodeURIComponent(cfg.id)}`, {
        method: 'POST',
        headers: authHeaders(false),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not load configuration.');
        return;
      }
      flash(`Loaded "${cfg.name}" into the live matrix.`);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (cfg: SavedConfigSummary) => {
    const res = await fetch(`/api/configs/${encodeURIComponent(cfg.id)}`, {
      method: 'DELETE',
      headers: authHeaders(false),
    });
    if (res.ok) {
      setConfigs((prev) => prev.filter((c) => c.id !== cfg.id));
      flash(`Deleted "${cfg.name}".`);
    } else {
      setErrorMsg('Could not delete configuration.');
    }
  };

  const handleStartBlank = async () => {
    setBusy(true);
    setConfirmBlank(false);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/configs/blank', {
        method: 'POST',
        headers: authHeaders(false),
      });
      if (!res.ok) {
        setErrorMsg('Could not start a blank configuration.');
        return;
      }
      flash('Started a new blank configuration (0 channels, 0 crosspoints).');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCurrent = async () => {
    const res = await fetch('/api/configs/export-current', { headers: authHeaders(false) });
    if (!res.ok) {
      setErrorMsg('Could not export active configuration.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'korsak-config-export.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportOne = async (cfg: SavedConfigSummary) => {
    const res = await fetch(`/api/configs/${encodeURIComponent(cfg.id)}/export`, {
      headers: authHeaders(false),
    });
    if (!res.ok) {
      setErrorMsg('Could not download configuration.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cfg.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'korsak-config'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { name?: string; description?: string; data?: unknown };
      const res = await fetch('/api/configs/import', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          name: parsed.name || file.name.replace(/\.json$/i, ''),
          description: parsed.description || 'Imported JSON configuration',
          data: parsed.data || parsed,
          saveToLibrary: true,
        }),
      });
      const result = (await res.json()) as { saved?: SavedConfigSummary; error?: string };
      if (!res.ok) {
        setErrorMsg(result.error || 'Could not import configuration file.');
        return;
      }
      if (result.saved) {
        setConfigs((prev) => [result.saved!, ...prev]);
      } else {
        await fetchList();
      }
      flash(`Imported and loaded "${parsed.name || file.name}".`);
    } catch {
      setErrorMsg('Invalid JSON configuration file.');
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            Show Configurations
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Save snapshots of channels, routing, IFB priorities, DSP, and panel layouts, load previous shows, or start from a clean blank configuration.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#12161b] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={() => void handleExportCurrent()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#12161b] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Active JSON
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {(errorMsg || feedback) && (
        <div
          className={`px-4 py-3 rounded-md border text-xs flex items-center gap-2.5 ${
            errorMsg
              ? 'bg-[#2a1518] border-[#7f1d1d] text-[#fecaca]'
              : 'bg-[#112217] border-[#14532d] text-[#bbf7d0]'
          }`}
        >
          {errorMsg ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#ef4444]" />
          ) : (
            <Check className="w-4 h-4 shrink-0 text-[#22c55e]" />
          )}
          <span>{errorMsg || feedback}</span>
        </div>
      )}

      {/* Save Current + Blank / Default Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4">
        <form
          onSubmit={(e) => void handleSave(e)}
          className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Save className="w-4 h-4 text-[#f59e0b]" />
              <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                Save Active Configuration
              </h3>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[#8e99a8]">
              {state.channels.length} ch · {Object.keys(state.crosspoints).length} routes · v{state.graphVersion}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
              Configuration Name
              <input
                type="text"
                required
                maxLength={64}
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder="e.g. Saturday Live OB Truck"
                className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-[#94a3b8]">
              Notes (optional)
              <input
                type="text"
                maxLength={180}
                value={saveDesc}
                onChange={(e) => setSaveDesc(e.target.value)}
                placeholder="4 cameras, 2 IFBs, Stream Deck XL"
                className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-[#7a8696]">
              Excludes user passwords, LDAP bind credentials, and active session tokens.
            </span>
            <button
              type="submit"
              disabled={busy || !saveName.trim()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save Snapshot
            </button>
          </div>
        </form>

        <div className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <FilePlus2 className="w-4 h-4 text-[#38bdf8]" />
              <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                Start Fresh
              </h3>
            </div>
            <p className="text-xs text-[#8e99a8] leading-relaxed">
              Clear the live matrix to build a show from zero channels, or restore the default studio gallery preset.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            {confirmBlank ? (
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-[#2a1518] border border-[#7f1d1d]">
                <span className="text-xs text-[#fecaca]">Clear all channels & routes?</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmBlank(false)}
                    className="px-2.5 py-1 rounded border border-[#334155] text-[11px] text-[#cbd5e1] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStartBlank()}
                    className="px-2.5 py-1 rounded bg-[#ef4444] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Confirm Blank
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmBlank(true)}
                className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-md border border-[#38bdf8]/50 bg-[#0d2433] text-xs font-semibold text-[#bae6fd] hover:bg-[#123347] cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                New Blank Configuration
              </button>
            )}

            {confirmDefault ? (
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-md bg-[#1e1a10] border border-[#f59e0b]/60">
                <span className="text-xs text-[#fde68a]">Restore default gallery?</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDefault(false)}
                    className="px-2.5 py-1 rounded border border-[#334155] text-[11px] text-[#cbd5e1] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetPreset();
                      setConfirmDefault(false);
                      flash('Restored default gallery configuration.');
                    }}
                    className="px-2.5 py-1 rounded bg-[#f59e0b] text-[#0b0e11] text-[11px] font-semibold cursor-pointer"
                  >
                    Restore
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDefault(true)}
                className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-[#2b333e] bg-[#0b0e11] text-xs text-[#cbd5e1] hover:border-[#f59e0b] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Load Default Gallery Preset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Saved Configurations List */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-[#f59e0b]" />
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              Saved Configurations
            </h3>
          </div>
          <span className="font-mono text-[11px] text-[#8e99a8]">{configs.length} saved</span>
        </div>

        {loading ? (
          <div className="text-xs text-[#8e99a8] py-4">Loading saved configurations…</div>
        ) : configs.length === 0 ? (
          <div className="text-xs text-[#8e99a8] py-8 text-center border border-dashed border-[#232a33] rounded-md">
            No saved configurations yet. Save your active show above or import a JSON configuration file.
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {configs.map((cfg) => (
              <div
                key={cfg.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-md bg-[#0b0e11] border border-[#232a33]"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#f3f6fa]">{cfg.name}</div>
                  {cfg.description && (
                    <div className="text-xs text-[#94a3b8] mt-0.5">{cfg.description}</div>
                  )}
                  <div className="font-mono text-[11px] text-[#7a8696] mt-1 tabular-nums">
                    {cfg.channelCount} channels · {cfg.panelCount} panels · {cfg.crosspointCount} routes · Saved {new Date(cfg.savedAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleLoad(cfg)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Load
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportOne(cfg)}
                    className="p-1.5 rounded-md border border-[#2b333e] text-[#cbd5e1] hover:border-[#f59e0b] cursor-pointer"
                    title="Download JSON"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(cfg)}
                    className="p-1.5 rounded-md border border-[#2b333e] text-[#94a3b8] hover:border-[#ef4444] hover:text-[#ef4444] cursor-pointer"
                    title="Delete saved configuration"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
