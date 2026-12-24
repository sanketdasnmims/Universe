import { clamp } from '../core/math';

export interface SoundMix {
  /** Rocket thunder, ship hum, warp rush, score: each 0..1. */
  rumble: number;
  hum: number;
  warp: number;
  music: number;
}

/** Everything is synthesised, so there are no sound files to load or license. */
export class AudioEngine {
  private context: AudioContext | null = null;
  private master!: GainNode;
  private gains!: Record<keyof SoundMix, GainNode>;
  private warpFilter!: BiquadFilterNode;
  private voices: OscillatorNode[] = [];
  private nextChord = 0;
  private chord = 0;
  private muted = false;

  /** Browsers only allow sound after a click or key press. */
  start(): void {
    if (this.context) { void this.context.resume(); return; }
    if (!('AudioContext' in window)) return;
    const c = (this.context = new AudioContext());
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const limiter = c.createDynamicsCompressor();
    this.master.connect(limiter).connect(c.destination);
    const gain = () => { const g = c.createGain(); g.gain.value = 0; g.connect(this.master); return g; };
    this.gains = { rumble: gain(), hum: gain(), warp: gain(), music: gain() };

    const noise = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0, last = 0; i < data.length; i++) { last = last * 0.96 + (Math.random() * 2 - 1) * 0.12; data[i] = last * 3; }
    const wind = (out: GainNode, type: BiquadFilterType, frequency: number, level: number) => {
      const source = c.createBufferSource(), filter = c.createBiquadFilter(), g = c.createGain();
      source.buffer = noise; source.loop = true; source.playbackRate.value = 0.7 + Math.random() * 0.4;
      filter.type = type; filter.frequency.value = frequency; g.gain.value = level;
      source.connect(filter).connect(g).connect(out);
      source.start();
      return filter;
    };
    wind(this.gains.rumble, 'lowpass', 95, 3.2);
    wind(this.gains.rumble, 'bandpass', 420, 0.9);
    wind(this.gains.hum, 'lowpass', 130, 0.5);
    this.warpFilter = wind(this.gains.warp, 'bandpass', 500, 1.6);
    for (const f of [41.2, 61.9, 82.8]) this.tone(f, 'sine', 0.11, this.gains.hum);
    this.tone(55, 'sawtooth', 0.05, this.gains.warp);

    // Eight soft voices glide between open chords.
    const soft = c.createBiquadFilter();
    soft.type = 'lowpass'; soft.frequency.value = 900;
    const echo = c.createDelay(2), feedback = c.createGain();
    echo.delayTime.value = 0.62; feedback.gain.value = 0.48;
    soft.connect(this.gains.music);
    soft.connect(echo); echo.connect(feedback).connect(echo); echo.connect(this.gains.music);
    this.voices = CHORDS[0].flatMap((f) => [this.tone(f, 'triangle', 0.05, soft), this.tone(f * 1.003, 'sine', 0.05, soft)]);
  }

  private tone(frequency: number, type: OscillatorType, level: number, out: AudioNode): OscillatorNode {
    const c = this.context!, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = frequency; g.gain.value = level;
    o.connect(g).connect(out);
    o.start();
    return o;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.context) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.context.currentTime, 0.1);
  }

  update(mix: SoundMix): void {
    const c = this.context;
    if (!c) return;
    for (const key of ['rumble', 'hum', 'warp', 'music'] as const) {
      this.gains[key].gain.setTargetAtTime(clamp(mix[key]) * (key === 'music' ? 0.5 : 0.7), c.currentTime, 0.15);
    }
    this.warpFilter.frequency.setTargetAtTime(250 + mix.warp * 1500, c.currentTime, 0.3);
    if (c.currentTime > this.nextChord) {
      this.nextChord = c.currentTime + 9;
      CHORDS[this.chord++ % CHORDS.length].forEach((f, i) => {
        this.voices[i * 2].frequency.setTargetAtTime(f, c.currentTime + i * 0.4, 0.5);
        this.voices[i * 2 + 1].frequency.setTargetAtTime(f * 1.003, c.currentTime + i * 0.4, 0.5);
      });
    }
  }
}

const CHORDS = [
  [73.4, 146.8, 220, 349.2],
  [58.3, 174.6, 233.1, 293.7],
  [87.3, 130.8, 261.6, 440],
  [65.4, 164.8, 196, 392],
];
