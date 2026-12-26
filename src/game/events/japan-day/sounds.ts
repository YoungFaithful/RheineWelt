// The sounds of the Japan day, worked out as numbers once and then only played: drums, sticks on the rim, shouts, the crowd,
// and the shells of the firework. Nothing is recorded. All of it leaves through the game's effects (EventContext.desk).

export type SoundName = 'big' | 'skin' | 'rim' | 'call' | 'cheer' | 'thump' | 'burst' | 'crackle' | 'tick';

const noise = (seed: number): (() => number) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
};
/** One pole: lets low sounds through up to about `hz`. */
const low = (hz: number, rate: number): ((x: number) => number) => {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / rate);
  let y = 0;
  return (x) => (y += (x - y) * k);
};
/** Rings at `hz`, the narrower the longer. */
const ring = (hz: number, wide: number, rate: number): ((x: number) => number) => {
  const r = Math.exp((-Math.PI * wide) / rate);
  const [a, b] = [2 * r * Math.cos((2 * Math.PI * hz) / rate), -r * r];
  let [y1, y2] = [0, 0];
  return (x) => {
    const y = x * (1 - r) + a * y1 + b * y2;
    y2 = y1;
    return (y1 = y);
  };
};

/** As loud as the others at its loudest. */
function level(a: Float32Array): Float32Array {
  const top = a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  return a.map((x) => (x / top) * 0.85);
}

/** A drum: the skin starts taut and gives way (the tone falls), the barrel answers, the stick clicks. */
function drum(rate: number, hz: number, long: number): Float32Array {
  const out = new Float32Array(Math.round(rate * long));
  const [n, click, body] = [noise(7 + hz), low(2600, rate), ring(hz * 2.7, 40, rate)];
  let [a, b, c] = [0, 0, 0];
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const f = hz * (1 + 0.75 * Math.exp(-t * 42));
    a += (2 * Math.PI * f) / rate, b += (2 * Math.PI * f * 1.59) / rate, c += (2 * Math.PI * f * 2.14) / rate;
    const x = n();
    out[i] = Math.tanh(1.7 * (Math.sin(a) * Math.exp(-t * (3.4 / long)) + 0.42 * Math.sin(b) * Math.exp(-t * 13) + 0.2 * Math.sin(c) * Math.exp(-t * 19) + 1.1 * click(x) * Math.exp(-t * 190) + 3 * body(x) * Math.exp(-t * 26))) * Math.min(1, (long - t) * 20) * 0.8;
  }
  return out;
}
function rim(rate: number): Float32Array {
  const out = new Float32Array(Math.round(rate * 0.14));
  const n = noise(91);
  const rings = [ring(1180, 130, rate), ring(1890, 170, rate), ring(3050, 320, rate)];
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const x = n() * Math.exp(-t * 420);
    out[i] = Math.tanh((rings[0]!(x) * 16 + rings[1]!(x) * 13 + rings[2]!(x) * 9) * Math.exp(-t * 34)) * 0.75;
  }
  return out;
}
/** "Hai!" of several throats: a buzz through the resonances of a mouth that goes from a to i. */
function call(rate: number): Float32Array {
  const out = new Float32Array(Math.round(rate * 0.42));
  for (let v = 0; v < 6; v++) {
    const n = noise(31 + v);
    const hz = 165 + v * 17 + (v % 2) * 90;
    const [f1, f2, f3] = [ring(760, 110, rate), ring(1250, 130, rate), ring(2150, 190, rate)];
    let p = 0;
    for (let i = Math.round(v * 0.007 * rate); i < out.length; i++) {
      const t = i / rate - v * 0.007;
      p = (p + (hz * (1.12 - 0.5 * t)) / rate) % 1;
      const buzz = (1 - 2 * p) * 0.8 + n() * (t < 0.045 ? 1.1 : 0.07);
      const late = Math.min(1, Math.max(0, (t - 0.12) / 0.12));
      out[i]! += (f1(buzz) * (1 - 0.65 * late) + f2(buzz) * (1 - 0.5 * late) + f3(buzz) * (0.4 + 1.1 * late)) * Math.min(1, t * 45) * Math.exp(-Math.max(0, t - 0.13) * 15) * 1.5;
    }
  }
  return out;
}
/** Many people at once, near and far: noise shaped like voices, swelling and falling, with clapping over it. */
function cheer(rate: number): Float32Array {
  const out = new Float32Array(Math.round(rate * 3.4));
  const n = noise(5);
  const f = [ring(620, 260, rate), ring(1080, 330, rate), ring(1720, 480, rate), ring(2900, 900, rate)];
  const claps = Array.from({ length: 170 }, (_, i) => 0.2 + ((i * 0.6180339) % 1) * 2.7);
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const swell = Math.min(1, t * 3.2) * Math.min(1, (3.4 - t) / 1.9) * (0.8 + 0.2 * Math.sin(t * 9) * Math.sin(t * 5.3));
    const x = n();
    out[i] = (f[0]!(x) * 2.6 + f[1]!(x) * 2.9 + f[2]!(x) * 1.7 + f[3]!(x) * 0.7) * swell * 0.62;
  }
  for (const at of claps) for (let i = 0, k = Math.round(at * rate); i < rate * 0.02 && k + i < out.length; i++) out[k + i]! += n() * Math.exp(-(i / rate) * 260) * 0.09 * Math.min(1, (3.2 - at) / 1.2);
  return out;
}
/** A mortar throws its shell. */
function thump(rate: number): Float32Array {
  const out = new Float32Array(Math.round(rate * 0.5));
  const [n, f] = [noise(3), low(300, rate)];
  let a = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    a += (2 * Math.PI * (52 + 60 * Math.exp(-t * 30))) / rate;
    out[i] = Math.tanh(1.6 * (Math.sin(a) + 2.2 * f(n())) * Math.exp(-t * 11)) * 0.8;
  }
  return out;
}
/** A big shell bursts far away: the blow, then its roll between the banks. */
function burst(rate: number): Float32Array {
  const out = new Float32Array(Math.round(rate * 2.6));
  const [n, sharp, deep, roll] = [noise(17), low(1500, rate), low(150, rate), low(210, rate)];
  let a = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const x = n();
    a += (2 * Math.PI * (36 + 40 * Math.exp(-t * 20))) / rate;
    const back = Math.exp(-(((t - 0.62) / 0.16) ** 2)) + 0.6 * Math.exp(-(((t - 1.15) / 0.24) ** 2));
    out[i] = Math.tanh(1.8 * (sharp(x) * Math.exp(-t * 24) * 1.4 + (deep(x) * 5 + Math.sin(a) * 0.9) * Math.exp(-t * 4.6) + roll(x) * back * 0.9)) * Math.min(1, (2.6 - t) * 3) * 0.85;
  }
  return out;
}
/** Hundreds of small stars go out one by one. */
function crackle(rate: number): Float32Array {
  const out = new Float32Array(Math.round(rate * 2.2));
  const n = noise(23);
  for (let k = 0; k < 230; k++) {
    const at = 0.1 + ((k * 0.7548777) % 1) ** 0.8 * 1.9;
    const loud = 0.12 + 0.3 * ((k * 0.5698403) % 1) ** 3;
    for (let i = 0, j = Math.round(at * rate); i < rate * 0.012 && j + i < out.length; i++) out[j + i]! += n() * Math.exp(-(i / rate) * 520) * loud * Math.min(1, (2.2 - at) * 1.2);
  }
  return out;
}
function tick(rate: number): Float32Array {
  const out = new Float32Array(Math.round(rate * 0.06));
  for (let i = 0; i < out.length; i++) out[i] = Math.sin((2 * Math.PI * 1900 * i) / rate) * Math.exp((-i / rate) * 95) * 0.5;
  return out;
}
export const MAKE: Readonly<Record<SoundName, (rate: number) => Float32Array>> = {
  big: (r) => drum(r, 58, 1.5), skin: (r) => drum(r, 96, 0.62), rim, call: (r) => level(call(r)), cheer: (r) => level(cheer(r)), thump, burst, crackle, tick,
};

type Desk = { ctx: BaseAudioContext; effects: AudioNode } | null;

export class Sounds {
  private made = new Map<SoundName, AudioBuffer>();
  constructor(private desk: () => Desk) {}

  /** Works them out while there is time. */
  prepare(): void {
    const d = this.desk();
    if (d) for (const name of Object.keys(MAKE) as SoundName[]) this.buffer(d.ctx, name);
  }

  /** Seconds the audio system runs on; null without sound. */
  now(): number | null {
    return this.desk()?.ctx.currentTime ?? null;
  }
  /** Seconds until something that is played now is heard. */
  lag(): number {
    const ctx = this.desk()?.ctx as AudioContext | undefined;
    return ctx ? Math.min(0.3, (ctx.baseLatency ?? 0) + (ctx.outputLatency ?? 0)) : 0;
  }

  /** `after`: seconds from now. `side` −1 left … 1 right. */
  play(name: SoundName, gain: number, after = 0, pitch = 1, side = 0): void {
    const d = this.desk();
    if (!d || gain < 0.004) return;
    const { ctx } = d;
    const s = ctx.createBufferSource();
    s.buffer = this.buffer(ctx, name);
    s.playbackRate.value = pitch;
    const g = ctx.createGain();
    g.gain.value = gain;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, side));
    s.connect(g).connect(pan).connect(d.effects);
    s.onended = () => pan.disconnect();
    s.start(ctx.currentTime + Math.max(0, after));
  }

  private buffer(ctx: BaseAudioContext, name: SoundName): AudioBuffer {
    let b = this.made.get(name);
    if (!b) {
      const data = MAKE[name](ctx.sampleRate);
      b = ctx.createBuffer(1, data.length, ctx.sampleRate);
      b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.made.set(name, b);
    }
    return b;
  }
}
