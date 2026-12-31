import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { CODEBASE_BUNDLES } from '../src/data/codebases';

const PKG_VERSION = '1.2.0';
const OUT_DIR = path.resolve(process.cwd(), 'dist-packages');

interface DebManifest {
  id: string;
  packageName: string;
  version: string;
  architecture: string;
  targetLabel: string;
  osSupport: string;
  filename: string;
  downloadUrl: string;
  sizeBytes: number;
  sha256: string;
  compiler: string;
  glibcTarget: string;
  binaryFormat: string;
  opusMode: string;
  depends: string;
  installCmd: string;
  builtAt: string;
  contents: string[];
}

interface EngineTarget {
  id: string;
  arch: 'amd64' | 'arm64' | 'armhf';
  cxx: string;
  strip: string;
  readelf: string;
  opusIncludeDir: string;
  opusLibDir: string;
  extraCxxFlags: string[];
  targetLabel: string;
  osSupport: string;
  glibcTarget: string;
}

const ENGINE_TARGETS: EngineTarget[] = [
  {
    id: 'engine-amd64',
    arch: 'amd64',
    cxx: 'g++',
    strip: 'strip',
    readelf: 'readelf',
    opusIncludeDir: '/usr/include',
    opusLibDir: '/usr/lib/x86_64-linux-gnu',
    extraCxxFlags: [],
    targetLabel: 'AMD64 Server / PC (x86_64)',
    osSupport: 'Debian 12+ / Ubuntu 22.04+ AMD64',
    glibcTarget: '2.36 (Debian 12 Bookworm / Ubuntu 22.04+)',
  },
  {
    id: 'engine-arm64',
    arch: 'arm64',
    cxx: 'aarch64-linux-gnu-g++',
    strip: 'aarch64-linux-gnu-strip',
    readelf: 'aarch64-linux-gnu-readelf',
    opusIncludeDir: '/tmp/opus-sysroot/arm64/usr/include',
    opusLibDir: '/tmp/opus-sysroot/arm64/usr/lib/aarch64-linux-gnu',
    extraCxxFlags: [],
    targetLabel: 'Raspberry Pi 3/4/5 & NanoPi NEO2 (64-bit)',
    osSupport: 'RPiOS 64-bit (Bookworm) / Armbian arm64',
    glibcTarget: '2.36 (RPiOS Bookworm 64-bit / Armbian arm64)',
  },
  {
    id: 'engine-armhf',
    arch: 'armhf',
    cxx: 'arm-linux-gnueabihf-g++',
    strip: 'arm-linux-gnueabihf-strip',
    readelf: 'arm-linux-gnueabihf-readelf',
    opusIncludeDir: '/tmp/opus-sysroot/armhf/usr/include',
    opusLibDir: '/tmp/opus-sysroot/armhf/usr/lib/arm-linux-gnueabihf',
    extraCxxFlags: [],
    targetLabel: 'Raspberry Pi 2 / 3 (32-bit ARMv7)',
    osSupport: 'RPiOS 32-bit (Bookworm armhf) / Armbian armhf',
    glibcTarget: '2.36 (RPiOS Bookworm 32-bit / Armbian armhf)',
  },
];

function writeFileWithMode(filePath: string, content: string, mode = 0o644) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, { encoding: 'utf8', mode });
  fs.chmodSync(filePath, mode);
}

function stageDocs(destDocsDir: string) {
  const cwd = process.cwd();
  fs.mkdirSync(path.join(destDocsDir, 'images'), { recursive: true });
  for (const docName of ['README.md', 'PANELS.md', 'USER_MANUAL.md']) {
    const src = path.join(cwd, docName);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(destDocsDir, docName));
      fs.chmodSync(path.join(destDocsDir, docName), 0o644);
    }
  }
  const imgSrcDir = path.join(cwd, 'public/docs/images');
  if (fs.existsSync(imgSrcDir)) {
    for (const file of fs.readdirSync(imgSrcDir)) {
      if (!file.endsWith('.svg') && !file.endsWith('.png') && !file.endsWith('.jpg')) continue;
      const src = path.join(imgSrcDir, file);
      const dst = path.join(destDocsDir, 'images', file);
      fs.copyFileSync(src, dst);
      fs.chmodSync(dst, 0o644);
    }
  }
}

function detectMinGlibc(readelfBin: string, binPath: string): string {
  try {
    const out = execFileSync(readelfBin, ['-V', binPath], { encoding: 'utf8' });
    const matches = [...out.matchAll(/GLIBC_(\d+)\.(\d+)/g)];
    if (!matches.length) return '2.34';
    let bestMaj = 0;
    let bestMin = 0;
    for (const m of matches) {
      const maj = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      if (maj > bestMaj || (maj === bestMaj && min > bestMin)) {
        bestMaj = maj;
        bestMin = min;
      }
    }
    return `${bestMaj}.${bestMin}`;
  } catch {
    return '2.36';
  }
}

function verifyLibOpusLinked(readelfBin: string, binPath: string): string {
  const out = execFileSync(readelfBin, ['-d', binPath], { encoding: 'utf8' });
  const m = out.match(/Shared library:\s*\[(libopus\.so\.[^\]]+)\]/);
  if (!m) {
    throw new Error(`Binary ${binPath} was NOT dynamically linked against libopus!`);
  }
  return m[1];
}

function buildEngineDeb(target: EngineTarget, srcDir: string, daemonConf: string): DebManifest {
  const pkgName = 'korsak-engine';
  const debFilename = `${pkgName}_${PKG_VERSION}_${target.arch}.deb`;
  const debPath = path.join(OUT_DIR, debFilename);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `korsak-deb-${target.arch}-`));
  const pkgRoot = path.join(workDir, `${pkgName}_${PKG_VERSION}_${target.arch}`);

  try {
    const binPath = path.join(pkgRoot, 'usr/local/bin/korsak-engine');
    fs.mkdirSync(path.dirname(binPath), { recursive: true });

    if (!fs.existsSync(path.join(target.opusIncludeDir, 'opus/opus.h'))) {
      throw new Error(`Missing opus/opus.h in ${target.opusIncludeDir}`);
    }

    console.log(`\nCompiling ${pkgName} (${target.arch}, C++20, -O2, native libopus)...`);
    execFileSync(
      target.cxx,
      [
        '-std=c++20',
        '-O2',
        '-Wall',
        '-Wextra',
        '-pthread',
        '-DKORSAK_WITH_OPUS',
        ...target.extraCxxFlags,
        `-I${path.join(srcDir, 'src')}`,
        `-I${target.opusIncludeDir}`,
        path.join(srcDir, 'src/main.cpp'),
        path.join(srcDir, 'src/opus_bridge.cpp'),
        `-L${target.opusLibDir}`,
        `-Wl,-rpath-link,${target.opusLibDir}`,
        '-lopus',
        '-o',
        binPath,
      ],
      { stdio: 'inherit' }
    );
    execFileSync(target.strip, ['--strip-unneeded', binPath]);
    fs.chmodSync(binPath, 0o755);

    const opusSoname = verifyLibOpusLinked(target.readelf, binPath);
    const minGlibc = detectMinGlibc(target.readelf, binPath);
    const fileOutput = execFileSync('file', [binPath], { encoding: 'utf8' }).trim();
    const compilerVersion = execFileSync(target.cxx, ['--version'], { encoding: 'utf8' }).split('\n')[0].trim();

    // Stage Debian filesystem layout
    writeFileWithMode(path.join(pkgRoot, 'etc/korsak/aes67-daemon.conf'), daemonConf, 0o644);
    writeFileWithMode(
      path.join(pkgRoot, 'etc/korsak/korsak-engine.env'),
      `# Korsak Intercom Engine environment configuration
# Edit and run: sudo systemctl restart korsak-engine
KORSAK_HTTP_PORT=3001
AES67_DAEMON_HOST=127.0.0.1
AES67_DAEMON_PORT=8080
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'etc/systemd/system/korsak-engine.service'),
      `[Unit]
Description=Korsak Intercom C++20 Core Engine
After=network-online.target aes67-daemon.service avahi-daemon.service
Wants=network-online.target

[Service]
Type=simple
User=korsak
Group=audio
EnvironmentFile=-/etc/korsak/korsak-engine.env
ExecStart=/usr/local/bin/korsak-engine
LimitRTPRIO=95
LimitMEMLOCK=infinity
Restart=on-failure
RestartSec=2
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'etc/avahi/services/korsak-server.service'),
      `<?xml version="1.0" standalone="no"?>
<!DOCTYPE service-group SYSTEM "avahi-service.dtd">
<service-group>
  <name>Korsak Intercom Core</name>
  <service>
    <type>_korsak-ctrl._tcp</type>
    <port>3000</port>
    <txt-record>txtvers=1</txt-record>
    <txt-record>ws=/ws</txt-record>
    <txt-record>wsport=3000</txt-record>
    <txt-record>engineport=3001</txt-record>
    <txt-record>proto=korsak-ws-v1</txt-record>
  </service>
</service-group>
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'etc/security/limits.d/99-korsak-rt.conf'),
      `# Real-time scheduling privileges for Korsak Intercom audio thread
korsak   -  rtprio   95
korsak   -  memlock  unlimited
korsak   -  nice     -15
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'etc/sysctl.d/99-korsak-aes67.conf'),
      `# AES67 / mDNS / SAP multicast & UDP socket buffer tuning
net.ipv4.igmp_max_memberships = 128
net.core.rmem_max = 16777216
net.core.wmem_max = 16777216
net.core.rmem_default = 1048576
net.ipv4.conf.all.rp_filter = 2
net.ipv4.conf.default.rp_filter = 2
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'usr/local/share/korsak/README.txt'),
      `Korsak Intercom Engine ${PKG_VERSION} (${target.arch})
Target: ${target.targetLabel}
OS:     ${target.osSupport}
==========================================================

Install (pulls libopus0 automatically for Virtual Panels):
  sudo apt update
  sudo apt install ./${debFilename}
  sudo systemctl enable --now korsak-engine
  curl http://127.0.0.1:3001/api/health

Linked Audio Codec:
  Native libopus (${opusSoname}) compiled with -DKORSAK_WITH_OPUS.

Configuration:
  /etc/korsak/korsak-engine.env             - HTTP port & aes67-linux-daemon host/port
  /etc/korsak/aes67-daemon.conf             - Reference config for bondagit/aes67-linux-daemon
  /etc/avahi/services/korsak-server.service - mDNS/DNS-SD discovery (_korsak-ctrl._tcp)
  /etc/sysctl.d/99-korsak-aes67.conf        - Multicast/UDP socket buffer tuning

Recommended Runtime Packages:
  sudo apt install -y avahi-daemon pipewire wireplumber alsa-utils linuxptp

Documentation & Screenshots:
  /usr/local/share/korsak/docs/README.md
  /usr/local/share/korsak/docs/PANELS.md
  /usr/local/share/korsak/docs/USER_MANUAL.md
  /usr/local/share/korsak/docs/images/*.svg
`,
      0o644
    );

    stageDocs(path.join(pkgRoot, 'usr/local/share/korsak/docs'));

    const depends = `libc6 (>= ${minGlibc}), libstdc++6 (>= 12), libgcc-s1, libopus0 (>= 1.3)`;
    const binSizeKb = Math.max(1, Math.ceil(fs.statSync(binPath).size / 1024) + 32);
    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/control'),
      `Package: ${pkgName}
Version: ${PKG_VERSION}
Section: sound
Priority: optional
Architecture: ${target.arch}
Installed-Size: ${binSizeKb}
Maintainer: Korsak Intercom Project <ops@korsak.local>
Depends: ${depends}
Recommends: avahi-daemon, avahi-utils, pipewire, wireplumber, alsa-utils, linuxptp
Description: Korsak Linux Intercom C++20 Core Engine (${target.arch}, native libopus)
 Lock-free variable-level crosspoint intercom matrix engine with 1 ms @ 48 kHz
 real-time processing loop, per-source DSP chain (HPF, LPF, 4-band EQ,
 compressor, limiter), native libopus virtual panel codec bridge, and REST
 client bridge for bondagit/aes67-linux-daemon. Includes systemd unit,
 RT scheduling limits, AES67 sysctl tuning, and Avahi mDNS/DNS-SD descriptor.
 Compatible with ${target.osSupport}.
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/conffiles'),
      `/etc/korsak/korsak-engine.env
/etc/korsak/aes67-daemon.conf
/etc/avahi/services/korsak-server.service
/etc/security/limits.d/99-korsak-rt.conf
/etc/sysctl.d/99-korsak-aes67.conf
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/postinst'),
      `#!/bin/sh
set -e

if ! id -u korsak >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin --groups audio korsak || true
fi

if command -v sysctl >/dev/null 2>&1; then
  sysctl -p /etc/sysctl.d/99-korsak-aes67.conf >/dev/null 2>&1 || true
fi

if [ -d /run/systemd/system ]; then
  systemctl daemon-reload >/dev/null 2>&1 || true
fi

if command -v avahi-daemon >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl reload-or-restart avahi-daemon >/dev/null 2>&1 || true
fi

echo "Installed ${pkgName} ${PKG_VERSION} (${target.arch}) with native libopus (${opusSoname})."
echo "Start with: sudo systemctl enable --now ${pkgName}"
echo "Health check: curl http://127.0.0.1:3001/api/health"
exit 0
`,
      0o755
    );

    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/prerm'),
      `#!/bin/sh
set -e

if [ -d /run/systemd/system ]; then
  if systemctl is-active --quiet ${pkgName}.service; then
    systemctl stop ${pkgName}.service >/dev/null 2>&1 || true
  fi
fi

exit 0
`,
      0o755
    );

    fs.mkdirSync(OUT_DIR, { recursive: true });
    execFileSync('dpkg-deb', ['--build', '--root-owner-group', pkgRoot, debPath], {
      stdio: 'inherit',
    });

    const debBuf = fs.readFileSync(debPath);
    const sha256 = crypto.createHash('sha256').update(debBuf).digest('hex');
    const contentsRaw = execFileSync('dpkg-deb', ['--contents', debPath], { encoding: 'utf8' });
    const contents = contentsRaw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    return {
      id: target.id,
      packageName: pkgName,
      version: PKG_VERSION,
      architecture: target.arch,
      targetLabel: target.targetLabel,
      osSupport: target.osSupport,
      filename: debFilename,
      downloadUrl: `/api/download/deb/${debFilename}`,
      sizeBytes: debBuf.length,
      sha256,
      compiler: compilerVersion,
      glibcTarget: `>= ${minGlibc} (${target.osSupport})`,
      binaryFormat: fileOutput.replace(binPath + ': ', ''),
      opusMode: `Native libopus (${opusSoname}) linked via -DKORSAK_WITH_OPUS`,
      depends,
      installCmd: `sudo apt update && sudo apt install ./${debFilename} && sudo systemctl enable --now korsak-engine`,
      builtAt: new Date().toISOString(),
      contents,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

function buildSbcPanelDeb(): DebManifest {
  const pkgName = 'korsak-sbc-panel';
  const arch = 'all';
  const debFilename = `${pkgName}_${PKG_VERSION}_${arch}.deb`;
  const debPath = path.join(OUT_DIR, debFilename);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'korsak-sbc-panel-'));
  const pkgRoot = path.join(workDir, `${pkgName}_${PKG_VERSION}_${arch}`);

  try {
    const sdBundle = CODEBASE_BUNDLES.find((b) => b.id === 'streamdeck-studio');
    if (!sdBundle) throw new Error('streamdeck-studio bundle not found in CODEBASE_BUNDLES');

    const pyFile = sdBundle.files.find((f) => f.filename === 'korsak_streamdeck.py');
    const svcFile = sdBundle.files.find((f) => f.filename === 'korsak-streamdeck.service');
    if (!pyFile || !svcFile) {
      throw new Error('Missing korsak_streamdeck.py or korsak-streamdeck.service in streamdeck-studio bundle');
    }

    writeFileWithMode(path.join(pkgRoot, 'opt/korsak/korsak_streamdeck.py'), pyFile.content, 0o755);
    writeFileWithMode(path.join(pkgRoot, 'etc/systemd/system/korsak-streamdeck.service'), svcFile.content, 0o644);

    // Non-root USB HID access for Stream Deck & X-Keys (works on both RPiOS and Armbian)
    writeFileWithMode(
      path.join(pkgRoot, 'etc/udev/rules.d/99-streamdeck.rules'),
      `SUBSYSTEM=="usb", ATTRS{idVendor}=="0fd9", MODE="0666", GROUP="plugdev"
`,
      0o644
    );
    writeFileWithMode(
      path.join(pkgRoot, 'etc/udev/rules.d/99-xkeys.rules'),
      `SUBSYSTEM=="hidraw", ATTRS{idVendor}=="05f3", MODE="0666", GROUP="plugdev"
`,
      0o644
    );

    // Real-time audio limits & AES67 multicast/UDP buffer tuning
    writeFileWithMode(
      path.join(pkgRoot, 'etc/security/limits.d/99-korsak-sbc-rt.conf'),
      `@audio   -  rtprio   95
@audio   -  memlock  unlimited
@audio   -  nice     -15
`,
      0o644
    );
    writeFileWithMode(
      path.join(pkgRoot, 'etc/sysctl.d/99-korsak-aes67.conf'),
      `net.ipv4.igmp_max_memberships = 128
net.core.rmem_max = 16777216
net.core.wmem_max = 16777216
net.core.rmem_default = 1048576
net.ipv4.conf.all.rp_filter = 2
net.ipv4.conf.default.rp_filter = 2
`,
      0o644
    );

    // Helper script to create /opt/korsak/.venv reusing distro python3-numpy (fast on Pi 2 & NanoPi NEO2)
    writeFileWithMode(
      path.join(pkgRoot, 'usr/local/bin/korsak-sbc-setup-venv'),
      `#!/bin/sh
set -e

VENV_DIR="/opt/korsak/.venv"
mkdir -p /opt/korsak

if [ ! -x "$VENV_DIR/bin/python" ]; then
  python3 -m venv --system-site-packages "$VENV_DIR"
fi

"$VENV_DIR/bin/pip" install --upgrade pip
"$VENV_DIR/bin/pip" install streamdeck websockets pillow sounddevice zeroconf

# Optional: pass --with-crypto to install cryptography for AES-128-GCM / ChaCha20-Poly1305 audio encryption
if [ "\${1:-}" = "--with-crypto" ]; then
  "$VENV_DIR/bin/pip" install cryptography
fi

echo "Korsak SBC virtualenv ready at $VENV_DIR"
`,
      0o755
    );

    writeFileWithMode(
      path.join(pkgRoot, 'usr/local/share/korsak-sbc-panel/README.txt'),
      `Korsak SBC Hardware Panel Package ${PKG_VERSION} (all — RPiOS & Armbian)
======================================================================

Works on Raspberry Pi 2/3/4/5 (RPiOS 32-bit armhf or 64-bit arm64)
and NanoPi NEO2 / Allwinner / Rockchip SBCs (Armbian arm64 / armhf).

Post-install steps:
  1. Create the Python virtualenv (reuses apt python3-numpy — fast on Pi 2 / NEO2):
       sudo korsak-sbc-setup-venv
     (Add --with-crypto only if you plan to enable AES-128-GCM / ChaCha20-Poly1305 audio encryption.)
  2. Set User= (and audio device hints if needed) in:
       sudo nano /etc/systemd/system/korsak-streamdeck.service
     Tip: list detected ALSA/PortAudio devices with:
       /opt/korsak/.venv/bin/python /opt/korsak/korsak_streamdeck.py --list-audio
  3. Enable and start the panel daemon:
       sudo systemctl daemon-reload
       sudo systemctl enable --now korsak-streamdeck
       journalctl -u korsak-streamdeck -f

Documentation & Screenshots:
  /usr/local/share/korsak-sbc-panel/docs/README.md
  /usr/local/share/korsak-sbc-panel/docs/PANELS.md
  /usr/local/share/korsak-sbc-panel/docs/USER_MANUAL.md
  /usr/local/share/korsak-sbc-panel/docs/images/*.svg
`,
      0o644
    );

    stageDocs(path.join(pkgRoot, 'usr/local/share/korsak-sbc-panel/docs'));

    const depends = [
      'python3',
      'python3-venv',
      'python3-pip',
      'python3-numpy',
      'libportaudio2',
      'alsa-utils',
      'libusb-1.0-0',
      'libhidapi-libusb0',
      'libopenjp2-7',
      'avahi-daemon',
      'avahi-utils',
      'libopus0 (>= 1.3)',
    ].join(', ');

    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/control'),
      `Package: ${pkgName}
Version: ${PKG_VERSION}
Section: sound
Priority: optional
Architecture: ${arch}
Installed-Size: 160
Maintainer: Korsak Intercom Project <ops@korsak.local>
Depends: ${depends}
Recommends: linuxptp, ethtool, python3-cryptography
Description: Korsak SBC Hardware Panel & AES67 Transceiver (RPiOS & Armbian)
 Installs the Korsak Stream Deck & AES67 unicast/multicast panel daemon
 (/opt/korsak/korsak_streamdeck.py), systemd service unit, udev USB HID rules,
 real-time audio limits, AES67 sysctl tuning, libopus0 dependency, and the
 korsak-sbc-setup-venv helper. Works on Raspberry Pi OS (armhf/arm64) and
 Armbian (NanoPi NEO2 / arm64 / armhf).
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/conffiles'),
      `/etc/systemd/system/korsak-streamdeck.service
/etc/udev/rules.d/99-streamdeck.rules
/etc/udev/rules.d/99-xkeys.rules
/etc/security/limits.d/99-korsak-sbc-rt.conf
/etc/sysctl.d/99-korsak-aes67.conf
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/postinst'),
      `#!/bin/sh
set -e

TARGET_USER="\${SUDO_USER:-}"
if [ -z "$TARGET_USER" ] || [ "$TARGET_USER" = "root" ]; then
  if id -u pi >/dev/null 2>&1; then
    TARGET_USER="pi"
  elif id -u intercom >/dev/null 2>&1; then
    TARGET_USER="intercom"
  else
    useradd --system --create-home --home-dir /opt/korsak --shell /usr/sbin/nologin intercom || true
    TARGET_USER="intercom"
  fi
fi

# Add user to standard audio/USB groups (gpio/i2c only if present — works on both RPiOS & Armbian)
for grp in audio plugdev dialout i2c gpio; do
  if getent group "$grp" >/dev/null 2>&1; then
    usermod -aG "$grp" "$TARGET_USER" >/dev/null 2>&1 || true
  fi
done

chown -R "$TARGET_USER:$TARGET_USER" /opt/korsak || true

if command -v udevadm >/dev/null 2>&1; then
  udevadm control --reload-rules >/dev/null 2>&1 || true
  udevadm trigger >/dev/null 2>&1 || true
fi

if command -v sysctl >/dev/null 2>&1; then
  sysctl -p /etc/sysctl.d/99-korsak-aes67.conf >/dev/null 2>&1 || true
fi

if [ -d /run/systemd/system ]; then
  systemctl daemon-reload >/dev/null 2>&1 || true
fi

echo "Installed ${pkgName} ${PKG_VERSION} (all) for user '$TARGET_USER'."
echo "Next steps:"
echo "  1) sudo korsak-sbc-setup-venv        # add --with-crypto for AES-128-GCM / ChaCha20-Poly1305"
echo "  2) sudo nano /etc/systemd/system/korsak-streamdeck.service   # verify User=$TARGET_USER & audio device"
echo "  3) sudo systemctl enable --now korsak-streamdeck"
exit 0
`,
      0o755
    );

    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/prerm'),
      `#!/bin/sh
set -e
if [ -d /run/systemd/system ]; then
  if systemctl is-active --quiet korsak-streamdeck.service; then
    systemctl stop korsak-streamdeck.service >/dev/null 2>&1 || true
  fi
fi
exit 0
`,
      0o755
    );

    fs.mkdirSync(OUT_DIR, { recursive: true });
    execFileSync('dpkg-deb', ['--build', '--root-owner-group', pkgRoot, debPath], {
      stdio: 'inherit',
    });

    const debBuf = fs.readFileSync(debPath);
    const sha256 = crypto.createHash('sha256').update(debBuf).digest('hex');
    const contentsRaw = execFileSync('dpkg-deb', ['--contents', debPath], { encoding: 'utf8' });
    const contents = contentsRaw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    return {
      id: 'sbc-panel-all',
      packageName: pkgName,
      version: PKG_VERSION,
      architecture: arch,
      targetLabel: 'SBC Stream Deck & AES67 Panel (RPiOS & Armbian)',
      osSupport: 'RPiOS (armhf/arm64) & Armbian (NanoPi NEO2 / arm64 / armhf)',
      filename: debFilename,
      downloadUrl: `/api/download/deb/${debFilename}`,
      sizeBytes: debBuf.length,
      sha256,
      compiler: 'Python 3 + systemd (arch-independent)',
      glibcTarget: 'All Debian 12 / RPiOS Bookworm / Armbian',
      binaryFormat: 'Architecture-independent Debian package (Python daemon + udev + systemd + RT/AES67 tuning)',
      opusMode: 'Depends on libopus0 (>= 1.3); AES67 L16/L24 transceiver + virtual panel compatibility',
      depends,
      installCmd: `sudo apt update && sudo apt install ./${debFilename} && sudo korsak-sbc-setup-venv && sudo systemctl enable --now korsak-streamdeck`,
      builtAt: new Date().toISOString(),
      contents,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

function main() {
  const bundle = CODEBASE_BUNDLES.find((b) => b.id === 'linux-engine');
  if (!bundle) {
    throw new Error('linux-engine bundle not found in CODEBASE_BUNDLES');
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'korsak-engine-src-'));
  const srcDir = path.join(workDir, 'src-tree');

  try {
    for (const f of bundle.files) {
      const normalized = path.normalize(f.filename).replace(/^(\.\.(\/|\\|$))+/, '');
      const dest = path.join(srcDir, normalized);
      if (!dest.startsWith(srcDir + path.sep)) {
        throw new Error(`Unsafe filename skipped: ${f.filename}`);
      }
      writeFileWithMode(dest, f.content, f.filename.endsWith('.sh') ? 0o755 : 0o644);
    }

    const daemonConf = bundle.files.find((f) => f.filename === 'daemon.conf')?.content || '{}\n';

    fs.mkdirSync(OUT_DIR, { recursive: true });
    // Remove old pre-1.2.0 artifacts so dist-packages stays clean
    for (const existing of fs.readdirSync(OUT_DIR)) {
      if ((existing.endsWith('.deb') || existing.endsWith('.json')) && !existing.includes(`_${PKG_VERSION}_`) && existing !== 'packages.json') {
        fs.unlinkSync(path.join(OUT_DIR, existing));
      }
    }

    const manifests: DebManifest[] = [];
    for (const target of ENGINE_TARGETS) {
      const m = buildEngineDeb(target, srcDir, daemonConf);
      manifests.push(m);
      fs.writeFileSync(
        path.join(OUT_DIR, `${m.packageName}_${m.version}_${m.architecture}.json`),
        JSON.stringify(m, null, 2),
        'utf8'
      );
    }

    const sbcManifest = buildSbcPanelDeb();
    manifests.push(sbcManifest);
    fs.writeFileSync(
      path.join(OUT_DIR, `${sbcManifest.packageName}_${sbcManifest.version}_${sbcManifest.architecture}.json`),
      JSON.stringify(sbcManifest, null, 2),
      'utf8'
    );

    fs.writeFileSync(
      path.join(OUT_DIR, 'packages.json'),
      JSON.stringify({ version: PKG_VERSION, builtAt: new Date().toISOString(), packages: manifests }, null, 2),
      'utf8'
    );

    console.log('\nALL_DEBS_BUILT_OK:');
    for (const m of manifests) {
      console.log(`  - ${m.filename} (${(m.sizeBytes / 1024).toFixed(1)} KB) | ${m.opusMode} | Depends: ${m.depends}`);
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main();
