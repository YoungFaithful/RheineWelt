// What one hears of the ships from the bank: a deep horn, the diesel of a barge that goes by, and the music of a party boat,
// a beat made here in code. Everything fades and gets duller with the distance; the horn comes as late as sound does.
import type { Mixer } from '../../audio/mixer';

/** Metres at which each is no longer heard. */
export const HEARD = { music: 700, engine: 380, horn: 2600 };
const SOUND = 343;

/** Level at a distance: full up to `ref`, then falling as in the open, silent at `reach`. */
export function level(distance: number, ref: number, reach: number): number {
  if (distance >= reach) return 0;
  return Math.min(1, ref / Math.max(1, distance)) * Math.min(1, (reach - distance) / (0.4 * reach));
}
/** Hz above which the air takes the sound away. */
export const dull = (distance: number): number => Math.max(180, 9000 / (1 + (distance / 45) ** 1.15));

/** −1 (left) … 1 (right) of somebody who looks to `yaw`. */
export function side(eye: { x: number; z: number }, yaw: number, at: { x: number; z: number }): number {
  const [dx, dz] = [at.x - eye.x, at.z - eye.z];
  const d = Math.hypot(dx, dz) || 1;
  return ((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d) * Math.min(1, d / 25) * 0.8;
}

const BPM = 124;
const BARS = 4;

/** Four bars that go round: kick, hats, a bass that walks and a few chords. Worked out by the browser beside the game. */
function beat(rate: number): Promise<AudioBuffer> {
  const step = 60 / BPM / 4;
  const seconds = step * 16 * BARS;
  const c = new OfflineAudioContext(1, Math.round(seconds * rate), rate);
  const out = c.createGain();
  out.gain.value = 0.5;
  out.connect(c.destination);
  const noise = c.createBuffer(1, rate, rate);
  const n = noise.getChannelData(0);
  let seed = 3;
  for (let i = 0; i < n.length; i++) n[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const tone = (type: OscillatorType, hz: number, at: number, long: number, gain: number, cut = 0): void => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(hz, at);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, at + long);
    if (cut) {
      const f = c.createBiquadFilter();
      f.frequency.setValueAtTime(cut * 2.4, at);
      f.frequency.exponentialRampToValueAtTime(cut, at + long);
      f.Q.value = 5;
      o.connect(f).connect(g);
    } else o.connect(g);
    g.connect(out);
    o.start(at);
    o.stop(Math.min(seconds, at + long));
  };
  const hiss = (at: number, long: number, gain: number, from: number): void => {
    const s = c.createBufferSource();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    s.buffer = noise;
    f.type = 'highpass';
    f.frequency.value = from;
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + long);
    s.connect(f).connect(g).connect(out);
    s.start(at, (at * 0.37) % 0.5, long);
  };
  const ROOTS = [110, 87.31, 130.81, 98]; // A F C G
  const THIRDS = [3, 4, 4, 4];
  for (let bar = 0; bar < BARS; bar++) for (let i = 0; i < 16; i++) {
    const at = (bar * 16 + i) * step;
    const root = ROOTS[bar]!;
    if (i % 4 === 0) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.setValueAtTime(150, at);
      o.frequency.exponentialRampToValueAtTime(46, at + 0.11);
      g.gain.setValueAtTime(1.1, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.3);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + 0.31);
    }
    if (i % 8 === 4) hiss(at, 0.16, 0.42, 1500);
    if (i % 4 === 2) hiss(at, 0.09, 0.3, 7000);
    else if (i % 2) hiss(at, 0.03, 0.1, 8000);
    if (i % 4 !== 0) tone('sawtooth', (root / 2) * (i % 8 === 7 ? 1.5 : 1), at, step * 0.95, 0.42, 420);
    if ([0, 3, 6, 11, 14].includes(i)) for (const semi of [0, THIRDS[bar]!, 7, 12]) tone('square', root * 2 * 2 ** (semi / 12), at, 0.17, 0.075, 1700);
    if (bar % 2 && [2, 5, 8, 10, 13].includes(i)) tone('triangle', root * 4 * 2 ** ([12, 7, 10, 7, 5][[2, 5, 8, 10, 13].indexOf(i)]! / 12), at, 0.24, 0.16);
  }
  return c.startRendering();
}

/** A ship's horn: air through two long trumpets. */
function horn(rate: number): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(1, Math.round(3.1 * rate), rate);
  const f = c.createBiquadFilter();
  const g = c.createGain();
  f.frequency.value = 900;
  f.Q.value = 1.2;
  g.gain.setValueAtTime(0, 0);
  g.gain.linearRampToValueAtTime(0.32, 0.22);
  g.gain.setValueAtTime(0.32, 2.5);
  g.gain.linearRampToValueAtTime(0, 3.05);
  f.connect(g).connect(c.destination);
  for (const [hz, gain] of [[116, 1], [116.6, 0.7], [146, 0.8], [58, 0.5]] as const) {
    const o = c.createOscillator();
    const q = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(hz * 0.94, 0);
    o.frequency.linearRampToValueAtTime(hz, 0.25);
    q.gain.value = gain * 0.5;
    o.connect(q).connect(f);
    o.start();
  }
  return c.startRendering();
}

/** A slow big diesel: eight soft knocks and the rush of the exhaust, two seconds that go round. */
function diesel(rate: number): Promise<AudioBuffer> {
  const c = new OfflineAudioContext(1, 2 * rate, rate);
  const b = c.createBuffer(1, 2 * rate, rate);
  const d = b.getChannelData(0);
  let seed = 9;
  let slow = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / rate;
    const white = ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    slow += (white - slow) * 0.04;
    const knock = (t * 13) % 1;
    d[i] = Math.sin(knock * 2 * Math.PI * 4.3) * Math.exp(-knock * 7) * 0.5 + slow * (1.1 + 0.7 * Math.exp(-knock * 5)) + Math.sin(2 * Math.PI * 39 * t) * 0.16;
  }
  const s = c.createBufferSource();
  s.buffer = b;
  s.connect(c.destination);
  s.start();
  return c.startRendering();
}

interface Voice {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
}

export class ShipSounds {
  private buffers: { beat?: AudioBuffer; horn?: AudioBuffer; diesel?: AudioBuffer } = {};
  private asked = false;
  private music: Voice | null = null;
  private engine: Voice | null = null;
  /** For tests: horns sounded, and the levels now. */
  readonly state = { horns: 0, music: 0, engine: 0 };

  constructor(private desk: () => Mixer | null) {}

  private load(rate: number): void {
    if (this.asked) return;
    this.asked = true;
    for (const [name, make] of [['beat', beat], ['horn', horn], ['diesel', diesel]] as const) make(rate).then((b) => (this.buffers[name] = b), (e: unknown) => console.warn('ships: no sound,', e));
  }

  private voice(m: Mixer, buffer: AudioBuffer, loop: boolean): Voice {
    const source = m.ctx.createBufferSource();
    const filter = m.ctx.createBiquadFilter();
    const gain = m.ctx.createGain();
    const pan = m.ctx.createStereoPanner();
    source.buffer = buffer;
    source.loop = loop;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(pan).connect(m.effects);
    return { source, filter, gain, pan };
  }

  /** The nearest party boat with music and the nearest ship under way, or null; `pan` as from `side`. */
  update(music: { distance: number; pan: number } | null, engine: { distance: number; pan: number; pitch: number } | null): void {
    const m = this.desk();
    if (!m) return;
    if (music || engine) this.load(m.ctx.sampleRate);
    this.music = this.tend(m, this.music, this.buffers.beat, music, music ? level(music.distance, 40, HEARD.music) * 0.75 : 0);
    this.engine = this.tend(m, this.engine, this.buffers.diesel, engine, engine ? level(engine.distance, 30, HEARD.engine) * 0.6 : 0);
    if (this.engine && engine) this.engine.source.playbackRate.setTargetAtTime(engine.pitch, m.ctx.currentTime, 0.5);
    this.state.music = this.music && music ? level(music.distance, 40, HEARD.music) : 0;
    this.state.engine = this.engine && engine ? level(engine.distance, 30, HEARD.engine) : 0;
  }

  private tend(m: Mixer, v: Voice | null, buffer: AudioBuffer | undefined, at: { distance: number; pan: number } | null, gain: number): Voice | null {
    const t = m.ctx.currentTime;
    if (!at || gain <= 0) {
      if (v) {
        v.gain.gain.setTargetAtTime(0, t, 0.3);
        v.source.stop(t + 1.5);
        const { pan } = v;
        v.source.onended = () => pan.disconnect();
      }
      return null;
    }
    if (!v) {
      if (!buffer) return null;
      v = this.voice(m, buffer, true);
      v.source.start();
    }
    v.gain.gain.setTargetAtTime(gain, t, 0.15);
    v.filter.frequency.setTargetAtTime(dull(at.distance), t, 0.15);
    v.pan.pan.setTargetAtTime(at.pan, t, 0.15);
    return v;
  }

  /** `long` = seconds of the horn's three; ships differ in `pitch`. */
  blow(distance: number, pan: number, pitch: number, long = 3): void {
    const m = this.desk();
    if (!m || distance > HEARD.horn) return;
    this.load(m.ctx.sampleRate);
    this.state.horns++;
    if (!this.buffers.horn) return;
    const v = this.voice(m, this.buffers.horn, false);
    const at = m.ctx.currentTime + distance / SOUND;
    v.source.playbackRate.value = pitch;
    v.filter.frequency.value = Math.max(320, dull(distance / 3));
    v.pan.pan.value = pan;
    const g = level(distance, 160, HEARD.horn) * 0.85;
    v.gain.gain.setValueAtTime(g, at);
    if (long < 3) v.gain.gain.setTargetAtTime(0, at + long, 0.08);
    v.source.start(at);
    v.source.onended = () => v.pan.disconnect();
  }
}
