import dgram from 'dgram';
import crypto from 'crypto';
import type { AudioEncryptionMode, AudioTransportMode, IntercomChannel } from '../src/types/intercom';

const RTP_SAMPLE_RATE = 48000;
const BRIDGE_SAMPLE_RATE = 16000;
const BRIDGE_FRAME_SAMPLES = 320; // 20 ms at 16 kHz
const TX_PACKET_SAMPLES_48K = 48; // 1 ms at 48 kHz (AES67 standard)
const MULTICAST_RE = /^(22[4-9]|23[0-9])\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/;

interface RxSocketEntry {
  channelId: string;
  mode: AudioTransportMode;
  address: string;
  port: number;
  bitDepth: 16 | 24;
  channels: 1 | 2;
  encryptionMode: AudioEncryptionMode;
  encryptionKey: Buffer | null;
  socket: dgram.Socket;
  pcmAccum: Int16Array;
  pcmPos: number;
  lastDbfs: number;
  lastPktAt: number;
  decimPhase: number;
}

const TX_RING_SAMPLES = 9600; // 200 ms ring buffer @ 48 kHz
const TX_TARGET_BUFFER_SAMPLES = 2160; // 45 ms starting jitter cushion
const TX_ADAPTIVE_MAX_TARGET = 4320; // 90 ms ceiling if network/browser stalls mid-talk
const TX_MAX_BUFFER_SAMPLES = 5760; // 120 ms max lead before re-anchoring source cursor
const TX_UNDERRUN_GRACE_PACKETS = 60; // Keep clock advancing 60 ms with silence on brief jitter gaps
const TX_DECLICK_SAMPLES = 24; // 0.5 ms linear ramp on underrun/snap boundaries

interface TxStreamState {
  channelId: string;
  mode: AudioTransportMode;
  address: string;
  port: number;
  bitDepth: 16 | 24;
  channels: 1 | 2;
  payloadType: number;
  encryptionMode: AudioEncryptionMode;
  encryptionKey: Buffer | null;
  seq: number;
  timestamp: number;
  ssrc: number;
  lastSendAt: number;
  // Per-target 48 kHz mix ring buffer on a monotonic sample timeline (zero wrap-around jumps)
  ring: Float32Array;
  readSample: number;
  maxWriteSample: number;
  underrunPackets: number;
  adaptiveTargetSamples: number;
  lastOutSample: number;
  // Live diagnostics
  packetsSent: number;
  totalUnderrunPackets: number;
  realMidStreamUnderruns: number;
  tailDrainPackets: number;
  lateSnaps: number;
  driftSnaps: number;
  peakAbs: number;
  softLimitedSamples: number;
  lastInputRate: number;
  lastIngressAt: number;
  maxFrameGapMs: number;
  inWindowStartMs: number;
  inWindowFrames: number;
  inWindowSamples: number;
  inFramesPerSec: number;
  inSamplesPerSec: number;
  inUnderrunGap: boolean;
  // Per-source monotonic write cursors so concurrent talkers sum into the same timeline cleanly
  sourceCursors: Map<
    string,
    { writeSample: number; lastAt: number; prevSample: number; phase: number; lpState: number; fadeInRemaining: number }
  >;
  primed: boolean;
}

function deriveEncryptionKey(psk: string | undefined, mode: AudioEncryptionMode): Buffer | null {
  if (!psk || mode === 'none') return null;
  const trimmed = psk.trim();
  if (!trimmed) return null;
  const digest = crypto.createHash('sha256').update(trimmed, 'utf8').digest();
  return mode === 'aes-128-gcm' ? digest.subarray(0, 16) : digest.subarray(0, 32);
}

/**
 * Derive a deterministic 12-byte AEAD nonce from the 12-byte RTP header (SSRC + timestamp + seq + fixed salt)
 * so both sides stay synchronized per packet without adding nonce bytes on the wire.
 * The 16-byte authentication tag is appended right after the encrypted payload.
 */
function buildRtpNonce(header: Buffer): Buffer {
  const nonce = Buffer.alloc(12);
  // RTP seq (2 bytes) + timestamp (4 bytes) + ssrc (4 bytes) + 2-byte Korsak tag
  nonce[0] = 0x4b; // 'K'
  nonce[1] = 0x52; // 'R'
  header.copy(nonce, 2, 2, 12);
  return nonce;
}

function encryptRtpPayload(
  header: Buffer,
  payload: Buffer,
  mode: AudioEncryptionMode,
  key: Buffer | null
): Buffer {
  if (mode === 'none' || !key) {
    return Buffer.concat([header, payload]);
  }
  const nonce = buildRtpNonce(header);
  if (mode === 'aes-128-gcm') {
    const cipher = crypto.createCipheriv('aes-128-gcm', key, nonce, { authTagLength: 16 });
    cipher.setAAD(header);
    const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
    return Buffer.concat([header, encrypted, cipher.getAuthTag()]);
  }
  const cipher = crypto.createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
  cipher.setAAD(header, { plaintextLength: payload.length });
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  return Buffer.concat([header, encrypted, cipher.getAuthTag()]);
}

function decryptRtpPacketPayload(
  pkt: Buffer,
  headerLen: number,
  mode: AudioEncryptionMode,
  key: Buffer | null
): Buffer | null {
  if (mode === 'none' || !key) {
    return pkt.subarray(headerLen);
  }
  if (pkt.length <= headerLen + 16) return null;
  const header = pkt.subarray(0, headerLen);
  const ciphertext = pkt.subarray(headerLen, pkt.length - 16);
  const tag = pkt.subarray(pkt.length - 16);
  try {
    const nonce = buildRtpNonce(header);
    if (mode === 'aes-128-gcm') {
      const decipher = crypto.createDecipheriv('aes-128-gcm', key, nonce, { authTagLength: 16 });
      decipher.setAAD(header);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }
    const decipher = crypto.createDecipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
    decipher.setAAD(header, { plaintextLength: ciphertext.length });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    return null;
  }
}

function softLimitSample(s: number): number {
  if (!Number.isFinite(s)) return 0;
  const knee = 0.82;
  const headroom = 0.16;
  if (s > knee) return knee + headroom * Math.tanh((s - knee) / headroom);
  if (s < -knee) return -knee - headroom * Math.tanh((-s - knee) / headroom);
  return s;
}

function decodeRtpPayloadToMonoFloat(
  pkt: Buffer,
  bitDepth: 16 | 24,
  channels: 1 | 2,
  encryptionMode: AudioEncryptionMode,
  encryptionKey: Buffer | null
): Float32Array | null {
  if (pkt.length <= 12) return null;
  const vpxcc = pkt[0];
  if ((vpxcc & 0xc0) !== 0x80) return null;
  const cc = vpxcc & 0x0f;
  const hasExt = (vpxcc & 0x10) !== 0;
  let offset = 12 + cc * 4;
  if (hasExt) {
    if (offset + 4 > pkt.length) return null;
    const extLenWords = pkt.readUInt16BE(offset + 2);
    offset += 4 + extLenWords * 4;
  }
  if (offset >= pkt.length) return null;

  const pcm = decryptRtpPacketPayload(pkt, offset, encryptionMode, encryptionKey);
  if (!pcm) return null;

  const bytesPerSample = bitDepth === 16 ? 2 : 3;
  const frameBytes = bytesPerSample * channels;
  const frames = Math.floor(pcm.length / frameBytes);
  if (frames <= 0) return null;

  const mono = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const idx = f * frameBytes + c * bytesPerSample;
      if (bitDepth === 16) {
        sum += pcm.readInt16BE(idx) / 32768;
      } else {
        const b0 = pcm[idx];
        const b1 = pcm[idx + 1];
        const b2 = pcm[idx + 2];
        let val = (b0 << 16) | (b1 << 8) | b2;
        if (val & 0x800000) val -= 0x1000000;
        sum += val / 8388608;
      }
    }
    mono[f] = sum / channels;
  }
  return mono;
}

function encodeMonoFloatToRtpPacket(
  samples: Float32Array,
  start: number,
  count: number,
  bitDepth: 16 | 24,
  channels: 1 | 2,
  payloadType: number,
  seq: number,
  timestamp: number,
  ssrc: number,
  encryptionMode: AudioEncryptionMode,
  encryptionKey: Buffer | null
): Buffer {
  const bytesPerSample = bitDepth === 16 ? 2 : 3;
  const header = Buffer.allocUnsafe(12);
  header[0] = 0x80;
  header[1] = payloadType & 0x7f;
  header.writeUInt16BE(seq & 0xffff, 2);
  header.writeUInt32BE(timestamp >>> 0, 4);
  header.writeUInt32BE(ssrc >>> 0, 8);

  const payload = Buffer.allocUnsafe(count * channels * bytesPerSample);
  let p = 0;
  for (let i = 0; i < count; i++) {
    const s = Math.max(-1, Math.min(1, samples[start + i] || 0));
    for (let c = 0; c < channels; c++) {
      if (bitDepth === 16) {
        payload.writeInt16BE(Math.round(s * 32767), p);
        p += 2;
      } else {
        const v = Math.round(s * 8388607) & 0xffffff;
        payload[p] = (v >> 16) & 0xff;
        payload[p + 1] = (v >> 8) & 0xff;
        payload[p + 2] = v & 0xff;
        p += 3;
      }
    }
  }
  return encryptRtpPayload(header, payload, encryptionMode, encryptionKey);
}

export class Aes67BridgeService {
  private rxSockets = new Map<string, RxSocketEntry>();
  private txStates = new Map<string, TxStreamState>();
  private txSocket: dgram.Socket | null = null;
  private txSocketReady = false;
  private txPacerTimer: NodeJS.Timeout | null = null;
  private txLastTickNs: bigint | null = null;
  private txAccumMs = 0;
  private wsFallbackLevels = new Map<string, { dbfs: number; outDbfs: number; at: number }>();

  constructor(
    private getBindIp: () => string,
    private onHardwarePcm: (channelId: string, sampleRate: number, pcmBase64: string, dbfs: number) => void,
    private onHardwareLevel: (channelId: string, inputDbfs: number, outputDbfs: number) => void
  ) {}

  private ensureTxPacer(): void {
    if (this.txPacerTimer) return;
    this.txLastTickNs = process.hrtime.bigint();
    this.txAccumMs = 0;
    this.txPacerTimer = setInterval(() => {
      const nowNs = process.hrtime.bigint();
      const prevNs = this.txLastTickNs ?? nowNs;
      this.txLastTickNs = nowNs;
      const elapsedMs = Number(nowNs - prevNs) / 1_000_000;
      if (elapsedMs > 200) {
        // Long event-loop stall: reset accumulator cleanly rather than bursting 200 ms of stale audio
        this.txAccumMs = 1;
      } else {
        this.txAccumMs = Math.min(24, this.txAccumMs + Math.max(0, elapsedMs));
      }
      const packetsDue = Math.floor(this.txAccumMs);
      if (packetsDue <= 0) return;
      // Subtract only the packets we actually emit so timer jitter never silently throws away clock time
      const toSend = Math.min(12, packetsDue);
      this.txAccumMs -= toSend;
      for (let i = 0; i < toSend; i++) {
        this.pumpTxTick();
      }
    }, 2);
    this.txPacerTimer.unref?.();
  }

  private pumpTxTick(): void {
    const sock = this.txSocket && this.txSocketReady ? this.txSocket : null;
    if (!sock) return;
    const now = Date.now();
    const outFrame = new Float32Array(TX_PACKET_SAMPLES_48K);

    for (const tx of this.txStates.values()) {
      // Drop stale source cursors
      for (const [srcId, cur] of tx.sourceCursors.entries()) {
        if (now - cur.lastAt > 250) {
          tx.sourceCursors.delete(srcId);
        }
      }
      const available = tx.maxWriteSample - tx.readSample;
      if (!tx.primed) {
        if (available >= tx.adaptiveTargetSamples) {
          tx.primed = true;
          tx.underrunPackets = 0;
          tx.inUnderrunGap = false;
        } else {
          continue;
        }
      }
      if (available < TX_PACKET_SAMPLES_48K) {
        tx.underrunPackets += 1;
        tx.inUnderrunGap = true;
        // Separate normal end-of-talk tail drain (sender stopped) from real mid-stream starvation
        if (tx.lastIngressAt > 0 && now - tx.lastIngressAt <= 160) {
          tx.totalUnderrunPackets += 1;
        } else {
          tx.tailDrainPackets += 1;
        }
        if (tx.sourceCursors.size === 0 || tx.underrunPackets > TX_UNDERRUN_GRACE_PACKETS) {
          tx.primed = false;
          tx.underrunPackets = 0;
          tx.inUnderrunGap = false;
          tx.readSample = 0;
          tx.maxWriteSample = 0;
          tx.lastOutSample = 0;
          tx.sourceCursors.clear();
          tx.ring.fill(0);
          continue;
        }
        // Brief jitter gap: gently ramp last sample to 0 instead of hard-chopping mid-waveform
        outFrame.fill(0);
        const startAmp = tx.lastOutSample;
        if (Math.abs(startAmp) > 0.0005) {
          for (let i = 0; i < TX_DECLICK_SAMPLES && i < TX_PACKET_SAMPLES_48K; i++) {
            outFrame[i] = startAmp * (1 - (i + 1) / TX_DECLICK_SAMPLES);
          }
        }
        tx.lastOutSample = 0;
        for (let i = 0; i < TX_PACKET_SAMPLES_48K; i++) {
          tx.ring[(tx.readSample + i) % TX_RING_SAMPLES] = 0;
        }
        tx.readSample += TX_PACKET_SAMPLES_48K;
        if (tx.maxWriteSample < tx.readSample) tx.maxWriteSample = tx.readSample;
      } else {
        tx.underrunPackets = 0;
        tx.inUnderrunGap = false;
        for (let i = 0; i < TX_PACKET_SAMPLES_48K; i++) {
          const idx = (tx.readSample + i) % TX_RING_SAMPLES;
          const rawVal = tx.ring[idx];
          const absRaw = Math.abs(rawVal);
          if (absRaw > tx.peakAbs) tx.peakAbs = absRaw;
          if (absRaw > 0.82) tx.softLimitedSamples += 1;
          outFrame[i] = softLimitSample(rawVal);
          tx.ring[idx] = 0; // clear slot after reading so future writes mix cleanly
        }
        tx.lastOutSample = outFrame[TX_PACKET_SAMPLES_48K - 1];
        tx.readSample += TX_PACKET_SAMPLES_48K;
      }

      const pkt = encodeMonoFloatToRtpPacket(
        outFrame,
        0,
        TX_PACKET_SAMPLES_48K,
        tx.bitDepth,
        tx.channels,
        tx.payloadType,
        tx.seq,
        tx.timestamp,
        tx.ssrc,
        tx.encryptionMode,
        tx.encryptionKey
      );
      tx.seq = (tx.seq + 1) & 0xffff;
      tx.timestamp = (tx.timestamp + TX_PACKET_SAMPLES_48K) >>> 0;
      try {
        sock.send(pkt, 0, pkt.length, tx.port, tx.address);
        tx.lastSendAt = now;
        tx.packetsSent += 1;
      } catch {
        // ignore transient UDP error
      }
    }
  }

  private ensureTxSocket(): dgram.Socket | null {
    if (this.txSocket && this.txSocketReady) return this.txSocket;
    if (this.txSocket) return null;
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.txSocket = sock;
      sock.on('error', () => {
        this.txSocketReady = false;
      });
      sock.bind(0, () => {
        try {
          sock.setMulticastTTL(32);
          const bindIp = this.getBindIp();
          if (bindIp && bindIp !== '0.0.0.0' && !bindIp.startsWith('127.')) {
            try {
              sock.setMulticastInterface(bindIp);
            } catch {
              // ignore interface selection error on virtual/single-NIC hosts
            }
          }
          this.txSocketReady = true;
        } catch {
          this.txSocketReady = false;
        }
      });
    } catch {
      this.txSocket = null;
      this.txSocketReady = false;
    }
    return this.txSocketReady ? this.txSocket : null;
  }

  public syncChannels(channels: IntercomChannel[]): void {
    const activeIds = new Set<string>();
    const activeTxIds = new Set<string>();

    for (const ch of channels) {
      const hw = ch.hardwareAudio;
      if (!hw || ch.type !== 'panel') continue;

      const bitDepth: 16 | 24 = hw.bitDepth === 16 ? 16 : 24;
      const chCount: 1 | 2 = hw.channels === 2 ? 2 : 1;
      const encMode: AudioEncryptionMode =
        hw.audioEncryptionMode === 'aes-128-gcm' || hw.audioEncryptionMode === 'chacha20-poly1305'
          ? hw.audioEncryptionMode
          : 'none';
      const encKey = deriveEncryptionKey(hw.audioEncryptionKey, encMode);
      const effectiveEncMode: AudioEncryptionMode = encKey ? encMode : 'none';

      // Listen to the hardware panel's AES67 TX stream (unicast server port or multicast group)
      const txMode: AudioTransportMode = hw.aes67TxMode === 'multicast' ? 'multicast' : 'unicast';
      const rxBindAddr = txMode === 'multicast' ? hw.aes67TxMulticast : '0.0.0.0';
      const rxBindPort = txMode === 'multicast' ? hw.aes67TxPort : hw.aes67ServerRxPort || hw.aes67TxPort;

      if (
        hw.aes67TxEnabled &&
        rxBindPort >= 1024 &&
        (txMode === 'unicast' || MULTICAST_RE.test(hw.aes67TxMulticast))
      ) {
        activeIds.add(ch.id);
        const existing = this.rxSockets.get(ch.id);
        if (
          !existing ||
          existing.mode !== txMode ||
          existing.address !== rxBindAddr ||
          existing.port !== rxBindPort ||
          existing.bitDepth !== bitDepth ||
          existing.channels !== chCount ||
          existing.encryptionMode !== effectiveEncMode
        ) {
          if (existing) this.closeRx(ch.id);
          this.openRx(ch.id, txMode, rxBindAddr, rxBindPort, bitDepth, chCount, effectiveEncMode, encKey);
        } else {
          existing.encryptionKey = encKey;
        }
      }

      // Maintain TX state for sending browser audio to the hardware panel's RX endpoint (unicast IP or multicast)
      const rxMode: AudioTransportMode = hw.aes67RxMode === 'multicast' ? 'multicast' : 'unicast';
      const txDestAddr = rxMode === 'multicast' ? hw.aes67RxMulticast : (hw.aes67PeerHost || '').trim();
      const txDestValid =
        rxMode === 'multicast'
          ? MULTICAST_RE.test(txDestAddr)
          : IPV4_RE.test(txDestAddr) && txDestAddr !== '0.0.0.0';

      if (hw.aes67RxEnabled && txDestValid && hw.aes67RxPort >= 1024) {
        activeTxIds.add(ch.id);
        const prev = this.txStates.get(ch.id);
        if (!prev) {
          this.txStates.set(ch.id, {
            channelId: ch.id,
            mode: rxMode,
            address: txDestAddr,
            port: hw.aes67RxPort,
            bitDepth,
            channels: chCount,
            payloadType: hw.aes67TxPayloadType || 97,
            encryptionMode: effectiveEncMode,
            encryptionKey: encKey,
            seq: Math.floor(Math.random() * 0xffff),
            timestamp: Math.floor(Math.random() * 0xffffffff),
            ssrc: Math.floor(Math.random() * 0xffffffff) >>> 0,
            lastSendAt: 0,
            ring: new Float32Array(TX_RING_SAMPLES),
            readSample: 0,
            maxWriteSample: 0,
            underrunPackets: 0,
            adaptiveTargetSamples: TX_TARGET_BUFFER_SAMPLES,
            lastOutSample: 0,
            packetsSent: 0,
            totalUnderrunPackets: 0,
            realMidStreamUnderruns: 0,
            tailDrainPackets: 0,
            lateSnaps: 0,
            driftSnaps: 0,
            peakAbs: 0,
            softLimitedSamples: 0,
            lastInputRate: RTP_SAMPLE_RATE,
            lastIngressAt: 0,
            maxFrameGapMs: 0,
            inWindowStartMs: Date.now(),
            inWindowFrames: 0,
            inWindowSamples: 0,
            inFramesPerSec: 0,
            inSamplesPerSec: 0,
            inUnderrunGap: false,
            sourceCursors: new Map(),
            primed: false,
          });
        } else {
          prev.mode = rxMode;
          prev.address = txDestAddr;
          prev.port = hw.aes67RxPort;
          prev.bitDepth = bitDepth;
          prev.channels = chCount;
          prev.payloadType = hw.aes67TxPayloadType || 97;
          prev.encryptionMode = effectiveEncMode;
          prev.encryptionKey = encKey;
        }
        this.ensureTxSocket();
        this.ensureTxPacer();
      }
    }

    for (const id of [...this.rxSockets.keys()]) {
      if (!activeIds.has(id)) this.closeRx(id);
    }
    for (const id of [...this.txStates.keys()]) {
      if (!activeTxIds.has(id)) this.txStates.delete(id);
    }
  }

  private openRx(
    channelId: string,
    mode: AudioTransportMode,
    address: string,
    port: number,
    bitDepth: 16 | 24,
    channels: 1 | 2,
    encryptionMode: AudioEncryptionMode,
    encryptionKey: Buffer | null
  ): void {
    try {
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      const entry: RxSocketEntry = {
        channelId,
        mode,
        address,
        port,
        bitDepth,
        channels,
        encryptionMode,
        encryptionKey,
        socket,
        pcmAccum: new Int16Array(BRIDGE_FRAME_SAMPLES),
        pcmPos: 0,
        lastDbfs: -60,
        lastPktAt: 0,
        decimPhase: 0,
      };
      this.rxSockets.set(channelId, entry);

      socket.on('error', () => {
        // fail quietly if OS blocks port binding
      });

      socket.on('message', (pkt) => {
        const mono = decodeRtpPayloadToMonoFloat(
          pkt,
          entry.bitDepth,
          entry.channels,
          entry.encryptionMode,
          entry.encryptionKey
        );
        if (!mono) return;
        const now = Date.now();
        let sumSq = 0;
        for (let i = 0; i < mono.length; i++) sumSq += mono[i] * mono[i];
        const rms = Math.sqrt(sumSq / mono.length);
        const dbfs = rms > 0.0005 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
        entry.lastDbfs = Math.max(dbfs, entry.lastDbfs * 0.7 + dbfs * 0.3);
        entry.lastPktAt = now;

        for (let i = 0; i < mono.length; i++) {
          entry.decimPhase += BRIDGE_SAMPLE_RATE;
          if (entry.decimPhase >= RTP_SAMPLE_RATE) {
            entry.decimPhase -= RTP_SAMPLE_RATE;
            const sample = Math.max(-1, Math.min(1, mono[i]));
            entry.pcmAccum[entry.pcmPos++] = Math.round(sample * 32767);
            if (entry.pcmPos >= BRIDGE_FRAME_SAMPLES) {
              const buf = Buffer.from(entry.pcmAccum.buffer, entry.pcmAccum.byteOffset, entry.pcmAccum.byteLength);
              const b64 = buf.toString('base64');
              this.onHardwarePcm(channelId, BRIDGE_SAMPLE_RATE, b64, entry.lastDbfs);
              this.onHardwareLevel(channelId, entry.lastDbfs, -60);
              entry.pcmPos = 0;
            }
          }
        }
      });

      socket.bind(port, () => {
        if (mode !== 'multicast') return;
        try {
          const bindIp = this.getBindIp();
          if (bindIp && bindIp !== '0.0.0.0' && !bindIp.startsWith('127.')) {
            try {
              socket.addMembership(address, bindIp);
            } catch {
              socket.addMembership(address);
            }
          } else {
            socket.addMembership(address);
          }
        } catch {
          // ignore if host cannot join multicast group
        }
      });
    } catch {
      // ignore socket creation errors
    }
  }

  private closeRx(channelId: string): void {
    const entry = this.rxSockets.get(channelId);
    if (!entry) return;
    this.rxSockets.delete(channelId);
    try {
      entry.socket.close();
    } catch {
      // ignore close error
    }
  }

  public recordWsLevel(channelId: string, inputDbfs: number, outputDbfs: number): void {
    this.wsFallbackLevels.set(channelId, {
      dbfs: Math.max(-60, Math.min(0, inputDbfs)),
      outDbfs: Math.max(-60, Math.min(0, outputDbfs)),
      at: Date.now(),
    });
  }

  /** Queue & mix browser Virtual Panel PCM (Int16 mono) into target panel's paced 48kHz AES67 TX stream. */
  public sendBrowserPcmToPanel(
    targetChannelId: string,
    pcmBase64: string,
    sampleRate: number,
    gainLinear: number,
    sourceId = 'browser'
  ): boolean {
    const tx = this.txStates.get(targetChannelId);
    const sock = this.ensureTxSocket();
    if (!tx || !sock || gainLinear <= 0.0005) return false;
    this.ensureTxPacer();

    let raw: Buffer;
    try {
      raw = Buffer.from(pcmBase64, 'base64');
    } catch {
      return false;
    }
    const sampleCount = Math.floor(raw.length / 2);
    if (sampleCount <= 0) return false;

    const clampedGain = Math.min(1.8, Math.max(0, gainLinear));
    const safeRate = Math.max(8000, Math.min(96000, Math.round(sampleRate || RTP_SAMPLE_RATE)));
    const now = Date.now();

    tx.lastInputRate = safeRate;

    // Live ingress rate & arrival-gap tracking (reveals slow browser clock or network stalls instantly)
    if (tx.lastIngressAt > 0) {
      const gap = now - tx.lastIngressAt;
      if (gap < 250 && gap > tx.maxFrameGapMs) {
        tx.maxFrameGapMs = gap;
      }
      // Confirmed real mid-stream underrun: stream resumed within 250 ms after draining dry
      if (tx.inUnderrunGap && gap < 250) {
        tx.realMidStreamUnderruns += 1;
        // Adapt cushion upward cleanly (up to 90 ms) so repeated stalls stop underrunning
        tx.adaptiveTargetSamples = Math.min(TX_ADAPTIVE_MAX_TARGET, tx.adaptiveTargetSamples + 480);
      }
    }
    tx.lastIngressAt = now;
    if (now - tx.inWindowStartMs >= 1000) {
      const elapsedSec = Math.max(0.1, (now - tx.inWindowStartMs) / 1000);
      tx.inFramesPerSec = Math.round(tx.inWindowFrames / elapsedSec);
      tx.inSamplesPerSec = Math.round(tx.inWindowSamples / elapsedSec);
      tx.inWindowStartMs = now;
      tx.inWindowFrames = 0;
      tx.inWindowSamples = 0;
    }
    tx.inWindowFrames += 1;
    tx.inWindowSamples += sampleCount;

    let cur = tx.sourceCursors.get(sourceId);
    if (!cur || now - cur.lastAt > 250) {
      cur = {
        writeSample: Math.max(tx.readSample + tx.adaptiveTargetSamples, tx.maxWriteSample - tx.adaptiveTargetSamples),
        lastAt: now,
        prevSample: 0,
        phase: 0,
        lpState: 0,
        fadeInRemaining: TX_DECLICK_SAMPLES,
      };
      if (cur.writeSample < tx.readSample + tx.adaptiveTargetSamples) {
        cur.writeSample = tx.readSample + tx.adaptiveTargetSamples;
      }
      tx.sourceCursors.set(sourceId, cur);
    } else if (cur.writeSample < tx.readSample) {
      // Packet arrived late — restore full adaptive cushion (never shrink buffer to half!) with fade-in
      tx.lateSnaps += 1;
      tx.adaptiveTargetSamples = Math.min(TX_ADAPTIVE_MAX_TARGET, tx.adaptiveTargetSamples + 480);
      cur.writeSample = tx.readSample + tx.adaptiveTargetSamples;
      cur.fadeInRemaining = TX_DECLICK_SAMPLES;
    } else if (cur.writeSample - tx.readSample > TX_MAX_BUFFER_SAMPLES) {
      // Source drifted far ahead — re-anchor cursor cleanly with fade-in
      tx.driftSnaps += 1;
      cur.writeSample = tx.readSample + tx.adaptiveTargetSamples;
      cur.fadeInRemaining = TX_DECLICK_SAMPLES;
    }
    cur.lastAt = now;

    // Helper: write one 48 kHz sample onto the monotonic timeline, summing cleanly with concurrent talkers
    const writeSample = (val: number) => {
      if (cur!.writeSample - tx.readSample >= TX_RING_SAMPLES - 96) {
        return;
      }
      let outVal = val;
      if (cur!.fadeInRemaining > 0) {
        const gain = (TX_DECLICK_SAMPLES - cur!.fadeInRemaining + 1) / TX_DECLICK_SAMPLES;
        outVal *= gain;
        cur!.fadeInRemaining -= 1;
      }
      const idx = cur!.writeSample % TX_RING_SAMPLES;
      tx.ring[idx] += outVal;
      cur!.writeSample += 1;
      if (cur!.writeSample > tx.maxWriteSample) {
        tx.maxWriteSample = cur!.writeSample;
      }
    };

    if (safeRate === RTP_SAMPLE_RATE) {
      for (let i = 0; i < sampleCount; i++) {
        const s = (raw.readInt16LE(i * 2) / 32768) * clampedGain;
        writeSample(s);
      }
    } else {
      // Phase-continuous linear interpolation + gentle 1-pole low-pass smoothing (eliminates 16->48kHz mirror buzz)
      const step = safeRate / RTP_SAMPLE_RATE;
      const lpAlpha = safeRate < RTP_SAMPLE_RATE ? 0.42 : 1.0;
      for (let i = 0; i < sampleCount; i++) {
        const s = (raw.readInt16LE(i * 2) / 32768) * clampedGain;
        while (cur.phase < 1.0) {
          const interp = cur.prevSample + (s - cur.prevSample) * cur.phase;
          cur.lpState += lpAlpha * (interp - cur.lpState);
          writeSample(cur.lpState);
          cur.phase += step;
        }
        cur.phase -= 1.0;
        cur.prevSample = s;
      }
    }
    return true;
  }

  public getStatus(): Array<{
    channelId: string;
    txMode: AudioTransportMode;
    rxMode: AudioTransportMode;
    encryption: AudioEncryptionMode;
    txListen: string;
    rxTarget: string;
    lastDbfs: number;
    lastPktAgeMs: number | null;
    lastSentAgeMs: number | null;
    txPacketsSent: number;
    txUnderrunPackets: number;
    txRealMidStreamUnderruns: number;
    txTailDrainPackets: number;
    txLateSnaps: number;
    txDriftSnaps: number;
    txBufferMs: number;
    txTargetBufferMs: number;
    txActiveSources: number;
    txLastInputRate: number;
    txInFramesPerSec: number;
    txInSamplesPerSec: number;
    txMaxFrameGapMs: number;
    txPeakDbfs: number;
    txSoftLimitedSamples: number;
  }> {
    const now = Date.now();
    const ids = new Set([...this.rxSockets.keys(), ...this.txStates.keys()]);
    return [...ids].map((channelId) => {
      const rx = this.rxSockets.get(channelId);
      const tx = this.txStates.get(channelId);
      const ws = this.wsFallbackLevels.get(channelId);
      const dbfs = rx && now - rx.lastPktAt < 1500 ? rx.lastDbfs : ws && now - ws.at < 1500 ? ws.dbfs : -60;
      const bufferedSamples = tx ? Math.max(0, tx.maxWriteSample - tx.readSample) : 0;
      const peakVal = tx?.peakAbs || 0;
      const peakDbfs = peakVal > 0.0005 ? Math.max(-60, Math.min(0, 20 * Math.log10(peakVal))) : -60;
      return {
        channelId,
        txMode: rx?.mode || 'unicast',
        rxMode: tx?.mode || 'unicast',
        encryption: rx?.encryptionMode || tx?.encryptionMode || 'none',
        txListen: rx ? `${rx.mode === 'unicast' ? 'unicast:' : ''}${rx.address}:${rx.port}` : '-',
        rxTarget: tx ? `${tx.mode === 'unicast' ? 'unicast:' : ''}${tx.address}:${tx.port}` : '-',
        lastDbfs: Number(dbfs.toFixed(1)),
        lastPktAgeMs: rx && rx.lastPktAt ? now - rx.lastPktAt : null,
        lastSentAgeMs: tx && tx.lastSendAt ? now - tx.lastSendAt : null,
        txPacketsSent: tx?.packetsSent || 0,
        txUnderrunPackets: tx?.totalUnderrunPackets || 0,
        txRealMidStreamUnderruns: tx?.realMidStreamUnderruns || 0,
        txTailDrainPackets: tx?.tailDrainPackets || 0,
        txLateSnaps: tx?.lateSnaps || 0,
        txDriftSnaps: tx?.driftSnaps || 0,
        txBufferMs: Number(((bufferedSamples / RTP_SAMPLE_RATE) * 1000).toFixed(1)),
        txTargetBufferMs: Number((((tx?.adaptiveTargetSamples || TX_TARGET_BUFFER_SAMPLES) / RTP_SAMPLE_RATE) * 1000).toFixed(1)),
        txActiveSources: tx?.sourceCursors.size || 0,
        txLastInputRate: tx?.lastInputRate || 0,
        txInFramesPerSec: tx?.inFramesPerSec || 0,
        txInSamplesPerSec: tx?.inSamplesPerSec || 0,
        txMaxFrameGapMs: tx?.maxFrameGapMs || 0,
        txPeakDbfs: Number(peakDbfs.toFixed(1)),
        txSoftLimitedSamples: tx?.softLimitedSamples || 0,
      };
    });
  }

  public close(): void {
    if (this.txPacerTimer) {
      clearInterval(this.txPacerTimer);
      this.txPacerTimer = null;
    }
    for (const id of [...this.rxSockets.keys()]) this.closeRx(id);
    if (this.txSocket) {
      try {
        this.txSocket.close();
      } catch {
        // ignore close error
      }
      this.txSocket = null;
      this.txSocketReady = false;
    }
  }
}
