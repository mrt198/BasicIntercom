import dgram from 'dgram';
import os from 'os';
import type {
  DiscoveredPanel,
  MdnsDiscoveryConfig,
  MdnsStatus,
  PanelProfileId,
  TransportType,
} from '../src/types/intercom';
import { PANEL_PROFILE_MAP } from '../src/data/panelProfiles';

export const MDNS_ADDR = '224.0.0.251';
export const MDNS_PORT = 5353;
export const SERVER_SERVICE_TYPE = '_korsak-ctrl._tcp.local';
export const PANEL_SERVICE_TYPE = '_korsak-panel._tcp.local';

const TYPE_A = 1;
const TYPE_PTR = 12;
const TYPE_TXT = 16;
const TYPE_SRV = 33;
const CLASS_IN = 1;
const CLASS_IN_FLUSH = 0x8001;

const VALID_TRANSPORTS = new Set<TransportType>([
  'opus-webrtc',
  'aes67',
  'usb-headset',
  'local-io',
  'internal',
]);

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeMdnsId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
}

function sanitizeText(raw: unknown, maxLen = 48, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, maxLen) || fallback;
}

export function detectPrimaryIpv4(): string {
  const nets = os.networkInterfaces();
  const candidates: Array<{ name: string; ip: string; score: number }> = [];
  for (const name of Object.keys(nets)) {
    const addrs = nets[name] || [];
    const low = name.toLowerCase();
    let score = 10;
    if (/^(eth|en|enp|eno|ens)/.test(low)) score = 100;
    else if (/^(wl|wlan|wifi)/.test(low)) score = 80;
    else if (/^(docker|br-|veth|virbr|podman|cni|flannel|kube|lo|tun|tap)/.test(low)) score = 1;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('169.254.') && !addr.address.startsWith('127.')) {
        candidates.push({ name, ip: addr.address, score });
      }
    }
  }
  if (candidates.length > 0) {
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].ip;
  }
  return '127.0.0.1';
}

// --- Safe RFC 1035 / 6762 Wire Codec (bounds & pointer-loop checked) ---

function encodeDnsName(name: string): Buffer {
  const parts = name
    .replace(/\.$/, '')
    .split('.')
    .filter((p) => p.length > 0 && p.length <= 63);
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const b = Buffer.from(part, 'utf8');
    chunks.push(Buffer.from([b.length]), b);
  }
  chunks.push(Buffer.from([0]));
  return Buffer.concat(chunks);
}

function decodeDnsName(
  buf: Buffer,
  offset: number
): { name: string; nextOffset: number } | null {
  const labels: string[] = [];
  let pos = offset;
  let nextOffset = -1;
  let jumps = 0;

  while (pos < buf.length) {
    const len = buf[pos];
    if (len === 0) {
      if (nextOffset === -1) nextOffset = pos + 1;
      break;
    }
    // Compression pointer
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) return null;
      const ptr = ((len & 0x3f) << 8) | buf[pos + 1];
      if (ptr >= buf.length || ++jumps > 16) return null; // loop protection
      if (nextOffset === -1) nextOffset = pos + 2;
      pos = ptr;
      continue;
    }
    if ((len & 0xc0) !== 0) return null; // invalid label bits
    pos += 1;
    if (pos + len > buf.length) return null;
    labels.push(buf.subarray(pos, pos + len).toString('utf8'));
    pos += len;
    if (labels.length > 64) return null;
  }
  if (nextOffset === -1) return null;
  return { name: labels.join('.').toLowerCase(), nextOffset };
}

function encodeTxtRecord(entries: string[]): Buffer {
  const parts: Buffer[] = [];
  for (const entry of entries) {
    const b = Buffer.from(entry.slice(0, 255), 'utf8');
    if (b.length === 0) continue;
    parts.push(Buffer.from([b.length]), b);
  }
  if (parts.length === 0) return Buffer.from([0]);
  return Buffer.concat(parts);
}

function encodeRrHeader(name: string, type: number, cls: number, ttl: number, rdata: Buffer): Buffer {
  const n = encodeDnsName(name);
  const hdr = Buffer.alloc(10);
  hdr.writeUInt16BE(type, 0);
  hdr.writeUInt16BE(cls, 2);
  hdr.writeUInt32BE(ttl, 4);
  hdr.writeUInt16BE(rdata.length, 8);
  return Buffer.concat([n, hdr, rdata]);
}

function encodeSrvData(port: number, targetHost: string): Buffer {
  const fixed = Buffer.alloc(6);
  fixed.writeUInt16BE(0, 0); // priority
  fixed.writeUInt16BE(0, 2); // weight
  fixed.writeUInt16BE(Math.max(1, Math.min(65535, Math.round(port))), 4);
  return Buffer.concat([fixed, encodeDnsName(targetHost)]);
}

function encodeIpv4Data(ip: string): Buffer | null {
  const octets = ip.split('.').map((o) => Number(o));
  if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
    return null;
  }
  return Buffer.from(octets);
}

function buildPtrQuery(serviceType: string): Buffer {
  const hdr = Buffer.alloc(12);
  hdr.writeUInt16BE(0, 0); // ID 0 per RFC 6762
  hdr.writeUInt16BE(0x0000, 2); // Standard query
  hdr.writeUInt16BE(1, 4); // QDCOUNT = 1
  const qname = encodeDnsName(serviceType);
  const qtail = Buffer.alloc(4);
  qtail.writeUInt16BE(TYPE_PTR, 0);
  qtail.writeUInt16BE(CLASS_IN, 2);
  return Buffer.concat([hdr, qname, qtail]);
}

interface ParsedRecord {
  name: string;
  type: number;
  ttl: number;
  ptr?: string;
  txt?: Record<string, string>;
  srvPort?: number;
  srvTarget?: string;
  ipv4?: string;
}

function parseMdnsPacket(buf: Buffer): { questions: Array<{ name: string; type: number }>; records: ParsedRecord[] } | null {
  if (buf.length < 12 || buf.length > 9000) return null;
  const qdCount = buf.readUInt16BE(4);
  const anCount = buf.readUInt16BE(6);
  const nsCount = buf.readUInt16BE(8);
  const arCount = buf.readUInt16BE(10);
  if (qdCount > 32 || anCount + nsCount + arCount > 64) return null;

  let offset = 12;
  const questions: Array<{ name: string; type: number }> = [];
  for (let i = 0; i < qdCount; i++) {
    const dec = decodeDnsName(buf, offset);
    if (!dec || dec.nextOffset + 4 > buf.length) return null;
    const type = buf.readUInt16BE(dec.nextOffset);
    questions.push({ name: dec.name, type });
    offset = dec.nextOffset + 4;
  }

  const records: ParsedRecord[] = [];
  const totalRr = anCount + nsCount + arCount;
  for (let i = 0; i < totalRr; i++) {
    const dec = decodeDnsName(buf, offset);
    if (!dec || dec.nextOffset + 10 > buf.length) return null;
    const type = buf.readUInt16BE(dec.nextOffset);
    const ttl = buf.readUInt32BE(dec.nextOffset + 4);
    const rdLen = buf.readUInt16BE(dec.nextOffset + 8);
    const rdStart = dec.nextOffset + 10;
    const rdEnd = rdStart + rdLen;
    if (rdEnd > buf.length) return null;

    const rec: ParsedRecord = { name: dec.name, type, ttl };
    if (type === TYPE_PTR) {
      const target = decodeDnsName(buf, rdStart);
      if (target) rec.ptr = target.name;
    } else if (type === TYPE_TXT) {
      const txt: Record<string, string> = {};
      let p = rdStart;
      while (p < rdEnd && Object.keys(txt).length < 24) {
        const l = buf[p++];
        if (l === 0 || p + l > rdEnd) break;
        const kv = buf.subarray(p, p + l).toString('utf8');
        p += l;
        const eq = kv.indexOf('=');
        if (eq > 0) {
          const k = sanitizeText(kv.slice(0, eq), 24).toLowerCase();
          const v = sanitizeText(kv.slice(eq + 1), 64);
          if (k) txt[k] = v;
        }
      }
      rec.txt = txt;
    } else if (type === TYPE_SRV && rdLen >= 6) {
      rec.srvPort = buf.readUInt16BE(rdStart + 4);
      const target = decodeDnsName(buf, rdStart + 6);
      if (target) rec.srvTarget = target.name;
    } else if (type === TYPE_A && rdLen === 4) {
      rec.ipv4 = `${buf[rdStart]}.${buf[rdStart + 1]}.${buf[rdStart + 2]}.${buf[rdStart + 3]}`;
    }
    records.push(rec);
    offset = rdEnd;
  }

  return { questions, records };
}

export interface ServerAdvertisementInfo {
  hostIp: string;
  httpPort: number;
  wsPort: number;
  wsPath: string;
  tlsEnabled: boolean;
}

export class MdnsDiscoveryService {
  private socket: dgram.Socket | null = null;
  private socketBound = false;
  private lastScanAt: number | null = null;
  private lastError: string | null = null;
  private browseTimer: NodeJS.Timeout | null = null;
  private announceTimer: NodeJS.Timeout | null = null;
  private discovered = new Map<string, DiscoveredPanel>();
  private txtCache = new Map<string, Record<string, string>>();
  private srvCache = new Map<string, { port: number; target: string }>();
  private ipCache = new Map<string, string>();

  constructor(
    private getConfig: () => MdnsDiscoveryConfig,
    private getServerInfo: () => ServerAdvertisementInfo,
    private onPanelDiscovered: (panel: DiscoveredPanel) => void
  ) {}

  start(): void {
    this.stop();
    const cfg = this.getConfig();
    if (!cfg.enabled) return;

    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.socket = sock;

      sock.on('error', (err) => {
        this.socketBound = false;
        this.lastError = err.message;
      });

      sock.on('message', (msg, rinfo) => {
        this.handlePacket(msg, rinfo.address);
      });

      sock.bind(MDNS_PORT, () => {
        try {
          sock.addMembership(MDNS_ADDR);
          sock.setMulticastTTL(255);
          sock.setMulticastLoopback(true);
          this.socketBound = true;
          this.lastError = null;
          if (this.getConfig().advertiseServer) {
            this.announceServer();
          }
          this.queryPanels();
        } catch (err) {
          this.socketBound = false;
          this.lastError = err instanceof Error ? err.message : 'Unable to join mDNS multicast group';
        }
      });

      const intervalMs = Math.max(5, Math.min(300, cfg.browseIntervalSec)) * 1000;
      this.browseTimer = setInterval(() => {
        if (this.getConfig().enabled) this.queryPanels();
      }, intervalMs);

      this.announceTimer = setInterval(() => {
        const c = this.getConfig();
        if (c.enabled && c.advertiseServer) this.announceServer();
      }, 60_000);
    } catch (err) {
      this.socketBound = false;
      this.lastError = err instanceof Error ? err.message : 'Failed to initialize mDNS UDP socket';
    }
  }

  stop(): void {
    if (this.browseTimer) {
      clearInterval(this.browseTimer);
      this.browseTimer = null;
    }
    if (this.announceTimer) {
      clearInterval(this.announceTimer);
      this.announceTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // ignore close errors
      }
      this.socket = null;
    }
    this.socketBound = false;
    this.txtCache.clear();
    this.srvCache.clear();
    this.ipCache.clear();
  }

  private sendPacket(pkt: Buffer): void {
    if (!this.socket || !this.socketBound) return;
    try {
      this.socket.send(pkt, 0, pkt.length, MDNS_PORT, MDNS_ADDR);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'mDNS send error';
    }
  }

  announceServer(): void {
    const cfg = this.getConfig();
    if (!cfg.enabled || !cfg.advertiseServer || !this.socketBound) return;

    const info = this.getServerInfo();
    const safeInstance = sanitizeText(cfg.serviceName, 40, 'Korsak Intercom');
    const instanceFqdn = `${safeInstance}.${SERVER_SERVICE_TYPE}`;
    const hostFqdn = `${sanitizeMdnsId(os.hostname()) || 'korsak-core'}.local`;

    const answers: Buffer[] = [
      encodeRrHeader(SERVER_SERVICE_TYPE, TYPE_PTR, CLASS_IN, 120, encodeDnsName(instanceFqdn)),
      encodeRrHeader(instanceFqdn, TYPE_SRV, CLASS_IN_FLUSH, 120, encodeSrvData(info.httpPort, hostFqdn)),
      encodeRrHeader(
        instanceFqdn,
        TYPE_TXT,
        CLASS_IN_FLUSH,
        120,
        encodeTxtRecord([
          'txtvers=1',
          `name=${safeInstance}`,
          `ws=${info.wsPath}`,
          `port=${info.httpPort}`,
          `wsport=${info.wsPort}`,
          `tls=${info.tlsEnabled ? 1 : 0}`,
          'proto=korsak-ws-v1',
        ])
      ),
    ];
    const ipData = encodeIpv4Data(info.hostIp);
    if (ipData) {
      answers.push(encodeRrHeader(hostFqdn, TYPE_A, CLASS_IN_FLUSH, 120, ipData));
    }

    const hdr = Buffer.alloc(12);
    hdr.writeUInt16BE(0, 0);
    hdr.writeUInt16BE(0x8400, 2); // Authoritative response
    hdr.writeUInt16BE(answers.length, 6);
    this.sendPacket(Buffer.concat([hdr, ...answers]));
  }

  queryPanels(): void {
    this.lastScanAt = Date.now();
    if (!this.socketBound) return;
    this.sendPacket(buildPtrQuery(PANEL_SERVICE_TYPE));
  }

  private handlePacket(buf: Buffer, senderIp: string): void {
    const parsed = parseMdnsPacket(buf);
    if (!parsed) return;

    // Answer incoming queries from panels looking for the Korsak server
    if (this.getConfig().advertiseServer) {
      const wantsServer = parsed.questions.some(
        (q) => q.name === SERVER_SERVICE_TYPE || q.name.endsWith(`.${SERVER_SERVICE_TYPE}`)
      );
      if (wantsServer) {
        this.announceServer();
      }
    }

    // Parse panel announcements (_korsak-panel._tcp.local)
    const ptrInstances = new Set<string>();
    const updatedInstances = new Set<string>();

    for (const r of parsed.records) {
      if (r.type === TYPE_PTR && r.name === PANEL_SERVICE_TYPE && r.ptr) {
        if (r.ttl > 0) {
          ptrInstances.add(r.ptr);
        } else {
          // Goodbye packet
          this.txtCache.delete(r.ptr);
          this.srvCache.delete(r.ptr);
        }
      } else if (r.type === TYPE_TXT && r.txt && r.name.endsWith(`.${PANEL_SERVICE_TYPE}`)) {
        if (r.ttl > 0) {
          this.txtCache.set(r.name, r.txt);
          updatedInstances.add(r.name);
        } else {
          this.txtCache.delete(r.name);
        }
      } else if (r.type === TYPE_SRV && r.srvPort && r.srvTarget && r.name.endsWith(`.${PANEL_SERVICE_TYPE}`)) {
        if (r.ttl > 0) {
          this.srvCache.set(r.name, { port: r.srvPort, target: r.srvTarget });
          updatedInstances.add(r.name);
        } else {
          this.srvCache.delete(r.name);
        }
      } else if (r.type === TYPE_A && r.ipv4) {
        if (r.ttl > 0) {
          this.ipCache.set(r.name, r.ipv4);
        } else {
          this.ipCache.delete(r.name);
        }
      }
    }

    // Keep caches bounded on busy LANs
    for (const cache of [this.txtCache, this.srvCache, this.ipCache]) {
      while (cache.size > 256) {
        const firstKey = cache.keys().next().value;
        if (firstKey === undefined) break;
        cache.delete(firstKey);
      }
    }

    const candidates = new Set<string>([...ptrInstances, ...updatedInstances]);
    for (const instanceFqdn of candidates) {
      const txt = this.txtCache.get(instanceFqdn);
      const srv = this.srvCache.get(instanceFqdn);
      const rawInstance = instanceFqdn.replace(`.${PANEL_SERVICE_TYPE}`, '');
      const fallbackId = rawInstance.replace(/^korsak-/i, '');
      const id = sanitizeMdnsId(txt?.id || fallbackId);
      if (!id) continue;

      const existing = this.discovered.get(id);
      // Do not fabricate a bogus :80 ghost entry from a bare PTR-only packet
      // when neither TXT nor SRV has been received yet (all Korsak panels advertise SRV ports 8089-8092).
      if (!srv && !txt && !existing) {
        continue;
      }
      if (!srv && existing) {
        existing.lastSeenAt = Date.now();
        this.discovered.set(id, existing);
        continue;
      }
      if (!srv) {
        continue;
      }

      const label = sanitizeText(
        txt?.label || existing?.label || id.toUpperCase(),
        10,
        id.toUpperCase().slice(0, 10)
      ).toUpperCase();
      const name = sanitizeText(txt?.name || existing?.name || rawInstance, 48, `Panel ${label}`);
      const rawProfile = sanitizeText(txt?.profile || '', 32);
      const profileId: PanelProfileId =
        rawProfile in PANEL_PROFILE_MAP
          ? (rawProfile as PanelProfileId)
          : existing?.profileId || 'streamdeck-mk2';
      const rawTransport = sanitizeText(txt?.transport || '', 20) as TransportType;
      const transport: TransportType = VALID_TRANSPORTS.has(rawTransport)
        ? rawTransport
        : existing?.transport || 'opus-webrtc';
      const resolvedIp = this.ipCache.get(srv.target) || senderIp || existing?.host || '127.0.0.1';
      const port = srv.port;

      this.recordPanel({
        id,
        instanceName: rawInstance,
        label,
        name,
        profileId,
        host: resolvedIp,
        port,
        transport,
        source: 'mdns',
        status: 'discovered',
        lastSeenAt: Date.now(),
      });
    }
  }

  recordPanel(panel: DiscoveredPanel): DiscoveredPanel {
    const existing = this.discovered.get(panel.id);
    const merged: DiscoveredPanel = {
      ...panel,
      status: existing?.status === 'auto-added' || existing?.status === 'linked' ? existing.status : panel.status,
      channelId: existing?.channelId || panel.channelId,
      lastSeenAt: Date.now(),
    };
    this.discovered.set(panel.id, merged);
    if (this.discovered.size > 128) {
      const oldest = [...this.discovered.values()].sort((a, b) => a.lastSeenAt - b.lastSeenAt)[0];
      if (oldest) this.discovered.delete(oldest.id);
    }
    this.onPanelDiscovered(merged);
    return this.discovered.get(panel.id) || merged;
  }

  markPanelLinked(panelId: string, channelId: string, autoAdded: boolean): void {
    const existing = this.discovered.get(panelId);
    if (!existing) return;
    existing.channelId = channelId;
    existing.status = autoAdded ? 'auto-added' : 'linked';
    this.discovered.set(panelId, existing);
  }

  getDiscoveredPanels(): DiscoveredPanel[] {
    return [...this.discovered.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt);
  }

  getStatus(): MdnsStatus {
    const info = this.getServerInfo();
    return {
      config: this.getConfig(),
      socketBound: this.socketBound,
      multicastAddress: MDNS_ADDR,
      port: MDNS_PORT,
      serverServiceType: SERVER_SERVICE_TYPE,
      panelServiceType: PANEL_SERVICE_TYPE,
      serverHost: info.hostIp,
      serverPort: info.httpPort,
      lastScanAt: this.lastScanAt,
      lastError: this.lastError,
      discoveredPanels: this.getDiscoveredPanels(),
    };
  }

  buildAvahiServerXml(): string {
    const cfg = this.getConfig();
    const info = this.getServerInfo();
    const safeName = escapeXml(sanitizeText(cfg.serviceName, 40, 'Korsak Intercom'));
    const safeWs = escapeXml(info.wsPath);
    return `<?xml version="1.0" standalone="no"?>
<!DOCTYPE service-group SYSTEM "avahi-service.dtd">
<service-group>
  <name>${safeName}</name>
  <service>
    <type>_korsak-ctrl._tcp</type>
    <port>${Math.max(1, Math.min(65535, Math.round(info.httpPort)))}</port>
    <txt-record>txtvers=1</txt-record>
    <txt-record>ws=${safeWs}</txt-record>
    <txt-record>wsport=${Math.max(1, Math.min(65535, Math.round(info.wsPort)))}</txt-record>
    <txt-record>tls=${info.tlsEnabled ? 1 : 0}</txt-record>
    <txt-record>proto=korsak-ws-v1</txt-record>
  </service>
</service-group>
`;
  }
}
