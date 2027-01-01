import { useEffect, useState } from 'react';
import { Copy, Check, Download, Sliders, CornerUpLeft, Plus, Minus, Package } from 'lucide-react';
import { CODEBASE_BUNDLES, HARDWARE_COMPARISON } from '../data/codebases';
import {
  type CrosspointMode,
  type IntercomState,
  crosspointKey,
  formatGainDb,
  MIN_GAIN_DB,
  MAX_GAIN_DB,
} from '../types/intercom';

interface ControllersAndCodeViewProps {
  state: IntercomState;
  activePanelId: string;
  onSetTalk: (sourceId: string, destId: string, active: boolean) => void;
  onSetCrosspoint: (params: {
    sourceId: string;
    destId: string;
    gainDb?: number;
    muted?: boolean;
    mode?: CrosspointMode;
  }) => void;
}

export function ControllersAndCodeView({
  state,
  activePanelId,
  onSetTalk,
  onSetCrosspoint,
}: ControllersAndCodeViewProps) {
  const [selectedBundleId, setSelectedBundleId] = useState(CODEBASE_BUNDLES[1].id); // Stream Deck Studio default
  const [selectedFilename, setSelectedFilename] = useState(CODEBASE_BUNDLES[1].files[0].filename);
  const [copied, setCopied] = useState(false);

  // Interactive Stream Deck Studio 1U simulator state
  const [deckMode, setDeckMode] = useState<'studio-1u' | 'mk2'>('studio-1u');
  const [deckLevelMode, setDeckLevelMode] = useState(false);
  const [selectedTargetId, setSelectedTargetId] = useState<string>('pl-a');
  type DebPackageInfo = {
    id?: string;
    packageName: string;
    version: string;
    architecture: string;
    targetLabel?: string;
    osSupport?: string;
    filename: string;
    downloadUrl: string;
    sizeBytes: number;
    sha256: string;
    compiler: string;
    glibcTarget: string;
    opusMode: string;
    depends?: string;
    installCmd?: string;
    contents: string[];
  };
  const [debPackages, setDebPackages] = useState<DebPackageInfo[]>([]);
  const [expandedDebFilename, setExpandedDebFilename] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/deb/list')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.packages)) {
          setDebPackages(data.packages);
        }
      })
      .catch(() => undefined);
  }, []);

  const activeBundle = CODEBASE_BUNDLES.find((b) => b.id === selectedBundleId) || CODEBASE_BUNDLES[0];
  const activeFile =
    activeBundle.files.find((f) => f.filename === selectedFilename) || activeBundle.files[0];

  const handleSelectBundle = (bundleId: string) => {
    setSelectedBundleId(bundleId);
    const b = CODEBASE_BUNDLES.find((x) => x.id === bundleId);
    if (b && b.files.length > 0) setSelectedFilename(b.files[0].filename);
  };

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const deckProfileId = deckMode === 'studio-1u' ? 'streamdeck-studio-1u' : 'streamdeck-mk2';
  const panelKeys =
    state.panelProfileLayouts?.[activePanelId]?.[deckProfileId] ||
    state.panelLayouts[activePanelId] ||
    [];
  const keyBySlot = new Map(panelKeys.map((k) => [k.slot, k]));
  const replyRec = state.replyHistory[activePanelId];
  const selectedXp = state.crosspoints[crosspointKey(activePanelId, selectedTargetId)];

  const stepSelectedGain = (delta: number) => {
    const current = selectedXp?.gainDb ?? 0;
    const next = Math.max(MIN_GAIN_DB, Math.min(MAX_GAIN_DB, current + delta));
    onSetCrosspoint({
      sourceId: activePanelId,
      destId: selectedTargetId,
      gainDb: next,
      muted: next <= MIN_GAIN_DB,
    });
  };

  const totalSlots = deckMode === 'studio-1u' ? 32 : 15; // true 16x2 Studio 1U or 5x3 MK.2

  return (
    <div className="flex flex-col gap-7">
      {/* Live Stream Deck Studio 1U / MK.2 Interactive Simulator */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232a33] pb-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#f3f6fa]">
              Hardware Controller Simulator
            </h2>
            <p className="text-xs text-[#8e99a8] mt-0.5">
              Bound live to <span className="font-mono text-[#e6ecf2]">{activePanelId.toUpperCase()}</span> — press keys to talk, toggle Level Mode to turn the encoder, or press Reply to answer the last caller.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#12161b] border border-[#232a33] rounded-md">
            <button
              onClick={() => setDeckMode('studio-1u')}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                deckMode === 'studio-1u' ? 'bg-[#232a33] text-[#f3f6fa]' : 'text-[#8e99a8]'
              }`}
            >
              Stream Deck Studio 1U
            </button>
            <button
              onClick={() => setDeckMode('mk2')}
              className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                deckMode === 'mk2' ? 'bg-[#232a33] text-[#f3f6fa]' : 'text-[#8e99a8]'
              }`}
            >
              SBC + Stream Deck MK.2
            </button>
          </div>
        </div>

        {/* Machined 1U Bezel */}
        <div className="bg-[#0e1115] border border-[#2d3642] rounded-lg p-5 flex flex-col lg:flex-row gap-5 items-center">
          {/* Left Encoder (Studio 1U) */}
          {deckMode === 'studio-1u' && (
            <div className="flex flex-col items-center gap-2 shrink-0 px-2">
              <div className="text-[10px] font-mono text-[#8e99a8]">GAIN ENC</div>
              <div className="w-16 h-16 rounded-full bg-[#1a2028] border-2 border-[#3b4654] flex items-center justify-center relative">
                <span className="font-mono text-[11px] font-semibold tabular-nums text-[#fde047]">
                  {formatGainDb(selectedXp?.gainDb ?? 0, selectedXp?.muted)}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => stepSelectedGain(-1.5)}
                  className="p-1.5 rounded bg-[#181d24] border border-[#2b333e] text-[#cbd5e1] hover:border-[#eab308] cursor-pointer"
                  aria-label="Decrease gain"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  onClick={() => stepSelectedGain(+1.5)}
                  className="p-1.5 rounded bg-[#181d24] border border-[#2b333e] text-[#cbd5e1] hover:border-[#eab308] cursor-pointer"
                  aria-label="Increase gain"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}

          {/* LCD Key Grid */}
          <div className="flex-1 w-full overflow-x-auto">
            <div
              className={`grid gap-2 ${
                deckMode === 'studio-1u' ? 'min-w-[780px]' : 'w-full'
              }`}
              style={{
                gridTemplateColumns:
                  deckMode === 'studio-1u' ? 'repeat(16, minmax(0, 1fr))' : 'repeat(5, minmax(0, 1fr))',
              }}
            >
              {Array.from({ length: totalSlots }).map((_, idx) => {
                const keyCfg = keyBySlot.get(idx);
                const action = keyCfg?.action ?? (keyCfg?.targetId ? 'channel' : idx === totalSlots - 2 ? 'level-mode' : idx === totalSlots - 1 ? 'reply' : 'empty');

                if (action === 'level-mode') {
                  return (
                    <button
                      key={`slot-lvl-${idx}`}
                      onClick={() => setDeckLevelMode((v) => !v)}
                      className={`aspect-square rounded-lg border-2 flex flex-col items-center justify-center gap-0.5 p-1 transition-colors cursor-pointer ${
                        deckLevelMode
                          ? 'bg-[#422006] border-[#eab308] text-[#fde047]'
                          : 'bg-[#161b22] border-[#2c3440] text-[#cbd5e1] hover:border-[#4b5563]'
                      }`}
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span className="font-mono text-[9px] font-semibold">{keyCfg?.customLabel || 'LEVEL'}</span>
                      <span className="font-mono text-[8px] opacity-80">{deckLevelMode ? 'ON' : 'OFF'}</span>
                    </button>
                  );
                }

                if (action === 'level-up' || action === 'level-down') {
                  const isUp = action === 'level-up';
                  return (
                    <button
                      key={`slot-lvlstep-${idx}`}
                      onClick={() => stepSelectedGain(isUp ? 1.5 : -1.5)}
                      className="aspect-square rounded-lg border-2 flex flex-col items-center justify-center gap-0.5 p-1 transition-colors cursor-pointer bg-[#1c1910] border-[#ca8a04] text-[#fde047] hover:bg-[#422006]"
                      title={`${isUp ? 'Increase' : 'Decrease'} selected crosspoint (${selectedTargetId.toUpperCase()}) by 1.5 dB`}
                    >
                      {isUp ? <Plus className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
                      <span className="font-mono text-[9px] font-semibold">
                        {keyCfg?.customLabel || (isUp ? 'LVL +' : 'LVL -')}
                      </span>
                      <span className="font-mono text-[8px] opacity-80">{isUp ? '+1.5dB' : '-1.5dB'}</span>
                    </button>
                  );
                }

                if (action === 'reply') {
                  return (
                    <button
                      key={`slot-rep-${idx}`}
                      disabled={!replyRec}
                      onMouseDown={() => replyRec && onSetTalk(activePanelId, replyRec.lastCallerId, true)}
                      onMouseUp={() => replyRec && onSetTalk(activePanelId, replyRec.lastCallerId, false)}
                      className={`aspect-square rounded-lg border-2 flex flex-col items-center justify-center gap-0.5 p-1 transition-colors cursor-pointer disabled:opacity-40 ${
                        replyRec
                          ? 'bg-[#4c1122] border-[#f43f5e] text-[#fecdd3] hover:bg-[#61162c]'
                          : 'bg-[#161b22] border-[#2c3440] text-[#64748b]'
                      }`}
                    >
                      <CornerUpLeft className="w-3.5 h-3.5" />
                      <span className="font-mono text-[9px] font-semibold">{keyCfg?.customLabel || 'REPLY'}</span>
                      <span className="font-mono text-[8px] truncate max-w-full">
                        {replyRec ? replyRec.lastCallerLabel : 'NONE'}
                      </span>
                    </button>
                  );
                }

                const target = action === 'channel' && keyCfg ? state.channels.find((c) => c.id === keyCfg.targetId) : undefined;
                if (!target) {
                  return (
                    <div
                      key={`slot-empty-${idx}`}
                      className="aspect-square rounded-lg bg-[#0b0e11] border border-[#1d232b]"
                    />
                  );
                }

                const xp = state.crosspoints[crosspointKey(activePanelId, target.id)];
                const isTalking = Boolean(xp?.active && xp?.mode !== 'pgm');
                const isSelected = selectedTargetId === target.id;
                const pct = xp ? Math.max(0, Math.min(100, ((xp.gainDb - MIN_GAIN_DB) / (MAX_GAIN_DB - MIN_GAIN_DB)) * 100)) : 50;

                return (
                  <button
                    key={`slot-${idx}`}
                    onMouseDown={() => {
                      setSelectedTargetId(target.id);
                      if (!deckLevelMode) onSetTalk(activePanelId, target.id, true);
                    }}
                    onMouseUp={() => {
                      if (!deckLevelMode) onSetTalk(activePanelId, target.id, false);
                    }}
                    onMouseLeave={() => {
                      if (!deckLevelMode && isTalking) onSetTalk(activePanelId, target.id, false);
                    }}
                    className={`aspect-square rounded-lg border-2 flex flex-col items-center justify-between p-1 transition-colors cursor-pointer select-none ${
                      isTalking
                        ? 'bg-[#7f1d1d] border-[#ef4444] text-white'
                        : deckLevelMode && isSelected
                        ? 'bg-[#422006] border-[#eab308] text-[#fef08a]'
                        : 'bg-[#151a21] border-[#2c3440] text-[#e6ecf2] hover:border-[#4b5563]'
                    }`}
                  >
                    <span className="font-mono text-[9px] font-semibold truncate w-full text-center">
                      {keyCfg?.customLabel || target.label}
                    </span>
                    <span className="font-mono text-[8px] tabular-nums text-[#cbd5e1]">
                      {deckLevelMode ? `${formatGainDb(xp?.gainDb ?? 0, xp?.muted)}` : isTalking ? 'TALK' : target.type.toUpperCase()}
                    </span>
                    <div className="w-full h-1 bg-[#0b0e11] rounded-sm overflow-hidden">
                      <div
                        className="h-full"
                        style={{
                          width: `${xp?.muted ? 0 : pct}%`,
                          backgroundColor: isTalking ? '#ef4444' : deckLevelMode ? '#eab308' : keyCfg?.customColor || '#22c55e',
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Encoder (Studio 1U) */}
          {deckMode === 'studio-1u' && (
            <div className="flex flex-col items-center gap-2 shrink-0 px-2">
              <div className="text-[10px] font-mono text-[#8e99a8]">VOL ENC</div>
              <div className="w-16 h-16 rounded-full bg-[#1a2028] border-2 border-[#3b4654] flex items-center justify-center relative">
                <span className="font-mono text-[11px] font-semibold tabular-nums text-[#86efac]">
                  0.0
                </span>
              </div>
              <span className="font-mono text-[9px] text-[#64748b]">HEADSET</span>
            </div>
          )}
        </div>
      </section>

      {/* Low-Cost Hardware Controller Options Table */}
      <section className="flex flex-col gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-[#f3f6fa]">
            Cheap Button Interface Options
          </h3>
          <p className="text-xs text-[#8e99a8] mt-0.5">
            Every option pairs cleanly with either a local microphone & speaker or a class-compliant USB headset.
          </p>
        </div>

        <div className="overflow-x-auto bg-[#12161b] border border-[#232a33] rounded-lg">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232a33] bg-[#0f1318] text-[11px] text-[#8e99a8]">
                <th className="py-3 px-4">Hardware Option</th>
                <th className="py-3 px-4">Est. Cost</th>
                <th className="py-3 px-4">Controls</th>
                <th className="py-3 px-4">Audio I/O</th>
                <th className="py-3 px-4">Protocol</th>
                <th className="py-3 px-4">Best For</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1e252e]">
              {HARDWARE_COMPARISON.map((row) => (
                <tr key={row.option} className="hover:bg-[#161c23]">
                  <td className="py-3 px-4 font-medium text-[#f3f6fa] whitespace-nowrap">{row.option}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-[#fde047] whitespace-nowrap">{row.cost}</td>
                  <td className="py-3 px-4 text-[#cbd5e1]">{row.controls}</td>
                  <td className="py-3 px-4 text-[#94a3b8]">{row.audioIo}</td>
                  <td className="py-3 px-4 font-mono text-[11px] text-[#7dd3fc] whitespace-nowrap">{row.protocol}</td>
                  <td className="py-3 px-4 text-[#8e99a8]">{row.bestFor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Prebuilt Debian Packages (AMD64, Raspberry Pi / NanoPi NEO2 arm64 & armhf, SBC Panel) */}
      {debPackages.length > 0 && (
        <section className="bg-[#12161b] border border-[#232a33] rounded-lg p-5 flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-md bg-[#1a212a] border border-[#2b333e] text-[#f59e0b]">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-[#f3f6fa]">
                Prebuilt Debian Packages (Full System &amp; SBC Panels)
              </h3>
              <p className="text-xs text-[#8e99a8] mt-0.5">
                Full system packages (<span className="font-mono text-[#e6ecf2]">korsak-intercom</span>) bundle the production Web UI, Node.js control &amp; HTTPS panel server (<span className="font-mono text-[#e6ecf2]">:3000/:3080</span>), C++20 <span className="font-mono text-[#e6ecf2]">libopus0</span> core engine, systemd units, Avahi mDNS, and kernel tuning. SBC packages (<span className="font-mono text-[#e6ecf2]">korsak-sbc-panel</span>) configure Stream Deck &amp; AES67 panels on Raspberry Pi / Armbian.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {debPackages.map((pkg) => {
              const isExpanded = expandedDebFilename === pkg.filename;
              return (
                <div
                  key={pkg.filename}
                  className="bg-[#0e1217] border border-[#1e252e] rounded-md p-4 flex flex-col gap-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-[#f3f6fa]">
                          {pkg.filename}
                        </span>
                        <span className="text-[11px] font-mono text-[#7dd3fc] border border-[#1e3a5f] bg-[#0c1f33] px-1.5 py-0.5 rounded">
                          {pkg.architecture}
                        </span>
                        <span className="text-[11px] text-[#8e99a8] tabular-nums">
                          {(pkg.sizeBytes / 1024).toFixed(1)} KB
                        </span>
                      </div>
                      <p className="text-xs text-[#94a3b8] mt-0.5">
                        {pkg.targetLabel || pkg.packageName} · {pkg.osSupport || pkg.glibcTarget}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedDebFilename(isExpanded ? null : pkg.filename)}
                        className="px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#cbd5e1] hover:border-[#4b5563] cursor-pointer"
                      >
                        {isExpanded ? 'Hide Contents' : 'Contents'}
                      </button>
                      <a
                        href={pkg.downloadUrl}
                        download={pkg.filename}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download .deb
                      </a>
                    </div>
                  </div>

                  <div className="bg-[#0b0e11] border border-[#1e252e] rounded px-3 py-2 font-mono text-[11px] text-[#cbd5e1] overflow-x-auto">
                    {pkg.installCmd || `sudo apt update && sudo apt install ./${pkg.filename}`}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8e99a8]">
                    <span>{pkg.opusMode}</span>
                    <span className="font-mono truncate max-w-full">SHA-256: {pkg.sha256}</span>
                  </div>
                  {pkg.depends && (
                    <div className="text-[11px] font-mono text-[#64748b] truncate">
                      Depends: {pkg.depends}
                    </div>
                  )}

                  {isExpanded && (
                    <pre className="p-3 bg-[#0b0e11] border border-[#1e252e] rounded font-mono text-[11px] text-[#94a3b8] overflow-auto max-h-[200px]">
                      {pkg.contents.join('\n')}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Downloadable Codebases Browser */}
      <section className="flex flex-col gap-4">
        <div>
          <h3 className="font-display text-base font-semibold text-[#f3f6fa]">
            Engine & Controller Source Codebases
          </h3>
          <p className="text-xs text-[#8e99a8] mt-0.5">
            Ready-to-run Linux C++20 DSP engine, Stream Deck Studio 1U / SBC daemons, MIDI, HID, ESP32-S3 firmware, and Raspberry Pi GPIO scripts.
          </p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[290px_1fr] gap-5 items-start">
          {/* Bundle Selector List */}
          <div className="flex flex-col gap-1.5 bg-[#12161b] border border-[#232a33] rounded-lg p-2">
            {CODEBASE_BUNDLES.map((bundle) => {
              const active = bundle.id === activeBundle.id;
              return (
                <button
                  key={bundle.id}
                  onClick={() => handleSelectBundle(bundle.id)}
                  className={`text-left px-3 py-2.5 rounded-md transition-colors cursor-pointer ${
                    active ? 'bg-[#232a33] text-[#f8fafc]' : 'text-[#94a3b8] hover:bg-[#181e26] hover:text-[#e6ecf2]'
                  }`}
                >
                  <div className="text-xs font-semibold">{bundle.title}</div>
                  <div className="text-[11px] text-[#7a8696] font-mono mt-0.5">
                    {bundle.estimatedCost} · {bundle.files.length} {bundle.files.length === 1 ? 'file' : 'files'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Code Viewer */}
          <div className="bg-[#12161b] border border-[#232a33] rounded-lg overflow-hidden">
            <div className="p-4 border-b border-[#232a33] flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="font-display text-sm font-semibold text-[#f3f6fa]">
                    {activeBundle.title}
                  </h4>
                  <p className="text-xs text-[#8e99a8] mt-1">
                    {activeBundle.hardware} · {activeBundle.audioIo}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => void handleCopyCode()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#181d24] border border-[#2b333e] text-xs text-[#e6ecf2] hover:border-[#f59e0b] cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#22c55e]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={`/api/download/${activeBundle.id}/${activeFile.filename}`}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#f59e0b] text-[#0b0e11] text-xs font-semibold hover:bg-[#fbbf24]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download File
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] text-[#94a3b8]">
                <div><span className="text-[#e6ecf2] font-medium">Level Mode:</span> {activeBundle.levelModeSupport}</div>
                <div><span className="text-[#e6ecf2] font-medium">Reply:</span> {activeBundle.replySupport}</div>
              </div>

              {/* File Tabs */}
              <div className="flex flex-wrap items-center gap-1 pt-1">
                {activeBundle.files.map((f) => (
                  <button
                    key={f.filename}
                    onClick={() => setSelectedFilename(f.filename)}
                    className={`px-3 py-1.5 rounded text-xs font-mono transition-colors cursor-pointer whitespace-nowrap ${
                      activeFile.filename === f.filename
                        ? 'bg-[#0b0e11] text-[#fde047] border border-[#2b333e]'
                        : 'text-[#8e99a8] hover:text-[#e6ecf2] border border-transparent'
                    }`}
                  >
                    {f.filename}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-4 py-2 bg-[#0f1318] border-b border-[#232a33] text-[11px] text-[#8e99a8]">
              {activeFile.description}
            </div>

            <pre className="p-4 text-xs font-mono leading-relaxed text-[#d6e0ec] bg-[#0b0e11] overflow-auto max-h-[520px]">
              {activeFile.content}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
