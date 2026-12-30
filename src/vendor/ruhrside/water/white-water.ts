// Spray, splashes and wake as things to draw, from ruhrside.com (see ../README.md). All of them stand in world coordinates
// and are made once. `heading` is theirs: ahead = (sin, cos) of it, which is the game's own plus half a turn.
import * as THREE from 'three';
import { clamp, halfAt, near, splashOf, waves, type Drive, type Hull, type SplashThing, type SplashWay } from './hulls';
import { sprayMaterial, wakeMaterial } from './look';
import { SPLASH_HEAD, SPLASH_PLACE, SPRAY_HEAD, SPRAY_PLACE, WAKE_PLACE } from './shaders';

type Field = readonly [name: string, size: number];
const PART = { surface: 0, crown: 1, core: 2, drop: 3, mist: 4 };
const wide = (f: readonly Field[]): number => f.reduce((n, [, size]) => n + size, 0);
const declared = (f: readonly Field[]): string => ['attribute float aPart;', 'attribute vec4 aRnd;', ...f.map(([n, size]) => `attribute ${size > 1 ? `vec${size}` : 'float'} ${n};`)].join('\n') + '\n';

/** The points all instances share. */
class Points {
  private at: number[] = [];
  private part: number[] = [];
  private rnd: number[] = [];
  private faces: number[] = [];

  /** A net of `rows` by `columns`; `place` gives x and y at 0 … 1 along both. */
  net([rows, columns]: readonly [number, number], part: number, place: (row: number, column: number) => readonly [number, number]): this {
    const first = this.part.length;
    for (let a = 0; a <= rows; a++) {
      for (let o = 0; o <= columns; o++) {
        this.point(...place(a / rows, o / columns), 0, part);
        if (!a || !o) continue;
        const e = first + a * (columns + 1) + o;
        const n = e - columns - 1;
        this.faces.push(n - 1, n, e, n - 1, e, e - 1);
      }
    }
    return this;
  }

  cards(many: number, part: number): this {
    for (let n = 0; n < many; n++) {
      const first = this.part.length;
      const rnd = [0.7549, 0.5698, 0.3819, 0.2361].map((e) => ((n + 1) * (e + 1e-4 * part)) % 1);
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) this.point(x, y, n / many, part, rnd);
      this.faces.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    return this;
  }

  private point(x: number, y: number, z: number, part: number, rnd: number[] = [0, 0, 0, 0]): void {
    this.at.push(x, y, z);
    this.part.push(part);
    this.rnd.push(...rnd);
  }

  with(fields: readonly Field[], data: THREE.InstancedInterleavedBuffer): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.at.length).fill(0.577), 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setAttribute('aRnd', new THREE.Float32BufferAttribute(this.rnd, 4));
    g.setIndex(this.faces);
    laid(g, fields, data);
    g.instanceCount = 1;
    return g;
  }
}

function laid(g: THREE.InstancedBufferGeometry, fields: readonly Field[], data: THREE.InstancedInterleavedBuffer, from = 0): number {
  let at = from;
  for (const [name, size] of fields) {
    g.setAttribute(name, new THREE.InterleavedBufferAttribute(data, size, at));
    at += size;
  }
  return at;
}

const instances = (many: number, size: number, fill = 0): THREE.InstancedInterleavedBuffer => {
  const b = new THREE.InstancedInterleavedBuffer(new Float32Array(many * size).fill(fill), size);
  b.setUsage(THREE.DynamicDrawUsage);
  return b;
};

function inTheWorld(name: string, g: THREE.BufferGeometry, m: THREE.Material, order: number): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = order;
  mesh.visible = false;
  mesh.userData.shadow = 'receive';
  return mesh;
}

/** Width of one pixel a metre away, metres, a little more. */
export const pixelSize = (fov: number, pixels: number): number => (Math.tan((fov * Math.PI) / 360) / Math.max(1, pixels)) * 1.1;

/** A hull as it lies now. */
export interface UnderWay {
  hull: Hull;
  drive: Drive;
  x: number;
  /** The water's level. */
  y: number;
  z: number;
  heading: number;
  /** m/s ahead through the water, radians per second to the left, 0 … 1 of the engine. */
  v: number;
  omega: number;
  power: number;
}

// ------------------------------------------------------------------ beside the hull
const HULLS = 6;
/** Metres from the eye. */
const SPRAY_SEEN = 220;
const LEAST = 0.05;
const SPRAY: readonly Field[] = [['aBoat', 4], ['aGoes', 4], ['aThrow', 4], ['aHull', 4], ['aBlunt', 1], ['aProp', 4]];

export class Spray {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private data = instances(HULLS, wide(SPRAY));
  private n = 0;
  private uniforms = { uNow: { value: 0 }, uPx: { value: 0.001 } };

  constructor() {
    const p = new Points();
    for (const side of [-1, 1]) p.net([16, 26], PART.crown, (row, column) => [side * (1 + column ** 1.3), row]);
    const g = p.cards(26, PART.mist).cards(3000, PART.drop).with(SPRAY, this.data);
    this.mesh = inTheWorld('spray', g, sprayMaterial('spray', this.uniforms, declared(SPRAY) + SPRAY_HEAD, SPRAY_PLACE), 4) as Spray['mesh'];
  }

  start(): void {
    this.n = 0;
  }

  add(b: UnderWay, eye: { x: number; z: number }): void {
    if (this.n >= HULLS || !(b.v > 1) || Math.hypot(b.x - eye.x, b.z - eye.z) > SPRAY_SEEN) return;
    const { hull } = b;
    const o = waves(hull, b.drive, b.v, b.power);
    const churn = o.churn * Math.min(1, b.v / 5);
    if (o.spray < LEAST && churn < LEAST) return;
    const long = (o.root + hull.L / 2) * (o.planes > 0.5 ? 0.85 : 0.45);
    this.data.array.set([
      b.x, b.y, b.z, b.heading,
      b.v, b.omega, o.high, 0.4,
      o.up, o.out, o.spray, long,
      o.root, halfAt(hull, o.root), halfAt(hull, o.root - long), halfAt(hull, -hull.L / 2),
      hull.blunt,
      -hull.L / 2 - hull.aft * 0.8, o.jet, churn, hull.B * 0.14,
    ], this.n++ * wide(SPRAY));
  }

  done(dt: number, pixel: number): void {
    this.uniforms.uNow.value = (this.uniforms.uNow.value + dt) % 600;
    this.uniforms.uPx.value = pixel;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.mesh.geometry.instanceCount = this.n;
    this.data.clearUpdateRanges();
    this.data.addUpdateRange(0, this.n * wide(SPRAY));
    this.data.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ something falls in
const SPLASHES = 8;
const SPLASH: readonly Field[] = [['aAt', 4], ['aCrown', 4], ['aCore', 4], ['aFoam', 4], ['aGoes', 4]];

export class Splashes {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private data: THREE.InstancedInterleavedBuffer;
  private until: Float32Array;
  private now = 0;
  private uniforms = { uNow: { value: 0 }, uPx: { value: 0.001 } };

  constructor(private o: { most: number; drops: number; mist: number; name: string } = { most: SPLASHES, drops: 4200, mist: 16, name: 'splash' }) {
    this.data = instances(o.most, wide(SPLASH), -1000);
    this.until = new Float32Array(o.most);
    const swap = (a: number, b: number): readonly [number, number] => [b, a];
    const g = new Points()
      .net([18, 40], PART.surface, (row, column) => [row ** 1.3, column])
      .net([12, 18], PART.core, swap)
      .net([12, 56], PART.crown, swap)
      .cards(o.mist, PART.mist)
      .cards(o.drops, PART.drop)
      .with(SPLASH, this.data);
    this.mesh = inTheWorld(o.name, g, sprayMaterial('splash', this.uniforms, declared(SPLASH) + SPLASH_HEAD, SPLASH_PLACE), 4) as Splashes['mesh'];
  }

  /** `flow`: the current there, m/s; `goes`: how the thing moved over the water. */
  add(at: { x: number; y: number; z: number }, speed: number, what: SplashThing, how: SplashWay, goes: { x: number; z: number }, flow: { x: number; z: number }): void {
    const c = splashOf(speed, what, how);
    const slow = Math.max(1, Math.hypot(goes.x, goes.z) / 7) * (what === 'body' ? 3 : 1);
    this.put([
      at.x, at.y, at.z, this.now,
      c.r, c.up, c.out, Math.random(),
      c.shoots, c.shuts, c.drops, c.high > 1.2 ? Math.min(1, c.high / 3) : 0,
      c.foam, c.lasts, c.waves, c.reach,
      goes.x / slow, goes.z / slow, flow.x, flow.z,
    ], c.lasts + 1.5);
  }

  /** Crown, drops and mist alone, with numbers of one's own: a wheel in a puddle (src/vehicles/puddles/). No column, no rings. */
  burst(at: { x: number; y: number; z: number }, c: { r: number; up: number; out: number; drops: number; mist: number; seconds: number }, goes: { x: number; z: number }): void {
    this.put([at.x, at.y, at.z, this.now, c.r, c.up, c.out, Math.random(), 0, 0, c.drops, c.mist, 1, -1.5, 0, 0, goes.x, goes.z, 0, 0], c.seconds + 0.7);
  }

  private put(numbers: number[], seconds: number): void {
    let i = this.until.findIndex((t) => t <= this.now);
    if (i < 0) i = this.until.indexOf(Math.min(...this.until));
    this.data.array.set(numbers, i * wide(SPLASH));
    this.until[i] = this.now + seconds;
    this.data.clearUpdateRanges();
    this.data.needsUpdate = true;
  }

  update(dt: number, pixel: number): void {
    let n = this.o.most;
    while (n && this.until[n - 1]! <= this.now) n--;
    this.mesh.visible = n > 0;
    this.mesh.geometry.instanceCount = Math.max(1, n);
    if (n) {
      this.now += dt;
      this.uniforms.uNow.value = this.now;
      this.uniforms.uPx.value = pixel;
    } else if (this.now > 300) {
      this.now = 0;
      this.until.fill(0);
      this.data.array.fill(-1000);
      this.data.clearUpdateRanges();
      this.data.needsUpdate = true;
    }
  }
}

// ------------------------------------------------------------------ behind the hull
const TRACK = 72;
/** Rows beside the hull itself. */
const BESIDE = 11;
const STAYS = 10;
const ROW = 16;
const ROWS = TRACK + BESIDE;
const FIELDS: readonly Field[] = [['Place', 4], ['Way', 4], ['Wave', 4], ['Foam', 4]];

interface Mark {
  x: number;
  y: number;
  z: number;
  t: number;
  nx: number;
  nz: number;
  w: number;
  high: number;
  arm: number;
  wet: number;
  foam: number;
  prop: number;
  wave: number;
}

export class Wake {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private data = instances(ROWS, ROW * 2, -1000);
  private rows = new Float32Array(ROWS * ROW);
  private marks: Mark[] = [];
  private clock = 0;
  private fast = 0;
  /** Seconds since the hull left the water or went out of sight. */
  private alone = 0;
  private uniforms = { uNow: { value: 0 }, uHull: { value: new THREE.Vector4(1, 2, 0, 1) } };

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    // across: 30 strips to each side, with a seam in the middle, where the hull is
    const half = 30;
    const long = 5;
    const across: number[] = [];
    for (let e = -half; e <= half; e++) {
      across.push(e / half);
      if (!e) across.push(0);
    }
    const at: number[] = [];
    const faces: number[] = [];
    for (let n = 0; n <= long; n++) {
      across.forEach((x, s) => {
        at.push(s === half ? -1e-5 : s === half + 1 ? 1e-5 : x, 0, n / long);
        if (!n || !s || s === half + 1) return;
        const e = n * across.length + s;
        const t = e - across.length;
        faces.push(t - 1, t, e - 1, t, e, e - 1);
      });
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(at.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(faces);
    let from = 0;
    for (const e of ['A', 'B']) from = laid(g, FIELDS.map(([n, size]) => [`a${e}${n}`, size] as const), this.data, from);
    g.instanceCount = 1;
    const head = `${FIELDS.map(([n, size]) => `attribute vec${size} aA${n}, aB${n};`).join('\n')}\nuniform float uNow;\nvarying vec4 vRun, vWide;\nvarying vec3 vStir;\nvarying vec2 vLeft;`;
    this.mesh = inTheWorld('wake of a hull', g, wakeMaterial(this.uniforms, head, WAKE_PLACE), 1) as Wake['mesh'];
  }

  /** `flow` = m/s of the current there: the marks go with it. */
  update(dt: number, b: UnderWay | null, flow: { x: number; z: number }): void {
    const { marks } = this;
    if (!marks.length && !(b && b.v > 0.4)) return void (this.mesh.visible = false);
    this.clock += dt;
    this.alone = b ? 0 : this.alone + dt;
    for (const m of marks) {
      m.x += flow.x * dt;
      m.z += flow.z * dt;
    }
    let o: ReturnType<typeof waves> | null = null;
    if (b) {
      const { L, B } = b.hull;
      const v = Math.max(0, b.v);
      const [fx, fz] = [Math.sin(b.heading), Math.cos(b.heading)];
      const [x, z] = [b.x - (fx * L) / 2, b.z - (fz * L) / 2];
      this.fast = Math.max(v, this.fast + (v - this.fast) * near(0.5, dt));
      o = waves(b.hull, b.drive, v, b.power);
      const stern = halfAt(b.hull, -L / 2);
      const u = this.uniforms.uHull.value;
      u.set(stern || B * 0.12, B, u.z + (o.planes - u.z) * (marks.length ? near(1.5, dt) : 1), o.narrow);
      let far = marks[1] ? Math.hypot(x - marks[1].x, z - marks[1].z) : 0;
      if (far > 12) marks.length = 0; // it was put somewhere else
      const wet = o.root + L / 2;
      const now: Mark = { x, y: b.y, z, t: this.clock, nx: fz, nz: -fx, w: this.fast, high: o.high, arm: stern + 0.12 * B + 0.2 * wet * o.narrow, wet, foam: o.foam, prop: o.churn, wave: 0 };
      if (!marks.length) {
        far = 0;
        marks.push({ ...now }, { ...now, high: 0, foam: 0, prop: 0 });
      }
      if (far > clamp(v * 0.11, 0.6, 1.6)) {
        marks.splice(1, 0, { ...now });
        if (marks.length > TRACK) marks.pop();
      }
      Object.assign(marks[0]!, now);
    }
    while (marks.length && this.clock - marks[marks.length - 1]!.t > STAYS) marks.pop();
    if (marks.length < 2) {
      marks.length = 0;
      return void (this.mesh.visible = false);
    }
    let n = 0;
    const row = (x: number, y: number, z: number, m: Mark, inner: number, arm: number, back: number, stern: number, share: number): void => {
      this.rows.set([x, y, z, m.t, m.nx, m.nz, inner, arm, m.high * share, m.wave, back, stern, m.foam * share, m.prop * share, flow.x, flow.z], n++ * ROW);
    };
    marks[0]!.wave = Math.max(2.2, marks[0]!.w);
    // the length of the waves changes slowly along the track, or they would tear
    for (let e = 1; e < marks.length; e++) marks[e]!.wave = clamp(marks[e]!.w, marks[e - 1]!.wave * 0.975, marks[e - 1]!.wave * 1.025);
    if (b && o) {
      const m = marks[0]!;
      const { L, B } = b.hull;
      for (let r = 0; r < BESIDE; r++) {
        const d = o.root - m.wet * (r / (BESIDE - 1)) ** 1.25;
        const f = halfAt(b.hull, d);
        const p = o.root - d;
        row(b.x - m.nz * d, m.y, b.z + m.nx * d, m, f * 0.99, f + (0.12 * B + 0.2 * p * o.narrow) * Math.min(1, p / (m.wet * 0.75)), p, -d - L / 2 - 0.001, 1);
      }
    }
    marks.forEach((m, e) => {
      // with no hull at its front the wake would end there like cut off, on the bank even on land
      const front = b ? 1 : clamp((e - 1) / 12, 0, 1) * Math.exp(-this.alone * 0.6);
      row(m.x, m.y, m.z, m, 0, m.arm, m.wet, 0, front * Math.min(1, (marks.length - 1 - e) / 14));
    });
    const all = this.data.array as Float32Array;
    for (let e = 0; e + 1 < n; e++) all.set(this.rows.subarray(e * ROW, (e + 2) * ROW), e * ROW * 2);
    this.data.clearUpdateRanges();
    this.data.addUpdateRange(0, (n - 1) * ROW * 2);
    this.data.needsUpdate = true;
    this.mesh.geometry.instanceCount = n - 1;
    this.uniforms.uNow.value = this.clock;
    this.mesh.visible = true;
  }

  state(): { marks: number; seen: boolean } {
    return { marks: this.marks.length, seen: this.mesh.visible };
  }
}
