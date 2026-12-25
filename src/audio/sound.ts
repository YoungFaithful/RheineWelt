// The sound path of the radio: two players that fade into each other, the car stereo's
// colouring, the closed car door, and the volume. Knows nothing about tapes or the game.
import type { Mixer } from './mixer';

/** A tenth of a second of silence: playing it inside a click lets Safari play the same player later. */
const SILENCE = `data:audio/wav;base64,${btoa(`RIFF\x64\x06\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x80\x3e\0\0\x02\0\x10\0data\x40\x06\0\0${'\0'.repeat(1600)}`)}`;

interface Player {
  el: HTMLAudioElement;
  fade: GainNode;
  release: () => void;
  stopTimer: number;
}

export interface Place {
  /** 0..1 how loud the radio arrives at the ear. */
  gain: number;
  /** Everything above this frequency is lost on the way (Hz). */
  cutoff: number;
}

export class RadioSound {
  private players: [Player, Player];
  private active = 0;
  private input: GainNode;
  private dry: GainNode;
  private car: GainNode;
  private door: BiquadFilterNode;
  private place: GainNode;
  private duck: GainNode;
  private level: GainNode;
  readonly analyser: AnalyserNode;
  /** The track in the active player is over or cannot be played. */
  onEnded: () => void = () => {};
  onError: () => void = () => {};
  onTime: (seconds: number, left: number) => void = () => {};

  constructor(private mixer: Mixer) {
    const { ctx } = mixer;
    this.input = gain(ctx, 1);
    this.dry = gain(ctx, 0);
    this.car = gain(ctx, 1);
    this.door = filter(ctx, 'lowpass', 20000);
    this.place = gain(ctx, 0);
    this.duck = gain(ctx, 1);
    this.level = gain(ctx, 0.5);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;

    // small door speakers: little deep bass, a bump in the middle, soft top end, short cabin echo
    const low = filter(ctx, 'highpass', 75);
    const box = filter(ctx, 'peaking', 1100, 0.8, 2);
    const top = filter(ctx, 'lowpass', 9000, 0.6);
    const cabin = ctx.createConvolver();
    cabin.buffer = fadingNoise(ctx, 2, 0.1, 7); // the inside of a small car
    const echo = gain(ctx, 0.16);
    this.input.connect(low).connect(box).connect(top).connect(this.car);
    top.connect(cabin).connect(echo).connect(this.car);
    this.input.connect(this.dry);
    this.dry.connect(this.door);
    this.car.connect(this.door);
    this.door.connect(this.place).connect(this.duck).connect(this.level).connect(this.analyser);
    this.analyser.connect(mixer.music);

    const player = (i: number): Player => {
      const el = new Audio();
      el.preload = 'auto';
      const fade = gain(ctx, 0);
      ctx.createMediaElementSource(el).connect(fade).connect(this.input);
      const on = (what: 'timeupdate' | 'ended' | 'error', tell: () => void): void =>
        el.addEventListener(what, () => {
          if (i === this.active && el.src !== SILENCE) tell();
        });
      on('timeupdate', () => el.paused || this.onTime(el.currentTime, el.duration - el.currentTime));
      on('ended', () => this.onEnded());
      on('error', () => this.onError());
      return { el, fade, release: () => {}, stopTimer: 0 };
    };
    this.players = [player(0), player(1)];
  }

  /** Call inside a click or key press. */
  unlock(): void {
    void this.mixer.ctx.resume();
    for (const p of this.players) {
      if (p.el.hasAttribute('src')) continue;
      p.el.src = SILENCE;
      p.el.play().catch(() => {});
    }
  }

  get running(): boolean {
    return this.mixer.ctx.state === 'running';
  }

  /** Starts a track; what was playing fades out over the same time. Rejects when the browser refuses. */
  async play(source: { url: string; release: () => void }, from: number, fade: number): Promise<void> {
    this.fadeOut(this.active, fade);
    this.active = 1 - this.active;
    const p = this.players[this.active] as Player;
    clearTimeout(p.stopTimer);
    p.release();
    p.release = source.release;
    p.el.src = source.url;
    if (from > 0) p.el.addEventListener('loadedmetadata', () => (p.el.currentTime = from), { once: true });
    this.ramp(p.fade.gain, 1, fade);
    await p.el.play();
  }

  /** Goes on where `pause` stopped. */
  async resume(): Promise<void> {
    const p = this.players[this.active] as Player;
    clearTimeout(p.stopTimer);
    this.ramp(p.fade.gain, 1, 0.25);
    await p.el.play();
  }

  pause(fade = 0.15): void {
    this.fadeOut(0, fade);
    this.fadeOut(1, fade);
  }

  private fadeOut(i: number, fade: number): void {
    const p = this.players[i] as Player;
    if (p.el.paused) return;
    this.ramp(p.fade.gain, 0, fade);
    clearTimeout(p.stopTimer);
    p.stopTimer = window.setTimeout(() => p.el.pause(), fade * 1000 + 30);
  }

  setPlace(p: Place, seconds = 0.25): void {
    this.ramp(this.place.gain, p.gain, seconds);
    this.ramp(this.door.frequency, p.cutoff, seconds);
  }

  setDuck(v: number): void {
    this.ramp(this.duck.gain, v, v < 1 ? 0.2 : 0.8);
  }

  setVolume(v: number): void {
    this.ramp(this.level.gain, v * v, 0.08); // squared: even steps for the ear
  }

  setCarSound(on: boolean): void {
    this.ramp(this.car.gain, on ? 1 : 0, 0.2);
    this.ramp(this.dry.gain, on ? 0 : 1, 0.2);
  }

  /** A cassette going in: two short knocks made of noise. */
  click(): void {
    const { ctx } = this.mixer;
    const knock = (at: number, frequency: number, loud: number): void => {
      const src = ctx.createBufferSource();
      src.buffer = fadingNoise(ctx, 1, 0.05, 9);
      src.connect(filter(ctx, 'bandpass', frequency, 1.2)).connect(gain(ctx, loud)).connect(this.input);
      src.start(ctx.currentTime + at);
    };
    knock(0, 2300, 0.7);
    knock(0.11, 900, 1);
  }

  /** Loudness right now (root mean square, 0..1), measured after every fader. */
  rms(): number {
    const d = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(d);
    return Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length);
  }

  private ramp(p: AudioParam, to: number, seconds: number): void {
    const t = this.mixer.ctx.currentTime;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(to, t, Math.max(0.005, seconds / 4)); // practically there after `seconds`
  }
}

function gain(ctx: AudioContext, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

function filter(ctx: AudioContext, type: BiquadFilterType, frequency: number, Q = 0.7, db = 0): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = Q;
  f.gain.value = db;
  return f;
}

function fadingNoise(ctx: AudioContext, channels: number, seconds: number, fall: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * seconds);
  const b = ctx.createBuffer(channels, n, ctx.sampleRate);
  for (let c = 0; c < channels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-i / n) * fall);
  }
  return b;
}
