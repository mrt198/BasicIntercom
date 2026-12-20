import net from 'net';
import tls from 'tls';
import type { LdapConfig } from '../src/types/intercom';

const LDAP_TIMEOUT_MS = 4500;
const MAX_LDAP_PACKET_BYTES = 256 * 1024;
const MAX_GROUPS = 64;

/** Escape untrusted values for RFC 4515 LDAP search filters to prevent injection. */
export function escapeLdapFilter(value: string): string {
  return value.replace(/[\\*()\0/]/g, (ch) => {
    const code = ch.charCodeAt(0).toString(16).padStart(2, '0');
    return `\\${code}`;
  });
}

export function validateLdapUrl(raw: string): { ok: true; protocol: 'ldap:' | 'ldaps:'; host: string; port: number; normalized: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'LDAP server URL is required.' };
  if (trimmed.length > 200) return { ok: false, error: 'LDAP URL is too long.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Enter a valid ldap:// or ldaps:// URL (e.g. ldaps://ldap.example.com:636).' };
  }
  if (parsed.protocol !== 'ldap:' && parsed.protocol !== 'ldaps:') {
    return { ok: false, error: 'LDAP URL must use ldap:// or ldaps:// protocol.' };
  }
  if (!parsed.hostname) {
    return { ok: false, error: 'LDAP URL must include a hostname or IP address.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Do not embed credentials inside the LDAP URL; use Bind DN and Bind Password.' };
  }
  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'ldaps:' ? 636 : 389;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: 'LDAP port must be between 1 and 65535.' };
  }
  return {
    ok: true,
    protocol: parsed.protocol,
    host: parsed.hostname,
    port,
    normalized: `${parsed.protocol}//${parsed.hostname}:${port}`,
  };
}

// --- Minimal ASN.1 BER helpers for RFC 4511 LDAPv3 ---

function berLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function berWrap(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), berLength(content.length), content]);
}

function berInt(n: number): Buffer {
  const bytes: number[] = [];
  let v = n;
  do {
    bytes.unshift(v & 0xff);
    v >>= 8;
  } while (v > 0);
  if (bytes[0] & 0x80) bytes.unshift(0);
  return berWrap(0x02, Buffer.from(bytes));
}

function berOctet(str: string): Buffer {
  return berWrap(0x04, Buffer.from(str, 'utf8'));
}

function berBool(val: boolean): Buffer {
  return berWrap(0x01, Buffer.from([val ? 0xff : 0x00]));
}

function berEnum(val: number): Buffer {
  return berWrap(0x0a, Buffer.from([val & 0xff]));
}

function berSeq(...parts: Buffer[]): Buffer {
  return berWrap(0x30, Buffer.concat(parts));
}

function berLdapMessage(messageId: number, protocolOp: Buffer): Buffer {
  return berSeq(berInt(messageId), protocolOp);
}

function berBindRequest(messageId: number, dn: string, password: string): Buffer {
  const simpleAuth = berWrap(0x80, Buffer.from(password, 'utf8'));
  const op = berWrap(0x60, Buffer.concat([berInt(3), berOctet(dn), simpleAuth]));
  return berLdapMessage(messageId, op);
}

function berUnbindRequest(messageId: number): Buffer {
  return berLdapMessage(messageId, Buffer.from([0x42, 0x00]));
}

function berEqualityFilter(attr: string, value: string): Buffer {
  return berWrap(0xa3, Buffer.concat([berOctet(attr), berOctet(value)]));
}

function berPresentFilter(attr: string): Buffer {
  return berWrap(0x87, Buffer.from(attr, 'utf8'));
}

/** Parse simple LDAP equality/OR filters such as (uid={{username}}) or (|(member={{dn}})(memberUid={{username}})) */
function encodeFilter(filterStr: string): Buffer {
  const s = filterStr.trim();
  if (!s.startsWith('(') || !s.endsWith(')')) {
    return berPresentFilter('objectClass');
  }
  const inner = s.slice(1, -1).trim();
  if (inner.startsWith('|')) {
    const subs = splitSubFilters(inner.slice(1));
    return berWrap(0xa1, Buffer.concat(subs.map(encodeFilter)));
  }
  if (inner.startsWith('&')) {
    const subs = splitSubFilters(inner.slice(1));
    return berWrap(0xa0, Buffer.concat(subs.map(encodeFilter)));
  }
  const eqIdx = inner.indexOf('=');
  if (eqIdx > 0) {
    const attr = inner.slice(0, eqIdx).trim();
    const val = inner.slice(eqIdx + 1).trim();
    if (val === '*') return berPresentFilter(attr);
    return berEqualityFilter(attr, val);
  }
  return berPresentFilter('objectClass');
}

function splitSubFilters(str: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '(') {
      if (depth === 0) start = i;
      depth++;
    } else if (str[i] === ')') {
      depth--;
      if (depth === 0 && start >= 0) {
        out.push(str.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return out.length ? out : ['(objectClass=*)'];
}

function berSearchRequest(
  messageId: number,
  baseDn: string,
  filterStr: string,
  attributes: string[],
  scope: 0 | 1 | 2 = 2,
  sizeLimit = 16
): Buffer {
  const op = berWrap(
    0x63,
    Buffer.concat([
      berOctet(baseDn),
      berEnum(scope),
      berEnum(0), // never deref aliases
      berInt(sizeLimit),
      berInt(4), // timeLimit sec
      berBool(false), // typesOnly
      encodeFilter(filterStr),
      berSeq(...attributes.map(berOctet)),
    ])
  );
  return berLdapMessage(messageId, op);
}

interface BerNode {
  tag: number;
  start: number;
  headerLen: number;
  length: number;
  value: Buffer;
  nextOffset: number;
}

function readBerNode(buf: Buffer, offset: number): BerNode | null {
  if (offset + 2 > buf.length) return null;
  const tag = buf[offset];
  let lenByte = buf[offset + 1];
  let headerLen = 2;
  let length = 0;
  if ((lenByte & 0x80) === 0) {
    length = lenByte;
  } else {
    const count = lenByte & 0x7f;
    if (count === 0 || count > 4 || offset + 2 + count > buf.length) return null;
    headerLen = 2 + count;
    for (let i = 0; i < count; i++) {
      length = length * 256 + buf[offset + 2 + i];
      if (length > MAX_LDAP_PACKET_BYTES) return null;
    }
  }
  if (offset + headerLen + length > buf.length) return null;
  return {
    tag,
    start: offset,
    headerLen,
    length,
    value: buf.subarray(offset + headerLen, offset + headerLen + length),
    nextOffset: offset + headerLen + length,
  };
}

function readBerChildren(buf: Buffer): BerNode[] {
  const children: BerNode[] = [];
  let off = 0;
  while (off < buf.length) {
    const node = readBerNode(buf, off);
    if (!node) break;
    children.push(node);
    off = node.nextOffset;
  }
  return children;
}

function decodeResultCode(opValue: Buffer): { resultCode: number; message: string } {
  const fields = readBerChildren(opValue);
  const resultCode = fields[0]?.tag === 0x0a && fields[0].value.length > 0 ? fields[0].value[0] : -1;
  const diag = fields[2]?.tag === 0x04 ? fields[2].value.toString('utf8') : '';
  return { resultCode, message: diag };
}

interface SearchEntry {
  dn: string;
  attrs: Record<string, string[]>;
}

function decodeSearchEntry(opValue: Buffer): SearchEntry {
  const fields = readBerChildren(opValue);
  const dn = fields[0]?.tag === 0x04 ? fields[0].value.toString('utf8') : '';
  const attrs: Record<string, string[]> = {};
  const attrListNode = fields[1];
  if (attrListNode?.tag === 0x30) {
    for (const partial of readBerChildren(attrListNode.value)) {
      if (partial.tag !== 0x30) continue;
      const parts = readBerChildren(partial.value);
      const name = parts[0]?.tag === 0x04 ? parts[0].value.toString('utf8').toLowerCase() : '';
      const valsNode = parts[1];
      if (name && valsNode?.tag === 0x31) {
        attrs[name] = readBerChildren(valsNode.value)
          .filter((v) => v.tag === 0x04)
          .map((v) => v.value.toString('utf8'));
      }
    }
  }
  return { dn, attrs };
}

class SimpleLdapSession {
  private socket: net.Socket | tls.TLSSocket;
  private buffer = Buffer.alloc(0);
  private msgId = 0;
  private pending = new Map<
    number,
    {
      entries: SearchEntry[];
      resolve: (res: { resultCode: number; message: string; entries: SearchEntry[] }) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }
  >();

  private constructor(socket: net.Socket | tls.TLSSocket) {
    this.socket = socket;
    socket.on('data', (chunk: Buffer) => this.onData(chunk));
    socket.on('error', (err) => this.failAll(err));
    socket.on('close', () => this.failAll(new Error('LDAP connection closed.')));
  }

  static connect(urlStr: string, rejectUnauthorized: boolean): Promise<SimpleLdapSession> {
    const parsed = validateLdapUrl(urlStr);
    if (!parsed.ok) return Promise.reject(new Error(parsed.error));
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          socket.destroy();
          reject(err);
        }
      };
      const onConnect = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(new SimpleLdapSession(socket));
        }
      };
      const socket =
        parsed.protocol === 'ldaps:'
          ? tls.connect({ host: parsed.host, port: parsed.port, rejectUnauthorized, servername: parsed.host }, onConnect)
          : net.connect({ host: parsed.host, port: parsed.port }, onConnect);
      const timer = setTimeout(() => fail(new Error(`Timed out connecting to ${parsed.host}:${parsed.port}`)), LDAP_TIMEOUT_MS);
      socket.once('error', fail);
    });
  }

  private onData(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    if (this.buffer.length > MAX_LDAP_PACKET_BYTES) {
      this.failAll(new Error('LDAP response exceeded maximum allowed size.'));
      this.close();
      return;
    }
    while (this.buffer.length > 0) {
      const node = readBerNode(this.buffer, 0);
      if (!node) break;
      this.buffer = this.buffer.subarray(node.nextOffset);
      if (node.tag !== 0x30) continue;
      const children = readBerChildren(node.value);
      const idNode = children[0];
      const opNode = children[1];
      if (!idNode || !opNode) continue;
      let id = 0;
      for (const b of idNode.value) id = (id << 8) | b;
      const waiter = this.pending.get(id);
      if (!waiter) continue;

      if (opNode.tag === 0x64) {
        waiter.entries.push(decodeSearchEntry(opNode.value));
      } else if (opNode.tag === 0x61 || opNode.tag === 0x65) {
        clearTimeout(waiter.timer);
        this.pending.delete(id);
        const { resultCode, message } = decodeResultCode(opNode.value);
        waiter.resolve({ resultCode, message, entries: waiter.entries });
      }
    }
  }

  private failAll(err: Error) {
    for (const [id, waiter] of this.pending.entries()) {
      clearTimeout(waiter.timer);
      waiter.reject(err);
      this.pending.delete(id);
    }
  }

  private sendRequest(packet: Buffer, id: number) {
    return new Promise<{ resultCode: number; message: string; entries: SearchEntry[] }>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('LDAP request timed out.'));
      }, LDAP_TIMEOUT_MS);
      this.pending.set(id, { entries: [], resolve, reject, timer });
      this.socket.write(packet);
    });
  }

  async bind(dn: string, password: string) {
    const id = ++this.msgId;
    const res = await this.sendRequest(berBindRequest(id, dn, password), id);
    return res;
  }

  async search(baseDn: string, filterStr: string, attributes: string[], scope: 0 | 1 | 2 = 2, sizeLimit = 16) {
    const id = ++this.msgId;
    const res = await this.sendRequest(berSearchRequest(id, baseDn, filterStr, attributes, scope, sizeLimit), id);
    return res;
  }

  close() {
    try {
      const id = ++this.msgId;
      this.socket.write(berUnbindRequest(id));
    } catch {
      // ignore write error on closed socket
    }
    this.socket.end();
    this.socket.destroy();
  }
}

export async function testLdapConnection(
  cfg: LdapConfig,
  bindPassword: string
): Promise<{ ok: boolean; latencyMs: number; entryCount?: number; message: string }> {
  const valid = validateLdapUrl(cfg.url);
  if (!valid.ok) {
    return { ok: false, latencyMs: 0, message: valid.error };
  }
  const t0 = Date.now();
  let session: SimpleLdapSession | null = null;
  try {
    session = await SimpleLdapSession.connect(valid.normalized, cfg.rejectUnauthorized);
    const bindRes = await session.bind(cfg.bindDn || '', bindPassword || '');
    if (bindRes.resultCode !== 0) {
      return {
        ok: false,
        latencyMs: Date.now() - t0,
        message: bindRes.message || `LDAP bind failed (code ${bindRes.resultCode}).`,
      };
    }
    let entryCount = 0;
    if (cfg.baseDn) {
      const searchRes = await session.search(cfg.baseDn, '(objectClass=*)', ['cn', 'dn'], 0, 1);
      entryCount = searchRes.entries.length;
    }
    return {
      ok: true,
      latencyMs: Date.now() - t0,
      entryCount,
      message: `Connected and bound to ${valid.normalized} (${Date.now() - t0} ms).`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      message: err instanceof Error ? err.message : 'Unable to reach LDAP server.',
    };
  } finally {
    session?.close();
  }
}

export async function authenticateViaLdap(
  cfg: LdapConfig,
  bindPassword: string,
  usernameRaw: string,
  passwordRaw: string
): Promise<
  | { ok: true; userDn: string; displayName: string; groups: string[] }
  | { ok: false; error: string }
> {
  if (!cfg.enabled || !cfg.url || !passwordRaw) {
    return { ok: false, error: 'LDAP authentication is not configured.' };
  }
  const valid = validateLdapUrl(cfg.url);
  if (!valid.ok) return { ok: false, error: valid.error };

  const safeUser = escapeLdapFilter(usernameRaw.trim());
  const userFilter = (cfg.userFilter || '(uid={{username}})').replace(/\{\{username\}\}/g, safeUser);
  const userBase = cfg.userSearchBase || cfg.baseDn;
  const groupBase = cfg.groupSearchBase || cfg.baseDn;

  let serviceSession: SimpleLdapSession | null = null;
  let userSession: SimpleLdapSession | null = null;
  try {
    serviceSession = await SimpleLdapSession.connect(valid.normalized, cfg.rejectUnauthorized);
    if (cfg.bindDn) {
      const sb = await serviceSession.bind(cfg.bindDn, bindPassword);
      if (sb.resultCode !== 0) {
        return { ok: false, error: 'LDAP service account bind failed.' };
      }
    }
    const found = await serviceSession.search(
      userBase,
      userFilter,
      ['cn', 'displayName', 'uid', 'sAMAccountName', 'memberOf'],
      2,
      4
    );
    if (found.resultCode !== 0 || found.entries.length === 0) {
      return { ok: false, error: 'LDAP user not found.' };
    }
    const userEntry = found.entries[0];
    if (!userEntry.dn) {
      return { ok: false, error: 'LDAP entry missing distinguished name.' };
    }

    // Verify user password via a separate simple bind
    userSession = await SimpleLdapSession.connect(valid.normalized, cfg.rejectUnauthorized);
    const ub = await userSession.bind(userEntry.dn, passwordRaw);
    if (ub.resultCode !== 0) {
      return { ok: false, error: 'Invalid username or password.' };
    }

    // Collect groups from memberOf attribute + group search base
    const groupSet = new Set<string>();
    for (const g of userEntry.attrs.memberof || []) {
      if (g) groupSet.add(g);
    }
    if (groupBase && cfg.groupFilter) {
      const safeDn = escapeLdapFilter(userEntry.dn);
      const groupFilter = cfg.groupFilter
        .replace(/\{\{dn\}\}/g, safeDn)
        .replace(/\{\{username\}\}/g, safeUser);
      const groupRes = await serviceSession.search(groupBase, groupFilter, ['cn'], 2, MAX_GROUPS);
      for (const ge of groupRes.entries) {
        if (ge.dn) groupSet.add(ge.dn);
        for (const cn of ge.attrs.cn || []) {
          if (cn) groupSet.add(cn);
        }
      }
    }

    const displayName =
      userEntry.attrs.displayname?.[0] ||
      userEntry.attrs.cn?.[0] ||
      usernameRaw.trim();

    return {
      ok: true,
      userDn: userEntry.dn,
      displayName,
      groups: Array.from(groupSet).slice(0, MAX_GROUPS),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'LDAP authentication failed.' };
  } finally {
    serviceSession?.close();
    userSession?.close();
  }
}
