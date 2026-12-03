/**
 * Procedural soundscape: surf, trade wind, distant seabirds and footsteps. Every
 * sound is synthesised at runtime — there are no audio files.
 */

type StepKind = 'sand' | 'grass' | 'water';

export class Ambience {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private started = false;
  private birdTimer = 3.5;
  private surfLfo: OscillatorNode | null = null;
  private sources: AudioScheduledSourceNode[] = [];

  get isStarted() {
    return this.started;
  }

  async start(): Promise<void> {
    if (this.started) {
      await this.ctx?.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    await ctx.resume();

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);
    this.master = master;

    this.noiseBuffer = this.makeNoise(ctx, 6);

    // ---- surf: brown-noise through a slowly breathing lowpass
    const surfSource = ctx.createBufferSource();
    surfSource.buffer = this.noiseBuffer;
    surfSource.loop = true;

    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 620;
    surfFilter.Q.value = 0.7;

    const surfGain = ctx.createGain();
    surfGain.gain.value = 0.16;

    surfSource.connect(surfFilter).connect(surfGain).connect(master);
    surfSource.start();
    this.sources.push(surfSource);
    this.surfGain = surfGain;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.09;
    lfo.connect(lfoGain).connect(surfGain.gain);
    lfo.start();
    this.surfLfo = lfo;
    this.sources.push(lfo);

    // ---- wind: band-passed noise, brighter and quieter
    const windSource = ctx.createBufferSource();
    windSource.buffer = this.noiseBuffer;
    windSource.loop = true;
    windSource.playbackRate.value = 1.31;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 900;
    windFilter.Q.value = 0.55;

    const windGain = ctx.createGain();
    windGain.gain.value = 0.035;
    windSource.connect(windFilter).connect(windGain).connect(master);
    windSource.start();
    this.sources.push(windSource);
    this.windGain = windGain;

    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.13;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 0.018;
    windLfo.connect(windLfoGain).connect(windGain.gain);
    windLfo.start();
    this.sources.push(windLfo);

    master.gain.setTargetAtTime(this.muted ? 0 : 0.85, ctx.currentTime, 1.6);
    this.started = true;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.35);
    }
  }

  get isMuted() {
    return this.muted;
  }

  /** Ocean gets louder as the player nears the waterline. */
  setShoreProximity(t: number): void {
    if (!this.ctx || !this.surfGain) return;
    this.surfGain.gain.setTargetAtTime(0.1 + t * 0.13, this.ctx.currentTime, 0.9);
  }

  footstep(kind: StepKind, strength = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer || !this.master) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = kind === 'water' ? 1.5 : kind === 'grass' ? 0.9 : 0.65;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    if (kind === 'water') {
      filter.frequency.value = 1500;
      filter.Q.value = 0.8;
    } else if (kind === 'grass') {
      filter.frequency.value = 800;
      filter.Q.value = 0.9;
    } else {
      filter.frequency.value = 420;
      filter.Q.value = 0.7;
    }

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const peak = (kind === 'water' ? 0.16 : 0.11) * strength;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'water' ? 0.26 : 0.16));

    src.connect(filter).connect(gain).connect(this.master);
    src.start(now, Math.random() * 4, 0.4);
    src.stop(now + 0.35);
  }

  /** Called once per frame; schedules occasional distant birds. */
  update(dt: number, shoreProximity: number): void {
    this.setShoreProximity(shoreProximity);
    if (!this.started) return;
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = 5 + Math.random() * 12;
      this.chirp();
    }
  }

  private chirp(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.random() * 2 - 1;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    panner.connect(gain).connect(this.master);

    const notes = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < notes; i++) {
      const t = now + i * (0.09 + Math.random() * 0.07);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const base = 2100 + Math.random() * 1400;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.5), t + 0.045);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.02, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      osc.connect(panner);
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  private makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // brown-ish noise: warm, surf-like
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  dispose(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.length = 0;
    this.ctx?.close();
    this.ctx = null;
    this.started = false;
  }
}
