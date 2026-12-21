import dgram from 'dgram';
import type { IntercomChannel } from '../src/types/intercom';

const RTP_SAMPLE_RATE = 48000;
const BRIDGE_SAMPLE_RATE = 16000;
const BRIDGE_FRAME_SAMPLES = 320; // 20 ms at 16 kHz
const TX_PACKET_SAMPLES_48K = 48; // 1 ms at 48 kHz (AES67 standard)
const MULTICAST_RE = /^(22[4-9]|23[0-9])\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

interface RxSocketEntry {
  channelId: string;
  multicast: string;
  port: number;
  bitDepth: 16 | 24;
  channels: 1 | 2;
  socket: dgram.Socket;
  pcmAccum: Int16Array;
  pcmPos: number;
  lastDbfs: number;
  lastPktAt: number;
  decimPhase: number;
}

interface TxStreamState {
  channelId: string;
  multicast: string;
  port: number;
  bitDepth: 16 | 24;
  channels: 1 | 2;
  payloadType: number;
  seq: number;
  timestamp: number;
  ssrc: number;
  lastSendAt: number;
}

function resampleLinear(input: Float32Array, srcRate: number, dstRate: number): Float32Array {
  if (srcRate === dstRate || input.length === 0) return input;
  const outLen = Math.max(1, Math.round((input.length * dstRate) / srcRate));
  const out = new Float32Array(outLen);
  const ratio = input.length / outLen;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

function decodeRtpPayloadToMonoFloat(
  pkt: Buffer,
  bitDepth: 16 | 24,
  channels: 1 | 2
): Float32Array | null {
  if (pkt.length <= 12) return null;
  // Handle optional CSRC list & header extension per RFC 3550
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

  const pcm = pkt.subarray(offset);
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
  ssrc: number
): Buffer {
  const bytesPerSample = bitDepth === 16 ? 2 : 3;
  const pkt = Buffer.allocUnsafe(12 + count * channels * bytesPerSample);
  pkt[0] = 0x80;
  pkt[1] = payloadType & 0x7f;
  pkt.writeUInt16BE(seq & 0xffff, 2);
  pkt.writeUInt32BE(timestamp >>> 0, 4);
  pkt.writeUInt32BE(ssrc >>> 0, 8);

  let p = 12;
  for (let i = 0; i < count; i++) {
    const s = Math.max(-1, Math.min(1, samples[start + i] || 0));
    for (let c = 0; c < channels; c++) {
      if (bitDepth === 16) {
        pkt.writeInt16BE(Math.round(s * 32767), p);
        p += 2;
      } else {
        const v = Math.round(s * 8388607) & 0xffffff;
        pkt[p] = (v >> 16) & 0xff;
        pkt[p + 1] = (v >> 8) & 0xff;
        pkt[p + 2] = v & 0xff;
        p += 3;
      }
    }
  }
  return pkt;
}

export class Aes67BridgeService {
  private rxSockets = new Map<string, RxSocketEntry>();
  private txStates = new Map<string, TxStreamState>();
  private txSocket: dgram.Socket | null = null;
  private txSocketReady = false;
  private wsFallbackLevels = new Map<string, { dbfs: number; outDbfs: number; at: number }>();

  constructor(
    private getBindIp: () => string,
    private onHardwarePcm: (channelId: string, sampleRate: number, pcmBase64: string, dbfs: number) => void,
    private onHardwareLevel: (channelId: string, inputDbfs: number, outputDbfs: number) => void
  ) {}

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

      // Listen to the hardware panel's AES67 TX stream for live metering & browser playback
      if (hw.aes67TxEnabled && MULTICAST_RE.test(hw.aes67TxMulticast) && hw.aes67TxPort >= 1024) {
        activeIds.add(ch.id);
        const existing = this.rxSockets.get(ch.id);
        const bitDepth: 16 | 24 = hw.bitDepth === 16 ? 16 : 24;
        const chCount: 1 | 2 = hw.channels === 2 ? 2 : 1;
        if (
          !existing ||
          existing.multicast !== hw.aes67TxMulticast ||
          existing.port !== hw.aes67TxPort ||
          existing.bitDepth !== bitDepth ||
          existing.channels !== chCount
        ) {
          if (existing) this.closeRx(ch.id);
          this.openRx(ch.id, hw.aes67TxMulticast, hw.aes67TxPort, bitDepth, chCount);
        }
      }

      // Maintain TX state for sending browser audio to the hardware panel's AES67 RX stream
      if (hw.aes67RxEnabled && MULTICAST_RE.test(hw.aes67RxMulticast) && hw.aes67RxPort >= 1024) {
        activeTxIds.add(ch.id);
        const prev = this.txStates.get(ch.id);
        const bitDepth: 16 | 24 = hw.bitDepth === 16 ? 16 : 24;
        const chCount: 1 | 2 = hw.channels === 2 ? 2 : 1;
        if (!prev) {
          this.txStates.set(ch.id, {
            channelId: ch.id,
            multicast: hw.aes67RxMulticast,
            port: hw.aes67RxPort,
            bitDepth,
            channels: chCount,
            payloadType: hw.aes67TxPayloadType || 97,
            seq: Math.floor(Math.random() * 0xffff),
            timestamp: Math.floor(Math.random() * 0xffffffff),
            ssrc: Math.floor(Math.random() * 0xffffffff) >>> 0,
            lastSendAt: 0,
          });
        } else {
          prev.multicast = hw.aes67RxMulticast;
          prev.port = hw.aes67RxPort;
          prev.bitDepth = bitDepth;
          prev.channels = chCount;
          prev.payloadType = hw.aes67TxPayloadType || 97;
        }
        this.ensureTxSocket();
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
    multicast: string,
    port: number,
    bitDepth: 16 | 24,
    channels: 1 | 2
  ): void {
    try {
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      const entry: RxSocketEntry = {
        channelId,
        multicast,
        port,
        bitDepth,
        channels,
        socket,
        pcmAccum: new Int16Array(BRIDGE_FRAME_SAMPLES),
        pcmPos: 0,
        lastDbfs: -60,
        lastPktAt: 0,
        decimPhase: 0,
      };
      this.rxSockets.set(channelId, entry);

      socket.on('error', () => {
        // fail quietly if OS blocks multicast port binding
      });

      socket.on('message', (pkt) => {
        const mono = decodeRtpPayloadToMonoFloat(pkt, entry.bitDepth, entry.channels);
        if (!mono) return;
        const now = Date.now();
        let sumSq = 0;
        for (let i = 0; i < mono.length; i++) sumSq += mono[i] * mono[i];
        const rms = Math.sqrt(sumSq / mono.length);
        const dbfs = rms > 0.0005 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
        entry.lastDbfs = Math.max(dbfs, entry.lastDbfs * 0.7 + dbfs * 0.3);
        entry.lastPktAt = now;

        // Decimate 48 kHz -> 16 kHz (3:1) into 20 ms Int16 frames for WS browsers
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
        try {
          const bindIp = this.getBindIp();
          if (bindIp && bindIp !== '0.0.0.0' && !bindIp.startsWith('127.')) {
            try {
              socket.addMembership(multicast, bindIp);
            } catch {
              socket.addMembership(multicast);
            }
          } else {
            socket.addMembership(multicast);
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

  /** Send browser Virtual Panel PCM (Int16 mono) as real AES67 L24/L16 48kHz RTP multicast to target panel. */
  public sendBrowserPcmToPanel(
    targetChannelId: string,
    pcmBase64: string,
    sampleRate: number,
    gainLinear: number
  ): boolean {
    const tx = this.txStates.get(targetChannelId);
    const sock = this.ensureTxSocket();
    if (!tx || !sock || gainLinear <= 0.0005) return false;

    let raw: Buffer;
    try {
      raw = Buffer.from(pcmBase64, 'base64');
    } catch {
      return false;
    }
    const sampleCount = Math.floor(raw.length / 2);
    if (sampleCount <= 0) return false;

    const srcFloat = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      srcFloat[i] = (raw.readInt16LE(i * 2) / 32768) * gainLinear;
    }
    const up = resampleLinear(srcFloat, Math.max(8000, Math.min(96000, sampleRate)), RTP_SAMPLE_RATE);

    for (let off = 0; off < up.length; off += TX_PACKET_SAMPLES_48K) {
      const count = Math.min(TX_PACKET_SAMPLES_48K, up.length - off);
      const pkt = encodeMonoFloatToRtpPacket(
        up,
        off,
        count,
        tx.bitDepth,
        tx.channels,
        tx.payloadType,
        tx.seq,
        tx.timestamp,
        tx.ssrc
      );
      tx.seq = (tx.seq + 1) & 0xffff;
      tx.timestamp = (tx.timestamp + count) >>> 0;
      try {
        sock.send(pkt, 0, pkt.length, tx.port, tx.multicast);
      } catch {
        return false;
      }
    }
    tx.lastSendAt = Date.now();
    return true;
  }

  public getStatus(): Array<{
    channelId: string;
    txListen: string;
    rxTarget: string;
    lastDbfs: number;
    lastPktAgeMs: number | null;
    lastSentAgeMs: number | null;
  }> {
    const now = Date.now();
    const ids = new Set([...this.rxSockets.keys(), ...this.txStates.keys()]);
    return [...ids].map((channelId) => {
      const rx = this.rxSockets.get(channelId);
      const tx = this.txStates.get(channelId);
      const ws = this.wsFallbackLevels.get(channelId);
      const dbfs = rx && now - rx.lastPktAt < 1500 ? rx.lastDbfs : ws && now - ws.at < 1500 ? ws.dbfs : -60;
      return {
        channelId,
        txListen: rx ? `${rx.multicast}:${rx.port}` : '-',
        rxTarget: tx ? `${tx.multicast}:${tx.port}` : '-',
        lastDbfs: Number(dbfs.toFixed(1)),
        lastPktAgeMs: rx && rx.lastPktAt ? now - rx.lastPktAt : null,
        lastSentAgeMs: tx && tx.lastSendAt ? now - tx.lastSendAt : null,
      };
    });
  }

  public close(): void {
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
