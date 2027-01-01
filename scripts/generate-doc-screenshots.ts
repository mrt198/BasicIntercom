import fs from 'fs';
import path from 'path';

const OUT_DIR = path.resolve(process.cwd(), 'public/docs/images');

const C = {
  bg: '#0b0e11',
  surface: '#12161b',
  elev: '#1a212a',
  border: '#232a33',
  borderStrong: '#2e3846',
  text: '#f3f6fa',
  textMuted: '#8e99a8',
  textDim: '#64748b',
  amber: '#f59e0b',
  amberSoft: '#2b2010',
  red: '#ef4444',
  redSoft: '#3a1418',
  green: '#22c55e',
  greenSoft: '#0f2b1b',
  cyan: '#38bdf8',
  cyanSoft: '#0f2533',
  purple: '#a855f7',
  purpleSoft: '#261438',
  teal: '#14b8a6',
  tealSoft: '#0e2826',
};

const FONT_SANS = 'Liberation Sans, DejaVu Sans, system-ui, sans-serif';
const FONT_MONO = 'JetBrains Mono, DejaVu Sans Mono, monospace';

const NAV_ITEMS = [
  { id: 'matrix', label: 'Crosspoint Matrix' },
  { id: 'panel', label: 'Virtual Panel' },
  { id: 'panel-config', label: 'Panel Config' },
  { id: 'dsp', label: 'Source DSP' },
  { id: 'meterbridge', label: 'Meterbridge' },
  { id: 'channels', label: 'Channels & 4-Wire' },
  { id: 'ifb', label: 'IFB Config' },
  { id: 'aes67', label: 'AES67, SAP & Ravenna' },
  { id: 'sip', label: 'SIP Telephone' },
  { id: 'routing', label: 'Network Routing' },
  { id: 'controllers', label: 'Hardware & Code' },
  { id: 'access', label: 'Access Control' },
  { id: 'options', label: 'General Options' },
  { id: 'docs', label: 'Docs & README' },
];

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shell(activeId: string, title: string, subtitle: string, headerRight: string, body: string): string {
  const navRows = NAV_ITEMS.map((item, i) => {
    const y = 74 + i * 36;
    const isAct = item.id === activeId;
    return `
      ${isAct ? `<rect x="10" y="${y}" width="184" height="30" rx="6" fill="${C.amberSoft}" stroke="${C.amber}" stroke-opacity="0.5"/>` : ''}
      ${isAct ? `<rect x="10" y="${y + 6}" width="3" height="18" rx="1.5" fill="${C.amber}"/>` : ''}
      <circle cx="28" cy="${y + 15}" r="3.5" fill="${isAct ? C.amber : '#3b4654'}"/>
      <text x="42" y="${y + 19}" font-family="${FONT_SANS}" font-size="11.5" font-weight="${isAct ? '700' : '500'}" fill="${isAct ? C.text : C.textMuted}">${esc(item.label)}</text>
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <defs>
    <linearGradient id="amberGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f59e0b"/>
      <stop offset="100%" stop-color="#d97706"/>
    </linearGradient>
    <linearGradient id="redKey" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#7f1d1d"/>
      <stop offset="100%" stop-color="#450a0a"/>
    </linearGradient>
    <linearGradient id="greenKey" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#14532d"/>
      <stop offset="100%" stop-color="#052e16"/>
    </linearGradient>
    <linearGradient id="cyanKey" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0c4a6e"/>
      <stop offset="100%" stop-color="#082f49"/>
    </linearGradient>
    <linearGradient id="meterVert" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0%" stop-color="#22c55e"/>
      <stop offset="68%" stop-color="#22c55e"/>
      <stop offset="82%" stop-color="#f59e0b"/>
      <stop offset="100%" stop-color="#ef4444"/>
    </linearGradient>
  </defs>

  <!-- Canvas -->
  <rect width="1280" height="720" fill="${C.bg}"/>

  <!-- Left Sidebar -->
  <rect x="0" y="0" width="204" height="720" fill="${C.surface}"/>
  <line x1="204" y1="0" x2="204" y2="720" stroke="${C.border}" stroke-width="1"/>

  <!-- Brand -->
  <rect x="14" y="16" width="32" height="32" rx="7" fill="url(#amberGrad)"/>
  <text x="30" y="38" text-anchor="middle" font-family="${FONT_SANS}" font-size="18" font-weight="800" fill="${C.bg}">K</text>
  <text x="56" y="30" font-family="${FONT_SANS}" font-size="14" font-weight="700" fill="${C.text}">Korsak</text>
  <text x="56" y="44" font-family="${FONT_MONO}" font-size="9.5" fill="${C.textDim}">INTERCOM v1.2.1</text>
  <line x1="14" y1="60" x2="190" y2="60" stroke="${C.border}" stroke-width="1"/>

  ${navRows}

  <!-- Sidebar footer -->
  <line x1="14" y1="664" x2="190" y2="664" stroke="${C.border}" stroke-width="1"/>
  <circle cx="26" cy="688" r="4" fill="${C.green}"/>
  <text x="38" y="692" font-family="${FONT_MONO}" font-size="10.5" fill="${C.textMuted}">48 kHz · 1 ms · admin</text>

  <!-- Top header -->
  <rect x="205" y="0" width="1075" height="60" fill="${C.surface}"/>
  <line x1="205" y1="60" x2="1280" y2="60" stroke="${C.border}" stroke-width="1"/>
  <text x="232" y="28" font-family="${FONT_SANS}" font-size="16" font-weight="700" fill="${C.text}">${esc(title)}</text>
  <text x="232" y="46" font-family="${FONT_SANS}" font-size="11" fill="${C.textMuted}">${esc(subtitle)}</text>
  ${headerRight}

  <!-- Main Content -->
  ${body}
</svg>`;
}

function makeCrosspointMatrix(): string {
  const names = ['DIR', 'PROD', 'STAGE', 'CAM-1', 'CAM-2', 'PGM-1', 'PARTY A', 'IFB-1'];
  const headerRight = `
    <rect x="944" y="16" width="114" height="28" rx="6" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="1001" y="34" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="600" fill="${C.text}">Level Mode</text>
    <rect x="1068" y="16" width="84" height="28" rx="6" fill="${C.redSoft}" stroke="${C.red}" stroke-opacity="0.6"/>
    <circle cx="1084" cy="30" r="3.5" fill="${C.red}"/>
    <text x="1116" y="34" text-anchor="middle" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" fill="#fca5a5">8 TALK</text>
    <rect x="1162" y="16" width="92" height="28" rx="6" fill="${C.greenSoft}" stroke="${C.green}" stroke-opacity="0.6"/>
    <circle cx="1178" cy="30" r="3.5" fill="${C.green}"/>
    <text x="1215" y="34" text-anchor="middle" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" fill="#86efac">PTPv2 OK</text>
  `;

  type CellType = { kind: 'off' | 'talk' | 'listen' | 'dim' | 'diag'; db?: string };
  const grid: CellType[][] = names.map((row, r) =>
    names.map((col, c) => {
      if (r === c) return { kind: 'diag' };
      if ((r === 0 && (c === 1 || c === 2 || c === 6)) || (r === 1 && (c === 0 || c === 6))) {
        return { kind: 'talk', db: r === 0 && c === 1 ? '0.0 dB' : '-3.0 dB' };
      }
      if ((r === 2 && c === 0) || (r === 3 && c === 6) || (r === 4 && c === 6)) {
        return { kind: 'talk', db: '-2.0 dB' };
      }
      if ((r === 5 && (c === 0 || c === 1 || c === 7)) || (r === 6 && (c === 0 || c === 1 || c === 3 || c === 4))) {
        return { kind: 'listen', db: r === 5 && c === 7 ? '-18 dB' : '0.0 dB' };
      }
      if (r === 0 && c === 7) return { kind: 'dim', db: 'DIM' };
      return { kind: 'off' };
    })
  );

  const startX = 338;
  const startY = 136;
  const cellW = 112;
  const cellH = 60;
  const gap = 4;

  let matrixSvg = `
    <rect x="232" y="84" width="1022" height="588" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="256" y="114" font-family="${FONT_MONO}" font-size="10.5" fill="${C.textDim}">SOURCE (ROW)  →  DESTINATION (COLUMN)</text>
  `;

  names.forEach((col, c) => {
    const x = startX + c * cellW;
    matrixSvg += `
      <text x="${x + (cellW - gap) / 2}" y="${startY - 12}" text-anchor="middle" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" fill="${C.text}">${col}</text>
    `;
  });

  names.forEach((row, r) => {
    const y = startY + r * cellH;
    matrixSvg += `
      <rect x="248" y="${y + 2}" width="80" height="${cellH - 8}" rx="6" fill="${C.elev}" stroke="${C.border}"/>
      <text x="288" y="${y + 32}" text-anchor="middle" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" fill="${C.text}">${row}</text>
    `;
    grid[r].forEach((cell, c) => {
      const x = startX + c * cellW;
      const w = cellW - gap;
      const h = cellH - gap;
      if (cell.kind === 'diag') {
        matrixSvg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#0d1116" stroke="#1b222c"/>`;
        matrixSvg += `<line x1="${x + 12}" y1="${y + h - 12}" x2="${x + w - 12}" y2="${y + 12}" stroke="#232a33" stroke-width="1"/>`;
      } else if (cell.kind === 'talk') {
        matrixSvg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${C.redSoft}" stroke="${C.red}" stroke-width="1.5"/>`;
        matrixSvg += `<text x="${x + w / 2}" y="${y + 24}" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="#fca5a5">TALK</text>`;
        matrixSvg += `<text x="${x + w / 2}" y="${y + 42}" text-anchor="middle" font-family="${FONT_MONO}" font-size="11" fill="${C.text}">${cell.db}</text>`;
      } else if (cell.kind === 'listen') {
        matrixSvg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${C.greenSoft}" stroke="${C.green}" stroke-width="1.2"/>`;
        matrixSvg += `<text x="${x + w / 2}" y="${y + 24}" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="#86efac">LISTEN</text>`;
        matrixSvg += `<text x="${x + w / 2}" y="${y + 42}" text-anchor="middle" font-family="${FONT_MONO}" font-size="11" fill="${C.text}">${cell.db}</text>`;
      } else if (cell.kind === 'dim') {
        matrixSvg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${C.amberSoft}" stroke="${C.amber}" stroke-width="1.5"/>`;
        matrixSvg += `<text x="${x + w / 2}" y="${y + 24}" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="${C.amber}">IFB DIM</text>`;
        matrixSvg += `<text x="${x + w / 2}" y="${y + 42}" text-anchor="middle" font-family="${FONT_MONO}" font-size="11" fill="${C.text}">-18.0 dB</text>`;
      } else {
        matrixSvg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#0f1318" stroke="${C.border}"/>`;
        matrixSvg += `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="3" fill="#2d3744"/>`;
      }
    });
  });

  // Legend row
  matrixSvg += `
    <g transform="translate(256, 642)">
      <rect x="0" y="-10" width="12" height="12" rx="3" fill="${C.redSoft}" stroke="${C.red}"/>
      <text x="19" y="0" font-family="${FONT_SANS}" font-size="11" fill="${C.textMuted}">Open Talk Crosspoint</text>
      <rect x="170" y="-10" width="12" height="12" rx="3" fill="${C.greenSoft}" stroke="${C.green}"/>
      <text x="189" y="0" font-family="${FONT_SANS}" font-size="11" fill="${C.textMuted}">Active Listen / Program Feed</text>
      <rect x="380" y="-10" width="12" height="12" rx="3" fill="${C.amberSoft}" stroke="${C.amber}"/>
      <text x="399" y="0" font-family="${FONT_SANS}" font-size="11" fill="${C.textMuted}">IFB Priority Ducking (DIM)</text>
    </g>
  `;

  return shell(
    'matrix',
    'Crosspoint Matrix',
    'Lock-free variable-level intercom matrix (-∞ to +12 dB) · Click any crosspoint to toggle or adjust gain',
    headerRight,
    matrixSvg
  );
}

function makeVirtualPanel(): string {
  const headerRight = `
    <rect x="920" y="16" width="112" height="28" rx="6" fill="${C.greenSoft}" stroke="${C.green}" stroke-opacity="0.7"/>
    <text x="976" y="34" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="700" fill="#86efac">⌨ Keys On</text>
    <rect x="1042" y="16" width="106" height="28" rx="6" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="1084" y="34" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="600" fill="${C.text}">Reply</text>
    <rect x="1116" y="21" width="24" height="18" rx="4" fill="${C.bg}" stroke="${C.borderStrong}"/>
    <text x="1128" y="34" text-anchor="middle" font-family="${FONT_MONO}" font-size="9.5" fill="${C.amber}">NE</text>
    <rect x="1158" y="16" width="96" height="28" rx="6" fill="${C.amber}" />
    <text x="1206" y="34" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="700" fill="${C.bg}">Level Mode</text>
  `;

  const toolbar = `
    <rect x="232" y="80" width="1022" height="64" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="252" y="102" font-family="${FONT_MONO}" font-size="10" fill="${C.textDim}">STATION</text>
    <rect x="252" y="108" width="168" height="26" rx="5" fill="${C.bg}" stroke="${C.borderStrong}"/>
    <text x="262" y="125" font-family="${FONT_SANS}" font-size="11.5" font-weight="600" fill="${C.text}">DIR — Director Panel</text>

    <text x="444" y="102" font-family="${FONT_MONO}" font-size="10" fill="${C.textDim}">AUDIO INPUT (WEBRTC OPUS)</text>
    <rect x="444" y="108" width="212" height="26" rx="5" fill="${C.bg}" stroke="${C.borderStrong}"/>
    <text x="454" y="125" font-family="${FONT_SANS}" font-size="11" fill="${C.text}">USB Headset (Echo Cancel)</text>

    <text x="680" y="102" font-family="${FONT_MONO}" font-size="10" fill="${C.textDim}">AUDIO OUTPUT</text>
    <rect x="680" y="108" width="206" height="26" rx="5" fill="${C.bg}" stroke="${C.borderStrong}"/>
    <text x="690" y="125" font-family="${FONT_SANS}" font-size="11" fill="${C.text}">Headset Return (setSinkId)</text>

    <text x="912" y="102" font-family="${FONT_MONO}" font-size="10" fill="${C.textDim}">MASTER VOLUME</text>
    <rect x="912" y="117" width="276" height="8" rx="4" fill="#1e2733"/>
    <rect x="912" y="117" width="234" height="8" rx="4" fill="${C.amber}"/>
    <circle cx="1146" cy="121" r="8" fill="#fbbf24" stroke="${C.bg}" stroke-width="2"/>
    <text x="1234" y="125" text-anchor="end" font-family="${FONT_MONO}" font-size="12" font-weight="700" fill="${C.amber}">85%</text>
  `;

  const keys = [
    { label: 'PROD', sub: 'SMART · TALK', state: 'talk', db: '0.0 dB', badge: 'N1', meter: 0.78 },
    { label: 'STAGE', sub: 'INCOMING CALL', state: 'tally', db: '-1.5 dB', badge: 'N2', meter: 0.62 },
    { label: 'CAM-1', sub: 'MOMENTARY', state: 'idle', db: '0.0 dB', badge: 'N3', meter: 0.12 },
    { label: 'PARTY A', sub: 'DEFAULT TALK', state: 'talk', db: '-3.0 dB', badge: 'N4', meter: 0.71 },
    { label: 'PGM-1', sub: 'LISTEN-ONLY', state: 'listen', db: '-6.0 dB', badge: 'N5', meter: 0.55 },
    { label: 'SIP DIAL', sub: 'OPEN KEYPAD', state: 'sip', db: 'KEYPAD', badge: 'N6', meter: 0 },
    { label: 'VOL +', sub: 'MASTER +5%', state: 'vol', db: '+5%', badge: 'N+', meter: 0 },
    { label: 'VOL −', sub: 'MASTER −5%', state: 'vol', db: '−5%', badge: 'N-', meter: 0 },
  ];

  const keyW = 240;
  const keyH = 196;
  const gx = 20;
  const gy = 20;
  const ox = 232;
  const oy = 172;

  const keyCards = keys.map((k, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x = ox + col * (keyW + gx);
    const y = oy + row * (keyH + gy);

    const fill =
      k.state === 'talk'
        ? 'url(#redKey)'
        : k.state === 'tally'
        ? 'url(#greenKey)'
        : k.state === 'listen'
        ? 'url(#cyanKey)'
        : k.state === 'sip'
        ? C.purpleSoft
        : k.state === 'vol'
        ? C.tealSoft
        : C.surface;
    const stroke =
      k.state === 'talk'
        ? C.red
        : k.state === 'tally'
        ? C.green
        : k.state === 'listen'
        ? C.cyan
        : k.state === 'sip'
        ? C.purple
        : k.state === 'vol'
        ? C.teal
        : C.borderStrong;

    const showMeter = k.state !== 'sip' && k.state !== 'vol';
    const meterH = 82;
    const activeH = Math.round(meterH * k.meter);

    return `
      <rect x="${x}" y="${y}" width="${keyW}" height="${keyH}" rx="12" fill="${fill}" stroke="${stroke}" stroke-width="${k.state === 'tally' || k.state === 'talk' ? '2.5' : '1.5'}"/>
      <!-- Shortcut badge -->
      <rect x="${x + keyW - 44}" y="${y + 12}" width="32" height="20" rx="4" fill="#0b0e11" fill-opacity="0.85" stroke="${C.borderStrong}"/>
      <text x="${x + keyW - 28}" y="${y + 26}" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${C.amber}">${k.badge}</text>
      <!-- Sub label -->
      <text x="${x + 16}" y="${y + 26}" font-family="${FONT_MONO}" font-size="9.5" font-weight="700" fill="${k.state === 'tally' ? '#86efac' : k.state === 'talk' ? '#fca5a5' : C.textMuted}">${k.sub}</text>
      <!-- Main label -->
      <text x="${x + keyW / 2}" y="${y + (showMeter ? 84 : 112)}" text-anchor="middle" font-family="${FONT_SANS}" font-size="28" font-weight="800" fill="${C.text}">${k.label}</text>
      <text x="${x + keyW / 2}" y="${y + (showMeter ? 106 : 138)}" text-anchor="middle" font-family="${FONT_MONO}" font-size="11.5" fill="${C.textMuted}">${k.db}</text>
      ${
        showMeter
          ? `
        <!-- − / Meter / + crosspoint trim strip -->
        <rect x="${x + 18}" y="${y + 128}" width="44" height="44" rx="8" fill="#0b0e11" fill-opacity="0.72" stroke="${C.borderStrong}"/>
        <text x="${x + 40}" y="${y + 157}" text-anchor="middle" font-family="${FONT_MONO}" font-size="20" font-weight="700" fill="${C.text}">−</text>

        <rect x="${x + 76}" y="${y + 142}" width="88" height="16" rx="4" fill="#0b0e11" fill-opacity="0.85" stroke="${C.border}"/>
        <rect x="${x + 79}" y="${y + 145}" width="${Math.round(82 * k.meter)}" height="10" rx="2" fill="${k.state === 'talk' ? C.red : k.state === 'listen' ? C.cyan : C.green}"/>

        <rect x="${x + keyW - 62}" y="${y + 128}" width="44" height="44" rx="8" fill="#0b0e11" fill-opacity="0.72" stroke="${C.borderStrong}"/>
        <text x="${x + keyW - 40}" y="${y + 157}" text-anchor="middle" font-family="${FONT_MONO}" font-size="20" font-weight="700" fill="${C.text}">+</text>
        <text x="${x + keyW / 2}" y="${y + 184}" text-anchor="middle" font-family="${FONT_MONO}" font-size="9" fill="${C.textDim}">CROSSPOINT LEVEL ${Math.round(activeH / meterH * 100)}%</text>
      `
          : `
        <rect x="${x + 56}" y="${y + 154}" width="128" height="24" rx="6" fill="#0b0e11" fill-opacity="0.55" stroke="${stroke}" stroke-opacity="0.5"/>
        <text x="${x + keyW / 2}" y="${y + 170}" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" fill="${C.text}">${k.state === 'sip' ? 'DTMF DIALPAD' : 'ALSA / WEB VOL'}</text>
      `
      }
    `;
  }).join('');

  const footer = `
    <rect x="232" y="610" width="1022" height="62" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <circle cx="256" cy="641" r="5" fill="${C.green}"/>
    <text x="270" y="637" font-family="${FONT_SANS}" font-size="12" font-weight="600" fill="${C.text}">Keyboard Shortcuts Active · Preset: Numberpad (duplicates blocked)</text>
    <text x="270" y="655" font-family="${FONT_MONO}" font-size="10.5" fill="${C.textMuted}">Hold N1–N4 for PTT · N5 Listen-Only · N+/N− Master Volume · NE Reply · Num . Level Mode · Num / Mic Toggle</text>
  `;

  return shell(
    'panel',
    'Virtual Panel',
    'HTTPS :3080 · WebRTC Opus low-latency audio · Per-panel configurable keyboard shortcuts & −/+ crosspoint trim',
    headerRight,
    toolbar + keyCards + footer
  );
}

function makeMeterbridge(): string {
  const headerRight = `
    <rect x="1032" y="16" width="112" height="28" rx="6" fill="${C.amberSoft}" stroke="${C.amber}"/>
    <text x="1088" y="34" text-anchor="middle" font-family="${FONT_MONO}" font-size="11" font-weight="700" fill="${C.amber}">SOLO: STAGE</text>
    <rect x="1154" y="16" width="100" height="28" rx="6" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="1204" y="34" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="600" fill="${C.text}">Clear Solo</text>
  `;

  const incoming = [
    { name: 'DIR', type: 'PANEL', level: 0.72, peak: 0.80, gain: '0.0 dB', solo: false, mute: false },
    { name: 'PROD', type: 'PANEL', level: 0.56, peak: 0.68, gain: '-2.5 dB', solo: false, mute: false },
    { name: 'STAGE', type: 'AES67', level: 0.84, peak: 0.91, gain: '+1.5 dB', solo: true, mute: false },
    { name: 'CAM-1', type: '4-WIRE', level: 0.48, peak: 0.59, gain: '0.0 dB', solo: false, mute: false },
    { name: 'CAM-2', type: '4-WIRE', level: 0.34, peak: 0.44, gain: '+3.0 dB', solo: false, mute: false },
    { name: 'PGM-1', type: 'PGM', level: 0.68, peak: 0.76, gain: '-1.0 dB', solo: false, mute: false },
    { name: 'PARTY A', type: 'BUS', level: 0.62, peak: 0.74, gain: '0.0 dB', solo: false, mute: false },
    { name: 'SIP-1', type: 'SIP', level: 0.0, peak: 0.0, gain: '0.0 dB', solo: false, mute: true },
  ];

  const cardW = 118;
  const gap = 11;
  const ox = 232;

  const stripSvgs = incoming.map((ch, i) => {
    const x = ox + i * (cardW + gap);
    const segs = 20;
    const meterTop = 148;
    const segH = 7.5;
    const segGap = 2.5;
    const lit = Math.round(ch.level * segs);
    const peakIdx = Math.max(0, Math.min(segs - 1, Math.round(ch.peak * segs) - 1));

    let segRects = '';
    for (let s = 0; s < segs; s++) {
      const sy = meterTop + (segs - 1 - s) * (segH + segGap);
      const isLit = s < lit;
      const isPeak = ch.peak > 0 && s === peakIdx;
      const baseColor = s >= 17 ? C.red : s >= 13 ? C.amber : C.green;
      segRects += `<rect x="${x + 38}" y="${sy}" width="20" height="${segH}" rx="1.5" fill="${isLit || isPeak ? baseColor : '#1c242e'}"/>`;
      segRects += `<rect x="${x + 64}" y="${sy}" width="20" height="${segH}" rx="1.5" fill="${isLit || isPeak ? baseColor : '#1c242e'}"/>`;
    }

    const sliderPos = Math.round((i % 3) * 14);
    return `
      <rect x="${x}" y="114" width="${cardW}" height="388" rx="8" fill="${C.surface}" stroke="${ch.solo ? C.amber : C.border}" stroke-width="${ch.solo ? '2' : '1'}"/>
      <text x="${x + cardW / 2}" y="133" text-anchor="middle" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" fill="${C.text}">${ch.name}</text>
      <text x="${x + cardW / 2}" y="144" text-anchor="middle" font-family="${FONT_MONO}" font-size="8.5" fill="${C.textDim}">${ch.type}</text>
      <text x="${x + 28}" y="${meterTop + 8}" text-anchor="end" font-family="${FONT_MONO}" font-size="8.5" fill="${C.textDim}">0</text>
      <text x="${x + 28}" y="${meterTop + 58}" text-anchor="end" font-family="${FONT_MONO}" font-size="8.5" fill="${C.textDim}">-12</text>
      <text x="${x + 28}" y="${meterTop + 118}" text-anchor="end" font-family="${FONT_MONO}" font-size="8.5" fill="${C.textDim}">-30</text>
      <text x="${x + 28}" y="${meterTop + 195}" text-anchor="end" font-family="${FONT_MONO}" font-size="8.5" fill="${C.textDim}">-60</text>
      ${segRects}
      <!-- Gain slider -->
      <line x1="${x + 14}" y1="364" x2="${x + cardW - 14}" y2="364" stroke="${C.borderStrong}" stroke-width="1"/>
      <text x="${x + cardW / 2}" y="381" text-anchor="middle" font-family="${FONT_MONO}" font-size="11" font-weight="700" fill="${C.text}">${ch.gain}</text>
      <rect x="${x + 16}" y="392" width="${cardW - 32}" height="6" rx="3" fill="#1e2733"/>
      <rect x="${x + 16}" y="392" width="${42 + sliderPos}" height="6" rx="3" fill="${ch.solo ? C.amber : C.green}"/>
      <circle cx="${x + 58 + sliderPos}" cy="395" r="6" fill="#e2e8f0"/>
      <!-- -1 / 0 / +1 -->
      <rect x="${x + 14}" y="410" width="28" height="22" rx="4" fill="${C.elev}" stroke="${C.borderStrong}"/>
      <text x="${x + 28}" y="425" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" fill="${C.text}">−1</text>
      <rect x="${x + 45}" y="410" width="28" height="22" rx="4" fill="${C.elev}" stroke="${C.borderStrong}"/>
      <text x="${x + 59}" y="425" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" fill="${C.text}">0</text>
      <rect x="${x + 76}" y="410" width="28" height="22" rx="4" fill="${C.elev}" stroke="${C.borderStrong}"/>
      <text x="${x + 90}" y="425" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" fill="${C.text}">+1</text>
      <!-- Mute + Admin Solo -->
      <rect x="${x + 14}" y="440" width="${cardW - 28}" height="24" rx="4" fill="${ch.mute ? C.redSoft : C.elev}" stroke="${ch.mute ? C.red : C.borderStrong}"/>
      <text x="${x + cardW / 2}" y="456" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="${ch.mute ? '#fca5a5' : C.textMuted}">${ch.mute ? 'MUTED' : 'MUTE'}</text>
      <rect x="${x + 14}" y="470" width="${cardW - 28}" height="24" rx="4" fill="${ch.solo ? C.amber : C.elev}" stroke="${ch.solo ? C.amber : C.borderStrong}"/>
      <text x="${x + cardW / 2}" y="486" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="${ch.solo ? C.bg : C.text}">SOLO</text>
    `;
  }).join('');

  const outgoing = [
    { name: 'DIR Return', pct: 0.72, db: '-9.4 dBFS', dim: false },
    { name: 'PROD Return', pct: 0.61, db: '-14.2 dBFS', dim: false },
    { name: 'IFB-1 Ear', pct: 0.36, db: '-26.8 dBFS', dim: true },
    { name: '4-WIRE 1 TX', pct: 0.66, db: '-11.5 dBFS', dim: false },
    { name: 'PARTY A Mix', pct: 0.79, db: '-6.8 dBFS', dim: false },
    { name: 'PGM-1 Bus', pct: 0.54, db: '-17.1 dBFS', dim: false },
  ];

  const outSvgs = outgoing.map((o, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 232 + col * 345;
    const y = 548 + row * 66;
    return `
      <rect x="${x}" y="${y}" width="332" height="54" rx="8" fill="${C.surface}" stroke="${o.dim ? C.amber : C.border}"/>
      <text x="${x + 14}" y="${y + 22}" font-family="${FONT_SANS}" font-size="11.5" font-weight="700" fill="${C.text}">${o.name}</text>
      ${o.dim ? `<rect x="${x + 96}" y="${y + 10}" width="34" height="16" rx="3" fill="${C.amberSoft}" stroke="${C.amber}"/><text x="${x + 113}" y="${y + 22}" text-anchor="middle" font-family="${FONT_MONO}" font-size="9" font-weight="700" fill="${C.amber}">DIM</text>` : ''}
      <text x="${x + 318}" y="${y + 22}" text-anchor="end" font-family="${FONT_MONO}" font-size="10.5" fill="${C.textMuted}">${o.db}</text>
      <rect x="${x + 14}" y="${y + 32}" width="304" height="12" rx="3" fill="#1c242e"/>
      <rect x="${x + 14}" y="${y + 32}" width="${Math.round(304 * o.pct)}" height="12" rx="3" fill="${o.dim ? C.amber : C.green}"/>
    `;
  }).join('');

  return shell(
    'meterbridge',
    'Meterbridge',
    'Calibrated -60 to 0 dBFS peak-hold meters · Input gain balance & Admin-only Solo (PFL)',
    headerRight,
    `
      <text x="232" y="100" font-family="${FONT_MONO}" font-size="11" font-weight="700" fill="${C.amber}">INCOMING AUDIO TO ENGINE (GAIN BALANCE + ADMIN SOLO)</text>
      ${stripSvgs}
      <text x="232" y="534" font-family="${FONT_MONO}" font-size="11" font-weight="700" fill="${C.green}">OUTGOING AUDIO FROM ENGINE (POST-MATRIX SUMS)</text>
      ${outSvgs}
    `
  );
}

function makePanelConfig(): string {
  const headerRight = `
    <rect x="1008" y="16" width="136" height="28" rx="6" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="1076" y="34" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="600" fill="${C.text}">Stream Deck MK.2</text>
    <rect x="1154" y="16" width="100" height="28" rx="6" fill="${C.amber}"/>
    <text x="1204" y="34" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="700" fill="${C.bg}">Save Layout</text>
  `;

  const tiles = [
    { l: 'PROD', sub: 'SMART', bg: '#7f1d1d', bd: '#ef4444' },
    { l: 'PARTY A', sub: 'DEF TALK', bg: '#14532d', bd: '#22c55e' },
    { l: 'STAGE', sub: 'TALK', bg: '#7f1d1d', bd: '#ef4444' },
    { l: 'REPLY', sub: 'LAST', bg: '#78350f', bd: '#f59e0b' },
    { l: 'SIP', sub: 'DIALPAD', bg: '#581c87', bd: '#a855f7' },
    { l: 'CAM-1', sub: 'MOMENT', bg: '#064e3b', bd: '#10b981' },
    { l: 'PGM-1', sub: 'LISTEN', bg: '#0c4a6e', bd: '#38bdf8' },
    { l: '4W-1', sub: 'LISTEN', bg: '#0c4a6e', bd: '#38bdf8' },
    { l: 'VOL +', sub: '+5%', bg: '#134e4a', bd: '#14b8a6' },
    { l: 'VOL −', sub: '−5%', bg: '#134e4a', bd: '#14b8a6' },
    { l: 'LVL +', sub: 'UP', bg: '#1e293b', bd: '#64748b' },
    { l: 'LVL −', sub: 'DN', bg: '#1e293b', bd: '#64748b' },
    { l: 'LVL', sub: 'MODE', bg: '#78350f', bd: '#f59e0b' },
    { l: 'PG +', sub: 'PAGE', bg: '#1e293b', bd: '#475569' },
    { l: '', sub: 'EMPTY', bg: '#0d1116', bd: '#232a33' },
  ];

  const tileSvgs = tiles.map((t, idx) => {
    const col = idx % 5;
    const row = Math.floor(idx / 5);
    const x = 250 + col * 78;
    const y = 216 + row * 68;
    return `
      <rect x="${x}" y="${y}" width="72" height="60" rx="8" fill="${t.bg}" stroke="${t.bd}" stroke-width="2"/>
      <text x="${x + 36}" y="${y + 32}" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="800" fill="${C.text}">${t.l}</text>
      <text x="${x + 36}" y="${y + 47}" text-anchor="middle" font-family="${FONT_MONO}" font-size="8" fill="#cbd5e1">${t.sub}</text>
    `;
  }).join('');

  const palette = [
    { label: 'DIR', c: C.red },
    { label: 'PROD', c: C.red },
    { label: 'STAGE', c: C.red },
    { label: 'CAM-1', c: C.green },
    { label: 'CAM-2', c: C.green },
    { label: 'PARTY A', c: C.cyan },
    { label: 'PGM-1', c: C.cyan },
    { label: '4W-1', c: C.teal },
    { label: 'IFB-1', c: C.amber },
    { label: 'LISTEN-ONLY', c: C.cyan },
    { label: 'DEFAULT TALK', c: C.green },
    { label: 'DEFAULT LISTEN', c: C.cyan },
    { label: 'REPLY', c: C.amber },
    { label: 'SIP DIAL', c: C.purple },
    { label: 'LVL MODE', c: C.amber },
    { label: 'LVL + / −', c: '#64748b' },
    { label: 'VOL + / −', c: C.teal },
    { label: 'PG − / +', c: '#64748b' },
    { label: 'ALL MUTE', c: C.red },
    { label: 'BEEP', c: '#64748b' },
  ];
  const palSvgs = palette.map((p, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = 682 + col * 140;
    const y = 216 + row * 40;
    return `
      <rect x="${x}" y="${y}" width="132" height="32" rx="6" fill="${C.elev}" stroke="${p.c}" stroke-opacity="0.55"/>
      <circle cx="${x + 12}" cy="${y + 16}" r="3.5" fill="${p.c}"/>
      <text x="${x + 22}" y="${y + 20}" font-family="${FONT_MONO}" font-size="9.5" font-weight="600" fill="${C.text}">${p.label}</text>
    `;
  }).join('');

  const body = `
    <!-- Top Bar: Panel Software & OTA Updates -->
    <rect x="232" y="76" width="1022" height="82" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="252" y="102" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="${C.text}">Panel Software &amp; OTA Updates</text>
    <text x="498" y="102" font-family="${FONT_MONO}" font-size="10" fill="${C.green}">SBC v1.2.1 · ESP32-P4 v1.2.1</text>

    <rect x="920" y="86" width="118" height="26" rx="5" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="979" y="103" text-anchor="middle" font-family="${FONT_SANS}" font-size="10" font-weight="600" fill="${C.text}">Upload ESP32 .bin</text>
    <rect x="1046" y="86" width="96" height="26" rx="5" fill="${C.amber}"/>
    <text x="1094" y="103" text-anchor="middle" font-family="${FONT_SANS}" font-size="10" font-weight="700" fill="${C.bg}">Update All</text>
    <rect x="1150" y="86" width="88" height="26" rx="5" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="1194" y="103" text-anchor="middle" font-family="${FONT_SANS}" font-size="10" font-weight="600" fill="${C.textMuted}">Pages: 2 ▾</text>

    <rect x="252" y="118" width="484" height="30" rx="6" fill="${C.bg}" stroke="${C.borderStrong}"/>
    <circle cx="268" cy="133" r="4" fill="${C.amber}"/>
    <text x="280" y="137" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${C.text}">sbc-pi2-booth · Stream Deck MK.2</text>
    <text x="530" y="137" font-family="${FONT_MONO}" font-size="9.5" fill="${C.amber}">v1.2.0 → v1.2.1</text>
    <rect x="668" y="123" width="60" height="20" rx="4" fill="${C.amber}"/>
    <text x="698" y="137" text-anchor="middle" font-family="${FONT_SANS}" font-size="9.5" font-weight="700" fill="${C.bg}">Update</text>

    <rect x="748" y="118" width="490" height="30" rx="6" fill="${C.bg}" stroke="${C.borderStrong}"/>
    <circle cx="764" cy="133" r="4" fill="${C.green}"/>
    <text x="776" y="137" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${C.text}">esp32p4-studio-a · PoE 240×240</text>
    <text x="1084" y="137" font-family="${FONT_MONO}" font-size="9.5" fill="${C.green}">v1.2.1 Up to date</text>

    <!-- Row 1 Left: Compact Key Panel -->
    <rect x="232" y="172" width="416" height="260" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="250" y="198" font-family="${FONT_SANS}" font-size="12.5" font-weight="700" fill="${C.text}">Stream Deck MK.2 — Page 1 / 2</text>
    <text x="598" y="198" font-family="${FONT_MONO}" font-size="9.5" fill="${C.textDim}">5×3</text>
    ${tileSvgs}

    <!-- Row 1 Right: Available Buttons Palette -->
    <rect x="664" y="172" width="590" height="260" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="682" y="198" font-family="${FONT_SANS}" font-size="12.5" font-weight="700" fill="${C.text}">Available Buttons</text>
    <text x="802" y="198" font-family="${FONT_MONO}" font-size="9.5" fill="${C.textMuted}">Drag onto a key or click to assign · Drop slot here to clear</text>
    ${palSvgs}

    <!-- Row 2: Full-width Key Slot / Encoder Inspector -->
    <rect x="232" y="446" width="1022" height="106" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="252" y="472" font-family="${FONT_SANS}" font-size="12.5" font-weight="700" fill="${C.text}">Key Slot #1 Inspector — PROD</text>
    <text x="454" y="472" font-family="${FONT_MONO}" font-size="9.5" fill="${C.cyan}">Listen opens reverse crosspoint (PROD → DIR)</text>
    ${[
      { lbl: 'ACTION', val: 'Channel · PROD' },
      { lbl: 'KEY MODE', val: 'Smart (Tap/Hold/Dbl)' },
      { lbl: 'LABEL', val: 'PROD' },
      { lbl: 'FILL COLOUR', val: '#7f1d1d (Crimson)' },
    ].map((f, i) => {
      const x = 252 + i * 248;
      return `
        <text x="${x}" y="498" font-family="${FONT_MONO}" font-size="9" fill="${C.textDim}">${f.lbl}</text>
        <rect x="${x}" y="505" width="234" height="32" rx="6" fill="${C.bg}" stroke="${C.borderStrong}"/>
        <text x="${x + 12}" y="525" font-family="${FONT_SANS}" font-size="11.5" fill="${C.text}">${f.val}</text>
      `;
    }).join('')}

    <!-- Row 3: Permanent Speak & Permanent Listen Drop Zones -->
    <rect x="232" y="566" width="502" height="108" rx="10" fill="${C.surface}" stroke="${C.red}" stroke-opacity="0.45"/>
    <text x="252" y="592" font-family="${FONT_SANS}" font-size="12.5" font-weight="700" fill="#fca5a5">Permanent Speak (Always Talking)</text>
    <text x="252" y="610" font-family="${FONT_MONO}" font-size="9.5" fill="${C.textMuted}">Drop a channel or pick below to transmit continuously</text>
    <rect x="252" y="624" width="112" height="30" rx="6" fill="${C.redSoft}" stroke="${C.red}"/>
    <text x="308" y="643" text-anchor="middle" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" fill="#fca5a5">PARTY A ×</text>
    <rect x="374" y="624" width="340" height="30" rx="6" fill="${C.bg}" stroke="${C.borderStrong}" stroke-dasharray="4 3"/>
    <text x="544" y="643" text-anchor="middle" font-family="${FONT_MONO}" font-size="9.5" fill="${C.textDim}">+ Drop channel here</text>

    <rect x="752" y="566" width="502" height="108" rx="10" fill="${C.surface}" stroke="${C.green}" stroke-opacity="0.45"/>
    <text x="772" y="592" font-family="${FONT_SANS}" font-size="12.5" font-weight="700" fill="#86efac">Permanent Listen (Always Audible)</text>
    <text x="772" y="610" font-family="${FONT_MONO}" font-size="9.5" fill="${C.textMuted}">Drop a channel or pick below to hear continuously</text>
    <rect x="772" y="624" width="98" height="30" rx="6" fill="${C.greenSoft}" stroke="${C.green}"/>
    <text x="821" y="643" text-anchor="middle" font-family="${FONT_MONO}" font-size="10.5" font-weight="700" fill="#86efac">PGM-1 ×</text>
    <rect x="880" y="624" width="354" height="30" rx="6" fill="${C.bg}" stroke="${C.borderStrong}" stroke-dasharray="4 3"/>
    <text x="1057" y="643" text-anchor="middle" font-family="${FONT_MONO}" font-size="9.5" fill="${C.textDim}">+ Drop channel here</text>
  `;

  return shell(
    'panel-config',
    'Panel Config',
    'OTA updates, compact key panel + button palette, slot inspector & permanent speak/listen routes',
    headerRight,
    body
  );
}

function makeSipTelephone(): string {
  const headerRight = `
    <rect x="1044" y="16" width="210" height="28" rx="6" fill="${C.greenSoft}" stroke="${C.green}" stroke-opacity="0.7"/>
    <circle cx="1062" cy="30" r="4" fill="${C.green}"/>
    <text x="1156" y="34" text-anchor="middle" font-family="${FONT_MONO}" font-size="11" font-weight="700" fill="#86efac">SIP Trunk Registered</text>
  `;

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
  const keySvgs = keys.map((d, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 256 + col * 92;
    const y = 204 + row * 72;
    return `
      <rect x="${x}" y="${y}" width="82" height="60" rx="8" fill="${C.elev}" stroke="${C.borderStrong}"/>
      <text x="${x + 41}" y="${y + 39}" text-anchor="middle" font-family="${FONT_MONO}" font-size="24" font-weight="700" fill="${C.text}">${d}</text>
    `;
  }).join('');

  const body = `
    <!-- Dialpad column -->
    <rect x="232" y="84" width="314" height="590" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="256" y="114" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${C.text}">DTMF Dialpad</text>
    <rect x="256" y="130" width="266" height="54" rx="8" fill="${C.bg}" stroke="${C.borderStrong}"/>
    <text x="389" y="165" text-anchor="middle" font-family="${FONT_MONO}" font-size="21" font-weight="700" fill="${C.text}">+44 20 7946 0192</text>
    ${keySvgs}
    <rect x="256" y="502" width="128" height="44" rx="8" fill="${C.green}"/>
    <text x="320" y="529" text-anchor="middle" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${C.bg}">Dial Call</text>
    <rect x="394" y="502" width="128" height="44" rx="8" fill="${C.red}"/>
    <text x="458" y="529" text-anchor="middle" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${C.text}">Hang Up</text>
    <text x="389" y="582" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" fill="${C.textDim}">Also accessible via SIP DIAL key on</text>
    <text x="389" y="598" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" fill="${C.textDim}">Virtual Panel &amp; Stream Deck key grid</text>

    <!-- Active Call Bridge column -->
    <rect x="564" y="84" width="352" height="590" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="588" y="114" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${C.text}">Active Call Bridge</text>
    <rect x="802" y="96" width="90" height="24" rx="5" fill="${C.amberSoft}" stroke="${C.amber}"/>
    <text x="847" y="112" text-anchor="middle" font-family="${FONT_MONO}" font-size="9.5" font-weight="700" fill="${C.amber}">CONNECTED</text>

    <rect x="588" y="138" width="304" height="148" rx="10" fill="${C.bg}" stroke="${C.green}" stroke-opacity="0.6"/>
    <text x="740" y="176" text-anchor="middle" font-family="${FONT_SANS}" font-size="12" font-weight="600" fill="#86efac">OB Truck 1 — Field Hybrid</text>
    <text x="740" y="206" text-anchor="middle" font-family="${FONT_MONO}" font-size="21" font-weight="700" fill="${C.text}">+44 20 7946 0192</text>
    <text x="740" y="246" text-anchor="middle" font-family="${FONT_MONO}" font-size="30" font-weight="700" fill="${C.amber}">00:04:18</text>

    <rect x="588" y="304" width="94" height="38" rx="6" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="635" y="328" text-anchor="middle" font-family="${FONT_SANS}" font-size="12" font-weight="600" fill="${C.text}">Mute</text>
    <rect x="693" y="304" width="94" height="38" rx="6" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="740" y="328" text-anchor="middle" font-family="${FONT_SANS}" font-size="12" font-weight="600" fill="${C.text}">Hold</text>
    <rect x="798" y="304" width="94" height="38" rx="6" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="845" y="328" text-anchor="middle" font-family="${FONT_SANS}" font-size="12" font-weight="600" fill="${C.text}">Transfer</text>

    <text x="588" y="382" font-family="${FONT_MONO}" font-size="10" fill="${C.textDim}">BRIDGE TO INTERCOM CHANNEL / PARTYLINE</text>
    <rect x="588" y="392" width="304" height="38" rx="6" fill="${C.bg}" stroke="${C.amber}"/>
    <text x="604" y="416" font-family="${FONT_SANS}" font-size="12.5" font-weight="700" fill="${C.text}">PARTY A — Production Partyline</text>

    <rect x="588" y="454" width="304" height="92" rx="8" fill="${C.bg}" stroke="${C.border}"/>
    <text x="604" y="478" font-family="${FONT_MONO}" font-size="10" fill="${C.textDim}">SIP ACCOUNT / TRUNK</text>
    <text x="604" y="502" font-family="${FONT_MONO}" font-size="11.5" fill="${C.text}">sip.studio.local:5060 (UDP/TLS)</text>
    <text x="604" y="524" font-family="${FONT_MONO}" font-size="10.5" fill="${C.textMuted}">Codec: Opus / G.711 µ-law · Ext 401</text>

    <!-- Right column: Speed Dials + History -->
    <rect x="934" y="84" width="320" height="252" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="956" y="114" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${C.text}">Speed Dials</text>
    ${[
      { n: 'Studio Desk', e: 'Ext 201' },
      { n: 'OB Truck 1', e: '+44 20 7946 0192' },
      { n: 'Producer Mobile', e: '+44 7700 900123' },
      { n: 'Master Control', e: 'Ext 100' },
    ].map((s, i) => {
      const y = 132 + i * 48;
      return `
        <rect x="956" y="${y}" width="276" height="40" rx="6" fill="${C.elev}" stroke="${C.borderStrong}"/>
        <text x="970" y="${y + 20}" font-family="${FONT_SANS}" font-size="11.5" font-weight="700" fill="${C.text}">${s.n}</text>
        <text x="970" y="${y + 33}" font-family="${FONT_MONO}" font-size="9.5" fill="${C.textMuted}">${s.e}</text>
        <rect x="1174" y="${y + 8}" width="48" height="24" rx="4" fill="${C.greenSoft}" stroke="${C.green}"/>
        <text x="1198" y="${y + 24}" text-anchor="middle" font-family="${FONT_SANS}" font-size="10" font-weight="700" fill="#86efac">Call</text>
      `;
    }).join('')}

    <rect x="934" y="354" width="320" height="320" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="956" y="384" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${C.text}">Recent Call History</text>
    ${[
      { n: 'OB Truck 1', s: 'Answered', t: '04:18', c: C.green },
      { n: 'Studio Desk', s: 'Completed', t: '02:05', c: C.textMuted },
      { n: 'Producer Mobile', s: 'Missed', t: '11:42', c: C.red },
      { n: 'Master Control', s: 'Completed', t: '00:54', c: C.textMuted },
      { n: 'Ext 304 (Booth)', s: 'Completed', t: '03:11', c: C.textMuted },
    ].map((h, i) => {
      const y = 408 + i * 50;
      return `
        <line x1="956" y1="${y}" x2="1232" y2="${y}" stroke="${C.border}" stroke-width="1"/>
        <text x="956" y="${y + 22}" font-family="${FONT_SANS}" font-size="11.5" font-weight="600" fill="${C.text}">${h.n}</text>
        <text x="956" y="${y + 38}" font-family="${FONT_MONO}" font-size="9.5" fill="${h.c}">${h.s}</text>
        <text x="1232" y="${y + 26}" text-anchor="end" font-family="${FONT_MONO}" font-size="10.5" fill="${C.textMuted}">${h.t}</text>
      `;
    }).join('')}
  `;

  return shell(
    'sip',
    'SIP Telephone',
    'Dial out, answer incoming calls, bridge callers to any intercom bus & manage speed dials',
    headerRight,
    body
  );
}

function makeAes67Routing(): string {
  const headerRight = `
    <rect x="1032" y="16" width="106" height="28" rx="6" fill="${C.elev}" stroke="${C.borderStrong}"/>
    <text x="1085" y="34" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="600" fill="${C.text}">Scan Flows</text>
    <rect x="1148" y="16" width="106" height="28" rx="6" fill="${C.amber}"/>
    <text x="1201" y="34" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="700" fill="${C.bg}">Import SDP</text>
  `;

  const cards = [
    { t: 'PTPv2 IEEE 1588', s: 'LOCKED · +42 ns', d: 'Grandmaster Domain 0', c: C.green },
    { t: 'SAP (RFC 2974)', s: 'ACTIVE', d: '239.255.255.255:9875', c: C.green },
    { t: 'Ravenna mDNS', s: 'ADVERTISING', d: '_rtsp._tcp.local :8080', c: C.cyan },
    { t: 'AMWA NMOS IS-04/05', s: 'REGISTERED', d: 'Registry v1.3 · Heartbeat OK', c: C.amber },
  ];

  const cardSvgs = cards.map((k, i) => {
    const x = 232 + i * 260;
    return `
      <rect x="${x}" y="84" width="244" height="74" rx="10" fill="${C.surface}" stroke="${C.border}"/>
      <text x="${x + 16}" y="109" font-family="${FONT_SANS}" font-size="12" font-weight="700" fill="${C.text}">${k.t}</text>
      <text x="${x + 16}" y="130" font-family="${FONT_MONO}" font-size="11" font-weight="700" fill="${k.c}">${k.s}</text>
      <text x="${x + 16}" y="147" font-family="${FONT_MONO}" font-size="9.5" fill="${C.textMuted}">${k.d}</text>
    `;
  }).join('');

  const streams = [
    { name: 'sbc-pi2-booth TX', proto: 'AES67', mode: 'Unicast', addr: '192.168.1.48:5004', fmt: 'L24/48000 · 1 ms', patched: true },
    { name: 'esp32p4-studio-a TX', proto: 'AES67', mode: 'Unicast', addr: '192.168.1.53:5004', fmt: 'L24/48000 · 1 ms', patched: true },
    { name: 'PGM-1 Main Feed', proto: 'SAP', mode: 'Multicast', addr: '239.69.1.11:5004', fmt: 'L24/48000 · 1 ms', patched: true },
    { name: 'OB Truck 4-Wire A', proto: 'Ravenna', mode: 'Multicast', addr: '239.69.4.20:5004', fmt: 'L24/48000 · 0.25 ms', patched: true },
    { name: 'Stage Box Ch 3-4', proto: 'NMOS', mode: 'Multicast', addr: '239.69.8.14:5004', fmt: 'L24/48000 · 1 ms', patched: false },
    { name: 'Dante Bridge Feed', proto: 'SAP', mode: 'Multicast', addr: '239.69.2.19:5004', fmt: 'L24/48000 · 1 ms', patched: false },
  ];

  const rows = streams.map((s, i) => {
    const y = 248 + i * 44;
    return `
      <line x1="252" y1="${y}" x2="1234" y2="${y}" stroke="${C.border}" stroke-width="1"/>
      <text x="256" y="${y + 27}" font-family="${FONT_SANS}" font-size="12" font-weight="600" fill="${C.text}">${s.name}</text>
      <text x="492" y="${y + 27}" font-family="${FONT_MONO}" font-size="11" fill="${C.cyan}">${s.proto}</text>
      <rect x="596" y="${y + 11}" width="84" height="22" rx="4" fill="${s.mode === 'Unicast' ? C.amberSoft : C.cyanSoft}" stroke="${s.mode === 'Unicast' ? C.amber : C.cyan}" stroke-opacity="0.6"/>
      <text x="638" y="${y + 26}" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${s.mode === 'Unicast' ? C.amber : C.cyan}">${s.mode}</text>
      <text x="720" y="${y + 27}" font-family="${FONT_MONO}" font-size="11" fill="${C.text}">${s.addr}</text>
      <text x="942" y="${y + 27}" font-family="${FONT_MONO}" font-size="10.5" fill="${C.textMuted}">${s.fmt}</text>
      <rect x="1144" y="${y + 9}" width="84" height="26" rx="5" fill="${s.patched ? C.greenSoft : C.elev}" stroke="${s.patched ? C.green : C.borderStrong}"/>
      <text x="1186" y="${y + 26}" text-anchor="middle" font-family="${FONT_SANS}" font-size="10.5" font-weight="700" fill="${s.patched ? '#86efac' : C.text}">${s.patched ? 'Patched' : 'Patch'}</text>
    `;
  }).join('');

  const body = `
    ${cardSvgs}

    <rect x="232" y="178" width="1022" height="338" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="256" y="206" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${C.text}">Discovered AoIP Streams (AES67 / SAP / Ravenna / NMOS IS-05)</text>
    <text x="256" y="236" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${C.textDim}">STREAM NAME</text>
    <text x="492" y="236" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${C.textDim}">PROTOCOL</text>
    <text x="596" y="236" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${C.textDim}">TRANSPORT</text>
    <text x="720" y="236" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${C.textDim}">RTP ADDRESS</text>
    <text x="942" y="236" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${C.textDim}">ENCODING</text>
    <text x="1144" y="236" font-family="${FONT_MONO}" font-size="10" font-weight="700" fill="${C.textDim}">IS-05 STATE</text>
    ${rows}

    <!-- 4-Wire Output Listen Config -->
    <rect x="232" y="534" width="1022" height="140" rx="10" fill="${C.surface}" stroke="${C.border}"/>
    <text x="256" y="562" font-family="${FONT_SANS}" font-size="13.5" font-weight="700" fill="${C.text}">4-Wire Output Listen Config — 4W-1 (OB Truck Return)</text>
    <text x="256" y="580" font-family="${FONT_MONO}" font-size="10" fill="${C.textMuted}">Select incoming sources feeding this 4-Wire output with independent trim gain</text>
    ${[
      { label: 'DIR', gain: '0.0 dB', pct: 0.72, on: true },
      { label: 'PROD', gain: '-2.0 dB', pct: 0.62, on: true },
      { label: 'PGM-1', gain: '-6.0 dB', pct: 0.48, on: true },
      { label: 'CAM-1', gain: 'OFF', pct: 0.0, on: false },
    ].map((src, i) => {
      const x = 256 + i * 248;
      return `
        <rect x="${x}" y="596" width="232" height="60" rx="8" fill="${C.bg}" stroke="${src.on ? C.green : C.border}" stroke-opacity="0.7"/>
        <rect x="${x + 12}" y="612" width="16" height="16" rx="4" fill="${src.on ? C.green : C.elev}" stroke="${src.on ? C.green : C.borderStrong}"/>
        ${src.on ? `<text x="${x + 20}" y="624" text-anchor="middle" font-family="${FONT_SANS}" font-size="11" font-weight="800" fill="${C.bg}">✓</text>` : ''}
        <text x="${x + 38}" y="625" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" fill="${C.text}">${src.label}</text>
        <text x="${x + 218}" y="625" text-anchor="end" font-family="${FONT_MONO}" font-size="10.5" fill="${src.on ? '#86efac' : C.textDim}">${src.gain}</text>
        <rect x="${x + 12}" y="638" width="208" height="6" rx="3" fill="#1e2733"/>
        <rect x="${x + 12}" y="638" width="${Math.round(208 * src.pct)}" height="6" rx="3" fill="${C.green}"/>
      `;
    }).join('')}
  `;

  return shell(
    'aes67',
    'AES67, SAP & Ravenna',
    'Unicast & Multicast AoIP flow discovery, PTPv2 clock lock, IS-05 receiver patching & 4-Wire Listen Config',
    headerRight,
    body
  );
}

const files: Array<[string, string]> = [
  ['crosspoint-matrix.svg', makeCrosspointMatrix()],
  ['virtual-panel.svg', makeVirtualPanel()],
  ['meterbridge.svg', makeMeterbridge()],
  ['panel-config.svg', makePanelConfig()],
  ['sip-telephone.svg', makeSipTelephone()],
  ['aes67-routing.svg', makeAes67Routing()],
];

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [name, content] of files) {
  const dest = path.join(OUT_DIR, name);
  fs.writeFileSync(dest, content, 'utf8');
  console.log(`Wrote ${path.relative(process.cwd(), dest)} (${content.length} bytes)`);
}
