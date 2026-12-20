import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { CODEBASE_BUNDLES } from '../src/data/codebases';

const PKG_NAME = 'korsak-engine';
const PKG_VERSION = '1.0.0';
const PKG_ARCH = 'amd64';
const DEB_FILENAME = `${PKG_NAME}_${PKG_VERSION}_${PKG_ARCH}.deb`;
const OUT_DIR = path.resolve(process.cwd(), 'dist-packages');
const DEB_PATH = path.join(OUT_DIR, DEB_FILENAME);
const MANIFEST_PATH = path.join(OUT_DIR, `${PKG_NAME}_${PKG_VERSION}_${PKG_ARCH}.json`);

function writeFileWithMode(filePath: string, content: string, mode = 0o644) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, { encoding: 'utf8', mode });
  fs.chmodSync(filePath, mode);
}

function main() {
  const bundle = CODEBASE_BUNDLES.find((b) => b.id === 'linux-engine');
  if (!bundle) {
    throw new Error('linux-engine bundle not found in CODEBASE_BUNDLES');
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'korsak-deb-'));
  const srcDir = path.join(workDir, 'src-tree');
  const pkgRoot = path.join(workDir, `${PKG_NAME}_${PKG_VERSION}_${PKG_ARCH}`);

  try {
    // 1. Extract linux-engine sources safely
    for (const f of bundle.files) {
      const normalized = path.normalize(f.filename).replace(/^(\.\.(\/|\\|$))+/, '');
      const dest = path.join(srcDir, normalized);
      if (!dest.startsWith(srcDir + path.sep)) {
        throw new Error(`Unsafe filename skipped: ${f.filename}`);
      }
      writeFileWithMode(dest, f.content, f.filename.endsWith('.sh') ? 0o755 : 0o644);
    }

    // 2. Compile C++20 AMD64 binary
    const binPath = path.join(pkgRoot, 'usr/local/bin/korsak-engine');
    fs.mkdirSync(path.dirname(binPath), { recursive: true });

    console.log('Compiling korsak-engine (C++20, -O2, AMD64)...');
    execFileSync(
      'g++',
      [
        '-std=c++20',
        '-O2',
        '-Wall',
        '-Wextra',
        '-pthread',
        `-I${path.join(srcDir, 'src')}`,
        path.join(srcDir, 'src/main.cpp'),
        path.join(srcDir, 'src/opus_bridge.cpp'),
        '-o',
        binPath,
      ],
      { stdio: 'inherit' }
    );
    execFileSync('strip', ['--strip-unneeded', binPath]);
    fs.chmodSync(binPath, 0o755);

    const fileOutput = execFileSync('file', [binPath], { encoding: 'utf8' }).trim();
    const compilerVersion = execFileSync('g++', ['--version'], { encoding: 'utf8' }).split('\n')[0].trim();

    // 3. Stage Debian filesystem layout
    const daemonConf = bundle.files.find((f) => f.filename === 'daemon.conf')?.content || '{}\n';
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
      path.join(pkgRoot, 'usr/local/share/korsak/README.txt'),
      `Korsak Intercom Engine ${PKG_VERSION} (${PKG_ARCH})
======================================

Quick Install & Test (Debian 12 / Ubuntu 22.04+ AMD64):
  sudo apt install ./${DEB_FILENAME}
  sudo systemctl enable --now korsak-engine
  curl http://127.0.0.1:3001/api/health

Configuration:
  /etc/korsak/korsak-engine.env     - HTTP port & aes67-linux-daemon host/port
  /etc/korsak/aes67-daemon.conf     - Reference config for bondagit/aes67-linux-daemon
  /etc/avahi/services/korsak-server.service - mDNS/DNS-SD discovery (_korsak-ctrl._tcp)

Optional Runtime Dependencies:
  sudo apt install -y avahi-daemon pipewire wireplumber libopus0

Notes:
  This prebuilt testing binary is compiled with g++ -std=c++20 -O2 (without libopus
  linked so it installs cleanly with minimal dependencies). Rebuild with build.sh
  after installing libopus-dev if you want native server-side Opus transcoding.
`,
      0o644
    );

    // 4. Debian control metadata & maintainer scripts
    const binSizeKb = Math.max(1, Math.ceil(fs.statSync(binPath).size / 1024) + 32);
    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/control'),
      `Package: ${PKG_NAME}
Version: ${PKG_VERSION}
Section: sound
Priority: optional
Architecture: ${PKG_ARCH}
Installed-Size: ${binSizeKb}
Maintainer: Korsak Intercom Project <ops@korsak.local>
Depends: libc6 (>= 2.34), libstdc++6 (>= 12), libgcc-s1
Recommends: avahi-daemon, pipewire, wireplumber, libopus0
Description: Korsak Linux Intercom C++20 Core Engine (prebuilt AMD64 testing build)
 Lock-free variable-level crosspoint intercom matrix engine with 1 ms @ 48 kHz
 real-time processing loop, per-source DSP chain (HPF, LPF, 4-band EQ,
 compressor, limiter), and REST client bridge for bondagit/aes67-linux-daemon.
 Includes systemd unit, RT scheduling limits, and Avahi mDNS/DNS-SD descriptor.
`,
      0o644
    );

    writeFileWithMode(
      path.join(pkgRoot, 'DEBIAN/conffiles'),
      `/etc/korsak/korsak-engine.env
/etc/korsak/aes67-daemon.conf
/etc/avahi/services/korsak-server.service
/etc/security/limits.d/99-korsak-rt.conf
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

if [ -d /run/systemd/system ]; then
  systemctl daemon-reload >/dev/null 2>&1 || true
fi

if command -v avahi-daemon >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl reload-or-restart avahi-daemon >/dev/null 2>&1 || true
fi

echo "Installed ${PKG_NAME} ${PKG_VERSION} (${PKG_ARCH})."
echo "Start with: sudo systemctl enable --now ${PKG_NAME}"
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
  if systemctl is-active --quiet ${PKG_NAME}.service; then
    systemctl stop ${PKG_NAME}.service >/dev/null 2>&1 || true
  fi
fi

exit 0
`,
      0o755
    );

    // 5. Build .deb archive with dpkg-deb
    fs.mkdirSync(OUT_DIR, { recursive: true });
    execFileSync('dpkg-deb', ['--build', '--root-owner-group', pkgRoot, DEB_PATH], {
      stdio: 'inherit',
    });

    const debBuf = fs.readFileSync(DEB_PATH);
    const sha256 = crypto.createHash('sha256').update(debBuf).digest('hex');
    const contentsRaw = execFileSync('dpkg-deb', ['--contents', DEB_PATH], { encoding: 'utf8' });
    const contents = contentsRaw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const manifest = {
      packageName: PKG_NAME,
      version: PKG_VERSION,
      architecture: PKG_ARCH,
      filename: DEB_FILENAME,
      downloadUrl: `/api/download/deb/${DEB_FILENAME}`,
      sizeBytes: debBuf.length,
      sha256,
      compiler: compilerVersion,
      glibcTarget: '2.36 (Debian 12 bookworm / Ubuntu 22.04+)',
      binaryFormat: fileOutput.replace(binPath + ': ', ''),
      opusMode: 'Fallback stub (rebuild via build.sh with libopus-dev for native Opus)',
      builtAt: new Date().toISOString(),
      contents,
    };

    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
    console.log('\nDEB_BUILD_OK:', JSON.stringify(manifest, null, 2));
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main();
