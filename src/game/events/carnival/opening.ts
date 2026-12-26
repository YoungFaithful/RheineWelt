// The opening of the season: the jester comes out of the mustard pot at eleven minutes past eleven.
import * as THREE from 'three';
import def from '@region/content/carnival/opening.json';
import { compassToHeading } from '../../../core/coords';
import { KINDS, type Lot, type Reveller } from '../shared/crowd';
import type { MoveName } from '../shared/crowd/moves';
import { dice, out, patch, type Keep, type Kit, type Place, type Steps } from './kit';
import { dressGround, dressOpening, dressPeople } from './photo';
import { buildLid, buildPot, buildStage, LID, POT, POT_FLOOR, STAGE } from './stage';

/** Metres the jester waits below, and seconds until he is up. */
const DOWN = 2.95;
const RISE = 5;
/** Seconds the square cheers after a good line. */
const CHEER = 3;
/** Metres round the pot in which everybody cheers. */
const NEAR = 24;

export class Opening {
  private lid: THREE.Mesh | null = null;
  private lot: Lot | null = null;
  private people: Reveller[] = [];
  private usual: string[] = [];
  private floor = 0;
  /** 0 = in the pot, 1 = up. */
  private up = 0;
  private cheers = 0;
  ready = false;

  constructor(private kit: Kit) {}

  static readonly place = def.pot;

  *build(o: { keep?: readonly Keep[]; bare?: boolean; photo?: readonly [number, number] } = {}): Steps {
    const { kit } = this;
    const { pot, stage, guards, jester, crowd, text } = def;
    const heading = compassToHeading(pot.to);
    const base = new THREE.Vector3(pot.x, kit.ground(pot.x, pot.z), pot.z);
    const w = kit.workshop();
    buildPot(w, text);
    kit.mesh(w, 'mustard pot', base, heading);
    yield;
    const l = kit.workshop();
    buildLid(l);
    this.lid = kit.mesh(l, 'lid', base, heading);
    const s = kit.workshop();
    buildStage(s, text);
    kit.mesh(s, 'stage', new THREE.Vector3(stage.x, kit.ground(stage.x, stage.z), stage.z), compassToHeading(stage.to));
    kit.garlands(def.garlands, base);
    yield;

    const random = dice(1111);
    this.floor = base.y + POT_FLOOR;
    const people: Reveller[] = [{ x: pot.x, z: pot.z, y: this.floor - DOWN, heading: compassToHeading(jester.to), kind: 'man_red', costume: 'jester', star: true, move: 'guard', size: 1.55, chance: 0.2 }];
    // the presenters and a few of the societies on the stage
    const front = compassToHeading(stage.to);
    for (let i = 0; i < 7; i++) people.push({ ...out(stage, front, -3 + i, -0.6 - (i % 2) * 0.5), y: kit.ground(stage.x, stage.z) + STAGE.high, heading: front, kind: KINDS[(i * 5) % KINDS.length]!, costume: i % 3 ? 'society' : 'corps', move: (['clap', 'wave', 'cheer'] as const)[i % 3]!, chance: random() });
    // the guards before the town hall, in blocks of one colour
    const look = compassToHeading(guards.to);
    for (let r = 0; r < guards.rows; r++) for (let f = 0; f < guards.wide / 0.66; f++) {
      const p = out(guards, look, -guards.wide / 2 + (f + (r % 2) * 0.5) * 0.66 + (random() - 0.5) * 0.15, -r * 0.8 + (random() - 0.5) * 0.15);
      const y = kit.room(p.x, p.z);
      if (y === null) continue;
      people.push({ ...p, y, heading: look, kind: KINDS[Math.floor(random() * KINDS.length)]!, costume: random() < 0.7 ? 'corps' : f % 14 < 7 ? 'guardBlue' : 'guardRed', move: random() < 0.6 ? 'idle' : random() < 0.5 ? 'clap' : 'wave', size: 0.95 + random() * 0.08, chance: f % 14 < 7 ? random() * 0.04 : random() * 0.07 + 0.146 });
    }
    yield;
    const taken = [
      patch(pot, [-POT.cart.wide / 2 - 0.5, POT.cart.wide / 2 + 0.5], [-POT.cart.deep / 2 - 0.6, POT.cart.deep / 2 + 0.5]),
      patch(stage, [-STAGE.wide / 2 - 0.6, STAGE.wide / 2 + 0.6], [-STAGE.deep / 2 - 0.8, STAGE.deep / 2 + 3]),
      patch(guards, [-guards.wide / 2 - 0.5, guards.wide / 2 + 0.5], [-guards.rows * 0.8 - 0.4, 6]),
    ];
    const masts: Place[] = o.photo ? [-1, 1].map((k) => ({ ...out(pot, heading, k * 5.1, 1.2), to: pot.to })) : [];
    for (const m of masts) taken.push(patch(m, [-0.8, 0.8], [-0.8, 0.8]));
    const packed = people.length;
    yield* kit.pack(people, random, crowd, taken, o.keep ?? [], (x, z) => Math.atan2(-(pot.x - x), -(pot.z - z)), ['cheer', 'cheer', 'wave', 'wave', 'clap', 'beer', 'idle', 'idle']);
    if (o.bare) for (const p of people) if (p.costume === 'balloons') p.costume = 'clown';
    if (o.photo) {
      dressPeople(people, packed, random);
      dressOpening(kit, pot, masts, random);
      dressGround(kit, { x: o.photo[0], z: o.photo[1] }, 24, 900, random);
    }
    yield* kit.crowds.sew(people);
    this.people = people;
    this.usual = people.map((p) => p.move);
    this.lot = kit.lot('square', people);
    kit.scraps(4500, [44, 12, 40], new THREE.Vector3(pot.x - 4, base.y, pot.z), random);
    kit.solid(pot, [-POT.cart.wide / 2, POT.cart.wide / 2], [-POT.cart.deep / 2, POT.cart.deep / 2], POT.cart.high + 2.6);
    kit.solid(stage, [-STAGE.wide / 2, STAGE.wide / 2], [-STAGE.deep / 2, STAGE.deep / 2], STAGE.high + 1.5);
    kit.harden();
    this.pose();
    this.ready = true;
  }

  /** How far he is out of the pot, for pictures and for whoever comes later. */
  set risen(v: number) {
    this.up = v;
    if (this.lot) this.pose();
  }
  get risen(): number {
    return this.up;
  }

  update(dt: number, open: boolean): void {
    if (!this.lot) return;
    if (open && this.up < 1) {
      if (!this.up) this.cheer(RISE + CHEER);
      this.up = Math.min(1, this.up + dt / RISE);
      this.pose();
    }
    if (this.cheers > 0 && (this.cheers -= dt) <= 0) this.act(null);
  }

  /** The square cheers. */
  cheer(seconds = CHEER): void {
    if (this.cheers <= 0) this.act('cheer');
    this.cheers = Math.max(this.cheers, seconds);
  }

  private act(move: MoveName | null): void {
    const { people, usual } = this;
    for (let i = 1; i < people.length; i++) {
      const p = people[i]!;
      if (Math.hypot(p.x - def.pot.x, p.z - def.pot.z) < NEAR) p.move = move && i % 5 ? move : usual[i]!;
    }
    this.lot!.moved();
  }

  private pose(): void {
    const jester = this.people[0]!;
    // the lid is off before his cap is there
    const [lid, body] = [Math.min(1, this.up / 0.35), Math.max(0, Math.min(1, (this.up - 0.25) / 0.75))];
    const soft = (t: number): number => t * t * (3 - 2 * t);
    jester.y = this.floor - DOWN * (1 - soft(body));
    jester.move = body > 0.7 ? 'speak' : 'guard';
    this.lot!.moved(0, 1);
    const k = soft(lid);
    const at = LID.shut.at.map((v, i) => v + (LID.open.at[i]! - v) * k);
    this.lid!.position.copy(new THREE.Vector3(at[0], at[1]! + Math.sin(k * Math.PI) * 0.7, at[2]).applyAxisAngle(new THREE.Vector3(0, 1, 0), compassToHeading(def.pot.to))).add(new THREE.Vector3(def.pot.x, this.floor - POT_FLOOR, def.pot.z));
    this.lid!.rotation.set(LID.open.tilt * k, compassToHeading(def.pot.to), 0, 'YXZ');
  }
}
