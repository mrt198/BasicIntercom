import { dbToLinear, type SourceDspConfig } from '../types/intercom';

/**
 * Lightweight Web Audio engine for local mic/headset testing, IFB ducking preview,
 * and crosspoint auditioning in the Virtual Panel & Hardware Controller simulator.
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
  private rafId: number | null = null;

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx({ sampleRate: 48000 });
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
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

  public async startMic(deviceId?: string, dsp?: SourceDspConfig): Promise<MediaStream | null> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return null;
    this.stopMic();
    try {
      const aecEnabled = Boolean(dsp?.aec.enabled);
      const constraints: MediaStreamConstraints = {
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: aecEnabled,
          noiseSuppression: aecEnabled,
          autoGainControl: false,
          sampleRate: 48000,
          channelCount: 1,
        },
        video: false,
      };
      this.micStream = await navigator.mediaDevices.getUserMedia(constraints);
      const ctx = this.ensureContext();
      if (ctx) {
        const src = ctx.createMediaStreamSource(this.micStream);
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
        this.startMeterLoop();
      }
      return this.processedStream || this.micStream;
    } catch {
      return null;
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
  }

  public getMicStream(): MediaStream | null {
    return this.processedStream || this.micStream;
  }

  public getMicLevel(): number {
    return this.micLevel;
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
      this.micLevel = Math.min(1, Math.sqrt(sum / data.length) * 3.5);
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
      this.pgmOsc.frequency.setValueAtTime(146.83, ctx.currentTime); // warm D3 tone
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
}

export const audioEngine = new LocalAudioEngine();
