import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import tls from 'tls';
import type { PanelTlsInfo } from '../src/types/intercom';

const TLS_DIR = path.resolve(process.cwd(), 'tls-certs');
const DEFAULT_CERT_FILE = 'default-panel.crt';
const DEFAULT_KEY_FILE = 'default-panel.key';
const CUSTOM_CERT_FILE = 'custom-panel.crt';
const CUSTOM_KEY_FILE = 'custom-panel.key';
const CUSTOM_CA_FILE = 'custom-panel-chain.crt';
const MODE_META_FILE = 'active-mode.json';
const MAX_PEM_BYTES = 64 * 1024;

export interface PanelTlsMaterial {
  cert: string;
  key: string;
  ca?: string;
  info: PanelTlsInfo;
}

function resolveTlsPath(fileName: string): string {
  const safeBase = path.basename(fileName);
  if (!/^[a-z0-9._-]+$/i.test(safeBase)) {
    throw new Error('Invalid TLS filename.');
  }
  const resolved = path.resolve(TLS_DIR, safeBase);
  if (!resolved.startsWith(TLS_DIR + path.sep)) {
    throw new Error('TLS path escapes storage directory.');
  }
  return resolved;
}

function ensureTlsDir() {
  if (!fs.existsSync(TLS_DIR)) {
    fs.mkdirSync(TLS_DIR, { recursive: true, mode: 0o700 });
  }
}

function writePrivateFile(fileName: string, content: string) {
  ensureTlsDir();
  const target = resolveTlsPath(fileName);
  fs.writeFileSync(target, content, { encoding: 'utf-8', mode: 0o600 });
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    // chmod may be a no-op on non-POSIX filesystems
  }
}

function writePublicFile(fileName: string, content: string) {
  ensureTlsDir();
  const target = resolveTlsPath(fileName);
  fs.writeFileSync(target, content, { encoding: 'utf-8', mode: 0o644 });
}

function sanitizeSanHost(raw: string): string | null {
  const s = raw.trim();
  if (!s || s.length > 120) return null;
  if (/^[0-9]{1,3}(\.[0-9]{1,3}){3}$/.test(s)) return `IP:${s}`;
  if (/^[0-9a-f:]+$/i.test(s) && s.includes(':')) return `IP:${s}`;
  if (/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i.test(s)) return `DNS:${s}`;
  return null;
}

function collectLocalSans(extraHosts: string[] = []): string[] {
  const set = new Set<string>(['DNS:localhost', 'IP:127.0.0.1', 'IP:::1']);
  const host = sanitizeSanHost(os.hostname());
  if (host) set.add(host);
  for (const extra of extraHosts) {
    const clean = sanitizeSanHost(extra);
    if (clean) set.add(clean);
  }
  const nets = os.networkInterfaces();
  for (const addrs of Object.values(nets)) {
    if (!addrs) continue;
    for (const a of addrs) {
      if (a.family === 'IPv4' && !a.internal) {
        const clean = sanitizeSanHost(a.address);
        if (clean) set.add(clean);
      }
    }
  }
  return Array.from(set).slice(0, 32);
}

function generateSelfSignedPair(extraHosts: string[] = []): { cert: string; key: string } {
  ensureTlsDir();
  const sans = collectLocalSans(extraHosts);
  const tmpKey = resolveTlsPath('tmp-gen.key');
  const tmpCert = resolveTlsPath('tmp-gen.crt');
  const tmpCfg = resolveTlsPath('tmp-openssl.cnf');

  const opensslCfg = [
    '[req]',
    'default_bits = 2048',
    'prompt = no',
    'default_md = sha256',
    'x509_extensions = v3_ext',
    'distinguished_name = dn',
    '',
    '[dn]',
    'CN = Korsak Intercom Virtual Panel',
    'O = Korsak Intercom',
    '',
    '[v3_ext]',
    'basicConstraints = critical,CA:FALSE',
    'keyUsage = critical,digitalSignature,keyEncipherment',
    'extendedKeyUsage = serverAuth',
    `subjectAltName = ${sans.join(',')}`,
    '',
  ].join('\n');

  try {
    fs.writeFileSync(tmpCfg, opensslCfg, { encoding: 'utf-8', mode: 0o600 });
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-nodes',
        '-newkey',
        'rsa:2048',
        '-days',
        '825',
        '-keyout',
        tmpKey,
        '-out',
        tmpCert,
        '-config',
        tmpCfg,
      ],
      { stdio: 'pipe', timeout: 15000 }
    );
    const cert = fs.readFileSync(tmpCert, 'utf-8');
    const key = fs.readFileSync(tmpKey, 'utf-8');
    writePublicFile(DEFAULT_CERT_FILE, cert);
    writePrivateFile(DEFAULT_KEY_FILE, key);
    return { cert, key };
  } finally {
    for (const f of [tmpCfg, tmpKey, tmpCert]) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore cleanup errors
      }
    }
  }
}

function parseActiveMode(): { mode: 'default' | 'custom'; updatedAt: number } {
  try {
    const p = resolveTlsPath(MODE_META_FILE);
    if (!fs.existsSync(p)) return { mode: 'default', updatedAt: Date.now() };
    const parsed = JSON.parse(fs.readFileSync(p, 'utf-8')) as { mode?: unknown; updatedAt?: unknown };
    return {
      mode: parsed.mode === 'custom' ? 'custom' : 'default',
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return { mode: 'default', updatedAt: Date.now() };
  }
}

function saveActiveMode(mode: 'default' | 'custom') {
  writePublicFile(MODE_META_FILE, JSON.stringify({ mode, updatedAt: Date.now() }, null, 2));
}

function extractCertInfo(
  certPem: string,
  mode: 'default' | 'custom',
  hasCaChain: boolean,
  updatedAt: number
): PanelTlsInfo {
  const x509 = new crypto.X509Certificate(certPem);
  const validToMs = Date.parse(x509.validTo);
  const daysRemaining = Number.isFinite(validToMs)
    ? Math.floor((validToMs - Date.now()) / (24 * 60 * 60 * 1000))
    : 0;
  const sanList = x509.subjectAltName
    ? x509.subjectAltName
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  return {
    mode,
    subject: x509.subject.replace(/\n/g, ', '),
    issuer: x509.issuer.replace(/\n/g, ', '),
    validFrom: x509.validFrom,
    validTo: x509.validTo,
    daysRemaining,
    isExpired: Number.isFinite(validToMs) && validToMs < Date.now(),
    isSelfSigned: x509.subject === x509.issuer,
    fingerprint256: x509.fingerprint256,
    san: sanList,
    hasCaChain,
    updatedAt,
  };
}

function validateCertificateAndKey(
  certPemRaw: string,
  keyPemRaw: string,
  caPemRaw?: string
): { ok: true; certPem: string; keyPem: string; caPem?: string; x509: crypto.X509Certificate } | { ok: false; error: string } {
  const certPem = certPemRaw.trim();
  const keyPem = keyPemRaw.trim();
  const caPem = caPemRaw?.trim() || undefined;

  if (!certPem || certPem.length > MAX_PEM_BYTES) {
    return { ok: false, error: 'Certificate PEM is missing or exceeds 64 KB limit.' };
  }
  if (!keyPem || keyPem.length > MAX_PEM_BYTES) {
    return { ok: false, error: 'Private key PEM is missing or exceeds 64 KB limit.' };
  }
  if (caPem && caPem.length > MAX_PEM_BYTES * 2) {
    return { ok: false, error: 'CA chain PEM exceeds 128 KB limit.' };
  }
  if (!certPem.includes('-----BEGIN CERTIFICATE-----') || !certPem.includes('-----END CERTIFICATE-----')) {
    return { ok: false, error: 'Certificate must be in valid PEM format (BEGIN CERTIFICATE).' };
  }
  if (/BEGIN ENCRYPTED PRIVATE KEY|Proc-Type:\s*4,ENCRYPTED/i.test(keyPem)) {
    return { ok: false, error: 'Encrypted private keys are not supported directly. Remove the passphrase before importing.' };
  }
  if (!/-----BEGIN ([A-Z0-9 ]+)?PRIVATE KEY-----/.test(keyPem)) {
    return { ok: false, error: 'Private key must be in valid PEM format (RSA, EC, or PKCS#8 PRIVATE KEY).' };
  }
  if (caPem && (!caPem.includes('-----BEGIN CERTIFICATE-----') || !caPem.includes('-----END CERTIFICATE-----'))) {
    return { ok: false, error: 'Intermediate CA chain must be in valid PEM certificate format.' };
  }

  let x509: crypto.X509Certificate;
  try {
    x509 = new crypto.X509Certificate(certPem);
  } catch {
    return { ok: false, error: 'Unable to parse X.509 certificate PEM.' };
  }

  try {
    const pubFromKey = crypto.createPublicKey(keyPem).export({ type: 'spki', format: 'der' });
    const pubFromCert = x509.publicKey.export({ type: 'spki', format: 'der' });
    if (!pubFromKey.equals(pubFromCert)) {
      return { ok: false, error: 'The private key does not match the provided certificate.' };
    }
  } catch {
    return { ok: false, error: 'Unable to validate private key PEM against the certificate.' };
  }

  try {
    tls.createSecureContext({ cert: certPem, key: keyPem, ca: caPem });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `TLS context rejected certificate pair: ${err.message}` : 'Invalid certificate/key pair.',
    };
  }

  return { ok: true, certPem: `${certPem}\n`, keyPem: `${keyPem}\n`, caPem: caPem ? `${caPem}\n` : undefined, x509 };
}

function loadDefaultMaterial(extraHosts: string[] = []): { cert: string; key: string } {
  const certPath = resolveTlsPath(DEFAULT_CERT_FILE);
  const keyPath = resolveTlsPath(DEFAULT_KEY_FILE);
  if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
    const cert = fs.readFileSync(certPath, 'utf-8');
    const key = fs.readFileSync(keyPath, 'utf-8');
    const check = validateCertificateAndKey(cert, key);
    if (check.ok) return { cert: check.certPem, key: check.keyPem };
  }
  return generateSelfSignedPair(extraHosts);
}

export function ensurePanelTlsMaterial(extraHosts: string[] = []): PanelTlsMaterial {
  ensureTlsDir();
  const meta = parseActiveMode();
  if (meta.mode === 'custom') {
    const cPath = resolveTlsPath(CUSTOM_CERT_FILE);
    const kPath = resolveTlsPath(CUSTOM_KEY_FILE);
    const caPath = resolveTlsPath(CUSTOM_CA_FILE);
    if (fs.existsSync(cPath) && fs.existsSync(kPath)) {
      const cert = fs.readFileSync(cPath, 'utf-8');
      const key = fs.readFileSync(kPath, 'utf-8');
      const ca = fs.existsSync(caPath) ? fs.readFileSync(caPath, 'utf-8') : undefined;
      const check = validateCertificateAndKey(cert, key, ca);
      if (check.ok) {
        return {
          cert: check.certPem,
          key: check.keyPem,
          ca: check.caPem,
          info: extractCertInfo(check.certPem, 'custom', Boolean(check.caPem), meta.updatedAt),
        };
      }
    }
    saveActiveMode('default');
  }
  const def = loadDefaultMaterial(extraHosts);
  return {
    cert: def.cert,
    key: def.key,
    info: extractCertInfo(def.cert, 'default', false, meta.updatedAt),
  };
}

export function getPanelTlsInfo(): PanelTlsInfo {
  return ensurePanelTlsMaterial().info;
}

export function getActivePublicCertPem(): string {
  return ensurePanelTlsMaterial().cert;
}

export function importCustomPanelTls(params: {
  certPem: string;
  keyPem: string;
  caPem?: string;
}): { ok: true; material: PanelTlsMaterial } | { ok: false; error: string } {
  const check = validateCertificateAndKey(params.certPem, params.keyPem, params.caPem);
  if (!check.ok) return check;

  writePublicFile(CUSTOM_CERT_FILE, check.certPem);
  writePrivateFile(CUSTOM_KEY_FILE, check.keyPem);
  const caPath = resolveTlsPath(CUSTOM_CA_FILE);
  if (check.caPem) {
    writePublicFile(CUSTOM_CA_FILE, check.caPem);
  } else if (fs.existsSync(caPath)) {
    fs.unlinkSync(caPath);
  }
  saveActiveMode('custom');

  return {
    ok: true,
    material: {
      cert: check.certPem,
      key: check.keyPem,
      ca: check.caPem,
      info: extractCertInfo(check.certPem, 'custom', Boolean(check.caPem), Date.now()),
    },
  };
}

export function revertToDefaultPanelTls(extraHosts: string[] = []): PanelTlsMaterial {
  const def = loadDefaultMaterial(extraHosts);
  saveActiveMode('default');
  return {
    cert: def.cert,
    key: def.key,
    info: extractCertInfo(def.cert, 'default', false, Date.now()),
  };
}

export function regenerateDefaultPanelTls(extraHosts: string[] = []): PanelTlsMaterial {
  const def = generateSelfSignedPair(extraHosts);
  saveActiveMode('default');
  return {
    cert: def.cert,
    key: def.key,
    info: extractCertInfo(def.cert, 'default', false, Date.now()),
  };
}
