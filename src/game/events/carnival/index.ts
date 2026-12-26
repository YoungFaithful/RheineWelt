// Carnival (switch `carnival`): the opening on 11 November and the Monday parade, by the calendar. The town's side of it
// (places, way, units, texts, floats) is content of the region: content/carnival/ and content/events/.
import * as THREE from 'three';
import openingDef from '@region/content/carnival/opening.json';
import paradeDef from '@region/content/carnival/parade.json';
import { standing } from '../../../people/street';
import { warmUp } from '../../../world/night/dark';
import type { EventPart, EventRun } from '../../calendar';
import type { EventContext } from '..';
import { confetti } from '../shared/confetti';
import { Crowds, type Lot } from '../shared/crowd';
import { Workshop } from '../shared/paint';
import { COLUMN_MOVES, Parade, type Unit } from './column';
import { Floor } from './floor';
import { Kerbs } from './kerbs';
import { dice, Kit, type Keep, type Steps } from './kit';
import { Opening } from './opening';
import { PHOTO_COSTUMES, PHOTO_MOVES, PHOTO_WEAR } from './photo';
import { Route } from './route';
import { Solids } from './solids';
import { Speech } from './speech';
import { buildSquare } from './square';
import { Sweets } from './sweets';
import type { FloatDef } from './wagon';

const FLOATS = Object.values(import.meta.glob<FloatDef>('@region/content/carnival/floats/*.json', { eager: true, import: 'default' }));
/** Metres from the player at which things are built, and taken down again. */
const BUILD = 280;
const LEAVE = 520;
/** Milliseconds of one picture that go into building. */
const BUDGET = 4;
/** Metres round a parade or a packed square in which no car of the player's gets on. */
const CLEAR = 9;
/** Metres the column may be off its time before it is put right at once; before it hurries or dawdles a little. */
const JUMP = 25;
const SLACK = 6;
/** Seconds of catching that are paid as one. */
const PAY = 1.2;

export interface ShowOptions {
  /** Parade: how many metres of its way the head has gone. */
  head?: number;
  /** Nobody stands within `r` of [x, z]: where a picture is taken from. */
  keep?: Keep[];
  /** No balloons on strings, which hide what is behind them. */
  bare?: boolean;
  /** Finer bodies further out, for large pictures (`Crowds.detail`). */
  detail?: number;
  /** With everything of photo.ts: far too much for playing; [x, z] = the middle of what lies on the ground. */
  photo?: [number, number];
}
type What = 'opening' | 'parade';

export class Carnival implements EventPart {
  private kit: Kit | null = null;
  private made: Promise<Kit>;
  private what: What | null = null;
  private byHand = false;
  private steps: Steps | null = null;
  private pending = 0;

  private opening: Opening | null = null;
  private speech: Speech;

  readonly route = new Route(paradeDef.line);
  private floor: Floor;
  private column: Parade | null = null;
  private kerbs: { people: Kerbs; lot: Lot } | null = null;
  private solids: Solids;
  private sweets: Sweets | null = null;
  private head = 0;
  private caught = { all: 0, unpaid: 0, wait: 0, told: false };
  /** The last place where the player's car was in nobody's way. */
  private clear: { x: number; z: number; heading: number } | null = null;

  constructor(private c: EventContext) {
    const { front } = openingDef;
    this.floor = new Floor(c.world, this.route);
    this.solids = new Solids(c.player.physics);
    this.speech = new Speech(openingDef.speech, () => {
      const y = c.world.standAt(openingDef.pot.x, openingDef.pot.z) ?? 0;
      const [dx, dy, dz] = front.at.map((v, i) => front.look[i]! - v) as [number, number, number];
      return { x: front.at[0]!, y: y + front.at[1]!, z: front.at[2]!, heading: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), fov: front.fov };
    }, {
      events: c.events, camera: (pose) => c.player.setCamera(pose), up: () => (this.opening?.risen ?? 0) >= 1, cheer: () => this.opening?.cheer(),
    });
    c.actions.push((key) => this.action(key));
    this.made = Crowds.make(c.models.figures, { moves: { ...COLUMN_MOVES, ...PHOTO_MOVES }, costumes: PHOTO_COSTUMES, wear: PHOTO_WEAR }).then((crowds) => {
      const kit = new Kit(crowds, c.world, c.player, standing(c.player.physics));
      c.scene.add(kit.group);
      this.sweets = new Sweets(kit.letters, kit.paint);
      // every shader is there before the game begins
      const warm = new THREE.Group();
      const w = new Workshop(kit.letters);
      w.box(0.1, 0.1, 0.1, '#ffffff', [0, -900, 0]);
      warm.add(warmUp(w.mesh(kit.paint, 'warm')), warmUp(confetti(kit.paper, 1, [1, 1, 1], dice(3))), crowds.warm());
      this.sweets.mesh.count = 1;
      warm.add(warmUp(this.sweets.mesh));
      c.scene.add(warm);
      return (this.kit = kit);
    });
  }

  // ---------------------------------------------------------------- by the calendar

  begin(run: EventRun): void {
    this.byHand = false;
    this.what = run.event.id === openingDef.event ? 'opening' : 'parade';
    this.caught = { all: 0, unpaid: 0, wait: 0, told: false };
    this.clear = null;
    this.head = this.due(run);
  }

  update(dt: number, run: EventRun): void {
    if (this.byHand || !this.kit) return;
    this.pending += dt;
    this.build();
    this.bar(this.c.player.getPosition());
    if (this.what === 'opening') {
      this.opening?.update(dt, run.phase === 'after' || run.hour >= openingDef.up);
      if (run.phase === 'after' && run.hour > run.event.hours[1] + 0.2) this.speech.stop();
      this.speech.update(dt);
    } else {
      this.march(dt, run);
      this.parade(dt, run.phase === 'before');
    }
  }

  draw(): void {
    const { kit, c } = this;
    if (!kit || !this.what) return;
    if (this.what === 'parade' && this.column?.ready) {
      this.column.place(this.head, c.camera.position);
      this.kerbs?.people.follow(c.camera.position, this.kerbs.lot);
    }
    const p = c.player.getPosition();
    if (this.speech.watching) kit.crowds.aside({ x: openingDef.front.at[0]!, y: p.y, z: openingDef.front.at[2]! }, 2.2);
    else kit.crowds.aside(c.player.mode === 'foot' && !this.byHand ? p : null);
    kit.crowds.update(this.byHand ? 1 / 60 : this.pending, c.camera);
    this.pending = 0;
  }

  end(): void {
    this.speech.reset();
    this.takeDown();
    this.what = null;
  }

  /** Where the head should be now. */
  private due(run: EventRun): number {
    const from = this.route.near(paradeDef.start[0]!, paradeDef.start[1]!).metres;
    return from + paradeDef.metres * run.share + (run.phase === 'after' ? (run.hour - run.event.hours[1]) * 80 : 0);
  }

  private march(dt: number, run: EventRun): void {
    if (run.phase === 'before') return void (this.head = this.due(run));
    const speed = paradeDef.metres / (run.event.minutes * 60);
    this.head += speed * dt;
    // the clock counts whole minutes, the column does not
    const off = this.due(run) - this.head;
    if (run.phase === 'on') {
      if (Math.abs(off) > JUMP) this.head += off;
      else if (Math.abs(off) > SLACK) this.head += Math.sign(off) * speed * 0.2 * dt;
    }
  }

  /** A few milliseconds of building per picture, once the player is near; far away all of it goes. */
  private build(): void {
    const { kit, c } = this;
    const p = c.player.getPosition();
    const place = this.what === 'opening' ? openingDef.pot : paradeDef.square.desk;
    const far = this.what === 'opening' ? Math.hypot(p.x - place.x, p.z - place.z) : this.route.near(p.x, p.z).off;
    if (this.steps) {
      const from = performance.now();
      while (performance.now() - from < BUDGET) if (this.steps.next().done) {
        this.steps = null;
        this.built = true;
        break;
      }
      return;
    }
    if (!this.built && far < BUILD && [-30, 30].every((d) => c.world.isSolid(place.x + d, place.z - d) && c.world.isSolid(place.x + d, place.z + d))) this.steps = this.make(kit!);
    else if (this.built && far > LEAVE) this.takeDown();
  }
  private built = false;

  private *make(kit: Kit, o: ShowOptions = {}): Steps {
    if (this.what === 'opening') {
      this.opening = new Opening(kit);
      yield* this.opening.build(o);
      return;
    }
    const random = dice(4711);
    const column = new Parade(paradeDef.units as Unit[], FLOATS, { route: this.route, floor: this.floor, crowds: kit.crowds, letters: kit.letters, paint: kit.paint, random, fine: (o.detail ?? 1) > 1 });
    kit.group.add(column.group, this.sweets!.mesh);
    this.sweets!.mesh.visible = true;
    this.sweets!.mesh.onAfterRender = () => undefined;
    this.sweets!.clear();
    this.column = column;
    while (column.build()) yield;
    const { half, from, to } = paradeDef.square;
    const skip = [from, to].map(([x, z]) => this.route.near(x!, z!).metres) as [number, number];
    const people = new Kerbs(this.route, half - 0.6, skip, random, (x, z) => (this.c.world.isSolid(x, z) ? kit.room(x, z) : null), (x, z) => this.c.world.isSolid(x, z));
    yield* kit.crowds.sew(people.people);
    this.kerbs = { people, lot: kit.lot('kerbs', people.people) };
    yield;
    yield* buildSquare(kit, this.route, o);
  }

  private takeDown(): void {
    this.steps = null;
    this.built = false;
    this.sweets?.mesh.removeFromParent();
    this.sweets?.clear();
    this.solids.clear();
    this.column?.clear();
    this.kit?.clear();
    this.column = this.kerbs = this.opening = null;
  }

  // ---------------------------------------------------------------- the player

  private action(key: string): { hint: string; run: () => void } | null {
    if (this.speech.watching) return { hint: '', run: () => this.speech.next() };
    const { player } = this.c;
    if (this.what !== 'opening' || this.byHand || !this.opening?.ready || this.speech.done || player.mode !== 'foot' || player.flying) return null;
    const p = player.getPosition();
    if (Math.hypot(p.x - openingDef.pot.x, p.z - openingDef.pot.z) > openingDef.front.reach) return null;
    return { hint: `${key} – ${openingDef.text.watch}`, run: () => this.speech.start() };
  }

  /** Is it in the way of the crowd or the column? */
  private closed(x: number, z: number, by: number): boolean {
    const { crowd } = this.what === 'opening' ? openingDef : paradeDef.square;
    if (x > crowd.from[0]! - by && x < crowd.to[0]! + by && z > crowd.from[1]! - by && z < crowd.to[1]! + by) return true;
    return this.what === 'parade' && this.route.near(x, z).off < by;
  }

  /** In a car nobody gets in: a steward sends him back to where he was in nobody's way. */
  private bar(p: { x: number; y: number; z: number }): void {
    const { player, events } = this.c;
    if (player.mode !== 'car' || player.flying || player.inAircraft) return;
    if (!this.closed(p.x, p.z, CLEAR + 6)) this.clear = { x: p.x, z: p.z, heading: player.getHeading() };
    if (!this.closed(p.x, p.z, CLEAR)) return;
    const def = this.what === 'opening' ? openingDef : paradeDef;
    const to = this.clear ?? { x: def.carsTo.x, z: def.carsTo.z, heading: (-def.carsTo.to * Math.PI) / 180 + Math.PI };
    events.emit('screen.dip', {});
    player.teleport(to.x, to.z, to.heading + Math.PI);
    events.emit('toast', { text: def.text.steward, seconds: 6 });
  }

  private parade(dt: number, waits: boolean): void {
    const { column, sweets, c } = this;
    if (!column?.ready || !sweets) return;
    const p = c.player.getPosition();
    column.rest(waits);
    this.solids.update(column.solids(p));
    if (!waits) column.strew(dt, p, (x, y, z, vx, vy, vz) => {
      const t = (vy + Math.sqrt(vy * vy + 19.6 * 2)) / 9.8;
      sweets.toss(x, y, z, vx, vy, vz, c.world.roughStandAt(x + vx * t, z + vz * t, y) ?? y - 1.7);
    });
    const afoot = c.player.mode === 'foot' && !c.player.flying;
    const got = sweets.update(dt, afoot && this.caught.all < paradeDef.sweet.most ? p : null);
    const { text, sweet } = paradeDef;
    if (afoot && !this.caught.told && sweets.flying > 4 && this.route.near(p.x, p.z).off < 12) {
      this.caught.told = true;
      c.events.emit('toast', { text: text.first, seconds: 7 });
    }
    const n = got.air + got.ground;
    if (n) {
      const was = this.caught.all;
      this.caught.all += n;
      this.caught.unpaid += got.air * 2 + got.ground; // out of the air is worth double
      if (this.caught.all >= sweet.most) c.events.emit('toast', { text: text.full, seconds: 6 });
      else if (Math.floor(was / 25) < Math.floor(this.caught.all / 25)) c.events.emit('toast', { text: text.tally.replace('{n}', String(this.caught.all)), seconds: 3 });
    }
    this.caught.wait -= dt;
    if (this.caught.unpaid && this.caught.wait <= 0) {
      c.earn(this.caught.unpaid * sweet.cents, sweet.label);
      this.caught.unpaid = 0;
      this.caught.wait = PAY;
    }
  }

  // ---------------------------------------------------------------- by hand, for pictures and tests

  async show(what: What, o: ShowOptions = {}): Promise<unknown> {
    const kit = await this.made;
    this.takeDown();
    this.byHand = true;
    this.what = what;
    kit.crowds.detail = o.detail ?? 1;
    for (const step of this.make(kit, o)) void step;
    this.built = true;
    if (this.opening) this.opening.risen = 1;
    if (this.column) {
      const at = paradeDef.square.desk;
      this.head = o.head ?? this.route.near(at.x, at.z).metres;
      this.column.place(this.head, at);
      for (let i = 0; i < 200; i++) {
        this.column.strew(1 / 30, at, (x, y, z, vx, vy, vz) => this.sweets!.toss(x, y, z, vx, vy, vz, this.c.world.standAt(x, z) ?? 0));
        this.sweets!.update(1 / 30, null);
      }
      while (this.kerbs!.people.follow(this.c.camera.position, this.kerbs!.lot));
    }
    return this.state();
  }

  hide(): void {
    this.byHand = false;
    this.end();
  }

  state(): Record<string, unknown> {
    const { column } = this;
    return {
      what: this.what, built: this.built, building: !!this.steps, watching: this.speech.watching, heard: this.speech.done, risen: this.opening?.risen ?? null,
      head: Math.round(this.head * 10) / 10, route: this.route.length, column: column && { length: Math.round(column.length), ...column.count(), music: column.music.length },
      sweets: this.sweets?.flying ?? 0, caught: this.caught.all, floats: FLOATS.map((f) => f.id), weight: this.kit?.crowds.weight(),
    };
  }
}
