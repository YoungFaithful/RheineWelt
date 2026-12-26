// A crowd in costume: any number of people, one drawing per kind of figure and one per piece of clothing.
// Who stands where is written down once (people.ts), the graphics chip does the rest (material.ts).
import * as THREE from 'three';
import { LAYER_DETAIL, LAYER_SHADOW_FAR } from '../../../../world/look';
import { warmUp } from '../../../../world/night/dark';
import type { FigureLibrary } from '../../../../people/library';
import { costumeOf, pickCostume, type Costume, type CostumeName } from './costumes';
import { clock, CrowdMaterials, PATTERN, WEAR } from './material';
import { coarse, withShade } from './coarse';
import { AT, learn, RATE, type Kind, type Move, type MoveName } from './moves';
import { People } from './people';
import { wear, type Sewing, type WearName } from './wear';

/** Figures in winter clothes: arms and legs covered, so that all of it can be dyed. */
export const KINDS = ['man_jacket', 'man_denim', 'man_senior', 'man_sweater', 'man_red', 'man_argyle', 'man_vest', 'teen_schulle', 'teen_mo', 'woman_leather', 'woman_dress', 'woman_senior', 'woman_pink', 'woman_blazer', 'woman_cardigan', 'woman_skirt'] as const;

export interface Reveller {
  x: number;
  y: number;
  z: number;
  /** Radians, 0 = −z, positive to the left. */
  heading: number;
  kind: string;
  /** One of costumes.ts, or one the caller brought (`CrowdOptions`). */
  costume: CostumeName | (string & {});
  move: MoveName | (string & {});
  /** Against ordinary size, and against ordinary pace. */
  size?: number;
  pace?: number;
  /** 0..1, where in the movement he begins and which colours he has. Colours are read once, when the lot is made. */
  chance: number;
  /** Has a part to play: always the finest body. */
  star?: boolean;
}

export interface Lot {
  readonly root: THREE.Group;
  readonly list: readonly Reveller[];
  /** Writes the places anew after `list` was changed (same people, other spots or movements); all, or `count` from
   * `first`. Cheap enough for every picture: a column that walks sets x, z and heading of its people and calls this. */
  moved(first?: number, count?: number): void;
  drop(): void;
}

/** What a caller brings of its own, beside what is here. Names that are here already are replaced for this caller. */
export interface CrowdOptions {
  /** Figures to learn; default `KINDS`. */
  kinds?: readonly string[];
  moves?: Readonly<Record<string, Move>>;
  /** Which of the shared movements are learnt; default all. Few keep the table small: with all of them and many figures it is higher than a graphics chip takes. */
  only?: readonly MoveName[];
  costumes?: Readonly<Record<string, Costume>>;
  /** Pieces of clothing and things to carry, made when somebody has them. */
  wear?: Readonly<Record<string, () => Sewing>>;
  /** Finer heads on the simpler bodies: 0.5 = boxes half as large. For crowds one stands in the middle of; default 1. */
  heads?: number;
}

/** The bodies by distance: from how many metres on, how coarse the body, its head and its clothes are (metres; 0 = as made). */
const NEAR = [{ from: 0, cell: 0, head: 0, clothes: 0 }, { from: 4.2, cell: 0.05, head: 0.022, clothes: 0.035 }, { from: 9.5, cell: 0.1, head: 0.045, clothes: 0.075 }, { from: 19, cell: 0.22, head: 0.1, clothes: 0.15 }] as const;
/** From this step on the body throws no shadow of its own; the simple one in the far bands stays. */
const PLAIN = 2;
/** Up to here people have a shadow at all. */
const SHADES = 70;
/** Seconds between two sortings while people walk. */
const SORT = 0.25;
/** People behind the viewer still throw a shadow into the picture up to this distance. */
const ROUND = 9;

interface Part {
  /** One per step of `NEAR`. */
  meshes: { mesh: THREE.Mesh; list: THREE.InstancedBufferAttribute }[];
  /** Index into the list of people. */
  who: number[];
}

const hex = (h: string): number => parseInt(h.length === 4 ? h.slice(1).replace(/./g, '$&$&') : h.slice(1), 16);
type Pair = readonly [string, string];
const pairOf = (list: Pair | readonly Pair[], chance: number): Pair => (typeof list[0] === 'string' ? (list as Pair) : (list as readonly Pair[])[Math.floor(chance * list.length) % list.length]!);

interface Standing extends Lot {
  first: number;
  parts: Part[];
  shade: { mesh: THREE.Mesh; list: THREE.InstancedBufferAttribute };
  /** Per person: which body he has now, −1 = none. */
  step: Int8Array;
}

export class Crowds {
  private people = new People();
  private materials: CrowdMaterials;
  private lots: Standing[] = [];
  private bodies = new Map<string, THREE.BufferGeometry[]>();
  private seen = { at: new THREE.Vector3(1e9, 0, 0), way: new THREE.Vector3(), fov: 0 };
  /** Somebody came or went; somebody walked. */
  private stale = true;
  private walked = false;
  private sorted = 0;

  private constructor(private kinds: Map<string, Kind>, table: THREE.DataTexture, private own: CrowdOptions) {
    this.materials = new CrowdMaterials(table, this.people.texture);
  }

  static async make(library: FigureLibrary, own: CrowdOptions = {}): Promise<Crowds> {
    const { kinds, table } = await learn(library, own.kinds ?? KINDS, own.moves, own.only);
    return new Crowds(new Map(kinds.map((k) => [k.id, k])), table, own);
  }

  /** Above 1, finer bodies reach further out by this factor: for large pictures, not for play. */
  set detail(v: number) {
    this.finer = v;
    this.stale = true;
  }
  private finer = 1;

  /** How strongly paper lanterns and the like shine: 0 by day, about 1 to 3 in the dark. */
  set glow(v: number) {
    this.materials.glow.value = v;
  }

  /** People on the floor at `at` step aside for whoever walks there; null = nobody does. */
  aside(at: { x: number; y: number; z: number } | null, reach = 0.75): void {
    this.materials.aside.value.set(at?.x ?? 0, at?.y ?? 0, at?.z ?? 0, at ? reach : 0);
  }

  private costume(name: string): Costume {
    return this.own.costumes?.[name] ?? costumeOf(name as CostumeName);
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    clock.value += dt * RATE;
    this.look(camera);
  }

  /** Draws the crowd's two shaders once, out of sight, so that none is made while playing. Call it while the game loads. */
  warm(): THREE.Object3D {
    const kind = this.kinds.keys().next().value!;
    const lot = this.lot('warm', [{ x: 0, y: -900, z: 0, heading: 0, kind, costume: 'plain', move: 'idle', chance: 0 }]) as Standing;
    for (const { mesh, list } of [lot.parts[0]!.meshes[0]!, lot.shade]) {
      list.array[0] = lot.first;
      (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = 1;
      warmUp(mesh);
    }
    this.lots = this.lots.filter((l) => l !== lot); // it stays as it is; its place in the table too
    return lot.root;
  }

  /** Ground speed of the walking movements for this figure at pace 1. */
  walk(kind: string): number {
    return this.kinds.get(kind)!.rows.walk.speed;
  }

  /**
   * Metres for one round of `walk` (or another move over the same clip) by a figure of size 1. A column that changes its
   * speed sets `pace` 0 and `chance` = metres walked / (stride × size), modulo 1: feet then never slide or jump.
   */
  stride(kind: string, move = 'walk'): number {
    const row = this.kinds.get(kind)!.rows[move]!;
    return (row.speed * row.count) / RATE;
  }

  /** What is drawn now, by step of distance: drawings and thousands of triangles, shadows not counted. */
  weight(): { drawings: number; triangles: number }[] {
    return NEAR.map((_, k) => {
      const list = this.lots.flatMap((l) => l.parts.map((p) => p.meshes[k]!.mesh)).filter((m) => m.visible);
      return { drawings: list.length, triangles: Math.round(list.reduce((n, m) => n + (m.geometry.drawRange.count / 3) * (m.geometry as THREE.InstancedBufferGeometry).instanceCount, 0) / 1000) };
    });
  }

  lot(name: string, list: Reveller[]): Lot {
    const root = new THREE.Group();
    root.name = name;
    const first = this.people.take(list.length);
    const parts: Part[] = [];
    const bodies = new Map<string, number[]>();
    const clothes = new Map<string, number[]>();
    const push = <K>(m: Map<K, number[]>, k: K, i: number): void => void (m.get(k)?.push(i) ?? m.set(k, [i]));
    list.forEach((p, i) => {
      if (!this.kinds.has(p.kind)) return;
      push(bodies, p.kind, i);
      const o = this.costume(p.costume);
      for (const w of o.wear) push(clothes, w, i);
      o.perhaps?.forEach((w, k) => (p.chance * (7.3 + k * 3.1)) % 1 < 0.45 && push(clothes, w, i));
      this.dress(first + i, p);
    });
    for (const [id, who] of bodies) parts.push(this.part(id, () => this.kinds.get(id)!.geometry, this.materials.of(this.kinds.get(id)!.map), who));
    for (const [w, who] of clothes) parts.push(this.part(`wear ${w}`, this.clothes(w), this.materials.of(null), who));
    const shade = this.drawing(shadeBody(), this.materials.of(null), list.length, 'crowd shade');
    shade.mesh.layers.set(LAYER_SHADOW_FAR);
    shade.mesh.userData.shadow = 'cast';
    for (const p of parts) for (const m of p.meshes) root.add(m.mesh);
    root.add(shade.mesh);
    const lot: Standing = {
      root, list, first, parts, shade, step: new Int8Array(list.length),
      moved: (from = 0, count = list.length) => {
        for (let i = from; i < from + count; i++) this.place(first + i, list[i]!);
        this.people.texture.needsUpdate = true;
        this.walked = true;
      },
      drop: () => {
        root.removeFromParent();
        for (const p of parts) for (const m of p.meshes) m.mesh.geometry.dispose();
        shade.mesh.geometry.dispose();
        this.people.leave(first);
        this.lots = this.lots.filter((l) => l !== lot);
      },
    };
    this.lots.push(lot);
    lot.moved();
    this.stale = true;
    return lot;
  }

  /** Makes the bodies and clothes these people need, one per step: before a large `lot` in the middle of the game. */
  *sew(list: readonly Reveller[]): Generator<void, void> {
    for (const kind of new Set(list.map((p) => p.kind))) {
      const k = this.kinds.get(kind);
      if (k && !this.bodies.has(kind)) (this.steps(kind, () => k.geometry), yield);
    }
    for (const name of new Set(list.map((p) => p.costume))) {
      const o = this.costume(name);
      for (const w of [...o.wear, ...(o.perhaps ?? [])]) if (!this.bodies.has(`wear ${w}`)) (this.steps(`wear ${w}`, this.clothes(w)), yield);
    }
  }

  private clothes(w: string): () => THREE.BufferGeometry {
    return () => this.own.wear?.[w]?.().done() ?? wear(w as WearName);
  }

  /** A body as it is drawn near, further away and far. */
  private steps(id: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry[] {
    let steps = this.bodies.get(id);
    if (!steps) {
      const body = make();
      const clothes = id.startsWith('wear');
      const head = this.kinds.get(id)?.head;
      const joints = body.getAttribute('aJoint');
      const plain = NEAR.map((n) => (n.cell ? coarse(body, clothes ? n.clothes : (i) => (joints.getX(i) === head ? n.head * (this.own.heads ?? 1) : n.cell)) : body));
      // the shadow of a near body is that of the next coarser one: nobody sees the difference, and it is a third of the work
      this.bodies.set(id, (steps = plain.map((g, k) => (k < PLAIN && plain[k + 1]!.index!.count ? withShade(g, plain[k + 1]!) : g))));
    }
    return steps;
  }

  private part(id: string, make: () => THREE.BufferGeometry, material: THREE.Material, who: number[]): Part {
    const meshes = this.steps(id, make).map((g, k) => this.drawing(g, material, who.length, `crowd ${id} ${k}`));
    for (const m of meshes.slice(PLAIN)) m.mesh.userData.shadow = 'receive';
    return { who, meshes };
  }

  private drawing(body: THREE.BufferGeometry, material: THREE.Material, room: number, name: string): { mesh: THREE.Mesh; list: THREE.InstancedBufferAttribute } {
    // the lists of the body are shared by all lots
    const g = new THREE.InstancedBufferGeometry();
    for (const [k, a] of Object.entries(body.attributes)) g.setAttribute(k, a);
    g.setIndex(body.index);
    g.setDrawRange(0, Number.isFinite(body.drawRange.count) ? body.drawRange.count : (body.index?.count ?? body.getAttribute('position').count));
    const list = new THREE.InstancedBufferAttribute(new Float32Array(room), 1);
    list.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aWho', list);
    g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.customDepthMaterial = this.materials.depth;
    mesh.userData.shadow = 'both';
    mesh.layers.set(LAYER_DETAIL);
    const shade = body.userData.shade as { start: number; count: number } | undefined;
    if (shade) {
      const { count } = g.drawRange;
      mesh.onBeforeShadow = () => g.setDrawRange(shade.start, shade.count);
      mesh.onAfterShadow = () => g.setDrawRange(0, count);
    }
    return { mesh, list };
  }

  private dress(at: number, p: Reveller): void {
    const o = this.costume(p.costume);
    const [a, b] = pairOf(o.top, (p.chance * 13.7) % 1);
    const [c, d] = pairOf(o.legs, (p.chance * 29.3) % 1);
    this.people.data.set([hex(a), PATTERN[o.topAs], hex(b), hex(c), PATTERN[o.legsAs], hex(d), 0], at * 16 + 9);
  }

  private place(at: number, p: Reveller): void {
    const row = this.kinds.get(p.kind)?.rows[p.move];
    if (row) this.people.data.set([p.x, p.y, p.z, p.heading, p.size ?? 1, row.first, row.count, p.chance * row.count, p.pace ?? 1], at * 16);
  }

  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private way = new THREE.Vector3();
  private ball = new THREE.Sphere(new THREE.Vector3(), 3);

  /** Who is in the picture, and with which body. Only when the view has changed enough to matter. */
  private look(camera: THREE.PerspectiveCamera): void {
    camera.getWorldDirection(this.way);
    const { seen } = this;
    const same = seen.fov === camera.fov && seen.at.distanceTo(camera.position) < 0.6 && seen.way.dot(this.way) > 0.9985;
    const waits = !this.walked || clock.value - this.sorted < SORT * RATE;
    if (!this.stale && same && waits) return;
    this.stale = this.walked = false;
    this.sorted = clock.value;
    seen.at.copy(camera.position);
    seen.way.copy(this.way);
    seen.fov = camera.fov;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // a long lens brings people nearer
    const lens = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((55 * Math.PI) / 360) / this.finer;
    for (const lot of this.lots) {
      const { list, step } = lot;
      for (let i = 0; i < list.length; i++) {
        const p = list[i]!;
        const far = Math.hypot(p.x - seen.at.x, p.y + 1 - seen.at.y, p.z - seen.at.z);
        this.ball.center.set(p.x, p.y + 1, p.z);
        if (far > ROUND && !this.frustum.intersectsSphere(this.ball)) step[i] = -1;
        else if (p.star) step[i] = 0;
        else step[i] = far * lens > NEAR[3].from ? 3 : far * lens > NEAR[2].from ? 2 : far * lens > NEAR[1].from ? 1 : 0;
      }
      for (const part of lot.parts) {
        const n = [0, 0, 0, 0];
        for (const i of part.who) {
          const k = step[i]!;
          if (k >= 0) part.meshes[k]!.list.array[n[k]!++] = lot.first + i;
        }
        part.meshes.forEach(({ mesh, list: l }, k) => {
          (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n[k]!;
          mesh.visible = n[k]! > 0 && mesh.geometry.drawRange.count > 0;
          l.needsUpdate = true;
        });
      }
      let n = 0;
      list.forEach((p, i) => {
        if (Math.hypot(p.x - seen.at.x, p.z - seen.at.z) < SHADES) lot.shade.list.array[n++] = lot.first + i;
      });
      lot.shade.list.needsUpdate = true;
      (lot.shade.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    }
  }
}

let shadeShape: THREE.BufferGeometry | null = null;
/** What throws the shadow of somebody far away: a post with shoulders and a head. */
function shadeBody(): THREE.BufferGeometry {
  if (shadeShape) return shadeShape;
  const g = new THREE.LatheGeometry([[0.14, -0.9], [0.25, 0.42], [0.001, 0.86]].map(([x, y]) => new THREE.Vector2(x, y)), 4);
  const n = g.getAttribute('position').count;
  g.setAttribute('aJoint', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [AT.hip, AT.hip, 1, WEAR.fixed]).flat(), 4));
  g.setAttribute('aWear', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  return (shadeShape = g);
}

/** Somebody by chance, for a spot. */
export function somebody(random: () => number, at: { x: number; y: number; z: number; heading: number }, moves: readonly MoveName[]): Reveller {
  const kind = KINDS[Math.floor(random() * KINDS.length)]!;
  return {
    ...at, kind, costume: pickCostume(kind.startsWith('woman'), random),
    move: moves[Math.floor(random() * moves.length)]!, size: 0.94 + random() * 0.1, pace: 0.85 + random() * 0.3, chance: random(),
  };
}
