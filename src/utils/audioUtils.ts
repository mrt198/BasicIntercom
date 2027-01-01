import { dbToLinear, type SourceDspConfig, type SystemAudioInputMode } from '../types/intercom';

type SinkAudioContext = AudioContext & { setSinkId?: (sinkId: string) => Promise<void> };
type SinkAudioElement = HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> };
type LegacyGetUserMedia = (
  constraints: MediaStreamConstraints,
  success: (stream: MediaStream) => void,
  error: (err: unknown) => void
) => void;

export interface MediaDevicesDiagnostics {
  available: boolean;
  isSecureContext: boolean;
  protocol: string;
  origin: string;
  host: string;
  hasMediaDevices: boolean;
  hasGetUserMedia: boolean;
  hasLegacyGetUserMedia: boolean;
  hasDisplayMedia: boolean;
  hasEnumerateDevices: boolean;
  isEmbedded: boolean;
  reason: string | null;
}

function getLegacyGetUserMedia(): LegacyGetUserMedia | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    getUserMedia?: LegacyGetUserMedia;
    webkitGetUserMedia?: LegacyGetUserMedia;
    mozGetUserMedia?: LegacyGetUserMedia;
  };
  return nav.getUserMedia || nav.webkitGetUserMedia || nav.mozGetUserMedia || null;
}

/**
 * Web Audio engine supporting USB headsets/microphones, system audio loopback devices
 * (PipeWire/PulseAudio Monitor, BlackHole, Stereo Mix, Built-in Audio), OS screen/system audio
 * capture, and selectable system audio output routing (setSinkId).
 */
class LocalAudioEngine {
  private ctx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private processedStream: MediaStream | null = null;
  private hpfNode: BiquadFilterNode | null = null;
  private lpfNode: BiquadFilterNode | null = null;
  private eqNodes: BiquadFilterNode[] = [];
  private compNode: DynamicsCompressorNode | null = null;
  private limiterNode: DynamicsCompressorNode | null = null;
  private makeupGainNode: GainNode | null = null;
  private pgmOsc: OscillatorNode | null = null;
  private pgmGain: GainNode | null = null;
  private pgmRunning = false;
  private micLevel = 0;
  private micRmsDb = -60;
  private soloMonitorGain: GainNode | null = null;
  private soloMonitorEnabled = false;
  private rafId: number | null = null;
  private currentOutputDeviceId = '';
  private currentInputMode: SystemAudioInputMode = 'headset';
  private currentInputLabel = '';
  private pcmBridgeCb: ((sampleRate: number, pcmBase64: string) => void) | null = null;
  private pcmBridgeProc: ScriptProcessorNode | null = null;
  private pcmBridgeWorklet: AudioWorkletNode | null = null;
  private pcmBridgeSilentGain: GainNode | null = null;
  private pcmWorkletLoading = false;
  private pcmWorkletReady = false;
  private pcmWorkletFailed = false;
  private pcmNextPlayAt = new Map<string, number>();
  private masterVolume = 0.85;

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setMasterVolume(pctOrLinear: number, isPercent = true): void {
    const val = isPercent ? pctOrLinear / 100 : pctOrLinear;
    this.masterVolume = Math.max(0, Math.min(1, Number.isFinite(val) ? val : 0.85));
  }

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ sampleRate: 48000 });
      if (this.currentOutputDeviceId) {
        void this.applySinkToContext(this.currentOutputDeviceId);
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public async resumeContext(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted') {
      try {
        await ctx.resume();
      } catch {
        // ignore autoplay block until next gesture
      }
    }
  }

  public hasLiveMicTrack(): boolean {
    const rawTracks = this.micStream?.getAudioTracks() || [];
    const outTracks = this.processedStream?.getAudioTracks() || [];
    return [...rawTracks, ...outTracks].some((t) => t.readyState === 'live');
  }

  public supportsOutputSelection(): boolean {
    if (typeof document === 'undefined') return false;
    const probe = document.createElement('audio') as SinkAudioElement;
    return typeof probe.setSinkId === 'function';
  }

  public supportsSystemCapture(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  }

  public getMediaDevicesDiagnostics(): MediaDevicesDiagnostics {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return {
        available: false,
        isSecureContext: false,
        protocol: '',
        origin: '',
        host: '',
        hasMediaDevices: false,
        hasGetUserMedia: false,
        hasLegacyGetUserMedia: false,
        hasDisplayMedia: false,
        hasEnumerateDevices: false,
        isEmbedded: false,
        reason: 'Browser audio APIs are unavailable outside a browser environment.',
      };
    }
    const isSecureContext = Boolean(window.isSecureContext);
    const protocol = window.location.protocol;
    const origin = window.location.origin;
    const host = window.location.host;
    const hasMediaDevices = Boolean(navigator.mediaDevices);
    const hasGetUserMedia = typeof navigator.mediaDevices?.getUserMedia === 'function';
    const hasLegacyGetUserMedia = typeof getLegacyGetUserMedia() === 'function';
    const hasDisplayMedia = typeof navigator.mediaDevices?.getDisplayMedia === 'function';
    const hasEnumerateDevices = typeof navigator.mediaDevices?.enumerateDevices === 'function';
    let isEmbedded = false;
    try {
      isEmbedded = window.self !== window.top;
    } catch {
      isEmbedded = true;
    }

    const available = hasGetUserMedia || hasLegacyGetUserMedia;
    let reason: string | null = null;
    if (!available) {
      if (!isSecureContext && protocol === 'http:') {
        reason = `Windows Edge and Chrome disable microphone access on plain HTTP addresses (${origin}). Open this panel via HTTPS, http://localhost:${window.location.port || '3080'}, or add this origin to the browser's insecure-origin allowlist flag below.`;
      } else if (isEmbedded) {
        reason = 'This panel is embedded in an iframe without microphone permission. Open the Virtual Panel in its own browser tab.';
      } else {
        reason = 'This browser or enterprise policy is blocking the Media Devices API (navigator.mediaDevices). Check site permissions or update your browser.';
      }
    }

    return {
      available,
      isSecureContext,
      protocol,
      origin,
      host,
      hasMediaDevices,
      hasGetUserMedia,
      hasLegacyGetUserMedia,
      hasDisplayMedia,
      hasEnumerateDevices,
      isEmbedded,
      reason,
    };
  }

  public getOutputDeviceId(): string {
    return this.currentOutputDeviceId;
  }

  public getActiveInputInfo(): { mode: SystemAudioInputMode; label: string } {
    return { mode: this.currentInputMode, label: this.currentInputLabel };
  }

  private async applySinkToContext(deviceId: string) {
    const ctx = this.ctx as SinkAudioContext | null;
    if (ctx && typeof ctx.setSinkId === 'function') {
      try {
        await ctx.setSinkId(deviceId || '');
      } catch {
        // Browser or OS rejected output routing switch
      }
    }
  }

  public async setOutputDevice(deviceId: string): Promise<{ ok: boolean; error?: string }> {
    this.currentOutputDeviceId = deviceId;
    if (!this.supportsOutputSelection()) {
      return { ok: false, error: 'This browser uses the OS default output device (setSinkId not supported).' };
    }
    await this.applySinkToContext(deviceId);
    return { ok: true };
  }

  public async applyOutputToElement(el: HTMLAudioElement, deviceId?: string) {
    const target = deviceId !== undefined ? deviceId : this.currentOutputDeviceId;
    const sinkEl = el as SinkAudioElement;
    if (typeof sinkEl.setSinkId === 'function') {
      try {
        await sinkEl.setSinkId(target || '');
      } catch {
        // ignore if unsupported or device disconnected
      }
    }
  }

  public async listAudioDevices(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return { inputs: [], outputs: [] };
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    return {
      inputs: devices.filter((d) => d.kind === 'audioinput'),
      outputs: devices.filter((d) => d.kind === 'audiooutput'),
    };
  }

  /** Briefly request audio permission so OS-friendly device labels (speakers, loopback, headsets) populate. */
  public async refreshAudioDevicesWithLabels(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const temp = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        temp.getTracks().forEach((t) => t.stop());
      } catch {
        // Proceed with whatever enumerateDevices exposes
      }
    }
    return this.listAudioDevices();
  }

  private wireProcessedStream(rawStream: MediaStream, dsp?: SourceDspConfig): MediaStream {
    this.micStream = rawStream;
    const ctx = this.ensureContext();
    if (ctx) {
      const src = ctx.createMediaStreamSource(rawStream);
      this.hpfNode = ctx.createBiquadFilter();
      this.hpfNode.type = 'highpass';
      this.lpfNode = ctx.createBiquadFilter();
      this.lpfNode.type = 'lowpass';
      this.eqNodes = [0, 1, 2, 3].map(() => ctx.createBiquadFilter());
      this.compNode = ctx.createDynamicsCompressor();
      this.makeupGainNode = ctx.createGain();
      this.limiterNode = ctx.createDynamicsCompressor();
      this.micAnalyser = ctx.createAnalyser();
      this.micAnalyser.fftSize = 256;
      const dest = ctx.createMediaStreamDestination();

      src.connect(this.hpfNode);
      this.hpfNode.connect(this.lpfNode);
      let tail: AudioNode = this.lpfNode;
      for (const eq of this.eqNodes) {
        tail.connect(eq);
        tail = eq;
      }
      tail.connect(this.compNode);
      this.compNode.connect(this.makeupGainNode);
      this.makeupGainNode.connect(this.limiterNode);
      this.limiterNode.connect(this.micAnalyser);
      this.limiterNode.connect(dest);
      this.processedStream = dest.stream;

      if (dsp) this.applyDsp(dsp);
      if (this.soloMonitorEnabled) {
        this.connectSoloMonitorNode();
      }
      if (this.pcmBridgeCb) {
        this.connectPcmBridgeNode();
      }
      this.startMeterLoop();
    }
    return this.processedStream || rawStream;
  }

  public async startMic(
    deviceId?: string,
    dsp?: SourceDspConfig,
    inputMode: SystemAudioInputMode = 'headset'
  ): Promise<{ stream: MediaStream | null; error?: string; label?: string }> {
    const diag = this.getMediaDevicesDiagnostics();
    if (!diag.available) {
      return {
        stream: null,
        error: diag.reason || 'Media Devices API unavailable in this browser.',
      };
    }
    this.stopMic();
    this.currentInputMode = inputMode;

    try {
      if (inputMode === 'system-capture') {
        if (!this.supportsSystemCapture()) {
          return {
            stream: null,
            error: !diag.isSecureContext && diag.protocol === 'http:'
              ? `OS system audio capture requires HTTPS or localhost (${diag.origin} is plain HTTP).`
              : 'OS system audio capture is not supported in this browser.',
          };
        }
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            sampleRate: 48000,
          } as MediaTrackConstraints,
          video: true,
        });
        // Stop video immediately so we only keep system audio capture
        displayStream.getVideoTracks().forEach((t) => t.stop());
        const audioTracks = displayStream.getAudioTracks();
        if (audioTracks.length === 0) {
          return {
            stream: null,
            error: 'No system audio track was shared. Tick "Share system audio" in the picker and try again.',
          };
        }
        const audioOnlyStream = new MediaStream(audioTracks);
        this.currentInputLabel = audioTracks[0].label || 'System Audio Capture';
        const processed = this.wireProcessedStream(audioOnlyStream, dsp);
        return { stream: processed, label: this.currentInputLabel };
      }

      const isSystemDevice = inputMode === 'system-device';
      const aecEnabled = isSystemDevice ? false : Boolean(dsp?.aec.enabled);
      const constraints: MediaStreamConstraints = {
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: aecEnabled,
          noiseSuppression: aecEnabled,
          autoGainControl: false,
          sampleRate: 48000,
          channelCount: isSystemDevice ? 2 : 1,
        },
        video: false,
      };
      let raw: MediaStream;
      if (typeof navigator.mediaDevices?.getUserMedia === 'function') {
        raw = await navigator.mediaDevices.getUserMedia(constraints);
      } else {
        const legacy = getLegacyGetUserMedia();
        if (!legacy) {
          return { stream: null, error: diag.reason || 'Media Devices API unavailable in this browser.' };
        }
        raw = await new Promise<MediaStream>((resolve, reject) => {
          legacy.call(navigator, constraints, resolve, reject);
        });
      }
      const track = raw.getAudioTracks()[0];
      this.currentInputLabel = track?.label || (isSystemDevice ? 'System Audio Input' : 'Default Mic / Headset');
      const processed = this.wireProcessedStream(raw, dsp);
      return { stream: processed, label: this.currentInputLabel };
    } catch (err) {
      return {
        stream: null,
        error: err instanceof Error ? err.message : 'Unable to start selected audio source.',
      };
    }
  }

  public applyDsp(dsp: SourceDspConfig) {
    if (!this.ctx || !this.hpfNode || !this.lpfNode || !this.compNode || !this.limiterNode || !this.makeupGainNode) {
      return;
    }
    const now = this.ctx.currentTime;
    this.hpfNode.frequency.setTargetAtTime(dsp.hpf.enabled ? dsp.hpf.freqHz : 10, now, 0.015);
    this.hpfNode.Q.setTargetAtTime(dsp.hpf.slopeDbOct === 24 ? 1.2 : 0.707, now, 0.015);

    this.lpfNode.frequency.setTargetAtTime(dsp.lpf.enabled ? dsp.lpf.freqHz : 22000, now, 0.015);
    this.lpfNode.Q.setTargetAtTime(dsp.lpf.slopeDbOct === 24 ? 1.2 : 0.707, now, 0.015);

    dsp.eq.bands.slice(0, this.eqNodes.length).forEach((band, idx) => {
      const node = this.eqNodes[idx];
      node.type = band.type;
      node.frequency.setTargetAtTime(band.freqHz, now, 0.015);
      node.Q.setTargetAtTime(band.q, now, 0.015);
      node.gain.setTargetAtTime(dsp.eq.enabled ? band.gainDb : 0, now, 0.015);
    });

    if (dsp.compressor.enabled) {
      this.compNode.threshold.setTargetAtTime(dsp.compressor.thresholdDb, now, 0.015);
      this.compNode.ratio.setTargetAtTime(dsp.compressor.ratio, now, 0.015);
      this.compNode.attack.setTargetAtTime(dsp.compressor.attackMs / 1000, now, 0.015);
      this.compNode.release.setTargetAtTime(dsp.compressor.releaseMs / 1000, now, 0.015);
      this.makeupGainNode.gain.setTargetAtTime(dbToLinear(dsp.compressor.makeupGainDb), now, 0.015);
    } else {
      this.compNode.threshold.setTargetAtTime(0, now, 0.015);
      this.compNode.ratio.setTargetAtTime(1, now, 0.015);
      this.makeupGainNode.gain.setTargetAtTime(1, now, 0.015);
    }

    if (dsp.limiter.enabled) {
      this.limiterNode.threshold.setTargetAtTime(dsp.limiter.ceilingDb, now, 0.01);
      this.limiterNode.ratio.setTargetAtTime(20, now, 0.01);
      this.limiterNode.attack.setTargetAtTime(0.002, now, 0.01);
      this.limiterNode.release.setTargetAtTime(dsp.limiter.releaseMs / 1000, now, 0.01);
    } else {
      this.limiterNode.threshold.setTargetAtTime(0, now, 0.01);
      this.limiterNode.ratio.setTargetAtTime(1, now, 0.01);
    }
  }

  public stopMic() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.disconnectSoloMonitorNode();
    this.disconnectPcmBridgeNode();
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.processedStream = null;
    this.hpfNode = null;
    this.lpfNode = null;
    this.eqNodes = [];
    this.compNode = null;
    this.limiterNode = null;
    this.makeupGainNode = null;
    this.micAnalyser = null;
    this.micLevel = 0;
    this.micRmsDb = -60;
    this.currentInputLabel = '';
  }

  public getMicStream(): MediaStream | null {
    return this.processedStream || this.micStream;
  }

  public getMicLevel(): number {
    return this.micLevel;
  }

  public getMicRmsDb(): number {
    return this.micRmsDb;
  }

  private connectSoloMonitorNode(gainDb = 0) {
    if (!this.ctx || !this.limiterNode) return;
    if (!this.soloMonitorGain) {
      this.soloMonitorGain = this.ctx.createGain();
      this.limiterNode.connect(this.soloMonitorGain);
      this.soloMonitorGain.connect(this.ctx.destination);
    }
    const lin = Math.min(1.5, Math.max(0, dbToLinear(gainDb)));
    this.soloMonitorGain.gain.setTargetAtTime(lin, this.ctx.currentTime, 0.02);
  }

  private disconnectSoloMonitorNode() {
    if (this.soloMonitorGain) {
      try {
        this.limiterNode?.disconnect(this.soloMonitorGain);
      } catch {
        // already disconnected
      }
      try {
        this.soloMonitorGain.disconnect();
      } catch {
        // ignore
      }
      this.soloMonitorGain = null;
    }
  }

  public setSoloLocalMonitor(enabled: boolean, gainDb = 0) {
    this.soloMonitorEnabled = enabled;
    if (!enabled) {
      this.disconnectSoloMonitorNode();
      return;
    }
    this.ensureContext();
    this.connectSoloMonitorNode(gainDb);
  }

  private startMeterLoop() {
    if (!this.micAnalyser) return;
    const data = new Uint8Array(this.micAnalyser.frequencyBinCount);
    const tick = () => {
      if (!this.micAnalyser) return;
      this.micAnalyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      this.micLevel = Math.min(1, rms * 3.5);
      this.micRmsDb = rms > 0.001 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  /** Play a crisp broadcast intercom call chime (e.g. when talking or replying) */
  public playIntercomChime(freqHz = 660, gainDb = -18, durationMs = 110) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqHz, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(freqHz * 1.18, ctx.currentTime + durationMs / 1000);
    const lin = Math.min(0.25, dbToLinear(gainDb));
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, lin), ctx.currentTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000 + 0.02);
  }

  /** Soft rotary encoder tick for tactile Level Mode adjustment */
  public playDetentClick(gainDb: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const normalized = (gainDb + 60) / 72;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320 + normalized * 520, ctx.currentTime);
    gain.gain.setValueAtTime(0.03, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.025);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.03);
  }

  /** Toggle a subtle ambient Program Audio bed to audition live IFB ducking */
  public toggleProgramBed(enable: boolean, nominalDb = -20, dimmed = false, dimDb = -18) {
    if (!enable) {
      if (this.pgmOsc) {
        try { this.pgmOsc.stop(); } catch { /* noop */ }
        this.pgmOsc.disconnect();
        this.pgmOsc = null;
      }
      if (this.pgmGain) {
        this.pgmGain.disconnect();
        this.pgmGain = null;
      }
      this.pgmRunning = false;
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.pgmRunning) {
      this.pgmOsc = ctx.createOscillator();
      this.pgmGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      this.pgmOsc.type = 'sawtooth';
      this.pgmOsc.frequency.setValueAtTime(146.83, ctx.currentTime);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, ctx.currentTime);
      this.pgmGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      this.pgmOsc.connect(filter);
      filter.connect(this.pgmGain);
      this.pgmGain.connect(ctx.destination);
      this.pgmOsc.start();
      this.pgmRunning = true;
    }
    this.updateProgramBedGain(nominalDb, dimmed, dimDb);
  }

  public updateProgramBedGain(nominalDb: number, dimmed: boolean, dimDb = -18) {
    if (!this.ctx || !this.pgmGain || !this.pgmRunning) return;
    const effectiveDb = dimmed ? nominalDb + dimDb : nominalDb;
    const lin = Math.min(0.18, dbToLinear(effectiveDb));
    this.pgmGain.gain.setTargetAtTime(Math.max(0.0001, lin), this.ctx.currentTime, 0.035);
  }

  private disconnectPcmBridgeNode() {
    if (this.pcmBridgeWorklet) {
      try {
        this.pcmBridgeWorklet.port.onmessage = null;
        this.pcmBridgeWorklet.disconnect();
      } catch { /* noop */ }
      this.pcmBridgeWorklet = null;
    }
    if (this.pcmBridgeProc) {
      try {
        this.pcmBridgeProc.onaudioprocess = null;
        this.pcmBridgeProc.disconnect();
      } catch { /* noop */ }
      this.pcmBridgeProc = null;
    }
    if (this.pcmBridgeSilentGain) {
      try { this.pcmBridgeSilentGain.disconnect(); } catch { /* noop */ }
      this.pcmBridgeSilentGain = null;
    }
  }

  private emitPcmInt16Frame(
    samples: Int16Array | Float32Array,
    sampleRate: number,
    cb: (sampleRate: number, pcmBase64: string) => void
  ) {
    let bytes: Uint8Array;
    if (samples instanceof Int16Array) {
      bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
    } else {
      bytes = new Uint8Array(samples.length * 2);
      const view = new DataView(bytes.buffer);
      for (let i = 0; i < samples.length; i++) {
        let s = samples[i];
        if (s > 0.82) {
          s = 0.82 + 0.16 * Math.tanh((s - 0.82) / 0.16);
        } else if (s < -0.82) {
          s = -0.82 + 0.16 * Math.tanh((s + 0.82) / 0.16);
        }
        view.setInt16(i * 2, Math.max(-32767, Math.min(32767, Math.round(s * 32767))), true);
      }
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    cb(sampleRate, btoa(bin));
  }

  private connectPcmBridgeWorklet(ctx: AudioContext): boolean {
    if (this.pcmWorkletFailed || typeof AudioWorkletNode === 'undefined' || !ctx.audioWorklet) {
      return false;
    }
    if (!this.pcmWorkletReady) {
      if (this.pcmWorkletLoading) return true;
      this.pcmWorkletLoading = true;
      const code = `
class KorsakPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 48000;
    this.frameSamples = 480;
    this.buf = new Int16Array(this.frameSamples);
    this.pos = 0;
    this.phase = 0;
    this.prev = 0;
  }
  softLimit(s) {
    if (s > 0.82) return 0.82 + 0.16 * Math.tanh((s - 0.82) / 0.16);
    if (s < -0.82) return -0.82 + 0.16 * Math.tanh((s + 0.82) / 0.16);
    return s;
  }
  pushSample(s) {
    const c = this.softLimit(s);
    this.buf[this.pos++] = Math.max(-32767, Math.min(32767, Math.round(c * 32767)));
    if (this.pos >= this.frameSamples) {
      const out = this.buf.slice(0);
      this.port.postMessage({ pcm: out.buffer, rate: this.targetRate }, [out.buffer]);
      this.pos = 0;
    }
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    if (sampleRate === this.targetRate) {
      for (let i = 0; i < ch.length; i++) this.pushSample(ch[i]);
    } else {
      const step = sampleRate / this.targetRate;
      for (let i = 0; i < ch.length; i++) {
        const cur = ch[i];
        while (this.phase < 1.0) {
          this.pushSample(this.prev + (cur - this.prev) * this.phase);
          this.phase += step;
        }
        this.phase -= 1.0;
        this.prev = cur;
      }
    }
    return true;
  }
}
registerProcessor('korsak-pcm-capture', KorsakPcmCaptureProcessor);
`;
      const blob = new Blob([code], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      ctx.audioWorklet
        .addModule(url)
        .then(() => {
          URL.revokeObjectURL(url);
          this.pcmWorkletLoading = false;
          this.pcmWorkletReady = true;
          if (this.pcmBridgeCb && this.limiterNode && this.ctx === ctx && !this.pcmBridgeWorklet) {
            this.disconnectPcmBridgeNode();
            this.connectPcmBridgeNode();
          }
        })
        .catch(() => {
          URL.revokeObjectURL(url);
          this.pcmWorkletLoading = false;
          this.pcmWorkletFailed = true;
          if (this.pcmBridgeCb && this.limiterNode && this.ctx === ctx) {
            this.connectPcmBridgeScriptFallback(ctx);
          }
        });
      return true;
    }

    try {
      const node = new AudioWorkletNode(ctx, 'korsak-pcm-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      const silent = ctx.createGain();
      silent.gain.value = 0;
      node.port.onmessage = (ev: MessageEvent<{ pcm: ArrayBuffer; rate: number }>) => {
        const cb = this.pcmBridgeCb;
        if (!cb || !ev.data?.pcm) return;
        const int16 = new Int16Array(ev.data.pcm);
        let sumSq = 0;
        for (let i = 0; i < int16.length; i++) {
          const v = int16[i] / 32768;
          sumSq += v * v;
        }
        if (int16.length > 0) {
          const rms = Math.sqrt(sumSq / int16.length);
          this.micLevel = Math.min(1, rms * 3.5);
          this.micRmsDb = rms > 0.0005 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
        }
        this.emitPcmInt16Frame(int16, ev.data.rate || 48000, cb);
      };
      this.limiterNode!.connect(node);
      node.connect(silent);
      silent.connect(ctx.destination);
      this.pcmBridgeWorklet = node;
      this.pcmBridgeSilentGain = silent;
      return true;
    } catch {
      this.pcmWorkletFailed = true;
      return false;
    }
  }

  private connectPcmBridgeScriptFallback(ctx: AudioContext) {
    if (!this.limiterNode || !this.pcmBridgeCb || this.pcmBridgeProc) return;
    const targetRate = 48000;
    const frameSamples = 480; // 10 ms clean frame @ 48 kHz (exact match to AES67 native rate)
    const proc = ctx.createScriptProcessor(512, 1, 1); // 10.67 ms — keeps burst latency small
    const silent = ctx.createGain();
    silent.gain.value = 0;
    const srcRate = ctx.sampleRate;
    const frameBuf = new Float32Array(frameSamples);
    let framePos = 0;
    let resamplePhase = 0;
    let prevSample = 0;

    proc.onaudioprocess = (ev) => {
      const cb = this.pcmBridgeCb;
      if (!cb) return;
      const input = ev.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) {
        const cur = input[i];
        sumSq += cur * cur;
        if (srcRate === targetRate) {
          frameBuf[framePos++] = cur;
          if (framePos >= frameSamples) {
            this.emitPcmInt16Frame(frameBuf, targetRate, cb);
            framePos = 0;
          }
        } else {
          // Linear interpolation upsampler/resampler with continuous phase (e.g. 44.1 kHz -> 48 kHz)
          const step = srcRate / targetRate;
          while (resamplePhase < 1.0) {
            frameBuf[framePos++] = prevSample + (cur - prevSample) * resamplePhase;
            if (framePos >= frameSamples) {
              this.emitPcmInt16Frame(frameBuf, targetRate, cb);
              framePos = 0;
            }
            resamplePhase += step;
          }
          resamplePhase -= 1.0;
          prevSample = cur;
        }
      }
      if (input.length > 0) {
        const rms = Math.sqrt(sumSq / input.length);
        this.micLevel = Math.min(1, rms * 3.5);
        this.micRmsDb = rms > 0.0005 ? Math.max(-60, Math.min(0, 20 * Math.log10(rms))) : -60;
      }
    };

    this.limiterNode.connect(proc);
    proc.connect(silent);
    silent.connect(ctx.destination);
    this.pcmBridgeProc = proc;
    this.pcmBridgeSilentGain = silent;
  }

  private connectPcmBridgeNode() {
    if (!this.ctx || !this.limiterNode || !this.pcmBridgeCb) return;
    if (this.pcmBridgeWorklet || this.pcmBridgeProc) return;
    if (this.connectPcmBridgeWorklet(this.ctx)) return;
    this.connectPcmBridgeScriptFallback(this.ctx);
  }

  public setPcmBridgeCallback(cb: ((sampleRate: number, pcmBase64: string) => void) | null) {
    this.pcmBridgeCb = cb;
    if (cb) {
      this.connectPcmBridgeNode();
    } else {
      this.disconnectPcmBridgeNode();
    }
  }

  /** Play incoming AES67 PCM frame bridged from a hardware SBC panel. */
  public playRemotePcmFrame(sourceId: string, pcmBase64: string, sampleRate: number, gainLinear: number) {
    if (gainLinear <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    let raw: string;
    try {
      raw = atob(pcmBase64);
    } catch {
      return;
    }
    const sampleCount = Math.floor(raw.length / 2);
    if (sampleCount <= 0) return;
    const buf = ctx.createBuffer(1, sampleCount, Math.max(8000, Math.min(96000, sampleRate)));
    const chData = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      const lo = raw.charCodeAt(i * 2);
      const hi = raw.charCodeAt(i * 2 + 1);
      let s = (hi << 8) | lo;
      if (s & 0x8000) s -= 0x10000;
      chData[i] = (s / 32768) * Math.min(1.5, gainLinear * this.masterVolume);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const now = ctx.currentTime;
    let startAt = this.pcmNextPlayAt.get(sourceId) ?? now + 0.015;
    if (startAt < now || startAt > now + 0.12) {
      startAt = now + 0.015;
    }
    src.start(startAt);
    this.pcmNextPlayAt.set(sourceId, startAt + buf.duration);
  }
}

export const audioEngine = new LocalAudioEngine();
