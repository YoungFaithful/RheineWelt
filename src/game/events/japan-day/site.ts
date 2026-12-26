// The Japan day by the river as it stands in the town: stage, stalls, lanterns, and the people, who by day look at the stage and
// in the evening line the railing and the steps. Shared by the drums and the fireworks: it stands as long as one of them runs.
// Heights and edges are asked of the ground when it is put up; nothing here knows how the bank is built.
import * as THREE from 'three';
import site from '@region/content/japan-day/site.json';
import { compassToHeading } from '../../../core/coords';
import { standing } from '../../../people/street';
import { G_BUILDING, G_GROUND, G_KERB } from '../../../player/physics';
import { lampLightMaterial } from '../../../world/dressing/materials';
import { dark } from '../../../world/night/dark';
import type { EventContext } from '..';
import { Crowds, type Lot, type Reveller } from '../shared/crowd';
import { Lettering, Workshop } from '../shared/paint';
import { BIG, buildBanner, buildDesk, buildStage, buildStall, DRUMMERS, Lanterns, lanternLine, STAGE, type Stall } from './build';
import { BY_DAY, BY_NIGHT, clothes, COSTUMES, KINDS, LEARNT, visitor, WEAR } from './folk';
import { lightUp, shineNow, shiningPaint, type Bulb } from './shine';

type XZ = readonly [number, number];
export type Hour = 'day' | 'night';
const POSTS: readonly { name: string; x: number; z: number; to: number; build(w: Workshop): void; bulbs: readonly Bulb[] }[] = [
  { name: 'japan day post', ...site.post, build: (w) => buildBanner(w, 'JAPANTAG', '#b3231d'), bulbs: [] },
  { name: 'firing desk', ...site.desk, build: buildDesk, bulbs: [{ at: [0, 1.5, 0.35], power: 0.5 }] },
];
/** Metres from the stage at which all of it is put up, and taken away again. */
const COMES = 900;
const GOES = 1100;
/** The sitting movement has the hips 0.47 m over the ground, as on a chair; on a step they are at its edge. */
const ON_STONE = -0.42;
/** Milliseconds of work in one picture while it is put up. */
const SLICE = 5;
const LANTERN = ['#ff5a26', '#ffd9a0', '#ff5a26', '#ff8f3a'] as const;

/** Numbers by chance that are the same every time. */
export function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
/** Points every `step` metres along a line. */
export function along(line: readonly XZ[], step: number): { x: number; z: number; /** Unit vector ahead. */ ax: number; az: number }[] {
  const out = [];
  let left = step / 2;
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ax, az] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    for (; left < long; left += step) out.push({ x: a[0] + ax * left, z: a[1] + az * left, ax, az });
    left -= long;
  }
  return out;
}
/** Into the frame of something at `at` that looks towards `heading`. */
export const placed = (at: { x: number; z: number }, heading: number, x: number, z: number): { x: number; z: number } => {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  return { x: at.x + x * c + z * s, z: at.z - x * s + z * c };
};

export class JapanDaySite {
  readonly group = new THREE.Group();
  crowds: Crowds | null = null;
  /** The people on the stage: first the drummer in the middle (the player's place), then the others, last the one at the big drum. */
  drummers: Lot | null = null;
  readonly stage = { ...site.stage, heading: compassToHeading(site.stage.to), y: 0 };
  /** Nobody stands within `r` of these: where the player or a camera is. */
  readonly keep: [number, number, number][] = [];
  private posted = new Map<(typeof POSTS)[number], THREE.Mesh>();
  /** Seconds since the last picture. */
  private passed = 0;
  private users = new Map<string, Hour>();
  private up: Hour | null = null;
  private rough = false;
  private work: Generator<void> | null = null;
  private letters = new Lettering();
  private paint = shiningPaint(this.letters);
  private pools: THREE.Material;
  private lots: Lot[] = [];
  private free: ReturnType<typeof standing>;

  constructor(private c: EventContext) {
    this.group.name = 'japan day';
    c.scene.add(this.group);
    this.pools = lampLightMaterial(c.world.night);
    this.free = standing(c.player.physics);
    // both materials are drawn once, far below the ground, so that no shader is built when the day begins
    for (const m of [this.paint, this.pools]) {
      const g = new THREE.PlaneGeometry(0.1, 0.1);
      for (const k of ['aShine', 'aFall', 'aSeed']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(4), 1));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12), 3));
      const mesh = new THREE.Mesh(g, m);
      mesh.position.y = -500;
      mesh.frustumCulled = false;
      mesh.onAfterRender = () => void (mesh.visible = false);
      c.scene.add(mesh);
    }
    void Crowds.make(c.models.figures, { kinds: KINDS, moves: LEARNT, costumes: COSTUMES, wear: WEAR }).then((crowds) => {
      this.crowds = crowds;
      const p = c.camera.position;
      const lot = crowds.lot('japan day, first look', [{ x: p.x, y: p.y - 6, z: p.z, heading: 0, kind: KINDS[0], costume: 'digicam', move: 'idle', chance: 0 }]);
      c.scene.add(lot.root);
      crowds.update(0, c.camera as THREE.PerspectiveCamera);
      setTimeout(() => lot.drop(), 1500);
    });
  }

  /** `who` needs the place for this part of the day; null = no longer. In the evening the evening's wish counts. */
  want(who: string, hour: Hour | null): void {
    if (hour) this.users.set(who, hour);
    else this.users.delete(who);
    if (!this.users.size) this.clear();
  }

  get standing(): boolean {
    return this.up !== null && !this.work;
  }

  /** Once per picture from every event that runs; the first of them does the work. */
  update(who: string, dt: number): void {
    const { crowds, c } = this;
    if (!crowds || this.users.keys().next().value !== who) return;
    const wants: Hour = [...this.users.values()].includes('night') ? 'night' : 'day';
    const eye = c.camera.position;
    const away = Math.hypot(eye.x - site.stage.x, eye.z - site.stage.z);
    if (this.up && away > GOES) this.clear();
    // seen from the other bank it was set down roughly: once more when the solid ground is there
    else if (this.up && this.rough && !this.work && this.solid(site.stage.x, site.stage.z) !== null) this.up = null;
    if (this.up !== wants && away < COMES && c.world.isLoaded(site.stage.x, site.stage.z)) {
      this.clear();
      this.up = wants;
      this.c.keepOff('japan day', site.apart[wants]);
      this.rough = this.solid(site.stage.x, site.stage.z) === null;
      this.work = this.build(wants);
    }
    if (this.work) {
      const end = performance.now() + SLICE;
      while (this.work && performance.now() < end) if (this.work.next().done) this.work = null;
    }
    this.passed += dt;
  }

  /** Right before each picture, when the camera has its place: who is in it, and the lanterns' light. */
  draw(who: string): void {
    if (this.users.keys().next().value !== who) return;
    shineNow();
    if (!this.up || !this.crowds) return;
    this.crowds.glow = 0.15 + 2 * dark.value;
    this.crowds.update(this.passed, this.c.camera as THREE.PerspectiveCamera);
    this.passed = 0;
  }

  /** What stands there on every day of the year: a post beside the place of the stage and the desk on the meadow. Put up when somebody comes near. */
  posts(): void {
    const { c } = this;
    const eye = c.camera.position;
    for (const p of POSTS) {
      const there = this.posted.get(p);
      if (there) {
        const far = Math.hypot(eye.x - p.x, eye.z - p.z);
        there.visible = far < 260;
        // the road in the tunnel is there before its roof is: asked again while somebody is near
        if (far < 60) there.position.y = this.y(p.x, p.z) ?? there.position.y;
        continue;
      }
      if (Math.hypot(eye.x - p.x, eye.z - p.z) > 120 || this.solid(p.x, p.z) === null) continue;
      const w = new Workshop(this.letters);
      p.build(w);
      const m = w.mesh(this.paint, p.name);
      lightUp(m.geometry, p.bulbs);
      m.position.set(p.x, this.y(p.x, p.z) ?? 30, p.z);
      m.rotation.y = compassToHeading(p.to);
      c.scene.add(m);
      this.posted.set(p, m);
    }
  }

  clear(): void {
    if (this.up) this.c.keepOff('japan day', null);
    this.work = null;
    for (const l of this.lots) l.drop();
    this.lots = [];
    this.drummers = null;
    for (const o of [...this.group.children]) {
      o.removeFromParent();
      o.traverse((m) => (m as THREE.Mesh).geometry?.dispose());
    }
    this.up = null;
  }

  state(): Record<string, unknown> {
    return { up: this.up, building: !!this.work, people: this.lots.reduce((n, l) => n + l.list.length, 0) };
  }

  /** What one stands on. The promenade lies on the roof of a tunnel, which only the solid world knows; that is there near the player only. */
  private y(x: number, z: number): number | null {
    const top = this.solid(x, z);
    return top !== null && top < 39.5 ? top : top === null ? this.c.world.standAt(x, z) : null;
  }
  private solid(x: number, z: number): number | null {
    const down = this.c.player.physics.castRay(x, 47, z, 0, -1, 0, 24, G_GROUND | G_BUILDING | G_KERB);
    return down === null ? null : 47 - down;
  }

  private mesh(w: Workshop, name: string, x: number, y: number, z: number, heading: number, bulbs: readonly Bulb[]): void {
    const m = w.mesh(this.paint, name);
    lightUp(m.geometry, bulbs);
    m.position.set(x, y, z);
    m.rotation.y = heading;
    this.group.add(m);
  }

  private *build(hour: Hour): Generator<void> {
    const random = dice(hour === 'day' ? 528 : 2300);
    const { stage } = this;
    stage.y = this.y(stage.x, stage.z) ?? 35;
    const s = new Workshop(this.letters);
    buildStage(s, site.text);
    this.mesh(s, 'drum stage', stage.x, stage.y, stage.z, stage.heading, [-4.5, -1.5, 1.5, 4.5].map((x) => ({ at: [x, STAGE.high + STAGE.top - 0.7, 0.9] as const, power: 7 })));
    yield;
    for (const [i, t] of site.stalls.entries()) {
      const y = this.y(t.x, t.z);
      if (y === null) continue;
      const w = new Workshop(this.letters);
      buildStall(w, t as unknown as Stall, i);
      this.mesh(w, 'stall', t.x, y, t.z, compassToHeading(t.to), [{ at: [-1.1, 2.0, 0.6], power: 0.8 }, { at: [1.1, 2.0, 0.6], power: 0.8 }]);
      yield;
    }
    yield* this.lanterns();
    const people: Reveller[] = [];
    if (hour === 'night') yield* this.evening(people, random);
    else yield* this.afternoon(people, random);
    yield;
    const lot = this.crowds!.lot('japan day crowd', people);
    this.lots.push(lot);
    this.group.add(lot.root);
    yield;
    this.troupe();
  }

  /** Lines of lanterns between poles, and the light they throw on the ground. */
  private *lanterns(): Generator<void> {
    const base = { x: site.stage.x, y: this.stage.y, z: site.stage.z };
    const w = new Workshop(this.letters);
    const l = new Lanterns();
    const pool: { p: number[]; fall: number[]; seed: number[] } = { p: [], fall: [], seed: [] };
    const bulbs: Bulb[] = [];
    for (const line of site.lanterns) {
      const poles = along(line as unknown as XZ[], 8).map(({ x, z }) => ({ x, z, y: this.y(x, z) })).filter((p) => p.y !== null) as { x: number; y: number; z: number }[];
      for (const [i, p] of poles.entries()) {
        const at = [p.x - base.x, p.y - base.y, p.z - base.z] as const;
        w.rod(at, [at[0], at[1] + 3.7, at[2]], 0.035, '#2a2a30', 6);
        l.add(at[0], at[1] + 3.95, at[2], 0.27, '#ff5a26');
        bulbs.push({ at: [at[0], at[1] + 3.6, at[2]], power: 0.7 });
        const next = poles[i + 1];
        if (next && Math.hypot(next.x - p.x, next.z - p.z) < 14 && Math.abs(next.y - p.y) < 2.5) lanternLine(w, l, [at[0], at[1] + 3.6, at[2]], [next.x - base.x, next.y - base.y + 3.6, next.z - base.z], LANTERN, 1.15, 0.45, 0.15);
        if (i % 3 === 1) {
          w.place(at[0] + 0.5, at[1], at[2]);
          buildBanner(w, i % 2 ? 'JAPANTAG' : 'TROMMELN', i % 2 ? '#b3231d' : '#24479a');
          w.place(0, 0, 0);
        }
        this.pool(pool, p.x, p.z, 4.2, (i * 0.37) % 0.4);
        yield;
      }
    }
    for (const t of site.stalls) {
      const h = compassToHeading(t.to);
      const p = placed(t, h, 0, -1.2);
      this.pool(pool, p.x, p.z, 3.6, 0.1);
      const y = (this.y(t.x, t.z) ?? base.y) - base.y;
      for (const x of [-1.9, -0.65, 0.65, 1.9]) {
        const q = placed(t, h, x, -0.5);
        l.add(q.x - base.x, y + 1.78, q.z - base.z, 0.13, x < 0 ? '#ff5a26' : '#ffd9a0');
      }
      yield;
    }
    this.mesh(w, 'lantern lines', base.x, base.y, base.z, 0, bulbs);
    const lit = l.mesh(this.paint);
    lit.position.set(base.x, base.y, base.z);
    this.group.add(lit);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pool.p, 3));
    g.setAttribute('aFall', new THREE.Float32BufferAttribute(pool.fall, 1));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(pool.seed, 1));
    const m = new THREE.Mesh(g, this.pools);
    m.name = 'lantern light';
    m.renderOrder = 2;
    m.userData.shadow = 'none';
    this.group.add(m);
  }

  /** A round patch of light that lies on the ground as it is there; it ends where the ground drops. */
  private pool(out: { p: number[]; fall: number[]; seed: number[] }, x: number, z: number, r: number, seed: number): void {
    const mid = this.y(x, z);
    if (mid === null) return;
    const [rings, spokes] = [4, 14];
    const at = (i: number, k: number): [number, number, number, number] => {
      const [far, a] = [(i / rings) * r, (k / spokes) * 2 * Math.PI];
      const [px, pz] = [x + Math.cos(a) * far, z + Math.sin(a) * far];
      const y = this.y(px, pz) ?? mid;
      return [px, Math.abs(y - mid) < 0.9 ? y + 0.03 : mid + 0.03, pz, Math.abs(y - mid) < 0.9 ? 1 - i / rings : 0];
    };
    const grid = Array.from({ length: rings + 1 }, (_, i) => Array.from({ length: spokes }, (_, k) => at(i, k)));
    const put = (v: readonly [number, number, number, number]): void => void (out.p.push(v[0], v[1], v[2]), out.fall.push(v[3]), out.seed.push(seed));
    for (let i = 0; i < rings; i++) for (let k = 0; k < spokes; k++) {
      const [a, b, c, d] = [grid[i]![k]!, grid[i + 1]![k]!, grid[i + 1]![(k + 1) % spokes]!, grid[i]![(k + 1) % spokes]!];
      if (i) put(a), put(d), put(c);
      put(a), put(c), put(b);
    }
  }

  /** Room for somebody there? Then his height. */
  private spot(x: number, z: number): number | null {
    const { c } = this;
    if (this.keep.some(([a, b, r]) => Math.hypot(a - x, b - z) < r)) return null;
    const me = c.player.getPosition();
    if (Math.hypot(me.x - x, me.z - z) < 1.1) return null;
    const y = this.y(x, z);
    return y !== null && this.free(x, z, y) ? y : null;
  }

  /** West to where the ground drops or a parapet rises: the edge towards the river. */
  private edge(x: number, z: number, to: XZ): { x: number; z: number } | null {
    const y = this.y(x, z);
    if (y === null) return null;
    for (let d = 0; d < 14; d += 0.25) {
      const h = this.y(x + to[0] * d, z + to[1] * d);
      if (h === null || y - h > 0.7 || h - y > 0.6) return { x: x + to[0] * (d - 0.25), z: z + to[1] * (d - 0.25) };
    }
    return null;
  }

  private *evening(out: Reveller[], random: () => number): Generator<void> {
    const towards = (x: number, z: number): number => Math.atan2(-(site.fireworks.x - x), -(site.fireworks.z - z));
    const add = (x: number, z: number, share: number, more: Partial<Reveller> = {}): boolean => {
      if (random() > share) return false;
      const y = this.spot(x, z);
      if (y === null) return false;
      const p = { x, y, z, heading: towards(x, z) + (random() - 0.5) * 0.5, ...visitor(BY_NIGHT, random), ...more };
      out.push(p);
      if (!more.move && random() < 0.035) {
        // a child on the shoulders
        Object.assign(p, { costume: 'visitor', move: 'carries', size: 1.03 });
        out.push({ ...p, y: y + 1.47, kind: random() < 0.5 ? 'teen_mo' : 'woman_pink', costume: clothes(random), move: 'riding', size: 0.56, chance: random(), pace: 1 });
      }
      return true;
    };
    // rows behind the edge of every terrace that looks at the river
    for (const { line, rows, share, front } of site.rails as { line: number[][]; rows: number; share: number; /** The line itself is the first row's edge. */ front?: boolean }[]) {
      for (const { x, z, ax, az } of along(line as unknown as XZ[], 0.6)) {
        const out_: XZ = [-az, ax];
        const e = front ? { x, z } : this.edge(x, z, out_);
        if (!e) continue;
        for (let r = 0; r < rows; r++) {
          const back = 0.55 + r * 0.72 + (random() - 0.5) * 0.24;
          const side = ((r % 2) - 0.5) * 0.3 + (random() - 0.5) * 0.22;
          add(e.x - out_[0] * back + ax * side, e.z - out_[1] * back + az * side, share * (1 - 0.62 * (r / rows) ** 1.5));
        }
        yield;
      }
    }
    // the wide steps: they sit side by side on the edge of every landing, feet on the step below
    for (const line of site.seats) for (const { x, z } of along(line as unknown as XZ[], 0.66)) {
      if (random() > 0.88) continue;
      const y = this.spot(x, z);
      if (y === null) continue;
      out.push({ x, z, y: y + ON_STONE, heading: towards(x, z) + (random() - 0.5) * 0.5, ...visitor(BY_NIGHT, random), move: random() < 0.75 ? 'sit' : 'sitClap', costume: clothes(random) });
      if (random() < 0.05) yield;
    }
    // blankets on the lower quay, and on the landing below the steps
    const w = new Workshop(this.letters);
    const base = { x: site.stage.x, y: this.stage.y, z: site.stage.z };
    for (const line of site.blankets) for (const [i, { x, z }] of along(line as unknown as XZ[], 3.4).entries()) {
      const y = this.y(x, z);
      if (y === null || random() < 0.15) continue;
      const turn = random() * 1.2;
      const cloth = ['#a33a30', '#3b5f8f', '#d8cfb8', '#4e7a52', '#8a4c78'][i % 5]!;
      w.box(2.0, 0.02, 1.6, cloth, [x - base.x, y - base.y + 0.02, z - base.z], [0, turn, 0]);
      for (let k = 0; k < 6; k++) w.box(2.0, 0.021, 0.07, '#efe7d4', [x - base.x + Math.sin(turn) * (k * 0.3 - 0.75), y - base.y + 0.021, z - base.z + Math.cos(turn) * (k * 0.3 - 0.75)], [0, turn, 0]);
      w.box(0.36, 0.26, 0.26, '#a87a45', [x - base.x + 0.2, y - base.y + 0.15, z - base.z], [0, turn + 0.4, 0]);
      const n = 2 + Math.floor(random() * 3);
      for (let k = 0; k < n; k++) add(x + 0.25 + (random() - 0.5) * 0.4, z - 0.75 + (k * 1.5) / Math.max(1, n - 1), 1, { move: 'floor', costume: clothes(random) });
      yield;
    }
    this.mesh(w, 'blankets', base.x, base.y, base.z, 0, []);
  }

  private *afternoon(out: Reveller[], random: () => number): Generator<void> {
    const { stage } = this;
    const { deep, wide } = site.square;
    // before the stage, shoulder to shoulder in front and looser behind
    for (let r = 0; r < deep / 0.74; r++) {
      const z = -2.6 - r * 0.74;
      const half = wide / 2 + r * 0.35;
      for (let x = -half + (r % 2) * 0.31; x < half; x += 0.62) {
        if (random() > 0.95 - 0.55 * (r * 0.74) / deep) continue;
        const p = placed(stage, stage.heading, x + (random() - 0.5) * 0.24, z + (random() - 0.5) * 0.26);
        const y = this.spot(p.x, p.z);
        if (y === null) continue;
        out.push({ ...p, y, heading: Math.atan2(-(stage.x - p.x), -(stage.z - p.z)) + (random() - 0.5) * 0.5, ...visitor(BY_DAY, random) });
      }
      yield;
    }
    // at the stalls, and strolling between them
    for (const t of site.stalls) {
      const h = compassToHeading(t.to);
      for (let i = 0; i < 9; i++) {
        const [x, z] = [(random() - 0.5) * 4.6, -0.9 - random() * random() * 5];
        const p = placed(t, h, x, z);
        const y = this.spot(p.x, p.z);
        if (y !== null) out.push({ ...p, y, heading: h + Math.PI + (random() - 0.5) * (1 - z * 0.5), ...visitor(BY_DAY, random), ...(random() < 0.8 && { move: 'idle' }) });
      }
      const keeper = placed(t, h, (random() - 0.5) * 2, 1.35);
      const y = this.y(keeper.x, keeper.z);
      if (y !== null) out.push({ ...keeper, y, heading: h, ...visitor(BY_DAY, random), costume: random() < 0.6 ? 'happi' : 'yukata', kind: 'woman_cardigan', move: 'idle' });
      yield;
    }
  }

  /** The drummers on the stage. */
  private troupe(): void {
    const { stage } = this;
    const kinds = ['man_sweater', 'woman_cardigan', 'teen_schulle', 'man_denim', 'woman_skirt', 'man_argyle', 'woman_leather'];
    const list: Reveller[] = DRUMMERS.map((d, i) => ({ ...placed(stage, stage.heading, d.x, d.z), y: stage.y + STAGE.high + d.y, heading: stage.heading, kind: kinds[i]!, costume: 'drummer', move: 'sticksUp', size: 1, pace: 0, chance: 0 }));
    list.push({ ...placed(stage, stage.heading, BIG.player.x, BIG.player.z), y: stage.y + STAGE.high + 0.45, heading: stage.heading + Math.PI, kind: 'man_jacket', costume: 'drummer', move: 'sticksUp', size: 1.02, pace: 0, chance: 0 });
    this.drummers = this.crowds!.lot('japan day drummers', list);
    this.lots.push(this.drummers);
    this.group.add(this.drummers.root);
  }
}

let shared: JapanDaySite | null = null;
/** One place for both events of the day. */
export const japanDaySite = (c: EventContext): JapanDaySite => (shared ??= new JapanDaySite(c));
