import { clamp } from '../math';
import { mulberry32 } from '../ocean/field';
import type { VesselId } from '../vessels/vessel';

export interface SoundScene {
  beaufort: number;
  hs: number;
  rain: number;
  vessel: VesselId;
  throttle: number;
  /** m/s */
  speed: number;
  /** How hard the hull hits the water, 0 to 1. */
  slam: number;
  paused: boolean;
}

/** Everything heard is filtered noise and a few oscillators. */
export class StormAudio {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private surf!: { filter: BiquadFilterNode; gain: GainNode };
  private hiss!: GainNode;
  private howl!: { filter: BiquadFilterNode; gain: GainNode }[];
  private wind!: GainNode;
  private rain!: GainNode;
  private engine!: { low: OscillatorNode; high: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; chop: OscillatorNode; depth: GainNode };
  private muted = false;
  private nextSlam = 0;

  get running(): boolean {
    return this.context?.state === 'running' && !this.muted;
  }

  /** Browsers allow sound only after a click or key press, so this is called from one. */
  start(): void {
    if (this.context) {
      if (this.context.state === 'suspended') void this.context.resume();
      return;
    }
    const c = new AudioContext();
    this.context = c;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 8;
    this.master.connect(limiter).connect(c.destination);

    this.noise = c.createBuffer(2, c.sampleRate * 7, c.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const random = mulberry32(channel + 5);
      const data = this.noise.getChannelData(channel);
      for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
    }
    const hiss = (type: BiquadFilterType, frequency: number, q: number, rate = 1): { filter: BiquadFilterNode; gain: GainNode } => {
      const source = c.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      source.playbackRate.value = rate;
      const filter = c.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = c.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.master);
      source.start();
      return { filter, gain };
    };
    this.surf = hiss('bandpass', 260, 0.5, 0.8);
    this.hiss = hiss('highpass', 2600, 0.3).gain;
    this.wind = hiss('lowpass', 420, 0.4, 0.6).gain;
    this.howl = [hiss('bandpass', 430, 9), hiss('bandpass', 690, 14, 1.3)];
    this.rain = hiss('highpass', 5200, 0.4, 1.1).gain;

    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 160;
    const gain = c.createGain();
    gain.gain.value = 0;
    const low = c.createOscillator();
    const high = c.createOscillator();
    low.type = 'sawtooth';
    high.type = 'triangle';
    // The chop of a rotor, or the beat of a diesel.
    const beat = c.createGain();
    const chop = c.createOscillator();
    const depth = c.createGain();
    depth.gain.value = 0;
    chop.connect(depth).connect(beat.gain);
    low.connect(filter);
    high.connect(filter);
    filter.connect(beat).connect(gain).connect(this.master);
    for (const o of [low, high, chop]) o.start();
    this.engine = { low, high, filter, gain, chop, depth };
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.context) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.context.currentTime, 0.08);
  }

  update(s: SoundScene): void {
    const c = this.context;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime;
    const to = (p: AudioParam, v: number, time = 0.25): void => void p.setTargetAtTime(v, t, time);
    const on = s.paused ? 0.25 : 1;
    const storm = clamp(s.beaufort / 12, 0, 1);
    // Swell comes and goes in sets.
    const swell = 0.65 + 0.35 * Math.sin(t * 0.55) * Math.sin(t * 0.21 + 1);
    to(this.surf.gain.gain, on * (0.07 + 0.5 * storm) * swell);
    to(this.surf.filter.frequency, 420 - 210 * storm + 90 * swell);
    to(this.hiss.gain, on * (0.006 + 0.05 * storm ** 1.5) * swell + 0.012 * clamp(s.speed / 15, 0, 1) * on);
    const gust = 0.6 + 0.25 * Math.sin(t * 0.9) + 0.15 * Math.sin(t * 2.3 + 2);
    to(this.wind.gain, on * 0.55 * storm ** 2 * gust);
    this.howl.forEach(({ filter, gain }, i) => {
      to(gain.gain, on * 0.42 * clamp((s.beaufort - 5) / 7, 0, 1) ** 1.5 * gust);
      to(filter.frequency, (i ? 660 : 400) * (0.75 + 0.6 * gust) * (0.7 + 0.4 * storm), 0.5);
    });
    to(this.rain.gain, on * 0.07 * s.rain);

    const work = Math.abs(s.throttle);
    const [pitch, chop, depth, level, tone] = {
      destroyer: [31 + 16 * work, 7 + 7 * work, 0.3, 0.1 + 0.14 * work, 130 + 160 * work],
      yacht: [70 + 50 * clamp(s.speed / 12, 0, 1), 3, 0.15, 0.02 * work + 0.03 * clamp(s.speed / 12, 0, 1), 210],
      helicopter: [52 + 5 * work, 18.5, 0.85, 0.3, 300 + 120 * work],
    }[s.vessel] as [number, number, number, number, number];
    to(this.engine.low.frequency, pitch);
    to(this.engine.high.frequency, pitch * 2.02);
    to(this.engine.chop.frequency, chop);
    to(this.engine.depth.gain, depth);
    to(this.engine.gain.gain, s.paused ? 0 : level);
    to(this.engine.filter.frequency, tone);

    if (s.slam > 0.35 && t > this.nextSlam && !s.paused) {
      this.nextSlam = t + 1.1;
      this.burst(0, 0.55 * s.slam, 190, 0.9, 0.02);
      this.burst(0.06, 0.16 * s.slam, 1900, 1.3, 0.1);
    }
  }

  /** Near strikes crack, far ones only rumble. */
  thunder(distance: number): void {
    if (!this.context || this.context.state !== 'running') return;
    const near = clamp(1.6 - distance / 3000, 0.25, 1);
    if (near > 0.6) this.burst(0, 0.6 * near, 1400, 0.5, 0.005);
    for (let i = 0; i < 5; i++) this.burst(i * (0.25 + 0.4 * Math.random()), near * (1.1 - i * 0.15), 75 + 70 * near * Math.random(), 1.6 + Math.random(), 0.06);
  }

  private burst(delay: number, level: number, frequency: number, seconds: number, attack: number): void {
    const c = this.context!;
    const at = c.currentTime + delay;
    const source = c.createBufferSource();
    source.buffer = this.noise;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(frequency, at);
    filter.frequency.exponentialRampToValueAtTime(frequency * 0.4, at + seconds);
    const gain = c.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0005, at + seconds);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(at, Math.random() * 3, seconds + 0.1);
  }
}
