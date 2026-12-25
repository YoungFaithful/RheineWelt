// On foot in the water: wading, swimming, getting out again, getting tired. The terrain is the water's surface
// (there is no bed in the world data), so the walker goes along it as on land; how deep he stands in it, how fast he
// gets on and where the current takes him is worked out here. Nobody drowns: who has no strength left, or is
// carried to the end of the world, is washed ashore downstream.
import type { Bounds, GroundAt, Vec3 } from '../core/types';
import { WALKER, type WalkInput, type Walker } from '../player/walker';
import type { Water } from '../vehicles/water';
import { depthUnder } from './depth';

export const SWIM = {
  /** Chest height: from here on he swims, and back at `stand` he has the ground under his feet again. */
  from: 1.3,
  stand: 1.15,
  /** m/s through the water, calmly and with all he has. */
  calm: 1.3,
  hard: 2.0,
  /** Seconds his strength lasts, swimming so; and until he has it back, resting in the water or on land. */
  lastsCalm: 480,
  lastsHard: 80,
  back: 150,
  backDry: 25,
  /** From this share of it on he is told. */
  tired: 0.25,
  /** Highest quay wall with rungs in it, metres above the water; and what he pulls himself over without them. */
  rungs: 11,
  edge: 1.6,
};

export type Wet = 'dry' | 'wade' | 'swim';

export interface SwimmerWorld {
  water(): Water;
  groundAt: GroundAt;
  bounds(): Bounds;
  /** Is the ground there drawn as something to stand on (a jetty)? */
  firm(x: number, z: number): boolean;
}

/** Dry, fairly level ground with room for a person. */
export function shoreNear(w: Pick<SwimmerWorld, 'water' | 'groundAt' | 'bounds'>, from: { x: number; z: number }, fits: (x: number, z: number) => boolean, reach = 420): { x: number; z: number } | null {
  const water = w.water();
  const level = w.groundAt(from.x, from.z) ?? 0;
  const b = w.bounds();
  let best: { x: number; z: number; cost: number } | null = null;
  for (let r = 2; r <= reach && !(best && best.cost < r); r += r < 40 ? 2 : 5) {
    const n = Math.max(12, Math.round(r / 1.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const [x, z] = [from.x + Math.cos(a) * r, from.z + Math.sin(a) * r];
      if (x < b.x0 + 4 || x > b.x1 - 4 || z < b.z0 + 4 || z > b.z1 - 4 || water.at(x, z)) continue;
      const g = w.groundAt(x, z);
      if (g === null) continue;
      const level4 = ([[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]] as const).every(([dx, dz]) => {
        const h = w.groundAt(x + dx, z + dz);
        return h !== null && Math.abs(h - g) < 0.8;
      });
      // a low bank rather than the top of a high wall
      const cost = r + Math.max(0, g - level - 3) * 12;
      if (level4 && (!best || cost < best.cost) && fits(x, z)) best = { x, z, cost };
    }
  }
  return best && { x: best.x, z: best.z };
}

export class Swimmer {
  state: Wet = 'dry';
  /** Metres of water where he is. */
  depth = 0;
  /** 1 = fresh, 0 = he cannot any more. */
  strength = 1;
  /** Strokes since he began, and how hard he works, 0..1.5. */
  stroke = 0;
  effort = 0;
  /** Metres he was pushed under by a jump or a fall; comes up by itself. */
  under = 0;
  /** What just happened, for sounds and words; read once by `news()`. */
  private happened: ('splash' | 'tired' | 'ashore' | 'wall')[] = [];
  private warned = false;
  private told = false;
  private stuck = 0;
  private top: number | null = null;
  private climb: { path: Vec3[]; at: number; i: number } | null = null;
  private jumped = false;

  constructor(private w: SwimmerWorld) {}

  get swimming(): boolean {
    return this.state === 'swim';
  }

  get climbing(): boolean {
    return this.climb !== null;
  }

  news(): ('splash' | 'tired' | 'ashore' | 'wall')[] {
    return this.happened.splice(0);
  }

  /** He was put somewhere else, or sits in something. */
  reset(): void {
    this.climb = null;
    this.stuck = 0;
    this.top = null;
    this.under = 0;
    this.state = 'dry';
    this.depth = 0;
  }

  /** Metres of water at a point for somebody whose feet are at `y`; 0 on bridges, jetties and land. */
  depthFor(x: number, y: number, z: number): number {
    const g = this.w.groundAt(x, z);
    if (g === null || y > g + 0.5) return 0;
    return this.w.firm(x, z) ? 0 : depthUnder(this.w.water(), this.w.groundAt, x, z);
  }

  /** One fixed step, instead of `walker.fixedUpdate`. */
  step(walker: Walker, input: WalkInput, dt: number): void {
    const dry = { ...walker.safe };
    if (this.climb) return this.goUp(walker, dt);
    const at = walker.curr;
    if (!walker.grounded) this.top = Math.max(this.top ?? -Infinity, at.y);
    const before = this.state;
    this.depth = this.depthFor(at.x, at.y, at.z);
    this.state = this.depth >= (before === 'swim' ? SWIM.stand : SWIM.from) ? 'swim' : this.depth > 0.05 ? 'wade' : 'dry';
    if (walker.grounded || this.depth > 0) {
      const fell = (this.top ?? at.y) - at.y;
      if (this.swimming && fell > 0.6) {
        this.under = Math.min(2.2, 0.5 + fell * 0.16);
        this.happened.push('splash');
      }
      this.top = null;
    }
    this.under = Math.max(0, this.under - dt * (0.5 + this.under));

    if (!this.swimming) {
      this.strength = Math.min(1, this.strength + dt / (this.depth > 0.5 ? SWIM.back : SWIM.backDry));
      if (this.strength > 0.6) this.warned = false;
      this.effort = 0;
      const drag = Math.min(1, this.depth / SWIM.from);
      const flow = drag > 0.4 ? this.w.water().current(at.x, at.z) : { x: 0, z: 0 };
      // standing he holds on, up to the hips; deeper it pulls at him
      const pull = Math.max(0, drag - 0.4) * 0.6;
      walker.fixedUpdate({ ...input, pace: 1 - 0.68 * drag, jump: input.jump && drag < 0.5, drift: { x: flow.x * pull, z: flow.z * pull } }, dt);
      if (this.depth > 0.3) walker.safe = dry;
      if (this.depth > 0.05) this.atTheBank(walker, input, dt);
      else this.stuck = 0;
      this.jumped = input.jump;
      return;
    }

    const push = Math.min(1, Math.hypot(input.x, input.z));
    const hard = input.run && push > 0.1;
    this.effort += ((push > 0.1 ? (hard ? 1.5 : 1) : 0) - this.effort) * Math.min(1, dt * 4);
    this.stroke += dt * (0.55 + 0.45 * this.effort);
    this.strength = Math.max(0, Math.min(1, this.strength + (push > 0.1 ? -dt / (hard ? SWIM.lastsHard : SWIM.lastsCalm) : dt / SWIM.back)));
    if (this.strength < SWIM.tired && !this.warned) {
      this.warned = true;
      this.happened.push('tired');
    }
    const flow = this.w.water().current(at.x, at.z);
    const pace = (hard ? SWIM.hard : SWIM.calm) / (input.run ? WALKER.runSpeed * (input.runFactor ?? 1) : WALKER.walkSpeed);
    walker.fixedUpdate({ ...input, pace, jump: false, drift: flow, afloat: true }, dt);
    walker.safe = dry; // in the water is no place to come back to

    this.atTheBank(walker, input, dt);
    this.jumped = input.jump;
    if (this.strength <= 0 || this.atTheEnd(walker.curr, flow)) this.washAshore(walker);
  }

  /** At a wall: rungs up, with the jump key; over a low edge he pulls himself when he keeps swimming against it. */
  private atTheBank(walker: Walker, input: WalkInput, dt: number): void {
    const push = Math.min(1, Math.hypot(input.x, input.z));
    const pressed = input.jump && !this.jumped;
    const at = walker.curr;
    const bank = this.w.water().bank(at.x, at.z, 2.6);
    if (!bank || bank.distance < 0.01) return void (this.stuck = 0);
    const [nx, nz] = [(bank.x - at.x) / bank.distance, (bank.z - at.z) / bank.distance];
    const towards = push > 0.1 && (input.x * nx + input.z * nz) / push > 0.5;
    this.stuck = towards && walker.coveredSpeed(dt) < 0.35 ? this.stuck + dt : Math.max(0, this.stuck - dt);
    if (!pressed && this.stuck < 0.5) return;
    const up = this.overTheEdge(walker, bank, nx, nz);
    if (!up) return;
    const rise = up.y - at.y;
    if (pressed || rise <= SWIM.edge) {
      const edge = { x: bank.x - nx * 0.45, z: bank.z - nz * 0.45 };
      this.climb = { path: [{ ...at }, { x: edge.x, y: at.y, z: edge.z }, { x: edge.x, y: up.y, z: edge.z }, up], at: 0, i: 0 };
      this.stuck = 0;
      walker.heading = Math.atan2(-nx, -nz);
    } else if (!this.told) {
      this.told = true;
      this.happened.push('wall');
    }
  }

  private overTheEdge(walker: Walker, bank: { x: number; z: number }, nx: number, nz: number): Vec3 | null {
    const level = walker.curr.y;
    for (const d of [0.7, 1.2, 1.8, 2.5, 3.3, 4.2]) {
      const [x, z] = [bank.x + nx * d, bank.z + nz * d];
      const g = this.w.groundAt(x, z);
      if (g === null || this.w.water().at(x, z)) continue;
      const rise = g - level;
      if (rise > SWIM.rungs) return null;
      const beyond = this.w.groundAt(x + nx * 0.8, z + nz * 0.8);
      if (rise < 0.2 || beyond === null || beyond - g > 0.7) continue; // still on the slope of the wall
      if (walker.fits(x, z)) return { x, y: g, z };
    }
    return null;
  }

  private goUp(walker: Walker, dt: number): void {
    const c = this.climb!;
    const [a, b] = [c.path[c.i]!, c.path[c.i + 1]!];
    const way = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    c.at += dt * (c.i === 1 ? 1.5 : 1.8);
    const t = way < 0.01 ? 1 : Math.min(1, c.at / way);
    walker.carry({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
    this.under = 0;
    this.depth = Math.max(0, SWIM.from - (walker.curr.y - c.path[0]!.y));
    if (t < 1) return;
    c.i++;
    c.at = 0;
    if (c.i < c.path.length - 1) return;
    this.reset();
    walker.place(b.x, b.z);
  }

  /** The current takes him towards where the world ends. */
  private atTheEnd(p: Vec3, flow: { x: number; z: number }): boolean {
    const b = this.w.bounds();
    const v = Math.hypot(flow.x, flow.z);
    if (p.x < b.x0 + 4 || p.x > b.x1 - 4 || p.z < b.z0 + 4 || p.z > b.z1 - 4) return true;
    return v > 0.05 && this.w.groundAt(p.x + (flow.x / v) * 5, p.z + (flow.z / v) * 5) === null;
  }

  /** Where the river would leave him: a way downstream, then the nearest bank. */
  private washAshore(walker: Walker): void {
    let [x, z] = [walker.curr.x, walker.curr.z];
    const water = this.w.water();
    for (let i = 0; i < 25; i++) {
      const f = water.current(x, z);
      const v = Math.hypot(f.x, f.z);
      if (v < 0.05) break;
      const [nx, nz] = [x + (f.x / v) * 5, z + (f.z / v) * 5];
      if (!water.at(nx, nz) || this.w.groundAt(nx, nz) === null) break;
      [x, z] = [nx, nz];
    }
    const shore = shoreNear(this.w, { x, z }, (a, b) => walker.fits(a, b)) ?? walker.safe;
    this.reset();
    walker.place(shore.x, shore.z);
    walker.safe = { ...shore };
    this.strength = 0.5;
    this.warned = false;
    this.happened.push('ashore');
  }

  /** Where he can be let into the water beside a boat. */
  static floats(w: Pick<SwimmerWorld, 'water' | 'groundAt'>, x: number, z: number): boolean {
    return w.groundAt(x, z) !== null && w.water().depth(x, z) > 0.2;
  }
}
