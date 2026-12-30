// The weather: one module, one switch, a small interface (docs/design/weather.md).
//
//   const weather = createWeather({ look, renderer, scene, events, save });   // before the first picture
//   weather.attach({ world, player });                                        // once both exist
//   weather.update(dt)       while the game runs (not while paused)
//   weather.setWeather('rain', { now: true });  weather.getWeather();  weather.forecast(1).text
//
// Everybody else reads: `grip`, `gripAt`, `sight`, `people`, `sound`, `getWeather`, and the events
// `weather.changed` and `weather.thunder`. Nothing here changes how others behave.
// Cheats and other parts get it as `WeatherApi` (below), a part of the same object.
// Switched by `isOn('weather')`. Off means: nothing is made, the look is as before.
import { warmLater } from '../../core/warm';
import * as THREE from 'three';
import type { Events } from '../../core/events';
import type { SaveService } from '../../core/save';
import { isOn } from '../../core/switches';
import { river } from '../../water/river-map';
import type { Vec3, WorldApi } from '../../core/types';
import type { FollowCamera } from '../../player/camera';
import type { CarProfile } from '../../player/profiles';
import { showGrime } from '../../vehicles/grime';
import { GrimeState } from '../../vehicles/grime/state';
import type { Look, LookParts, Quality } from '../look';
import { SURFACE_CLASSES, detailTexture, type SurfaceClass } from '../surfaces';
import { vegetationUniforms } from '../vegetation/foliage';
import type { Vegetation } from '../vegetation';
import { Falling, type FallBudget } from './fall';
import { Forecast, dateOf, seasonOf, type CalendarStart, type DatedSky, type ForecastDay } from './forecast';
import { Hollows } from './hollows';
import { Lens } from './lens';
import { WIND, WeatherLight, smooth } from './light';
import { gutter, poolDepth, toKerb } from './pools';
import { streetWater, type StreetFacts } from './street-water';
import { Puffs } from './puffs';
import { Shelter } from './shelter';
import { nowhere, warmTwin } from './warm';
import { shadingKey, weatherShader } from './shading';
import { WeatherSim, spread, type Strike, type WeatherValues } from './sim';
import { STATES, WEATHER_STATES, gripFactor, type Season, type WeatherState } from './states';
import { Bolt, playThunder } from './thunder';
import { wx } from './uniforms';
import { peopleHint, sightFactor, soundWish, type PeopleHint, type SoundWish } from './wishes';

export { WEATHER_STATES, type WeatherState } from './states';

/** Seconds of play per hour of the game (docs/design/game-logic.md: 1 game minute = 2 s). */
const HOUR = 120;
/** A new game begins on this day of 2005, at this hour (docs/TODO.md, item 21). */
export const FIRST_DAY = { month: 12, date: 20 };
const FIRST_HOUR = 15;
/** Trees were drawn for this much wind (length of `uWind` 1.0). */
const WIND_NORMAL = 3;
/** The wind always blows from the north-west to the south-east, so that trees never turn on the spot. */
const WIND_DIR = WIND;
const SAVE_EVERY = 15;
/** Seconds the picture takes to go over to a weather that was set and did not come by itself. */
const SET_FADE = 1.6;
/** In a damp winter the ground dries this much slower: a road that was rained on stays dark for hours. */
export const MILD_DRYING = 0.09;

interface Budget extends FallBudget {
  mirror: number;
  /** Least seconds between two bakes of the sky light. */
  bake: number;
  spray: boolean;
}
const BUDGET: Record<Quality, Budget> = {
  low: { rain: 1200, snow: 1500, splashes: 0, sheets: 1, mirror: 0, bake: 12, spray: false },
  medium: { rain: 3500, snow: 4500, splashes: 260, sheets: 2, mirror: 1, bake: 5, spray: true },
  high: { rain: 6500, snow: 8000, splashes: 520, sheets: 2, mirror: 1, bake: 4, spray: true },
};

export interface WeatherReport {
  state: WeatherState;
  /** German name of the state. */
  label: string;
  /** Weather by hand (cheat) instead of by the forecast. */
  held: boolean;
  day: number;
  month: number;
  date: number;
  /** Hour of the day, 0..24. */
  hour: number;
  season: Season;
  temperature: number;
  rain: number;
  snow: number;
  wet: number;
  puddles: number;
  snowCover: number;
  /** Metres at which things are lost in haze and fog. */
  visibility: number;
  /** m/s with gusts; blows towards `windTo` (compass degrees). */
  wind: number;
  windTo: number;
  sun: number;
  /** Lying snow in metres on open ground. */
  snowDepth: number;
  /** Factor on the dry grip per ground class, 1 = dry. */
  grip: Readonly<Record<SurfaceClass, number>>;
  /** The look shows night (dusk is not night). */
  night: boolean;
}

/** What a cheat or another part may use. A fixed sky needs `setWeather`, and `release` at the end. */
export type WeatherApi = Pick<Weather, 'getWeather' | 'setWeather' | 'setSnowCover' | 'release' | 'gripAt' | 'sight'>;

export interface Weather {
  readonly enabled: boolean;
  /** Turns to a state within minutes, or `now`. It stays until `release()` gives the sky back to the forecast. */
  setWeather(state: WeatherState, o?: { now?: boolean }): void;
  release(): void;
  getWeather(): WeatherReport;
  /** 0 = today, 1 = tomorrow …; `text` is for the kiosk's paper and the radio. */
  forecast(daysAhead?: number): ForecastDay & { text: string };
  /** The next state by the debug key's order. */
  step(direction?: 1 | -1): WeatherState;
  /** Lets game hours pass at once (sleeping, waiting); the ground follows. */
  skip(hours: number): void;
  /** A real game clock takes over: hours since midnight of the first day, and which day that is. */
  setClock(hours: (() => number) | null, start?: CalendarStart): void;
  /** Days whose weather the town's events ask for: `day` counts from the first day of `setClock`. By hand still goes before it. */
  setDated(sky: (day: number) => DatedSky | null): void;
  /** Lying snow by hand, 0..1. */
  setSnowCover(cover: number): void;

  /** Factor on the dry grip of a ground class: 1 = dry. */
  grip(surface: SurfaceClass): number;
  /** The same for a spot in the world; dry under roofs and bridges. Comes on top of `world.gripAt`, which stays the ground's own. */
  gripAt(x: number, z: number, y?: number): number;
  /** Metres of water in the puddle that the picture shows there, 0 = none (pools.ts); true to the picture only with the switch `puddleSpray`. */
  poolAt(x: number, z: number, y?: number): number;
  /** How far somebody can see who sees `clear` metres in clear weather. */
  sight(clear: number): number;
  /** What people on the street want to do. */
  people(): PeopleHint;
  /** Sound beds wanted now, by their names in the world sound pack. */
  sound(): SoundWish;

  attach(o: { world: WeatherWorld; player: WeatherPlayer }): void;
  /** Feet of figures that breathe visibly in the cold, beside the player. */
  setBreathers(list: (() => readonly Vec3[]) | null): void;
  /** Where thunder is played; without it only the event is raised. */
  setAudio(get: (() => { ctx: BaseAudioContext; effects: AudioNode } | null) | null): void;
  update(dt: number): void;
  debugState(): object;
}

export interface WeatherWorld extends Pick<WorldApi, 'groundAt' | 'gripAt'> {
  readonly group: THREE.Object3D;
  readonly vegetation: Vegetation | null;
  surfaceAt(x: number, z: number, y?: number): number;
  standAt?(x: number, z: number): number | null;
  /** Kerbs that are known now, and roads and points of the map. */
  streetFacts?(): StreetFacts;
  /** Above 0 where streets and pavements are laid over the terrain. */
  roadLiftAt?(x: number, z: number): number;
}
export interface WeatherPlayer {
  readonly mode: 'foot' | 'car';
  readonly cam: FollowCamera;
  readonly physics: { castRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, most: number, groups: number): number | null };
  readonly car: { forwardSpeed(): number; forward(): Vec3; profile: Pick<CarProfile, 'wheels' | 'wheelRadius'> } | null;
  getPosition(): Vec3;
  getHeading(): number;
  getSpeed(): number;
  /** From the driver's seat: 'seat', and the corners of his windscreen in the world. */
  viewNow?(): string | null;
  windscreen?(): readonly THREE.Vector3[] | null;
}

export interface WeatherOptions {
  look: Look;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  events: Events;
  save?: SaveService;
}

/** `?weather=<state>` in the address switches it on with that state; otherwise the switch decides. */
export function wantedWeather(search = globalThis.location?.search ?? '', on = isOn('weather')): 'off' | 'auto' | WeatherState {
  const v = new URLSearchParams(search).get('weather') as WeatherState | null;
  if (v && WEATHER_STATES.includes(v)) return v;
  return on ? 'auto' : 'off';
}

export function createWeather(o: WeatherOptions): Weather {
  const wanted = wantedWeather();
  return wanted === 'off' ? new NoWeather() : new LiveWeather(o, wanted);
}

/** Lying snow at full cover, metres. */
const SNOW_DEPTH = 0.08;
const gripTable = (v: WeatherValues): Record<SurfaceClass, number> =>
  Object.fromEntries(SURFACE_CLASSES.map((c) => [c, gripFactor(c, v)])) as Record<SurfaceClass, number>;

class LiveWeather implements Weather {
  readonly enabled = true;
  private sim = Object.assign(new WeatherSim(), { grows: isOn('puddlesGrow') });
  /** What this weather leaves on the vehicles (switch `vehicleGrime`). */
  private grime = new GrimeState();
  private cast: Forecast;
  /** Hours since midnight of the first day. */
  private hours = FIRST_HOUR;
  private clock: (() => number) | null = null;
  private start: CalendarStart = FIRST_DAY;
  private byHand = false;
  private dated: (day: number) => DatedSky | null = () => null;
  /** The player went to another day: weather that belongs to it is there when he arrives, the ground too. */
  private arrived = false;
  /** A race or job is running: its weather stays as it is, so that scores stay comparable. */
  private frozen = false;
  private light!: WeatherLight;
  private lens!: Lens;
  private shelter: Shelter;
  private hollows: Hollows | null = null;
  private falling = new Falling({ ...BUDGET.high });
  private puffs = new Puffs(200);
  private bolt = new Bolt();
  private world: WeatherWorld | null = null;
  private player: WeatherPlayer | null = null;
  private breathers: (() => readonly Vec3[]) | null = null;
  private audio: (() => { ctx: BaseAudioContext; effects: AudioNode } | null) | null = null;
  private thunders: { left: number; strike: Strike }[] = [];
  private bearing = 0;
  private jump = true;
  private pending = 0;
  private lastDraw = performance.now();
  private seconds = 0;
  private breath = 0;
  private spray = 0;
  private dense = isOn('tyreEffects');
  private flat = isOn('flatPuddles');
  private laid = isOn('streetWater');
  private sinceSave = 0;
  private quality: Quality | null = null;
  private leafSun = new THREE.Color();
  private leafFill = new THREE.Color();
  private covered = new Map<string, { at: number; dry: boolean }>();
  private toRoof = 0;

  constructor(private o: WeatherOptions, wanted: 'auto' | WeatherState) {
    this.cast = this.draws(1 + Math.floor(Math.random() * 1e6));
    this.shelter = new Shelter(o.renderer);
    wx.wxNoise.value = detailTexture();
    o.scene.add(this.falling.group, this.puffs.mesh, this.bolt.mesh, warmTwin(this.puffs.mesh), warmTwin(this.bolt.mesh, nowhere()));
    o.look.extend((parts) => {
      this.light = new WeatherLight(parts);
      this.lens = new Lens(parts.output, new THREE.Vector4());
      return {
        shader: weatherShader,
        shaderKey: shadingKey,
        before: (camera) => this.draw(parts, camera),
        dimSun: () => this.sim.now.sun < 0.1 && parts.base().day > 0.5,
      };
    });
    if (wanted !== 'auto') this.setWeather(wanted, { now: true });

    o.events.on('game.start', ({ fresh }) => {
      if (!fresh) return this.load();
      if (!this.start.mild || this.byHand) return;
      // broken cloud over roads that are still damp from the morning
      this.sim.set(this.cast.day(0).spells[0]!.state, true);
      this.sim.now.wet = 0.45;
      this.jump = true;
    });
    o.events.on('calendar.day', ({ jumped }) => (this.arrived ||= jumped));
    o.events.on('arcade.start', () => (this.frozen = true));
    o.events.on('arcade.close', () => (this.frozen = false));
    o.events.on('area.ready', () => this.shelter.refresh());
    warmLater('weather', () => (this.shelter.warm(), this.light.warm()));
    globalThis.addEventListener?.('keydown', (e) => {
      if (e.code !== 'F9' || e.repeat) return;
      e.preventDefault();
      const s = this.step(e.shiftKey ? -1 : 1);
      o.events.emit('toast', { text: `Wetter: ${STATES[s].label}`, seconds: 2 });
    });
  }

  // ---------------------------------------------------------------- state and forecast
  setWeather(state: WeatherState, o: { now?: boolean } = {}): void {
    this.byHand = true;
    this.turnTo(state, o.now ?? false);
  }

  release(): void {
    this.byHand = false;
  }

  step(direction: 1 | -1 = 1): WeatherState {
    const i = WEATHER_STATES.indexOf(this.sim.state);
    const state = WEATHER_STATES[(i + direction + WEATHER_STATES.length) % WEATHER_STATES.length]!;
    this.setWeather(state, { now: true });
    return state;
  }

  private turnTo(state: WeatherState, now: boolean): void {
    const was = this.sim.state;
    this.sim.set(state, now);
    this.jump ||= now;
    if (was === state && !now) return;
    this.o.events.emit('weather.changed', { state, label: STATES[state].label, now });
  }

  getWeather(): WeatherReport {
    const v = this.sim.now;
    const day = Math.floor(this.hours / 24);
    const f = this.cast.day(day);
    return {
      state: this.sim.state, label: STATES[this.sim.state].label, held: this.byHand,
      day, month: f.month, date: f.date, hour: this.hours - day * 24, season: f.season,
      temperature: v.temperature, rain: v.rain, snow: v.snow, wet: v.wet, puddles: v.puddles, snowCover: v.snowCover,
      visibility: this.seen(), wind: v.wind, windTo: (Math.atan2(WIND_DIR.x, -WIND_DIR.z) * 180) / Math.PI, sun: v.sun,
      snowDepth: v.snowCover * SNOW_DEPTH, grip: gripTable(v), night: this.night,
    };
  }

  /** Haze and ground fog together, at eye level. */
  private seen(): number {
    const v = this.sim.now;
    return 3 / (3 / v.visibility + (v.mist * v.mist * 3) / 130);
  }

  forecast(daysAhead = 0): ForecastDay & { text: string } {
    const n = Math.floor(this.hours / 24) + daysAhead;
    return { ...this.cast.day(n), text: this.cast.text(n) };
  }

  setClock(hours: (() => number) | null, start: CalendarStart = FIRST_DAY): void {
    this.clock = hours;
    this.start = start;
    this.cast = this.draws(this.cast.seed);
  }

  setDated(sky: (day: number) => DatedSky | null): void {
    this.dated = sky;
  }

  private draws(seed: number): Forecast {
    return new Forecast(seed, this.start, (day) => this.dated(day));
  }

  skip(hours: number): void {
    // in steps of a quarter of an hour: the ground gets wet, dries and thaws on the way
    for (let left = hours; left > 0; left -= 0.25) this.advance(Math.min(0.25, left) * HOUR);
    this.jump = true;
  }

  setSnowCover(cover: number): void {
    this.sim.setSnowCover(cover);
  }

  private advance(dt: number): void {
    this.hours = this.clock ? this.clock() : this.hours + dt / HOUR;
    this.sim.airTarget = this.cast.airAt(this.hours);
    this.sim.drying = this.start.mild && seasonOf(this.cast.day(this.hours / 24).month) === 'winter' ? MILD_DRYING : 1;
    if (!this.byHand && !this.frozen) {
      const due = this.cast.stateAt(this.hours);
      const now = this.arrived && this.dated(Math.floor(this.hours / 24)) !== null;
      if (now || due !== this.sim.state) this.turnTo(due, now);
    }
    this.arrived = false;
    for (let left = dt; left > 0; left -= 0.5) this.sim.step(Math.min(0.5, left));
    this.grime.step(dt, this.sim.now);
    showGrime(this.grime.now);
  }

  // ---------------------------------------------------------------- what others read
  grip(surface: SurfaceClass): number {
    return gripFactor(surface, this.sim.now);
  }

  gripAt(x: number, z: number, y?: number): number {
    const v = this.sim.now;
    if (!this.world || (v.wet < 0.01 && v.snowCover < 0.01)) return 1;
    if (this.dryAt(x, z, y)) return 1;
    return this.grip(SURFACE_CLASSES[this.world.surfaceAt(x, z, y)] ?? 'unknown');
  }

  poolAt(x: number, z: number, y?: number): number {
    const v = this.sim.now;
    const { world } = this;
    if (!world || v.snowCover > 0.4 || v.puddles < 0.01) return 0;
    const name = SURFACE_CLASSES[world.surfaceAt(x, z, y)] ?? 'unknown';
    const street = (world.roadLiftAt?.(x, z) ?? 0) > 0;
    if (!street && !HOLDS_WATER.has(name)) return 0;
    const depth = poolDepth({ x, z, full: this.sim.grows ? spread(v.puddles) : v.puddles, hollow: this.hollows?.depthAt(x, z) ?? 0, ...(street && this.laid && { laid: this.hollows?.depthAt(x, z, true) ?? 0 }), gutter: street && !this.laid && world.standAt ? gutter(toKerb(x, z, (a, b) => world.standAt!(a, b))) : 0, street, flat: this.flat });
    return depth > 0 && !this.dryAt(x, z, y) ? depth : 0;
  }

  /** Under a roof or a bridge, by the physics; remembered per square metre for a while. */
  private dryAt(x: number, z: number, y?: number): boolean {
    if (!this.player || !this.world) return false;
    const from = y ?? this.player.getPosition().y;
    const key = `${Math.round(x)}_${Math.round(z)}_${Math.round(from / 3)}`;
    const known = this.covered.get(key);
    if (known && this.seconds - known.at < 60) return known.dry;
    const dry = this.player.physics.castRay(x, from + 1.9, z, 0, 1, 0, 60, G_ROOF) !== null;
    if (this.covered.size > 800) this.covered.clear();
    this.covered.set(key, { at: this.seconds, dry });
    return dry;
  }

  sight(clear: number): number {
    return sightFactor(this.sim.now, this.seen(), clear) * clear;
  }

  people(): PeopleHint {
    return peopleHint(this.sim.now);
  }

  sound(): SoundWish {
    const at = this.player?.getPosition();
    const cls = at && this.world ? SURFACE_CLASSES[this.world.surfaceAt(at.x, at.z)] : 'asphalt';
    return soundWish(this.sim.now, {
      roof: !!at && this.dryAt(at.x, at.z, at.y),
      trees: cls === 'forest_floor',
      inCar: this.player?.mode === 'car',
      season: this.cast.day(this.hours / 24).season,
    });
  }

  attach(o: { world: WeatherWorld; player: WeatherPlayer }): void {
    this.world = o.world;
    this.player = o.player;
    const { streetFacts } = o.world;
    this.hollows = new Hollows(o.world.groundAt, isOn('streetWater') && streetFacts ? { fill: (s) => streetWater(s, streetFacts()), known: streetFacts } : null);
  }

  setBreathers(list: (() => readonly Vec3[]) | null): void {
    this.breathers = list;
  }

  setAudio(get: (() => { ctx: BaseAudioContext; effects: AudioNode } | null) | null): void {
    this.audio = get;
  }

  // ---------------------------------------------------------------- once per picture
  update(dt: number): void {
    if (dt <= 0) return;
    this.advance(dt);
    this.pending += dt;
    this.seconds += dt;
    for (const s of this.sim.strikes) {
      this.bearing = s.bearing;
      this.thunders.push({ left: s.delay, strike: s });
      this.bolt.strike(s, this.eye);
    }
    for (const t of this.thunders) t.left -= dt;
    for (const { strike } of this.thunders.filter((t) => t.left <= 0)) {
      this.o.events.emit('weather.thunder', { distance: strike.distance, bearing: strike.bearing });
      const a = this.audio?.();
      if (a) playThunder(a.ctx, a.effects, strike.distance);
    }
    this.thunders = this.thunders.filter((t) => t.left > 0);
    this.traces(dt);
    this.sinceSave += dt;
    if (this.sinceSave > SAVE_EVERY) {
      this.sinceSave = 0;
      this.o.save?.set('weather', { seed: this.cast.seed, hours: this.hours, byHand: this.byHand, sim: this.sim.save(), grime: this.grime.now });
    }
  }

  private load(): void {
    const d = this.o.save?.get('weather') as { seed?: number; hours?: number; byHand?: boolean; sim?: unknown; grime?: unknown } | null | undefined;
    if (!d || typeof d.seed !== 'number' || typeof d.hours !== 'number' || !Number.isFinite(d.hours) || !this.sim.load(d.sim)) return;
    this.cast = this.draws(d.seed);
    this.hours = Math.max(0, d.hours);
    this.byHand = d.byHand === true;
    this.grime.load(d.grime);
    this.jump = true;
  }

  /** Breath in the cold and spray behind the wheels. */
  private traces(dt: number): void {
    const p = this.player;
    if (!p) return;
    const v = this.sim.now;
    const wind = { x: WIND_DIR.x * v.wind, z: WIND_DIR.z * v.wind };
    if (v.temperature < 5) {
      this.breath -= dt * (1 + Math.min(1.5, p.mode === 'foot' ? p.getSpeed() / 4 : 0));
      if (this.breath <= 0) {
        this.breath = 2.6;
        const strength = smooth(5, -1, v.temperature) * 0.3;
        const eye = this.eye;
        const near = [...(this.breathers?.() ?? [])].filter((b) => Math.hypot(b.x - eye.x, b.z - eye.z) < 14).slice(0, 4);
        const own = p.getPosition();
        const h = p.getHeading();
        if (p.mode === 'foot' && !p.cam.firstPerson()) near.push({ x: own.x - Math.sin(h) * 0.16, y: own.y, z: own.z - Math.cos(h) * 0.16 });
        for (const b of near) {
          for (let i = 0; i < 4; i++) this.puffs.add({ x: b.x, y: b.y + 1.57, z: b.z }, [wind.x * 0.14 - Math.sin(h) * 0.45, 0.1 + i * 0.05, wind.z * 0.14 - Math.cos(h) * 0.45], 0.9 + i * 0.22, 0.05, 0.28 + i * 0.07, strength);
        }
      }
    }
    if (p.mode === 'car' && p.car && this.quality && BUDGET[this.quality].spray) {
      const speed = p.car.forwardSpeed();
      const water = Math.max(v.wet * (1 - v.snowCover), v.snowCover * 0.8);
      if (speed < 7 || water < 0.3) return;
      // with `tyreEffects` a dense, fine spray from the rear wheels themselves, thinner each
      const dense = this.dense;
      this.spray += dt * Math.min(dense ? 100 : 26, speed * (dense ? 4 : 1.3)) * water;
      const at = p.getPosition();
      if (this.spray >= 1 && this.dryAt(at.x, at.z)) this.spray = 0;
      const f = p.car.forward();
      while (this.spray >= 1) {
        this.spray--;
        const wheel = p.car.profile.wheels[Math.random() < 0.5 ? 2 : 3]!;
        const side = dense ? wheel.x : Math.random() < 0.5 ? -0.68 : 0.68;
        const behind = dense ? wheel.z + p.car.profile.wheelRadius : 1.75;
        this.puffs.add(
          { x: at.x - f.x * behind - f.z * side, y: at.y + 0.16, z: at.z - f.z * behind + f.x * side },
          [f.x * speed * 0.38 + (Math.random() - 0.5), 0.7 + Math.random() * 0.9, f.z * speed * 0.38 + (Math.random() - 0.5)],
          0.55 + Math.random() * 0.45, 0.2, 1.1 + speed * 0.035, Math.min(0.2, 0.05 + speed * 0.005) * water * (dense ? 0.75 : 1), dense,
        );
      }
    }
  }

  private eye = new THREE.Vector3();
  private drawn = false;
  /** What the picture shows: the weather itself, or on the way to it when it was set and did not come by itself. */
  private shown: WeatherValues | null = null;
  private from: WeatherValues | null = null;
  private left = 0;

  private seenNow(dt: number): WeatherValues {
    const to = this.sim.now;
    if (this.jump) {
      this.jump = false;
      this.from = this.drawn ? this.shown : null;
      this.left = SET_FADE;
    }
    if (!this.from) return (this.shown = { ...to });
    this.left -= dt;
    const k = smooth(0, SET_FADE, SET_FADE - this.left);
    const v = { ...to };
    for (const name of Object.keys(to) as (keyof WeatherValues)[]) v[name] = this.from[name] + (to[name] - this.from[name]) * k;
    v.visibility = 1 / (1 / this.from.visibility + (1 / to.visibility - 1 / this.from.visibility) * k); // haze is felt as density
    if (this.left <= 0) this.from = null;
    return (this.shown = v);
  }

  private night = false;

  /** Called by the look right before it draws; also while the game is held or paused. */
  private draw(parts: LookParts, camera: THREE.PerspectiveCamera): void {
    const real = parts.now();
    // the picture may run while the game stands: then only blending goes on
    const dt = this.pending;
    const blend = Math.max(dt, Math.min(0.1, (real - this.lastDraw) / 1000), 0);
    this.pending = 0;
    this.lastDraw = real;
    const v = this.seenNow(blend);
    this.night = parts.base().night > 0.5;
    this.eye.copy(camera.position);
    const q = this.o.look.quality;
    if (q !== this.quality) {
      this.quality = q;
      this.falling.setBudget(BUDGET[q]);
    }
    const budget = BUDGET[q];
    const ground = this.world?.groundAt(this.eye.x, this.eye.z) ?? this.eye.y - 1.7;
    this.light.update(v, this.sim.flash, this.bearing, this.eye, ground, blend, budget.bake, !this.drawn);
    this.drawn = true;

    const wet = v.wet > 0.003 || v.puddles > 0.003 || v.snowCover > 0.003;
    const falls = v.rain > 0.003 || v.snow > 0.003;
    wx.wxGround.value.set(v.wet, this.sim.grows ? spread(v.puddles) : v.puddles, v.snowCover, wet || falls ? 1 : 0);
    wx.wxAir.value.set(v.rain, v.snow, (wx.wxAir.value.z + dt) % 3600, v.wind);
    if (this.world && (wet || falls)) {
      this.shelter.update(this.eye, ground, this.world.group, this.world.vegetation, blend);
      if (v.puddles > 0 || v.rain > 0) this.hollows!.update(this.eye.x, this.eye.z);
    }

    // the last picture with the camera it was drawn from
    // puddles mirror it, and the river (switch `riverLook`), which does in dry weather too
    const byWater = river.at.value.w > 0;
    const picture = budget.mirror > 0 && (v.wet > 0.05 || byWater) ? parts.lastPicture() : null;
    river.mirror.value = picture && byWater ? 1 : 0;
    wx.wxPicture.value = picture ?? wx.wxNoise.value;
    wx.wxMirror.value = picture && v.wet > 0.05 ? budget.mirror : 0;
    wx.wxPictureMatrix.value.copy(parts.lastView() ?? this.lastView);
    this.lastView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    const wind = { x: WIND_DIR.x * v.wind, z: WIND_DIR.z * v.wind };
    const height = this.o.renderer.domElement.height || 1000;
    this.falling.update(camera, v.rain, v.snow, wind, dt, (2 * Math.tan((camera.fov * Math.PI) / 360)) / height);
    this.puffs.update(dt);
    this.bolt.update(dt, this.sim.flash);

    // plants: wind, and as much light through the leaves as there is sun and sky
    const force = 0.25 + 0.75 * Math.min(2.4, v.wind / WIND_NORMAL);
    vegetationUniforms.uWind.value.set(WIND_DIR.x * force, 0, WIND_DIR.z * force);
    this.leaves(parts);

    const p = this.player;
    const cab = !!p && p.mode === 'foot' && !!p.windscreen?.(); // of a train
    const behindGlass = !!p && (p.mode === 'car' || cab) && p.cam.firstPerson();
    this.toRoof = behindGlass && falls ? (this.dryAt(this.eye.x, this.eye.z, this.eye.y - 1.5) ? 0 : Math.max(v.rain * 1.15, v.snow * 0.4)) : 0;
    this.lens.update(Math.min(1, this.toRoof), v.rain, dt, camera.aspect, p?.mode === 'car' ? (p.car?.forwardSpeed() ?? 0) : 0, height);
    // from the driver's seat they sit on the windscreen, and none falls in the cabin
    const seat = behindGlass && (cab || p.viewNow?.() === 'seat') && !p.cam.behind;
    this.lens.onGlass(seat && this.toRoof > 0 ? (p.windscreen?.() ?? null) : null, camera, parts.depth());
    this.falling.clear.value = seat ? 1.1 : 0;
  }

  private lastView = new THREE.Matrix4();
  private leafSet = '';

  /** `World.setNight` sets the light in the crowns for day and night; the weather takes its share off. */
  private leaves(parts: LookParts): void {
    const v = this.shown ?? this.sim.now;
    const { day, dusk, night, sunShare } = parts.base();
    const u = vegetationUniforms;
    const own = `${u.uSunColor.value.r}|${u.uLeafFill.value.r}`;
    if (own !== this.leafSet) {
      this.leafSun.copy(u.uSunColor.value);
      this.leafFill.copy(u.uLeafFill.value);
    }
    const sun = Math.max(0.02, v.sun);
    u.uSunDir.value.copy(parts.sunDirection);
    const part = (share: number): number => day * share * sun + dusk * 0.05 + night * sun;
    u.uSunColor.value.copy(this.leafSun);
    u.uSunColor.value.r *= part(sunShare.r);
    u.uSunColor.value.g *= part(sunShare.g);
    u.uSunColor.value.b *= part(sunShare.b);
    u.uLeafFill.value.copy(this.leafFill).multiplyScalar((day + 0.25 * dusk) * (0.55 + 0.45 * v.sun - 0.25 * v.dense) + night);
    this.leafSet = `${u.uSunColor.value.r}|${u.uLeafFill.value.r}`;
  }

  debugState(): object {
    return {
      ...this.getWeather(), grime: { ...this.grime.now }, flash: this.sim.flash, thunders: this.thunders.length,
      shelter: this.shelter.stats, hollowsMs: this.hollows?.ms ?? 0, hollowsLongest: this.hollows?.longest ?? 0, bakes: this.light.bakes, lens: this.toRoof, today: dateOf(this.start, Math.floor(this.hours / 24)),
    };
  }
}

/** Grown ground lets the water in: no puddle is drawn there. */
const HOLDS_WATER = new Set<string>(['unknown', 'asphalt', 'paved', 'gravel', 'sports', 'soil']);

/** G_BUILDING of src/player/physics.ts: houses and bridges. */
const G_ROOF = 0x0002;

/** Weather switched off: always clear and dry. */
class NoWeather implements Weather {
  readonly enabled = false;
  private sim = new WeatherSim();
  private cast = new Forecast(1, FIRST_DAY);
  setWeather(): void {}
  release(): void {}
  getWeather(): WeatherReport {
    const v = this.sim.now;
    return { state: 'clear', label: STATES.clear.label, held: true, day: 0, ...FIRST_DAY, hour: FIRST_HOUR, season: 'winter', temperature: v.temperature, rain: 0, snow: 0, wet: 0, puddles: 0, snowCover: 0, visibility: v.visibility, wind: v.wind, windTo: 0, sun: 1, snowDepth: 0, grip: gripTable(v), night: false };
  }
  forecast(): ForecastDay & { text: string } {
    return { ...this.cast.day(0), text: this.cast.text(0) };
  }
  step(): WeatherState {
    return 'clear';
  }
  skip(): void {}
  setClock(): void {}
  setDated(): void {}
  setSnowCover(): void {}
  grip(): number {
    return 1;
  }
  gripAt(): number {
    return 1;
  }
  poolAt(): number {
    return 0;
  }
  sight(clear: number): number {
    return clear;
  }
  people(): PeopleHint {
    return peopleHint(this.sim.now);
  }
  sound(): SoundWish {
    return soundWish(this.sim.now, { roof: false, trees: false, inCar: false, season: 'winter' });
  }
  attach(): void {}
  setBreathers(): void {}
  setAudio(): void {}
  update(): void {}
  debugState(): object {
    return { enabled: false };
  }
}
