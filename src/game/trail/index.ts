// The downhill trail (switch `trail`, regions/<id>/docs/): a built line through the wood above Gerresheim, ridden on a
// bicycle or BMX against the clock, with points for the time in the air. The built parts come when the player is near and
// go when he leaves. A permanent place of the town, not a dated event.
import * as THREE from 'three';
import spec from '@region/content/trail/gerresheim.json';
import { prompt } from '../../core/actions';
import type { Events, GameEvents } from '../../core/events';
import type { SaveService } from '../../core/save';
import { isOn } from '../../core/switches';
import type { Player } from '../../player/player';
import type { Prompts } from '../../ui/prompts';
import { TwoWheeler } from '../../vehicles/two-wheeler';
import { clearStrip } from '../../world/clearings';
import { LAYER_DETAIL } from '../../world/look';
import { warmUp } from '../../world/night/dark';
import { setTrodden } from '../../world/vegetation/trodden';
import type { WeatherApi } from '../../world/weather';
import type { World } from '../../world/world';
import type { Action } from '../events';
import type { Closures } from '../events/closures';
import { Mark } from '../street/view';
import { buildTrail } from './build';
import { Course, extent, type TrailSpec } from './course';
import { trailMaterial } from './look';
import { TrailPlate } from './plate';
import { Rider } from './rider';
import { clock, keep, readOwn, table, Tally, type Scored } from './rules';

const TRAIL = spec as unknown as TrailSpec & typeof spec;
const ID = `trail ${TRAIL.id}`;
/** Metres from the line at which the built parts come, and at which they go. */
const COMES = 260;
const GOES = 330;
/** He starts here on the tower, metres along the line. */
const DECK = 2.9;
/** Metres round the mark in which E starts, and in which the card is shown. */
const REACH = { start: 5, card: 26, finish: 25 };
const COUNT = 3;
/** Real grip of the track, dry and muddy; seconds until he sits up again after a fall. */
const GRIP = { dry: 1, mud: 0.72 };
const UP_AGAIN = 1.9;
/** Metres beside the track at which a ride is given up. */
const LOST = 25;
/** Metres to each side without a tree where he flies: the widest crowns of the map reach 9 m. */
const FLIGHT = 9.6;
const CYCLES = ['bicycle', 'bmx'];

export interface TrailContext {
  scene: THREE.Scene;
  events: Events;
  root: HTMLElement;
  world: World;
  player: Player;
  save: SaveService;
  prompts: Prompts;
  weather: Pick<WeatherApi, 'getWeather'>;
  anisotropy: number;
  /** The footpath that runs into the trail is closed as long as the trail is there. */
  streets: Pick<Closures, 'close' | 'open'>;
  /** Something else has the player (a race, a job on the clock). */
  busy(): boolean;
  season(): 'spring' | 'summer' | 'autumn' | 'winter' | null;
}

/** Before the world is loaded: no tree on the line, no street furniture either. */
export function clearTrail(): { ax: number; az: number; bx: number; bz: number; r: number }[] {
  if (!isOn('trail')) return [];
  clearStrip(TRAIL.line, TRAIL.half + 2.4);
  // where he flies the crowns stand back as well
  const course = new Course(TRAIL, () => 0);
  for (const f of TRAIL.features) {
    if (f.kind !== 'table' && f.kind !== 'double') continue;
    const [from, to] = extent(f);
    clearStrip([from, (from + to) / 2, to].map((s) => course.at(s)).map((t) => [t.x, t.z]), FLIGHT);
  }
  return TRAIL.line.slice(1).map((b, i) => ({ ax: TRAIL.line[i]![0]!, az: TRAIL.line[i]![1]!, bx: b[0]!, bz: b[1]!, r: TRAIL.half + 2 }));
}

interface Standing {
  root: THREE.Group;
  course: Course;
  mark: Mark;
}

interface Ride {
  rider: Rider;
  bike: TwoWheeler;
  id: string;
  tally: Tally;
  /** Seconds until it goes. */
  count: number;
  /** Seconds since he fell, null = he rides. */
  down: number | null;
  grip: TwoWheeler['gripAt'];
  weather: TwoWheeler['weatherAt'];
  /** How often the machine was put somewhere by the game itself (src/player/car.ts). */
  recoveries: number;
}

export class Trail {
  private here: Standing | null = null;
  private ride: Ride | null = null;
  private plate: TrailPlate;
  private own: { points: number; time: number }[];
  private lent: string | null = null;
  /** Seconds the result stays. */
  private shown = 0;
  /** Behind the finish he brakes by himself: seconds that takes at most. */
  private rolls: { bike: TwoWheeler; left: number } | null = null;
  private card = false;
  private last: Scored | null = null;
  private material: THREE.Material;

  constructor(private c: TrailContext) {
    this.plate = new TrailPlate(c.root, c.prompts, c.events);
    this.own = readOwn(c.save.get('trail'));
    this.material = trailMaterial(c.world.night, c.anisotropy, TRAIL.board);
    // the shader is there before anybody comes near
    const speck = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3], ['aGlow', 1]] as const) speck.setAttribute(name, new THREE.Float32BufferAttribute(new Array<number>(size * 3).fill(0), size));
    c.scene.add(warmUp(new THREE.Mesh(speck, this.material)));
    c.events.on('input.device', () => (this.card = false)); // told again with the other signs
  }

  /** He rides, or waits for the start: the jumps are counted here and nowhere else. */
  get riding(): boolean {
    return this.ride !== null;
  }

  marks(): GameEvents['map.marks']['marks'] {
    const [x, z] = TRAIL.line[0]!;
    return [{ id: 'trail', kind: 'trail', name: TRAIL.name, x: x!, z: z! }];
  }

  /** Lying snow closes the trail; rain and autumn make mud of it. */
  private ground(): 'dry' | 'mud' | 'snow' {
    const w = this.c.weather.getWeather();
    if (w.snowCover > 0.3) return 'snow';
    return w.wet > 0.25 || this.c.season() === 'autumn' ? 'mud' : 'dry';
  }

  /** What E does here. */
  action(e: string): Action | null {
    const { here, c } = this;
    if (!here || this.ride || c.busy()) return null;
    const p = c.player.getPosition();
    const { mark, course } = here;
    const end = course.at(course.length - 6);
    const again = this.shown > 0 && Math.hypot(p.x - end.x, p.z - end.z) < REACH.finish + 15;
    if (!again && Math.hypot(p.x - mark.x, p.z - mark.z) > REACH.start) return null;
    if (this.ground() === 'snow') return { hint: `${e} – Strecke wegen Schnee gesperrt`, run: () => c.events.emit('toast', { text: 'Bei Schnee ist die Strecke gesperrt. Komm wieder, wenn er getaut ist.', seconds: 4 }) };
    const mine = c.player.mode === 'car' ? c.player.cars()[0]! : null;
    if (mine && !CYCLES.includes(mine.kind)) return { hint: `${e} – nur mit Fahrrad oder BMX`, run: () => c.events.emit('toast', { text: 'Hier geht es nur auf zwei Rädern ohne Motor. Zu Fuß bekommst du ein BMX vom Verein.', seconds: 4 }) };
    return { hint: `${e} – ${again ? 'noch einmal hinunter' : mine ? 'Abfahrt starten' : 'Abfahrt starten, BMX vom Verein'}`, run: () => this.begin() };
  }

  private begin(): void {
    const { here, c } = this;
    if (!here) return;
    this.letGo();
    const { player } = c;
    const s = here.course.at(DECK);
    if (player.mode !== 'car') {
      const old = player.cars().find((v) => v.id === this.lent);
      this.lent = old?.id ?? player.addCar('bmx', { x: here.mark.x, z: here.mark.z, heading: 0 }, 'trail-bmx', true);
      if (!player.enterCar(this.lent)) return;
    }
    const { id, car } = player.cars()[0]!;
    if (!(car instanceof TwoWheeler)) return;
    c.events.emit('screen.dip', {});
    this.plate.result(null);
    this.shown = 0;
    this.put(s.s);
    const rider = new Rider(car, here.course, c.world.standAt, DECK);
    rider.waits = true;
    rider.stick = () => player.input.weight();
    this.ride = { rider, bike: car, id, tally: new Tally(), count: COUNT, down: null, grip: car.gripAt, weather: car.weatherAt, recoveries: car.recoveries };
    car.skill = rider;
    this.last = null;
  }

  /** Upright on the track at `s`, looking down it. */
  private put(s: number): void {
    const { course } = this.here!;
    const t = course.at(s);
    this.c.player.teleport(t.x, t.z, Math.atan2(-t.dx, -t.dz), course.point(t, 0)[1]);
  }

  private stop(): void {
    const r = this.ride;
    if (!r) return;
    r.bike.skill = null;
    r.bike.gripAt = r.grip;
    r.bike.weatherAt = r.weather;
    this.ride = null;
    this.plate.running(null);
  }

  private letGo(): void {
    if (this.rolls) this.rolls.bike.skill = null;
    this.rolls = null;
  }

  /** After every physics step. */
  step(dt: number): void {
    if (this.rolls && ((this.rolls.left -= dt) <= 0 || this.rolls.bike.forwardSpeed() < 0.6 || this.c.player.mode !== 'car')) this.letGo();
    const { ride: r, here, c } = this;
    if (!r || !here) return;
    const { player } = c;
    if (r.down !== null) {
      r.tally.step(dt, 0);
      if ((r.down += dt) < UP_AGAIN) return;
      // back on behind what threw him, rolling already
      const under = TRAIL.features.map(extent).find(([a, b]) => r.rider.s >= a - 1 && r.rider.s <= b + 1);
      const s = Math.min(here.course.length - 8, (under ? under[1] : r.rider.s) + 1.5);
      if (!player.enterCar(r.id)) return this.stop();
      this.put(s);
      const t = here.course.at(s);
      r.bike.body.setLinvel({ x: t.dx * 3, y: 0, z: t.dz * 3 }, true);
      r.rider.s = s;
      r.rider.aloft = 0;
      r.down = null;
      r.recoveries = r.bike.recoveries;
      return;
    }
    if (r.count > 0) {
      const before = Math.ceil(r.count);
      r.count -= dt;
      const now = Math.ceil(r.count);
      if (now !== before) this.plate.say(now > 0 ? `${now}` : 'Los!', 'count', now > 0 ? 1.1 : 0.8);
      if (r.count <= 0) r.rider.waits = false;
    }
    // off the track and put on its wheels somewhere else: as after a fall
    if (r.bike.lying || r.bike.recoveries !== r.recoveries) return this.fell(r);
    if (player.mode !== 'car' || player.cars()[0]?.id !== r.id) return this.stop();
    if (r.count > 0) return;
    // set every step: tuning and weather set theirs as well
    const grip = this.ground() === 'mud' ? GRIP.mud : GRIP.dry;
    const on = Math.abs(r.rider.across) < here.course.half + 0.6;
    r.bike.gripAt = on ? () => grip : r.grip;
    r.bike.weatherAt = on ? () => 1 : r.weather; // the mud is the rain already
    r.tally.step(dt, r.rider.aloft > 0 ? 9 : Math.abs(r.bike.forwardSpeed()));
    const touch = r.rider.step(dt);
    if (touch) {
      if (touch.verdict === 'fall') {
        r.bike.fall();
        return this.fell(r); // counts it
      }
      const done = r.tally.land(touch.seconds, touch.verdict);
      if (done) {
        this.last = done;
        const air = `${touch.seconds.toFixed(1).replace('.', ',')} s Luft`;
        this.plate.say(touch.verdict === 'clean' ? `Sauber! ${air}  +${done.points}` : `Gewackelt. ${air}  +${done.points}`, touch.verdict === 'clean' ? 'clean' : 'rough', 1.6);
      }
    }
    if (Math.abs(r.rider.across) > LOST) {
      c.events.emit('toast', { text: 'Zu weit von der Strecke weg. Die Fahrt zählt nicht.', seconds: 4 });
      return this.stop();
    }
    if (r.rider.s >= here.course.length - 6 && Math.abs(r.rider.across) < 6) this.finish(r);
  }

  /** The player's own part throws him off and picks him up (src/player/player.ts); here he only loses the chain. */
  private fell(r: Ride): void {
    if (r.tally.time > 0) r.tally.fall();
    r.down = 0;
    r.rider.aloft = 0;
    this.plate.say('Abgeworfen! Kette weg.', 'fall', 1.8);
  }

  private finish(r: Ride): void {
    const { c } = this;
    const { tally } = r;
    const before = this.own[0]?.points ?? 0;
    const ride = { points: tally.total, time: Math.round(tally.time * 10) / 10 };
    this.own = keep(this.own, ride);
    c.save.set('trail', { own: this.own });
    this.stop();
    r.rider.waits = true;
    r.bike.skill = r.rider;
    this.rolls = { bike: r.bike, left: 5 };
    const comma = (n: number, d = 1): string => n.toFixed(d).replace('.', ',');
    this.plate.result({
      title: ride.points > before && before > 0 ? 'Neue Bestleistung' : 'Unten angekommen',
      points: ride.points,
      record: ride.points > before,
      lines: [
        `Zeit ${clock(tally.time)}, dafür ${tally.bonus} Punkte`,
        `${tally.jumps} Sprünge, davon ${tally.clean} sauber · ${comma(tally.air)} s in der Luft, längster ${comma(tally.longest)} s${tally.falls ? ` · ${tally.falls}× abgeworfen` : ''}`,
      ],
      table: table(TRAIL.locals, this.own, 'Du').slice(0, 8),
      keys: `${prompt('interact')} – noch einmal hinunter`,
    });
    this.shown = 20;
    c.events.emit('sound.play', { name: 'ui_confirm', gain: 0.6 });
  }

  /** Once per picture. */
  update(dt: number): void {
    const { c, ride } = this;
    const p = c.player.getPosition();
    if (!this.here) {
      if (this.away(p) < COMES && TRAIL.line.every(([x, z]) => c.world.isLoaded(x!, z!) && c.world.groundAt(x!, z!) !== null)) this.raise();
    } else if (this.away(p) > GOES || !TRAIL.line.every(([x, z]) => c.world.isLoaded(x!, z!))) this.strike();
    this.plate.update(dt);
    if (this.shown > 0 && (this.shown -= dt) <= 0) this.plate.result(null);
    const { here } = this;
    if (ride) this.plate.running({ points: ride.tally.points, extra: ride.rider.aloft > 0.15 ? ride.tally.running(ride.rider.aloft) : 0, time: ride.tally.time, factor: ride.tally.factor });
    const d = here ? Math.hypot(p.x - here.mark.x, p.z - here.mark.z) : Infinity;
    here?.mark.update(dt, p, !ride && !c.busy());
    const near = !ride && !c.busy() && d < REACH.card;
    if (near !== this.card) {
      this.card = near;
      const ground = this.ground();
      const state = ground === 'snow' ? 'Heute gesperrt: Schnee auf der Strecke.' : ground === 'mud' ? 'Heute matschig: Die Reifen greifen schlechter.' : null;
      this.plate.tell(near ? { name: TRAIL.name, text: [...TRAIL.text, ...(state ? [state] : [])], keys: c.player.input.device === 'pad' ? `${prompt('steer')} – lenken · in der Luft: vor – Nase runter, zurück – Nase hoch, zur Seite – quer stellen` : `${prompt('steer')} – lenken · in der Luft ${prompt('accelerate')} Nase runter, ${prompt('brake')} Nase hoch, ${prompt('steer')} quer stellen` } : null);
    }
  }

  private away(p: { x: number; z: number }): number {
    return Math.min(...TRAIL.line.map(([x, z]) => Math.hypot(x! - p.x, z! - p.z)));
  }

  private raise(): void {
    const { world, player, scene } = this.c;
    const { physics } = player;
    const course = new Course(TRAIL, world.groundAt);
    const mid = course.at(course.length / 2);
    const origin = { x: mid.x, y: mid.ground, z: mid.z };
    const { track, things, posts } = buildTrail(course, world.groundAt, origin);
    const root = new THREE.Group();
    root.name = ID;
    root.position.set(origin.x, origin.y, origin.z);
    for (const g of [track, things]) {
      const mesh = new THREE.Mesh(g, this.material);
      mesh.userData.shadow = 'both';
      mesh.layers.set(LAYER_DETAIL);
      root.add(mesh);
    }
    root.updateMatrixWorld(true);
    scene.add(root);
    const solid = course.solid(world.groundAt);
    world.raise(ID, solid);
    physics.openTile(ID);
    physics.addMesh(ID, { ...solid, kind: 'kerb' });
    physics.addObjects(ID, posts, []);
    setTrodden(ID, course.stations.filter((_, i) => i % 4 === 0).map((t) => ({ x: t.x, z: t.z, r: course.half + 0.5 })));
    // the bicycles of the town and the arrows of the way-finder go elsewhere
    const wide = course.half + 2.5;
    const corners = (at: number): number[][] => [-1, 1].map((k) => { const t = course.at(at); return [t.x - t.dz * k * wide, t.z + t.dx * k * wide]; });
    const areas: number[][] = [];
    for (let s = 0; s + 8 < course.length; s += 8) {
      const [[a, b], [e, f]] = [corners(s), corners(s + 8.5)] as [[number[], number[]], [number[], number[]]];
      areas.push([...a, ...b, ...f, ...e]);
    }
    this.c.streets.close(ID, { areas });
    // beside the tower, on the ground
    const s = course.at(1);
    const [x, z] = [s.x - s.dx * 4, s.z - s.dz * 4];
    this.here = { root, course, mark: new Mark(scene, x, world.standAt(x, z) ?? origin.y, z, 0x8fd14f, 2.6) };
  }

  private strike(): void {
    const { here, c } = this;
    if (!here) return;
    this.stop();
    this.letGo();
    c.streets.open(ID);
    here.mark.dispose();
    here.root.removeFromParent();
    here.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    c.world.raise(ID, null);
    c.player.physics.discard(c.player.physics.detachTile(ID));
    setTrodden(ID, []);
    if (this.lent && !(c.player.mode === 'car' && c.player.cars()[0]?.id === this.lent)) c.player.removeCar(this.lent);
    this.lent = null;
    this.here = null;
  }

  /** For tests and looks. */
  state(): Record<string, unknown> {
    const r = this.ride;
    return { here: this.here !== null, length: this.here?.course.length ?? null, mark: this.here && { x: this.here.mark.x, z: this.here.mark.z }, riding: r !== null, count: r?.count ?? null, s: r?.rider.s ?? null, across: r?.rider.across ?? null, aloft: r?.rider.aloft ?? null, down: r?.down ?? null, tally: r && { points: r.tally.points, time: r.tally.time, jumps: r.tally.jumps, clean: r.tally.clean, falls: r.tally.falls, factor: r.tally.factor }, last: this.last, own: this.own, ground: this.ground(), shown: this.shown };
  }
}

export const createTrail = (c: TrailContext): Trail | null => (isOn('trail') ? new Trail(c) : null);
