// The world around the player, heard: plays what scene.ts asks for. Beds fade in and out under
// everything, single sounds are placed in the world and heard from their side, thunder follows the
// weather's strikes. All of it goes through one gain into the mixer's effects bus.
// Looks around five times a second, not every picture, and makes nothing new per picture.
import { isOn } from '../../core/switches';
import type { Events } from '../../core/events';
import type { TileData } from '../../core/types';
import type { Weather } from '../../world/weather';
import type { Mixer } from '../mixer';
import type { LoopVoice, SoundBank } from './bank';
import type { Cars } from './passing';
import { Places, type Near } from './places';
import type { SoundWish } from '../../world/weather/wishes';
import { CHURCH_REACH, bedsFor, bellGain, byDistance, earHour, muffle, pause, puddleWay, schoolBell, shotLimit, shotsFor, strokes, thunderFor, type Bed, type Place, type Scene, type Seat, type Shot } from './scene';

/** Switch `puddleSpray`. */
const TRUE_PUDDLES = isOn('puddleSpray');

/** What the ears need from the rest of the game. */
export interface Around {
  events: Events;
  tiles(): readonly TileData[];
  weather: Pick<Weather, 'getWeather' | 'sound'>;
  /** The direction the player looks in: 0 = north, positive = left (as `FollowCamera.yaw`). */
  yaw(): number;
  /** The traffic with rivals and police (src/traffic); null while there is none. */
  cars?(): Cars | null;
  /** He is below the ground, in the underground. */
  below?(): boolean;
}

const LOOK = 0.2; // seconds between two looks around
const PLACE = 0.6; // … at the map
const FADE = 1.6; // a bed comes or goes in this time
const LINGER = 8; // seconds a silent bed goes on running, so that it comes back at once and need not start anew
const KEEP = 45; // seconds a bed stays decoded after it was last heard
const TURN = 150; // seconds after which a bed hands over to its other variant
const SPOTS = 7; // single sounds at the same time

interface Playing {
  family: string;
  voice: LoopVoice;
  since: number;
  gain: number;
  rate: number;
  /** Since when nobody has asked for it; 0 = it is asked for. */
  idle: number;
}
/** One place in the world a sound comes from: distance, air, side. */
interface Spot {
  air: BiquadFilterNode;
  loud: GainNode;
  side: StereoPannerNode;
  x: number;
  z: number;
  gain: number;
  /** Never more than this, however near. */
  most: number;
  until: number;
}

const NOWHERE: Place = { built: 0.5, green: 0.2, forest: 0, river: Infinity, pond: Infinity, road: Infinity, motorway: Infinity, tram: Infinity, rail: Infinity, church: Infinity, school: Infinity, playground: Infinity };

/** Families that stand on a line or at a point of the map. */
const ON_MAP: Record<string, 'tram' | 'rail' | 'river'> = { tram_far: 'tram', tram_bell: 'tram', train_pass: 'rail', ship_horn: 'river' };

export class Ambient {
  /** Everything of this module; tests and the measuring run listen here. */
  readonly out: GainNode;
  /** The world outside, dulled by the doors of a car; and what is heard inside it. */
  private outside: GainNode;
  private doors: BiquadFilterNode;
  private inside: GainNode;
  private beds = new Map<string, Playing>();
  private lastHeard = new Map<string, number>();
  private due = new Map<string, number>();
  private spots: Spot[] = [];
  private places: Places | null = null;
  private place: Place = NOWHERE;
  private scene: Scene | null = null;
  private clock = 0;
  private sinceLook = 1;
  private sincePlace = 1;
  private lastHour = -1;
  private tolls = 0;
  private nextToll = 0;
  private lessons = 0;
  private toPuddle = Infinity;
  private light: 'day' | 'dusk' | 'night' = 'day';
  private at = { x: 0, z: 0 };
  private heading = 0;
  /** What the weather asked for last: tyres and steps on snow (index.ts). */
  wish: SoundWish | null = null;
  /** For tests and the measuring run. */
  readonly counts: Record<string, number> = {};

  constructor(
    private bank: SoundBank,
    private around: Around,
  ) {
    const { ctx, effects } = bank.mixer as Mixer;
    this.out = ctx.createGain();
    this.out.connect(effects);
    this.outside = ctx.createGain();
    this.doors = ctx.createBiquadFilter();
    this.doors.type = 'lowpass';
    this.doors.frequency.value = 20000;
    this.doors.Q.value = 0.4;
    this.outside.connect(this.doors).connect(this.out);
    this.inside = ctx.createGain();
    this.inside.connect(this.out);
    for (let i = 0; i < SPOTS; i++) {
      const air = ctx.createBiquadFilter();
      air.type = 'lowpass';
      air.Q.value = 0.3;
      const loud = ctx.createGain();
      const side = ctx.createStereoPanner();
      air.connect(loud).connect(side).connect(this.outside);
      this.spots.push({ air, loud, side, x: 0, z: 0, gain: 1, most: 1, until: 0 });
    }
    around.events.on('look.preset', ({ preset }) => (this.light = preset));
    around.events.on('weather.thunder', ({ distance, bearing }) => this.thunder(distance, bearing));
  }

  /** The recorded thunder is there: the weather's made one stays silent (src/main.ts). */
  get thunders(): boolean {
    return ['thunder_near', 'thunder_mid', 'thunder_far'].every((f) => this.bank.family(f).some((id) => this.bank.ready(id)));
  }

  /** Once per drawn frame. */
  update(dt: number, p: { x: number; z: number; speed: number; seat: Seat }): void {
    this.clock += dt;
    this.sinceLook += dt;
    this.sincePlace += dt;
    if (!this.places) {
      const tiles = this.around.tiles();
      if (tiles.length) this.places = new Places(tiles);
    } else if (!this.places.ready) this.places.readOn(1.5);
    if (this.sinceLook < LOOK) return;
    this.sinceLook = 0;
    this.at.x = p.x;
    this.at.z = p.z;
    this.heading = this.around.yaw();
    if (this.places?.ready && this.sincePlace > PLACE) {
      this.sincePlace = 0;
      this.place = this.places.at(p.x, p.z);
    }
    const s = (this.scene = this.look(p));
    const m = muffle(s);
    const t = this.bank.mixer.ctx.currentTime;
    this.outside.gain.setTargetAtTime(m.gain, t, 0.2);
    this.doors.frequency.setTargetAtTime(m.lowpass, t, 0.2);
    this.playBeds(bedsFor(s));
    this.playShots(shotsFor(s));
    this.bells(s);
    this.turnSpots();
    if ((s.rain > 0.5 || s.wind > 8) && !this.thunders) for (const f of ['thunder_near', 'thunder_mid', 'thunder_far']) void this.bank.preload([f]);
  }

  private look(p: { speed: number; seat: Seat }): Scene {
    const w = this.around.weather.getWeather();
    const wish = (this.wish = this.around.weather.sound());
    // the weather knows roofs and bridges; it tells by asking for less rain
    const falls = wish.beds.find((b) => b.id.startsWith('bed_rain'))?.gain ?? 1;
    return {
      ...this.place, hour: earHour(w.hour, this.light), season: w.season, rain: w.rain, snow: w.snow, wet: w.wet, puddles: w.puddles, snowCover: w.snowCover, wind: w.wind,
      roof: w.rain > 0.05 && falls < 0.7 * w.rain ** 0.6, seat: p.seat, speed: p.speed, below: this.around.below?.() ?? false,
    };
  }

  // ---------------------------------------------------------------- beds
  private playBeds(wanted: Bed[]): void {
    const { bank } = this;
    for (const b of wanted) {
      const l = this.beds.get(b.id);
      if (!l) {
        this.begin(b);
        continue;
      }
      // the loop has its own `volume` for a listener beside the radio; the rules speak of the recording itself
      l.idle = 0;
      if (Math.abs(b.gain - l.gain) > 0.03 * l.gain || Math.abs(b.rate - l.rate) > 0.01) {
        l.voice.set(b.gain / l.voice.def.volume, b.rate, b.inside ? 0.6 : FADE);
        l.gain = b.gain;
        l.rate = b.rate;
      }
      this.lastHeard.set(l.voice.def.id, this.clock);
      if (this.clock - l.since > TURN && bank.family(b.id).length > 1) this.begin(b);
    }
    for (const [family, l] of this.beds) {
      if (wanted.some((b) => b.id === family)) continue;
      if (!l.idle) {
        l.idle = this.clock;
        l.gain = 0;
        l.voice.set(0, l.rate, FADE);
      } else if (this.clock - l.idle > LINGER) {
        l.voice.stop(0.1);
        this.beds.delete(family);
      }
    }
    for (const [id, at] of this.lastHeard) {
      if (this.clock - at < KEEP) continue;
      bank.drop(id);
      this.lastHeard.delete(id);
    }
  }

  /** Starts a bed, or its other variant while the first one goes. Nothing happens until it is decoded. */
  private begin(b: Bed): void {
    const { bank } = this;
    const ids = bank.family(b.id);
    if (!ids.length) return;
    const now = this.beds.get(b.id);
    const other = ids.filter((id) => id !== now?.voice.def.id);
    // one that is already there (or on its way) before another is fetched
    const id = other.find((i) => bank.ready(i)) ?? other[Math.floor(this.clock) % other.length]!;
    const voice = bank.loop(id, b.inside ? this.inside : this.outside, Math.random());
    if (!voice) return;
    now?.voice.stop(FADE * 2);
    voice.set(b.gain / voice.def.volume, b.rate, FADE);
    this.beds.set(b.id, { family: b.id, voice, since: this.clock + Math.random() * 40, gain: b.gain, rate: b.rate, idle: 0 });
    this.lastHeard.set(id, this.clock);
    this.count(id);
  }

  // ---------------------------------------------------------------- single sounds
  private playShots(wanted: Shot[]): void {
    for (const s of wanted) {
      if (!this.bank.family(s.id).length) continue;
      const due = this.due.get(s.id);
      if (due === undefined) {
        // the first one comes sooner, so that a place one has just reached is not silent for a minute
        this.due.set(s.id, this.clock + Math.random() * Math.min(s.every, 40));
        continue;
      }
      if (this.clock < due) {
        // it has become livelier here: do not wait out the long pause of the place before
        if (due - this.clock > s.every * 1.6) this.due.set(s.id, this.clock + pause(s.every, Math.random()));
        continue;
      }
      const kind = ON_MAP[s.id];
      const near = kind ? this.places?.somewhere(kind, this.at.x, this.at.z, s.near, s.far + 60, Math.random()) : this.somewhere(s.near, s.far);
      const played = near && this.shotAt(s.id, near.x, near.z, s.gain);
      this.due.set(s.id, this.clock + (played ? pause(s.every, Math.random()) : 2));
    }
  }

  private somewhere(near: number, far: number): Near {
    const a = Math.random() * Math.PI * 2;
    const distance = near + (far - near) * Math.random();
    return { x: this.at.x + Math.cos(a) * distance, z: this.at.z + Math.sin(a) * distance, distance };
  }

  /** Plays one variant of a family at a point of the world. False when it is not decoded yet, or all places are taken. */
  shotAt(family: string, x: number, z: number, gain: number, rate = 0.96 + Math.random() * 0.08, lowpass = 20000): boolean {
    const spot = this.spots.find((s) => s.until < this.clock);
    const id = this.bank.pick(family);
    const def = id && this.bank.def(id);
    if (!spot || !def) return false;
    Object.assign(spot, { x, z, gain, most: family.startsWith('thunder') ? Infinity : shotLimit(def.loudness ?? -16, def.volume) });
    this.tune(spot, true, lowpass);
    if (!this.bank.shot(id, 1, rate, spot.air)) return false;
    spot.until = this.clock + def.length / rate + 0.2;
    if (!family.startsWith('thunder')) this.lastHeard.set(id, this.clock + 60);
    this.count(family);
    return true;
  }

  /** Distance and side of a spot for where the player stands and looks now. */
  private tune(s: Spot, atOnce: boolean, lowpass = 20000): void {
    const t = this.bank.mixer.ctx.currentTime;
    const [dx, dz] = [s.x - this.at.x, s.z - this.at.z];
    const d = Math.hypot(dx, dz);
    const { gain, lowpass: air } = byDistance(d);
    // to the right of a heading h (0 = north, positive = left) lies (cos h, −sin h)
    const right = d > 0.5 ? (dx * Math.cos(this.heading) - dz * Math.sin(this.heading)) / d : 0;
    const pan = 0.85 * right * Math.min(1, d / 8);
    const set = (p: AudioParam, v: number): void => void (atOnce ? (p.cancelScheduledValues(t), p.setValueAtTime(v, t)) : p.setTargetAtTime(v, t, 0.1));
    set(s.loud.gain, Math.min(s.most, gain * s.gain));
    set(s.side.pan, pan);
    if (atOnce) set(s.air.frequency, Math.min(air, lowpass));
  }

  private turnSpots(): void {
    for (const s of this.spots) if (s.until > this.clock) this.tune(s, false);
  }

  /** Church clock and school bell, by the game's clock. */
  private bells(s: Scene): void {
    const hour = this.around.weather.getWeather().hour;
    const before = this.lastHour;
    this.lastHour = hour;
    if (before < 0 || !this.places?.ready || s.below) return;
    const full = Math.floor(hour) !== Math.floor(before) && Math.abs(hour - before) < 0.5;
    if (full && s.church < CHURCH_REACH && this.light !== 'night') {
      this.tolls = strokes(hour);
      this.nextToll = this.clock;
    }
    if (this.tolls > 0 && this.clock >= this.nextToll) {
      const c = this.places.nearest('church', this.at.x, this.at.z);
      // every church has a bell of its own, and the clock strikes with that one alone
      if (c.distance > CHURCH_REACH || this.shotAt('church_bell_1', c.x, c.z, bellGain(c.distance), 0.84 + (Math.abs(Math.round(c.x)) % 5) * 0.05)) this.tolls--;
      this.nextToll = this.clock + 2.5;
    }
    if (s.school < 220 && this.light === 'day' && schoolBell(before, hour)) this.lessons = this.clock + 6; // it may have to be fetched first
    if (this.clock < this.lessons) {
      const c = this.places.nearest('school', this.at.x, this.at.z);
      if (this.shotAt('school_bell', c.x, c.z, bellGain(c.distance), 1)) this.lessons = 0;
    }
  }

  // ---------------------------------------------------------------- called by others
  /** The weather's strike, at the moment its sound arrives. */
  private thunder(distance: number, bearing: number): void {
    if (this.scene?.below) return;
    const t = thunderFor(distance);
    const a = (bearing * Math.PI) / 180;
    // placed at 20 m for the level: how loud a thunder is at its distance is thunderFor's business
    if (this.thunders) this.shotAt(t.id, this.at.x + Math.sin(a) * 20, this.at.z - Math.cos(a) * 20, t.gain, 0.92 + Math.random() * 0.14, t.lowpass);
  }

  /** `way` metres on hard ground: through a puddle now and then. */
  overGround(way: number, wheels: boolean, speed: number): void {
    if (wheels && TRUE_PUDDLES) return; // they sound where they are (src/vehicles/puddles/)
    const s = this.scene;
    if (!s || s.roof || s.snowCover > 0.4 || s.puddles < 0.25) {
      this.toPuddle = Infinity;
      return;
    }
    if (this.toPuddle === Infinity) this.toPuddle = puddleWay(s.puddles, wheels, Math.random());
    this.toPuddle -= way;
    if (this.toPuddle > 0) return;
    this.toPuddle = puddleWay(s.puddles, wheels, Math.random());
    if (wheels && speed < 5) return;
    const family = wheels ? 'splash_car' : 'step_puddle';
    if (this.bank.shotOf(family, wheels ? Math.min(1.2, 0.35 + speed / 25) : 0.9, 0.08)) this.count(family);
  }

  private count(id: string): void {
    this.counts[id] = (this.counts[id] ?? 0) + 1;
  }

  state(): Record<string, unknown> {
    const s = this.scene;
    const short = (v: number): number | null => (v === Infinity ? null : +v.toFixed(2));
    return {
      beds: Object.fromEntries([...this.beds.values()].filter((l) => !l.idle).map((l) => [l.voice.def.id, +l.gain.toFixed(3)])),
      counts: { ...this.counts },
      thunders: this.thunders,
      info: s && { hour: short(s.hour), season: s.season, rain: short(s.rain), wind: short(s.wind), wet: short(s.wet), seat: s.seat, roof: s.roof, built: short(s.built), green: short(s.green), forest: short(s.forest), river: short(s.river), road: short(s.road), tram: short(s.tram), church: short(s.church) },
    };
  }
}
