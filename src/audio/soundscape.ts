/**
 * Kōlea Bay soundscape: engines, tyres, skids, horns, sirens, gulls and three
 * procedural radio stations. Every sound is synthesised at runtime — there are no
 * audio files — and the whole class degrades to silence if WebAudio is unavailable.
 *
 * Signal flow:
 *   engine (saw pair -> lowpass -> shaper), road noise, skid     -> engine bus
 *   horn / crash / door / reward / siren                         -> sfx bus
 *   radio station scheduler                                      -> music bus
 *   traffic wash / palms / gulls                                 -> ambience bus
 *   all buses -> master -> destination
 */
import type { CarKind } from '../game/cartypes';

export interface SoundView {
  /** Metres per second. */
  speed?: number;
  inVehicle?: boolean;
  vehicleKind?: CarKind;
  /** A police cruiser is close with its lights on. */
  siren?: boolean;
  /** 0..1, density of nearby traffic. */
  nearTraffic?: number;
  onFoot?: boolean;
  /** Handbrake or hard cornering. */
  skid?: boolean;
}

interface Station {
  name: string;
  bpm: number;
  /** Four bars of chord voicings, MIDI note numbers. */
  chords: number[][];
  /** Steps between arpeggio notes (16th-note grid). */
  arpEvery: number;
  arpGain: number;
  padGain: number;
  bassGain: number;
  wave: OscillatorType;
  /** Soft, sparse arrangement for the slack-key station. */
  sparse: boolean;
}

const STATIONS: Station[] = [
  {
    name: 'KŌLEA SURF RADIO',
    bpm: 98,
    chords: [
      [57, 61, 64, 69],
      [57, 61, 64, 69],
      [50, 57, 62, 66],
      [52, 56, 59, 64],
    ],
    arpEvery: 2,
    arpGain: 0.055,
    padGain: 0.022,
    bassGain: 0.075,
    wave: 'triangle',
    sparse: false,
  },
  {
    name: 'BAY FM 98.4',
    bpm: 104,
    chords: [
      [53, 57, 60, 64],
      [52, 55, 59, 62],
      [50, 53, 57, 60],
      [55, 59, 62, 65],
    ],
    arpEvery: 1,
    arpGain: 0.038,
    padGain: 0.045,
    bassGain: 0.065,
    wave: 'sine',
    sparse: false,
  },
  {
    name: 'SLACK KEY 101',
    bpm: 74,
    chords: [
      [55, 59, 62, 67],
      [48, 52, 55, 60],
      [50, 54, 57, 62],
      [52, 55, 59, 64],
    ],
    arpEvery: 2,
    arpGain: 0.05,
    padGain: 0.025,
    bassGain: 0.05,
    wave: 'triangle',
    sparse: true,
  },
];

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

export class Soundscape {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;

  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private engineShaper: WaveShaperNode | null = null;

  private roadGain: GainNode | null = null;
  private skidGain: GainNode | null = null;

  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenLfo: OscillatorNode | null = null;

  private musicGain: GainNode | null = null;
  private radioNext = 0;
  private radioStep = 0;
  private station = 0;
  private radioLevel = 0;

  private noise: AudioBuffer | null = null;
  private sources: AudioScheduledSourceNode[] = [];
  private timers: { gull: number; traffic: number } = { gull: 6, traffic: 0 };
  private muted = false;
  private volume = 0.9;
  private started = false;
  private gear = 0;

  get isMuted(): boolean {
    return this.muted;
  }

  get isStarted(): boolean {
    return this.started;
  }

  get radioName(): string {
    return STATIONS[this.station].name;
  }

  get stationIndex(): number {
    return this.station;
  }

  async start(): Promise<void> {
    if (this.started) {
      await this.ctx?.resume().catch(() => undefined);
      return;
    }
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;

    const ctx = new Ctor();
    this.ctx = ctx;
    try {
      await ctx.resume();
    } catch {
      /* will resume on the next gesture */
    }

    this.noise = makeNoise(ctx, 4);

    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);
    this.master = master;

    const bus = (gain: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = gain;
      g.connect(master);
      return g;
    };
    this.engineBus = bus(1);
    this.sfxBus = bus(0.9);
    this.musicBus = bus(0.7);
    this.ambienceBus = bus(0.8);

    this.buildEngine(ctx);
    this.buildNoiseBeds(ctx);
    this.buildSiren(ctx);

    const music = ctx.createGain();
    music.gain.value = 0.0001;
    music.connect(this.musicBus);
    this.musicGain = music;

    master.gain.setTargetAtTime(this.muted ? 0.0001 : this.volume, ctx.currentTime, 1.4);
    this.radioNext = ctx.currentTime + 0.15;
    this.started = true;
  }

  /* ------------------------------------------------------------- building */

  private buildEngine(ctx: AudioContext): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    filter.Q.value = 1.1;

    const shaper = ctx.createWaveShaper();
    shaper.curve = driveCurve(1.6);
    shaper.oversample = '2x';

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 58;
    const oscB = ctx.createOscillator();
    oscB.type = 'square';
    oscB.frequency.value = 116;
    oscB.detune.value = 7;

    const mixB = ctx.createGain();
    mixB.gain.value = 0.32;

    oscA.connect(filter);
    oscB.connect(mixB).connect(filter);
    filter.connect(shaper).connect(gain).connect(this.engineBus!);
    oscA.start();
    oscB.start();
    this.sources.push(oscA, oscB);

    const roadSource = ctx.createBufferSource();
    roadSource.buffer = this.noise;
    roadSource.loop = true;
    const roadFilter = ctx.createBiquadFilter();
    roadFilter.type = 'bandpass';
    roadFilter.frequency.value = 780;
    roadFilter.Q.value = 0.45;
    const roadGain = ctx.createGain();
    roadGain.gain.value = 0.0001;
    roadSource.connect(roadFilter).connect(roadGain).connect(this.engineBus!);
    roadSource.start();
    this.sources.push(roadSource);

    const skidSource = ctx.createBufferSource();
    skidSource.buffer = this.noise;
    skidSource.loop = true;
    skidSource.playbackRate.value = 1.4;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'highpass';
    skidFilter.frequency.value = 1700;
    skidFilter.Q.value = 0.8;
    const skidGain = ctx.createGain();
    skidGain.gain.value = 0.0001;
    skidSource.connect(skidFilter).connect(skidGain).connect(this.sfxBus!);
    skidSource.start();
    this.sources.push(skidSource);

    this.engineOscA = oscA;
    this.engineOscB = oscB;
    this.engineFilter = filter;
    this.engineGain = gain;
    this.engineShaper = shaper;
    this.roadGain = roadGain;
    this.skidGain = skidGain;
  }

  private buildNoiseBeds(ctx: AudioContext): void {
    // City traffic wash.
    const traffic = ctx.createBufferSource();
    traffic.buffer = this.noise;
    traffic.loop = true;
    traffic.playbackRate.value = 0.53;
    const trafficFilter = ctx.createBiquadFilter();
    trafficFilter.type = 'lowpass';
    trafficFilter.frequency.value = 340;
    const trafficGain = ctx.createGain();
    trafficGain.gain.value = 0.0001;
    traffic.connect(trafficFilter).connect(trafficGain).connect(this.ambienceBus!);
    traffic.start();
    this.sources.push(traffic);

    // Palms and trade wind.
    const palms = ctx.createBufferSource();
    palms.buffer = this.noise;
    palms.loop = true;
    palms.playbackRate.value = 1.7;
    const palmFilter = ctx.createBiquadFilter();
    palmFilter.type = 'bandpass';
    palmFilter.frequency.value = 2100;
    palmFilter.Q.value = 0.5;
    const palmGain = ctx.createGain();
    palmGain.gain.value = 0.012;
    palms.connect(palmFilter).connect(palmGain).connect(this.ambienceBus!);
    palms.start();
    this.sources.push(palms);

    const palmLfo = ctx.createOscillator();
    palmLfo.frequency.value = 0.11;
    const palmDepth = ctx.createGain();
    palmDepth.gain.value = 0.008;
    palmLfo.connect(palmDepth).connect(palmGain.gain);
    palmLfo.start();
    this.sources.push(palmLfo);
  }

  private buildSiren(ctx: AudioContext): void {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 760;

    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 0.62;
    const depth = ctx.createGain();
    depth.gain.value = 130;
    lfo.connect(depth).connect(osc.frequency);

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2400;

    osc.connect(filter).connect(gain).connect(this.sfxBus!);
    osc.start();
    lfo.start();
    this.sources.push(osc, lfo);

    this.sirenOsc = osc;
    this.sirenGain = gain;
    this.sirenLfo = lfo;
  }

  /* --------------------------------------------------------------- levels */

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(
        muted ? 0.0001 : this.volume,
        this.ctx.currentTime,
        0.25,
      );
    }
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.master && !this.muted) {
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.2);
    }
  }

  nextStation(): string {
    this.station = (this.station + 1) % STATIONS.length;
    this.radioStep = 0;
    this.radioNext = (this.ctx?.currentTime ?? 0) + 0.1;
    return this.radioName;
  }

  setStation(index: number): string {
    this.station = ((index % STATIONS.length) + STATIONS.length) % STATIONS.length;
    this.radioStep = 0;
    this.radioNext = (this.ctx?.currentTime ?? 0) + 0.1;
    return this.radioName;
  }

  /* ---------------------------------------------------------------- frame */

  update(dt: number, view: SoundView = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.started || !this.master) return;
    const now = ctx.currentTime;
    const speed = Math.abs(view.speed ?? 0);
    const kmh = speed * 3.6;
    const inCar = view.inVehicle ?? false;

    // ---- engine: fake six-speed box, rpm resets at each shift
    const gear = Math.max(0, Math.min(5, Math.floor(kmh / 15)));
    const frac = Math.min(1, (kmh % 15) / 15);
    if (gear !== this.gear) {
      this.gear = gear;
      if (this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0.14, now, 0.012);
      }
    }
    const rpm = 0.2 + frac * 0.8;
    const base = 50 + gear * 4.5 + rpm * 82;
    if (this.engineOscA && this.engineOscB && this.engineFilter) {
      this.engineOscA.frequency.setTargetAtTime(base, now, 0.045);
      this.engineOscB.frequency.setTargetAtTime(base * 2.005, now, 0.045);
      this.engineFilter.frequency.setTargetAtTime(430 + rpm * 1350 + gear * 60, now, 0.06);
    }
    if (this.engineGain) {
      const target = inCar ? 0.085 + rpm * 0.055 : 0.0001;
      this.engineGain.gain.setTargetAtTime(target, now, 0.12);
    }
    if (this.roadGain) {
      this.roadGain.gain.setTargetAtTime(inCar ? Math.min(0.1, speed * 0.006) : 0.0001, now, 0.25);
    }
    if (this.skidGain) {
      const skid = inCar && view.skid ? Math.min(0.16, 0.05 + speed * 0.006) : 0.0001;
      this.skidGain.gain.setTargetAtTime(skid, now, 0.08);
    }

    // ---- siren follows proximity
    if (this.sirenGain) {
      this.sirenGain.gain.setTargetAtTime(view.siren ? 0.05 : 0.0001, now, 0.35);
    }

    // ---- radio fades in only inside a car, and ducks under the siren
    if (this.musicGain) {
      this.radioLevel = inCar ? (view.siren ? 0.55 : 0.85) : 0;
      this.musicGain.gain.setTargetAtTime(this.radioLevel, now, 0.7);
    }
    if (inCar) this.scheduleRadio(now, dt);

    // ---- city beds
    const traffic = Math.max(0, Math.min(1, view.nearTraffic ?? 0.2));
    this.timers.traffic = traffic;
    if (this.ambienceBus) {
      this.ambienceBus.gain.setTargetAtTime(0.55 + traffic * 0.5, now, 0.9);
    }

    // ---- gulls, occasionally
    this.timers.gull -= dt;
    if (this.timers.gull <= 0) {
      this.timers.gull = 9 + Math.random() * 16;
      this.gull();
    }
  }

  /* ---------------------------------------------------------------- radio */

  private scheduleRadio(now: number, dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const st = STATIONS[this.station];
    const stepDur = 60 / st.bpm / 4;
    if (this.radioNext < now - 0.4) this.radioNext = now + 0.05;
    let guard = 0;
    while (this.radioNext < now + 0.3 && guard++ < 48) {
      this.playStep(st, this.radioStep, this.radioNext, stepDur);
      this.radioNext += stepDur;
      this.radioStep = (this.radioStep + 1) % 64;
    }
    void dt;
  }

  private playStep(st: Station, step: number, time: number, stepDur: number): void {
    const bar = Math.floor(step / 16);
    const beat = step % 16;
    const chord = st.chords[bar % st.chords.length];

    if (beat === 0) {
      this.pad(chord, time, stepDur * 15.2, st.padGain);
    }

    // Bass: root on 1 and 3, fifth on the and-of-2.
    if (beat === 0 || beat === 6 || beat === 8 || beat === 12) {
      const note = beat === 6 ? chord[2] : chord[0];
      this.bass(note - 24, time, stepDur * (beat === 6 ? 1.4 : 3.1), st.bassGain);
    }

    if (!st.sparse || beat % 4 === 0) {
      if (beat % st.arpEvery === 0) {
        const order = [0, 2, 1, 3];
        const idx = order[Math.floor(step / st.arpEvery) % 4];
        const octave = Math.floor(step / 8) % 2 === 0 ? 12 : 24;
        this.pluck(midi(chord[idx] + octave), time, stepDur * 3.4, st.arpGain, st.wave);
      }
    }

    if (!st.sparse && beat % 2 === 1) {
      this.shaker(time, beat % 4 === 3 ? 0.02 : 0.012);
    }
  }

  private pad(notes: number[], time: number, dur: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const bus = ctx.createGain();
    bus.gain.value = 0.0001;
    bus.gain.setValueAtTime(0.0001, time);
    bus.gain.linearRampToValueAtTime(gain, time + dur * 0.25);
    bus.gain.setValueAtTime(gain, time + dur * 0.7);
    bus.gain.linearRampToValueAtTime(0.0001, time + dur);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1500;
    filter.Q.value = 0.4;
    bus.connect(filter).connect(this.musicGain);

    for (const note of notes) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = midi(note);
      osc.detune.value = (Math.random() - 0.5) * 8;
      const g = ctx.createGain();
      g.gain.value = 0.3 / notes.length;
      osc.connect(g).connect(bus);
      osc.start(time);
      osc.stop(time + dur + 0.05);
    }
  }

  private pluck(freq: number, time: number, dur: number, gain: number, wave: OscillatorType): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.value = freq;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(4200, time);
    filter.frequency.exponentialRampToValueAtTime(900, time + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter).connect(g).connect(this.musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private bass(freq: number, time: number, dur: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gain, time + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(filter).connect(g).connect(this.musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private shaker(time: number, gain: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.musicGain) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 2.6;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 5200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
    src.connect(filter).connect(g).connect(this.musicGain);
    src.start(time, Math.random() * 2, 0.08);
  }

  /* ------------------------------------------------------------------- sfx */

  horn(): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.02);
    g.gain.setValueAtTime(0.09, now + 0.26);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2600;
    g.connect(filter).connect(this.sfxBus);
    for (const f of [392, 494]) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = f;
      osc.connect(g);
      osc.start(now);
      osc.stop(now + 0.45);
    }
  }

  crash(intensity = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.sfxBus) return;
    const now = ctx.currentTime;
    const amount = Math.max(0.1, Math.min(1, intensity));

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 1.2 + Math.random() * 0.5;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.34);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.16 * amount, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    src.connect(filter).connect(g).connect(this.sfxBus);
    src.start(now, Math.random() * 2, 0.45);

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(110, now);
    thud.frequency.exponentialRampToValueAtTime(46, now + 0.2);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.exponentialRampToValueAtTime(0.13 * amount, now + 0.01);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    thud.connect(tg).connect(this.sfxBus);
    thud.start(now);
    thud.stop(now + 0.3);
  }

  skid(on: boolean): void {
    if (!this.ctx || !this.skidGain) return;
    this.skidGain.gain.setTargetAtTime(on ? 0.12 : 0.0001, this.ctx.currentTime, 0.06);
  }

  siren(on: boolean): void {
    if (!this.ctx || !this.sirenGain) return;
    this.sirenGain.gain.setTargetAtTime(on ? 0.05 : 0.0001, this.ctx.currentTime, 0.3);
  }

  door(): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.11, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  reward(): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;
    const notes = [72, 76, 79, 84];
    notes.forEach((n, i) => {
      const t = now + i * 0.09;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = midi(n);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.07, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      osc.connect(g).connect(this.sfxBus!);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  private gull(): void {
    const ctx = this.ctx;
    if (!ctx || !this.ambienceBus) return;
    const now = ctx.currentTime;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    pan.connect(g).connect(this.ambienceBus);
    const calls = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < calls; i++) {
      const t = now + i * (0.11 + Math.random() * 0.05);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const base = 1800 + Math.random() * 900;
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(base * 0.72, t + 0.12);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.014, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(pan);
      osc.start(t);
      osc.stop(t + 0.16);
    }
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
    this.musicGain = null;
    this.engineOscA = null;
    this.engineOscB = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.engineShaper = null;
    this.roadGain = null;
    this.skidGain = null;
    this.sirenOsc = null;
    this.sirenGain = null;
    this.sirenLfo = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.started = false;
  }
}

/* ------------------------------------------------------------- utilities */

function makeNoise(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.0;
  }
  return buffer;
}

function driveCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}
