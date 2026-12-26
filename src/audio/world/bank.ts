// The world's recorded sounds (public/audio/world, see its INTEGRATION.md): loads the list,
// fetches and decodes on demand, and plays shots and loops into the mixer's effects bus.
import { whenHushed, type Mixer } from '../mixer';
import { PROPELLER, ROTOR_SLAP, propeller, rotorSlap } from '../../vehicles/air/sound';
import { HORN_SOUNDS, horn, isMadeHorn } from '../../vehicles/horns';
import { Variants } from './rules';
import { dataUrl } from '../../core/base';

export interface SoundDef {
  id: string;
  group: string;
  kind: string;
  files: { ogg: string; m4a: string };
  loop: boolean;
  length: number;
  /** Gain beside the radio at gain 1. */
  volume: number;
  /** Of the recording, LUFS. */
  loudness?: number;
  variantOf?: string;
  loopStart?: number;
  loopEnd?: number;
  rpm?: number;
  small?: boolean;
}

const MAX_SHOTS = 20;
/** Decoded sounds of places that are not playing may take this much, MB; beyond it those go that were not used for longest. */
const PLACES_MB = 24;
/** Seconds a sound of a place stays at least after it was used or fetched. */
const PLACE_STAYS = 30;
/** Samples per second of the backgrounds in memory. */
const BED_RATE = 32000;

/** A loop that plays until stopped; gain and pitch follow smoothly. */
export class LoopVoice {
  private src: AudioBufferSourceNode;
  private out: GainNode;
  private stopped = false;
  constructor(
    private ctx: AudioContext,
    buffer: AudioBuffer,
    readonly def: SoundDef,
    to: AudioNode,
    /** 0..1 of the loop at which it begins: a bed that comes back must not begin with the same bird. */
    from = 0,
    private ended: () => void = () => undefined,
  ) {
    this.src = ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.loopStart = def.loopStart ?? 0;
    this.src.loopEnd = def.loopEnd ?? buffer.duration;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.src.connect(this.out).connect(to);
    this.src.start(0, this.src.loopStart + from * (this.src.loopEnd - this.src.loopStart));
  }

  /** `gain` 0..1 of the sound's own level. */
  set(gain: number, rate = 1, seconds = 0.06): void {
    if (this.stopped) return;
    const t = this.ctx.currentTime;
    this.level = gain;
    this.out.gain.setTargetAtTime(gain * this.def.volume, t, seconds / 3);
    this.src.playbackRate.setTargetAtTime(rate, t, seconds / 3);
  }

  /** What was asked for last (for tests and the debug view). */
  level = 0;

  stop(fade = 0.15): void {
    if (this.stopped) return;
    this.stopped = true;
    this.level = 0;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, fade / 3);
    this.src.stop(t + fade * 2);
    this.src.onended = () => {
      this.out.disconnect();
      this.ended();
    };
  }
}

export class SoundBank {
  private defs = new Map<string, SoundDef>();
  private families = new Map<string, string[]>();
  private buffers = new Map<string, AudioBuffer>();
  private pending = new Map<string, Promise<AudioBuffer | null>>();
  private variants = new Variants();
  /** Sounds of places: when each was used last, and how many loops of it run. */
  private used = new Map<string, number>();
  private running = new Map<string, number>();
  private shots = new Set<{ src: AudioBufferSourceNode; gain: GainNode; to: AudioNode }>();
  private ext: 'ogg' | 'm4a';
  /** For tests: what was played, newest last, and what failed to load. */
  readonly played: string[] = [];
  readonly failed: string[] = [];

  private constructor(
    readonly mixer: Mixer,
    private base: string,
    sounds: SoundDef[],
  ) {
    this.ext = new Audio().canPlayType('audio/ogg; codecs="opus"') ? 'ogg' : 'm4a';
    for (const s of [...sounds, PROPELLER, ROTOR_SLAP, ...HORN_SOUNDS]) {
      this.defs.set(s.id, s);
      const f = s.variantOf ?? s.id;
      (this.families.get(f) ?? this.families.set(f, []).get(f)!).push(s.id);
    }
    whenHushed(() => this.stopShots()); // a crash or a shout does not ring on into the pause menu, nor out of it
  }

  static async open(mixer: Mixer, base = dataUrl('/audio/world/')): Promise<SoundBank> {
    const res = await fetch(`${base}manifest.json`);
    if (!res.ok) throw new Error(`world sounds: ${res.status} for the list`);
    const list = (await res.json()) as { sounds: SoundDef[] };
    return new SoundBank(mixer, base, list.sounds);
  }

  def(id: string): SoundDef | undefined {
    return this.defs.get(id);
  }

  /** Ids of a family (the variants of one sound, or the loops of one engine). */
  family(name: string): string[] {
    return this.families.get(name) ?? [];
  }

  has = (family: string): boolean => this.families.has(family);

  get decoded(): number {
    return this.buffers.size;
  }

  ready(id: string): boolean {
    return this.buffers.has(id);
  }

  /** The id to play for a name: a variant of that family, never the same twice running, or the sound itself. */
  pick(name: string): string | null {
    const ids = this.families.get(name);
    if (ids?.length) return ids[this.variants.pick(name, ids.length)]!;
    return this.defs.has(name) ? name : null;
  }

  /** Fetches and decodes a sound once. Null when it cannot be had; the game goes on without it. */
  load(id: string): Promise<AudioBuffer | null> {
    const ready = this.buffers.get(id);
    if (ready) return Promise.resolve(ready);
    let p = this.pending.get(id);
    if (p) return p;
    const def = this.defs.get(id);
    if (!def) return Promise.resolve(null);
    if (def === PROPELLER || def === ROTOR_SLAP || isMadeHorn(id)) {
      const { rate, data } = isMadeHorn(id) ? horn(id) : def === PROPELLER ? propeller() : rotorSlap();
      const buf = this.mixer.ctx.createBuffer(1, data.length, rate);
      buf.copyToChannel(data, 0);
      this.buffers.set(id, buf);
      return Promise.resolve(buf);
    }
    p = (async () => {
      try {
        const res = await fetch(this.base + def.files[this.ext]);
        if (!res.ok) throw new Error(String(res.status));
        const file = await res.arrayBuffer();
        // a minute of background takes 23 MB at 48 kHz; up to 16 kHz nothing is missing at 32 kHz
        const small = def.group === 'place' && def.loop && this.mixer.ctx.sampleRate > BED_RATE;
        const buf = await (small ? new OfflineAudioContext(2, 1, BED_RATE) : this.mixer.ctx).decodeAudioData(file);
        if (def.loop && def.loopStart !== undefined && def.loopEnd !== undefined) blendLoop(buf, def.loopStart, def.loopEnd);
        this.buffers.set(id, buf);
        this.touch(def);
        this.trim();
        return buf;
      } catch {
        this.failed.push(id);
        return null;
      } finally {
        this.pending.delete(id);
      }
    })();
    this.pending.set(id, p);
    return p;
  }

  /** Loads the given sounds or families one after another, so that the start of the game is not held up. */
  async preload(names: string[]): Promise<void> {
    for (const n of names) for (const id of this.families.get(n) ?? [n]) await this.load(id);
  }

  /** Lets a decoded sound go (a minute of stereo is 23 MB); it is fetched again when it is wanted. */
  drop(id: string): void {
    this.buffers.delete(id);
    this.used.delete(id);
  }

  private touch(def: SoundDef): void {
    if (def.group !== 'place') return;
    this.used.delete(def.id); // to the end: the first in the map was not used for longest
    this.used.set(def.id, this.mixer.ctx.currentTime);
  }

  /** On a drive through the city every place brings its sounds; those of the places left behind go again. */
  private trim(): void {
    const now = this.mixer.ctx.currentTime;
    const bytes = (id: string): number => {
      const b = this.buffers.get(id);
      return b && !this.running.get(id) ? b.length * b.numberOfChannels * 4 : 0;
    };
    let sum = 0;
    for (const id of this.used.keys()) sum += bytes(id);
    for (const [id, at] of this.used) {
      if (sum <= PLACES_MB * 1e6 || now - at < PLACE_STAYS) break;
      if (this.running.get(id)) continue;
      sum -= bytes(id);
      this.drop(id);
    }
  }

  /** Plays a sound once; `gain` and `rate` beside its own level and pitch. False when it is not decoded yet (it is fetched for the next time). `to` = a node of your own in front of the effects bus. */
  shot(id: string, gain = 1, rate = 1, to?: AudioNode): boolean {
    const def = this.defs.get(id);
    let buf = this.buffers.get(id);
    if (!def) return false;
    if (!buf) {
      void this.load(id);
      buf = this.buffers.get(id); // one made in code is there at once
      if (!buf) return false;
    }
    if (this.shots.size >= MAX_SHOTS) return false;
    this.touch(def);
    const { ctx, effects } = this.mixer;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = def.volume * gain;
    const shot = { src, gain: g, to: to ?? effects };
    src.connect(g).connect(shot.to);
    this.shots.add(shot);
    src.onended = () => {
      this.shots.delete(shot);
      g.disconnect();
    };
    if (def.loop) src.start(0, def.loopStart ?? 0, Math.min(1.2, buf.duration));
    else src.start();
    this.played.push(id);
    if (this.played.length > 200) this.played.splice(0, 100);
    return true;
  }

  /** Ends the single sounds that still ring in front of this node (without one: all of them), with a short fade. */
  stopShots(to?: AudioNode): void {
    const t = this.mixer.ctx.currentTime;
    for (const s of this.shots) {
      if (to && s.to !== to) continue;
      s.gain.gain.setTargetAtTime(0, t, 0.02);
      s.src.stop(t + 0.1);
    }
  }

  /** One variant of a family, never the same twice running; `spread` varies pitch (±) and level a little. */
  shotOf(family: string, gain = 1, spread = 0): boolean {
    const ids = this.families.get(family);
    if (!ids?.length) return false;
    const id = ids[this.variants.pick(family, ids.length)]!;
    const r = (): number => Math.random() * 2 - 1;
    return this.shot(id, gain * (spread ? 10 ** ((r() * 2) / 20) : 1), 1 + r() * spread);
  }

  /** Starts a loop at gain 0, or null while it is not decoded. `to` = a node of your own in front of the effects bus. */
  loop(id: string, to?: AudioNode, from = 0): LoopVoice | null {
    const def = this.defs.get(id);
    const buf = this.buffers.get(id);
    if (!def || !buf) {
      if (def) void this.load(id);
      return null;
    }
    this.touch(def);
    this.running.set(id, (this.running.get(id) ?? 0) + 1);
    return new LoopVoice(this.mixer.ctx, buf, def, to ?? this.mixer.effects, from, () => {
      this.running.set(id, this.running.get(id)! - 1);
      if (this.used.has(id)) this.touch(def);
      this.trim();
    });
  }
}

/** Blends the last 10 ms before the loop's end into the 10 ms before its start, so that the join cannot tick. */
export function blendLoop(buf: AudioBuffer, loopStart: number, loopEnd: number): void {
  const n = Math.round(0.01 * buf.sampleRate);
  const a = Math.round(loopStart * buf.sampleRate);
  const b = Math.min(buf.length, Math.round(loopEnd * buf.sampleRate));
  if (a < n || b - n < a) return;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      d[b - n + i] = d[b - n + i]! * (1 - t) + d[a - n + i]! * t;
    }
  }
}
