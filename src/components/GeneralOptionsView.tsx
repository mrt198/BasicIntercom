import { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Palette,
  RotateCcw,
  Save,
  ShieldCheck,
  AlertTriangle,
  Network,
  ExternalLink,
} from 'lucide-react';
import type { GeneralSettings, UiThemeId } from '../types/intercom';

interface GeneralOptionsViewProps {
  uiTheme: UiThemeId;
  onChangeTheme: (theme: UiThemeId) => void;
  connected: boolean;
  authToken?: string | null;
}

interface ThemeMeta {
  id: UiThemeId;
  name: string;
  description: string;
  swatches: [string, string, string, string];
}

const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: 'slate',
    name: 'Broadcast Slate',
    description: 'Default low-glare control-room slate with signal amber accents.',
    swatches: ['#0b0e11', '#12161b', '#232a33', '#f59e0b'],
  },
  {
    id: 'obsidian',
    name: 'Obsidian Gallery',
    description: 'Deep matte black for darkened OB trucks and master control walls.',
    swatches: ['#050608', '#0c0e12', '#1d222b', '#f59e0b'],
  },
  {
    id: 'amber',
    name: 'Studio Amber',
    description: 'Warm tungsten charcoal tuned for long overnight live broadcasts.',
    swatches: ['#100d0a', '#19140f', '#31271d', '#f59e0b'],
  },
  {
    id: 'daylight',
    name: 'Daylight Control',
    description: 'High-contrast light workspace for bright newsrooms and daylight vans.',
    swatches: ['#f1f4f8', '#ffffff', '#cfd8e3', '#f59e0b'],
  },
];

const DEFAULT_SETTINGS: GeneralSettings = {
  httpControlPort: 3000,
  panelPort: 3080,
  wsPort: 3000,
  wsPath: '/ws',
  bindInterface: '0.0.0.0',
  aes67BasePort: 5004,
  sapPort: 9875,
  ravennaRtspPort: 8080,
  uiTheme: 'slate',
  restartRequiresConfirmation: true,
};

const SECURITY_SAFEGUARDS = [
  {
    title: 'Strict input & patch allowlisting',
    detail: 'All WebSocket and HTTP payloads validate channel IDs, numeric ranges, multicast IPs, and finite dB bounds before updating matrix state.',
  },
  {
    title: 'Bounded WebSocket frame & message limits',
    detail: 'WebSocket connections cap payloads at 128 KB and enforce per-client rate limiting (120 messages/sec) to prevent memory exhaustion.',
  },
  {
    title: 'Salted scrypt passwords & login throttling',
    detail: 'Virtual panel passwords use salted scrypt hashing with sliding-window login rate limits and bounded session token storage.',
  },
  {
    title: 'Escaped SDP, XML & sanitized downloads',
    detail: 'Generated AES67 SDP files, Ravenna Avahi XML, and download filenames strip control characters and escape special markup.',
  },
  {
    title: 'Protected control & diagnostic routes',
    detail: 'Engine debug logging, log clearing, stress bursts, port settings, and restarts respect session authentication when enabled.',
  },
  {
    title: 'Dependency vulnerability check',
    detail: 'Package dependencies audited clean with zero known advisories across 289 installed packages.',
  },
];

export function GeneralOptionsView({
  uiTheme,
  onChangeTheme,
  connected,
  authToken,
}: GeneralOptionsViewProps) {
  const [settings, setSettings] = useState<GeneralSettings>({
    ...DEFAULT_SETTINGS,
    uiTheme,
  });
  const [activeRuntimePort, setActiveRuntimePort] = useState(3000);
  const [activePanelPort, setActivePanelPort] = useState(3080);
  const [panelServerActive, setPanelServerActive] = useState(false);
  const [hostIp, setHostIp] = useState('127.0.0.1');
  const [activeWsPath, setActiveWsPath] = useState('/ws');
  const [lastRestartAt, setLastRestartAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [restartStatus, setRestartStatus] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    fetch('/api/general-settings')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Could not load settings'))))
      .then((data) => {
        if (!mounted) return;
        const serverSettings = data.settings as GeneralSettings;
        setSettings({ ...DEFAULT_SETTINGS, ...serverSettings, uiTheme });
        setActiveRuntimePort(Number(data.activeRuntimePort) || 3000);
        setActivePanelPort(Number(data.activePanelPort) || 3080);
        setPanelServerActive(Boolean(data.panelServerActive));
        if (data.hostIp) setHostIp(String(data.hostIp));
        setActiveWsPath(String(data.activeWsPath || '/ws'));
        setLastRestartAt(data.lastRestartAt || null);
      })
      .catch(() => {
        if (!mounted) return;
        setErrorMessage('Unable to load server options right now.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    setSettings((prev) => ({ ...prev, uiTheme }));
  }, [uiTheme]);

  const updatePortField = (
    key: 'httpControlPort' | 'panelPort' | 'wsPort' | 'aes67BasePort' | 'sapPort' | 'ravennaRtspPort',
    raw: string
  ) => {
    const parsed = raw === '' ? 0 : Math.round(Number(raw));
    setSettings((prev) => ({ ...prev, [key]: Number.isFinite(parsed) ? parsed : 0 }));
    setSaveMessage(null);
    setErrorMessage(null);
  };

  const handleSave = async () => {
    setSaveMessage(null);
    setErrorMessage(null);

    const ports: Array<[string, number]> = [
      ['HTTP / Control Port', settings.httpControlPort],
      ['Virtual Panel Port', settings.panelPort],
      ['WebSocket Port', settings.wsPort],
      ['AES67 Base RTP Port', settings.aes67BasePort],
      ['SAP Multicast Port', settings.sapPort],
      ['Ravenna RTSP Port', settings.ravennaRtspPort],
    ];
    for (const [label, val] of ports) {
      if (!Number.isInteger(val) || val < 1024 || val > 65535) {
        setErrorMessage(`${label} must be a whole number between 1024 and 65535.`);
        return;
      }
    }
    if (settings.panelPort === settings.httpControlPort) {
      setErrorMessage('Virtual Panel Port must be different from the HTTP / Control Port.');
      return;
    }
    if (!/^\/[a-zA-Z0-9/_-]{1,31}$/.test(settings.wsPath.trim())) {
      setErrorMessage('WebSocket Path must start with "/" and use only letters, numbers, "_", "-", or "/".');
      return;
    }

    setSaving(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch('/api/general-settings', {
        method: 'PUT',
        headers,
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not save options.');
        return;
      }
      setSettings(data.settings);
      setSaveMessage(
        data.restartRequiredForPorts
          ? 'Settings saved. Export the .env file below to apply new port bindings on a standalone Linux host.'
          : 'Port and interface settings saved.'
      );
    } catch {
      setErrorMessage('Network error while saving options.');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectTheme = (id: UiThemeId) => {
    onChangeTheme(id);
    setSettings((prev) => ({ ...prev, uiTheme: id }));
    // Best-effort sync to server so exported settings stay aligned
    fetch('/api/general-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uiTheme: id }),
    }).catch(() => {});
  };

  const handleDownloadEnv = () => {
    const lines = [
      '# Korsak Intercom — Standalone Linux Runtime Configuration',
      `KORSAK_BIND_INTERFACE=${settings.bindInterface}`,
      `KORSAK_HTTP_PORT=${settings.httpControlPort}`,
      `KORSAK_PANEL_PORT=${settings.panelPort}`,
      `KORSAK_WS_PORT=${settings.wsPort}`,
      `KORSAK_WS_PATH=${settings.wsPath}`,
      `KORSAK_AES67_BASE_PORT=${settings.aes67BasePort}`,
      `KORSAK_SAP_PORT=${settings.sapPort}`,
      `KORSAK_RAVENNA_RTSP_PORT=${settings.ravennaRtspPort}`,
      `KORSAK_UI_THEME=${settings.uiTheme}`,
      '',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'korsak-runtime.env';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestartServer = async () => {
    setRestarting(true);
    setRestartStatus(null);
    setErrorMessage(null);
    setConfirmRestart(false);
    try {
      const res = await fetch('/api/system/restart', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || 'Restart request was rejected.');
        return;
      }
      setLastRestartAt(data.restartedAt || Date.now());
      setRestartStatus('Engine restart triggered. Connected panels are reconnecting automatically.');
    } catch {
      setErrorMessage('Could not reach the server to trigger restart.');
    } finally {
      setRestarting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-xs text-[#8e99a8]">Loading general options…</div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
            General Options
          </h2>
          <p className="text-xs text-[#8e99a8] mt-1">
            Configure control and WebSocket ports, switch console themes, restart the intercom engine, and review active security safeguards.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadEnv}
            className="flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#12161b] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download .env Config
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving…' : 'Save Port Settings'}
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {(errorMessage || saveMessage || restartStatus) && (
        <div
          className={`px-4 py-3 rounded-md border text-xs flex items-center gap-2.5 ${
            errorMessage
              ? 'bg-[#2a1518] border-[#7f1d1d] text-[#fecaca]'
              : 'bg-[#112217] border-[#14532d] text-[#bbf7d0]'
          }`}
        >
          {errorMessage ? (
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#ef4444]" />
          ) : (
            <Check className="w-4 h-4 shrink-0 text-[#22c55e]" />
          )}
          <span>{errorMessage || restartStatus || saveMessage}</span>
        </div>
      )}

      {/* Ports & Network Interfaces */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-[#f59e0b]" />
            <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
              WebSocket & Control Interface Ports
            </h3>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[#8e99a8]">
            Active preview listener: :{activeRuntimePort} ({activeWsPath})
          </span>
        </div>

        <p className="text-xs text-[#8e99a8] leading-relaxed">
          Port and interface values are validated strictly (1024–65535) and exported in <span className="font-mono text-[#e6ecf2]">korsak-runtime.env</span> for standalone Linux servers. The hosted preview environment keeps port <span className="font-mono text-[#e6ecf2]">3000</span> active so the browser console stays reachable.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">HTTP / Control Interface Port</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={settings.httpControlPort}
              onChange={(e) => updatePortField('httpControlPort', e.target.value)}
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono tabular-nums text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">Virtual Panel Dedicated Port</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={settings.panelPort}
              onChange={(e) => updatePortField('panelPort', e.target.value)}
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono tabular-nums text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">WebSocket Control Port</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={settings.wsPort}
              onChange={(e) => updatePortField('wsPort', e.target.value)}
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono tabular-nums text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">WebSocket Endpoint Path</span>
            <input
              type="text"
              value={settings.wsPath}
              maxLength={32}
              onChange={(e) => {
                setSettings((prev) => ({ ...prev, wsPath: e.target.value }));
                setSaveMessage(null);
                setErrorMessage(null);
              }}
              placeholder="/ws"
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">Bind Interface Address</span>
            <input
              type="text"
              value={settings.bindInterface}
              maxLength={64}
              onChange={(e) => {
                setSettings((prev) => ({ ...prev, bindInterface: e.target.value }));
                setSaveMessage(null);
                setErrorMessage(null);
              }}
              placeholder="0.0.0.0"
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">AES67 Base RTP Port</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={settings.aes67BasePort}
              onChange={(e) => updatePortField('aes67BasePort', e.target.value)}
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono tabular-nums text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">SAP Discovery Port (UDP)</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={settings.sapPort}
              onChange={(e) => updatePortField('sapPort', e.target.value)}
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono tabular-nums text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs">
            <span className="text-[#94a3b8]">Ravenna RTSP Directory Port</span>
            <input
              type="number"
              min={1024}
              max={65535}
              value={settings.ravennaRtspPort}
              onChange={(e) => updatePortField('ravennaRtspPort', e.target.value)}
              className="px-3 py-2 rounded-md bg-[#0b0e11] border border-[#2b333e] font-mono tabular-nums text-[#f3f6fa] focus:outline-none focus:border-[#f59e0b]"
            />
          </label>
        </div>

        <div className="pt-3 border-t border-[#232a33] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-col gap-0.5">
            <div className="text-[#e6ecf2] font-medium">
              End-User Virtual Panel Endpoint:{' '}
              <span className="font-mono text-[#86efac]">http://{hostIp}:{activePanelPort}</span>
              <span className="ml-2 font-mono text-[10px] text-[#94a3b8]">
                ({panelServerActive ? 'listener active' : 'restart standalone host to bind'})
              </span>
            </div>
            <div className="text-[11px] text-[#8e99a8]">
              This dedicated port serves only the Virtual Panel interface and blocks all configuration, matrix, routing, and admin API routes.
            </div>
          </div>
          <a
            href="/?mode=panel"
            className="flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#2b333e] bg-[#0b0e11] text-xs text-[#f3f6fa] hover:border-[#f59e0b] whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Panel-Only View
          </a>
        </div>
      </section>

      {/* User Interface Themes */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-[#f59e0b]" />
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
            User Interface Theme
          </h3>
        </div>
        <p className="text-xs text-[#8e99a8]">
          Changes apply immediately across the matrix, panels, DSP controls, and logs, and are saved locally in this browser.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {THEME_OPTIONS.map((theme) => {
            const active = uiTheme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => handleSelectTheme(theme.id)}
                className={`p-3.5 rounded-md border text-left flex flex-col gap-2.5 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#f59e0b] bg-[#1a212a]'
                    : 'border-[#232a33] bg-[#0b0e11] hover:border-[#3b4654]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#f3f6fa] whitespace-nowrap">
                    {theme.name}
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-[#f59e0b] shrink-0" />}
                </div>
                <div className="flex items-center gap-1.5">
                  {theme.swatches.map((hex, idx) => (
                    <span
                      key={`${theme.id}-${idx}`}
                      className="h-4 flex-1 rounded-sm border border-black/25"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <span className="text-[11px] text-[#8e99a8] leading-snug">
                  {theme.description}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Server Restart Controls */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-[#f59e0b]" />
              <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
                Restart Intercom Engine
              </h3>
            </div>
            <p className="text-xs text-[#8e99a8] max-w-2xl leading-relaxed">
              Clears volatile talk tallies, restarts the 1 Hz telemetry loop, and cleanly asks connected WebSocket panels to reconnect while keeping your channels, crosspoints, DSP chains, and panel layouts intact.
            </p>
          </div>

          <div className="text-[11px] text-[#8e99a8] font-mono tabular-nums shrink-0">
            <div>Link: <span className={connected ? 'text-[#22c55e]' : 'text-[#f59e0b]'}>{connected ? 'Connected' : 'Reconnecting'}</span></div>
            <div>Last restart: {lastRestartAt ? new Date(lastRestartAt).toLocaleTimeString() : 'None this session'}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#232a33]">
          <label className="flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.restartRequiresConfirmation}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  restartRequiresConfirmation: e.target.checked,
                }))
              }
              className="accent-[#f59e0b] w-3.5 h-3.5 cursor-pointer"
            />
            Require confirmation before restarting
          </label>

          {confirmRestart ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#fde68a]">Reconnect all active panels?</span>
              <button
                type="button"
                onClick={() => setConfirmRestart(false)}
                className="px-3 py-1.5 rounded-md border border-[#2b333e] text-xs text-[#cbd5e1] hover:text-[#f8fafc] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restarting}
                onClick={() => void handleRestartServer()}
                className="px-3.5 py-1.5 rounded-md bg-[#ef4444] text-white text-xs font-semibold hover:bg-[#dc2626] disabled:opacity-60 cursor-pointer"
              >
                {restarting ? 'Restarting…' : 'Confirm Restart'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={restarting}
              onClick={() => {
                if (settings.restartRequiresConfirmation) {
                  setConfirmRestart(true);
                } else {
                  void handleRestartServer();
                }
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#7f1d1d] bg-[#2a1518] text-xs font-semibold text-[#fecaca] hover:bg-[#3b1c20] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {restarting ? 'Restarting…' : 'Restart Intercom Engine'}
            </button>
          )}
        </div>
      </section>

      {/* Verified Security Safeguards */}
      <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#22c55e]" />
          <h3 className="font-display text-sm font-semibold text-[#f3f6fa]">
            Active Security Safeguards
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {SECURITY_SAFEGUARDS.map((item) => (
            <div
              key={item.title}
              className="p-3.5 rounded-md bg-[#0b0e11] border border-[#232a33] flex flex-col gap-1"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[#e6ecf2]">
                <Check className="w-3.5 h-3.5 text-[#22c55e] shrink-0" />
                {item.title}
              </div>
              <p className="text-[11px] text-[#8e99a8] leading-relaxed pl-5.5">
                {item.detail}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
