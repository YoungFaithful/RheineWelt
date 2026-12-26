// Stunt jumps (switch `stuntJumps`): sees when the player's car really leaves the ground, slows time for a moment and looks
// from the side, shows how far it went, keeps the best jump of every place, and brings the car back before the ramp at the
// speed it had there. The same key goes back before a missed drift, and to the start of a race (src/game/street/).
import * as THREE from 'three';
import { prompt } from '../../../core/actions';
import type { Events, GameEvents } from '../../../core/events';
import type { SaveService } from '../../../core/save';
import { isOn } from '../../../core/switches';
import type { GroundAt, WorldApi } from '../../../core/types';
import type { Damage } from '../../../crash/rules';
import type { CarMoment } from '../../../player/car';
import { G_BARRIER, G_BUILDING, G_GROUND, G_KERB, G_OBJECT, G_WALL } from '../../../player/physics';
import type { Player } from '../../../player/player';
import type { Prompts } from '../../../ui/prompts';
import { kindOf } from '../../../vehicles/kinds';
import { hitSomething } from '../../blaulicht/rules';
import type { Street } from '..';
import { Lane } from './lane';
import { PLACES } from './places';
import { StuntPlate } from './plate';
import { enter, floorUnder, goesBack, JumpWatch, keyFor, placeOf, readRecords, SlideWatch, SlowMotion, STUNT, Trail, type Jump, type JumpEvent, type Place, type Records, type Step } from './rules';

interface Moment {
  car: CarMoment;
  damage: Damage | null;
  /** Takes back in a running race what came after this moment. */
  race: (() => void) | null;
}

interface Offer {
  kind: 'jump' | 'drift';
  moment: Moment;
  car: string;
  left: number;
}

/** Metres round the player in which a place shows its run-up. */
const SEEN = 420;
/** Metres beside the car, ahead of it at take-off and behind it at the end, and above it. */
const VIEW = { beside: 8.5, ahead: 5, behind: 1.5, above: 0.7, least: 4.5 };

export interface StuntsContext {
  scene: THREE.Scene;
  events: Events;
  root: HTMLElement;
  world: WorldApi;
  player: Player;
  save: SaveService;
  street: Street;
  prompts: Prompts;
  /** The marks on the maps have changed. */
  tellMarks(): void;
}

const metres = (m: number, digits = 1): string => `${m.toFixed(digits).replace('.', ',')} m`;

export class Stunts {
  private jumps = new JumpWatch();
  private slides = new SlideWatch();
  private trail = new Trail<Moment>();
  private slow: SlowMotion;
  private floorAt: GroundAt;
  private plate: StuntPlate;
  private lane: Lane;
  private records: Records = {};
  private offer: Offer | null = null;
  /** The moment before the slide that runs now. */
  private slide: Moment | null = null;
  private hit = false;
  private car = '';
  private recoveries = 0;
  private wasRacing = false;
  /** The side the camera goes to in this jump: 1 = right, −1 = left, 0 = stays behind; metres of room there. */
  private side = { way: 0, room: 0, length: 1 };
  private look = new THREE.PerspectiveCamera();
  private told = { place: '', wait: 0 };
  private driftTold = 0;
  private near: Place | null = null;
  private search = 0;
  /** The last jump, for the debug hook. */
  last: (Jump & { place: string; best: boolean }) | null = null;
  readonly calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private c: StuntsContext) {
    const { events, player } = c;
    this.slow = new SlowMotion(!this.calm);
    this.floorAt = floorUnder((x, y, z) => player.physics.castRay(x, y, z, 0, -1, 0, 500, G_GROUND | G_BUILDING | G_KERB), c.world.standAt);
    this.plate = new StuntPlate(c.root, c.prompts, events);
    this.lane = new Lane(c.scene, c.world.standAt);
    if (!this.calm) player.shot = (camera, car) => this.shoot(camera, car);
    player.input.onAction('again', () => this.again());
    events.on('vehicle.crash', (e) => (this.hit ||= hitSomething(e)));
    events.on('game.start', () => {
      this.records = readRecords((c.save.get('stunts') as { best?: unknown } | null)?.best);
      c.tellMarks();
    });
  }

  /** How fast time runs in this picture, 1 = as always. Asked once per picture with the real time. */
  pace(real: number): number {
    return this.slow.update(real, this.jumps.phase === 'jump' ? this.jumps.left : 0);
  }

  /** After every physics step. */
  step(dt: number): void {
    const { player, street } = this.c;
    const mine = player.mode === 'car' ? player.cars()[0] : null;
    const group = mine && kindOf(mine.kind).group;
    const racing = street.racing;
    if (racing !== this.wasRacing) {
      this.wasRacing = racing;
      this.forget();
    }
    if (!mine || group === 'boat' || group === 'air') {
      // thrown off a motorbike in the jump: the way back stays open
      if (this.jumps.phase !== 'ground') this.stop();
      return;
    }
    if (mine.id !== this.car) {
      this.car = mine.id;
      this.recoveries = mine.car.recoveries;
      this.forget();
    }
    const { car } = mine;
    const moved = car.recoveries !== this.recoveries;
    this.recoveries = car.recoveries;
    const [p, v] = [car.position(), car.body.linvel()];
    const wheels = car.wheelsOnGround();
    const s: Step = { x: p.x, y: p.y - car.rideHeight, z: p.z, vx: v.x, vy: v.y, vz: v.z, wheels, up: car.upY(), moved };
    if (moved) {
      this.trail.clear();
      this.slides.reset();
      this.hit = false;
    }
    this.trail.step(dt, () => (wheels >= 3 && !player.frozen ? { car: car.moment(), damage: car.damage, race: street.keep() } : null));
    const e = this.jumps.step(dt, s, this.floorAt);
    if (e) this.tell(e, s);
    // an arcade racer: a jump is lost by the driver's line, not because the nose drops in the air
    if (this.jumps.phase === 'jump' && group !== 'cycle' && group !== 'motorbike') car.square(this.jumps.square, dt);

    const slide = this.slides.step(dt, { slip: car.slipAngle(), speed: car.speed(), wheels, hit: this.hit });
    this.hit = false;
    if (slide === 'begin') this.slide = this.trail.back(STUNT.before.drift);
    else if (slide === 'missed' && goesBack('drift', isOn('againKey')) && this.slide && this.jumps.phase === 'ground') {
      this.offer = { kind: 'drift', moment: this.slide, car: this.car, left: STUNT.offer };
      const inRace = this.slide.race !== null;
      this.slide = null;
      if (inRace || this.driftTold <= 0) { // out in the streets now and then, the key works every time
        this.driftTold = 90;
        this.plate.put({ title: 'Drift verpatzt', again: `${prompt('again')} – zurück vor die Kurve`, look: 'bad', small: true }, 4, racing);
      }
    }
  }

  /** Once per picture, in the time of the game. */
  update(dt: number): void {
    const { player, street } = this.c;
    const me = player.getPosition();
    if (this.offer && (this.offer.left -= dt) <= 0) this.offer = null;
    this.driftTold -= dt;
    this.plate.update(dt);
    if ((this.search -= dt) <= 0) {
      this.search = 0.5;
      const at = (p: Place): number => Math.hypot(p.x - me.x, p.z - me.z);
      const best = PLACES.reduce<Place | null>((b, p) => (at(p) < SEEN && (!b || at(p) < at(b)) ? p : b), null);
      const start = best && Lane.start(best);
      const solid = (q: { x: number; z: number }): boolean => this.c.world.isSolid?.(q.x, q.z) ?? true;
      // drawn only once the ground under all of it is there
      this.near = best && start && solid(best) && solid(start) ? best : null;
      this.lane.show(this.near);
    }
    const shown = this.near !== null && !street.racing;
    this.lane.update(dt, me, shown);
    this.told.wait -= dt;
    if (this.near && shown && player.mode === 'car') {
      const start = Lane.start(this.near);
      if (Math.hypot(start.x - me.x, start.z - me.z) < 12 && (this.told.place !== this.near.id || this.told.wait <= 0)) {
        this.told = { place: this.near.id, wait: 60 };
        const best = this.records[this.near.id];
        this.c.events.emit('toast', { text: `Sprungstelle „${this.near.name}“: den Pfeilen nach, Vollgas.${best ? ` Deine Bestweite: ${metres(best.distance)}.` : ''}`, seconds: 5 });
      }
    }
  }

  marks(): GameEvents['map.marks']['marks'] {
    return PLACES.map((p) => ({ id: `sprung-${p.id}`, kind: 'jump', name: `Sprung: ${p.name}${this.records[p.id] ? ` · Bestweite ${metres(this.records[p.id]!.distance)}` : ''}`, ...Lane.start(p) }));
  }

  /** The "again" key. */
  again(): void {
    const { player, street } = this.c;
    // the plate of a race, and its countdown, freeze the input: there it is the race's key
    if (this.offer && !player.frozen && this.goBack(this.offer)) return;
    if (goesBack('race', isOn('againKey')) && street.again()) this.forget();
  }

  state(): Record<string, unknown> {
    return { phase: this.jumps.phase, left: this.jumps.left, pace: this.slow.pace, side: this.slow.side, offer: this.offer && { kind: this.offer.kind, left: this.offer.left, at: this.offer.moment.car.at, speed: Math.hypot(this.offer.moment.car.vel.x, this.offer.moment.car.vel.z) }, records: { ...this.records }, last: this.last, near: this.near?.id ?? null };
  }

  private forget(): void {
    this.trail.clear();
    this.offer = this.slide = null;
    this.slides.reset();
    this.stop();
  }

  private stop(): void {
    this.jumps.reset();
    this.slow.stop();
  }

  private goBack(o: Offer): boolean {
    const { player, events } = this.c;
    if (!player.rewind(o.car, o.moment.car)) return false;
    player.mendVehicle(o.moment.damage); // the dents of the try go with it
    o.moment.race?.();
    o.left = STUNT.offer;
    this.stop();
    this.trail.clear();
    this.slides.reset();
    this.plate.hide();
    events.emit('screen.dip', {});
    return true;
  }

  private tell(e: JumpEvent, s: Step): void {
    const { street, events, save } = this.c;
    if (e.kind === 'up') {
      const moment = this.trail.back(STUNT.before.jump);
      if (moment && goesBack('jump', isOn('againKey'))) this.offer = { kind: 'jump', moment, car: this.car, left: STUNT.offer };
      this.pickSide(s, e.left);
      this.slow.begin();
    } else if (e.kind === 'off') this.stop();
    else if (e.kind === 'done') {
      const { jump } = e;
      const key = keyFor(jump, PLACES, this.records);
      const { best, before } = enter(this.records, key, jump);
      this.last = { ...jump, place: key, best };
      if (best) {
        save.set('stunts', { best: this.records });
        this.c.tellMarks();
      }
      const name = placeOf(jump, PLACES)?.name;
      const where = name ? `„${name}“` : 'hier';
      const line = !jump.clean ? 'Nicht auf den Rädern geblieben: zählt nicht.' : best ? (before === null ? `Erste Weite ${where}` : `Neue Bestweite ${where} (bisher ${metres(before)})`) : `Bestweite ${where}: ${metres(before!)}`;
      this.plate.put({ title: metres(jump.distance), more: `${jump.time.toFixed(1).replace('.', ',')} s in der Luft · ${metres(jump.height)} hoch`, best: line, ...(this.offer && { again: `${prompt('again')} – nochmal` }), look: !jump.clean ? 'bad' : best && before !== null ? 'record' : '' }, 6, street.racing);
      events.emit('stunt.jump', { place: key, distance: jump.distance, time: jump.time, height: jump.height, clean: jump.clean, best });
    }
  }

  // ---------------------------------------------------------------- the side view
  private pickSide(s: Step, length: number): void {
    const v = Math.hypot(s.vx, s.vz) || 1;
    const [rx, rz] = [-s.vz / v, s.vx / v];
    const { physics } = this.c.player;
    const room = (way: number): number => physics.castRay(s.x, s.y + 1.4, s.z, rx * way, 0, rz * way, VIEW.beside + 2, G_BUILDING | G_WALL | G_BARRIER | G_OBJECT) ?? VIEW.beside + 2;
    const [r, l] = [room(1), room(-1)];
    const way = r >= l ? 1 : -1;
    const most = Math.min(VIEW.beside, Math.max(r, l) - 1);
    this.side = { way: most < VIEW.least ? 0 : way, room: most, length };
  }

  /** Moves the camera from its place behind the car to one beside it, as far as `slow.side` says. */
  private shoot(camera: THREE.PerspectiveCamera, car: THREE.Vector3): void {
    const { way, room, length } = this.side;
    if (this.slow.side <= 0 || !way) return;
    const v = this.c.player.car!.body.linvel();
    const speed = Math.hypot(v.x, v.z);
    if (speed < 1) return;
    const [fx, fz] = [v.x / speed, v.z / speed];
    const done = 1 - Math.min(1, this.jumps.left / Math.max(0.1, length));
    const along = VIEW.ahead - (VIEW.ahead + VIEW.behind) * done;
    const [x, z] = [car.x - fz * way * room + fx * along, car.z + fx * way * room + fz * along];
    const floor = this.c.world.standAt(x, z, car.y + 2) ?? car.y;
    const to = this.look;
    to.position.set(x, Math.max(car.y + VIEW.above, floor + 1.1), z);
    to.lookAt(car.x + fx * 0.8, car.y + 0.7, car.z + fz * 0.8);
    const k = this.slow.side ** 2 * (3 - 2 * this.slow.side);
    camera.position.lerp(to.position, k);
    camera.quaternion.slerp(to.quaternion, k);
  }
}

/** Null while the switch is off, or without the free-roam game. */
export function createStunts(c: Omit<StuntsContext, 'street'> & { street: Street | null }): Stunts | null {
  return isOn('stuntJumps') && c.street ? new Stunts({ ...c, street: c.street }) : null;
}
