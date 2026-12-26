// People who stand about, stroll and hold things: made for the Christmas markets, for any part of the game that needs many of
// them. There is one MarketPeople for all (`peopleFor`), so that its table of movements and its shaders exist once. Any number of them, one drawing per kind of figure and one per piece of clothing.
// Who stands where is up to the caller (for the markets: ../folk.ts); the graphics chip poses them (material.ts); only who walks is moved from here.
import * as THREE from 'three';
import type { FigureLibrary } from '../../../people/library';
import { LAYER_DETAIL } from '../../look';
import { warmUp } from '../../night/dark';
import { KINDS, type Person } from './person';
import { clock, PeopleMaterials } from './material';
import { learn, PART, RATE, type Kind } from './moves';
import { CAPS, OVER, wear, type WearName } from './wear';

export { KINDS, type Person } from './person';
export { lathe, Sewing } from './wear';

/** Three shapes: up to how many metres each is drawn, the grid in which its points become one (0 = the full shape), does it throw a shadow. */
const SHAPES = [{ to: 9, cell: 0, shadow: true }, { to: 26, cell: 0.055, shadow: true }, { to: Infinity, cell: 0.1, shadow: false }] as const;
/** The places are dealt out anew when the eye has moved this far. */
const MOVED = 2;
/** Everybody strolls equally fast, m/s: so nobody walks through the one before him. */
const STROLL = 0.75;

const LISTS = ['aTop', 'aLegs', 'aScarf', 'aMove', 'aWarm'] as const;
type Lists = Record<(typeof LISTS)[number], Uint8Array | Float32Array>;
interface Part {
  /** One per entry of SHAPES. */
  meshes: THREE.InstancedMesh[];
  /** Index into the list of people, rising. */
  who: number[];
  /** For everybody in `who`, four numbers each. */
  lists: Lists;
  /** Where each of them is drawn at present. */
  slot: Map<number, [THREE.InstancedMesh, number]>;
}
export interface Lot {
  readonly root: THREE.Group;
  /** `share` of the people are drawn; whoever is in the way of `me` steps aside. */
  update(dt: number, share: number, me: { x: number; z: number; r: number }, eye: { x: number; z: number }): void;
  drop(): void;
}
const UP = new THREE.Vector3(0, 1, 0);
const bytes = (n: number): [number, number, number] => [(n >> 16) & 255, (n >> 8) & 255, n & 255];

/** Once per picture, from src/main.ts and nowhere else. */
export const tickPeople = (dt: number): void => void (clock.value += Math.min(dt, 0.1) * RATE);

let shared: Promise<MarketPeople> | null = null;
/** The one crowd of the game; made at the first call, and its shaders drawn once, so call it while the game loads. */
export function peopleFor(scene: THREE.Scene, library: FigureLibrary, night: { value: number }): Promise<MarketPeople> {
  shared ??= MarketPeople.make(library, night).then((p) => {
    const lot = p.sample();
    lot.update(0, 1, { x: 1e6, z: 0, r: 0 }, { x: 0, z: 0 });
    lot.root.traverse((o) => (o as THREE.Mesh).isMesh && warmUp(o));
    scene.add(lot.root);
    return p;
  });
  return shared;
}

export class MarketPeople {
  private wears = new Map<string, THREE.BufferGeometry>();
  private constructor(private kinds: Map<string, Kind>, private materials: PeopleMaterials) {}

  static async make(library: FigureLibrary, night: { value: number }): Promise<MarketPeople> {
    const { kinds, table } = await learn(library, KINDS);
    return new MarketPeople(new Map(kinds.map((k) => [k.id, k])), new PeopleMaterials(table, night));
  }

  /** Clothes or things another part brings along, made with `Sewing`: from then on `Person.wear` may name them. */
  bring(name: string, g: THREE.BufferGeometry): void {
    this.wears.set(name, g);
  }

  /** One of everything, far below the ground: drawn once at the start, so that the shaders are there before the first market. */
  sample(): Lot {
    return this.lot([{ x: 0, y: -500, z: 0, heading: 0, kind: [...this.kinds.keys()][0] ?? '', move: 'idle', size: 1, pace: 1, phase: 0, top: 0, legs: 0, scarf: 0, wear: ['cap'], warm: [0, 1, 0, 0] }], { x: 0, y: 0, z: 0 });
  }

  /** `origin`: the people's places are world metres, drawn round it. */
  lot(list: readonly Person[], origin: { x: number; y: number; z: number }): Lot {
    const root = new THREE.Group();
    root.name = 'market people';
    const parts: Part[] = [];
    const bodies = new Map<string, number[]>();
    const clothes = new Map<string, number[]>();
    const push = <K>(m: Map<K, number[]>, k: K, i: number): void => void (m.get(k)?.push(i) ?? m.set(k, [i]));
    list.forEach((p, i) => {
      if (!this.kinds.has(p.kind)) return;
      push(bodies, p.kind, i);
      for (const w of p.wear) push(clothes, w, i);
    });
    for (const [id, who] of bodies) parts.push(this.part(this.kinds.get(id)!.geometry, this.materials.of(this.kinds.get(id)!.map), who, list));
    for (const [w, who] of clothes) {
      if (!this.wears.has(w)) this.wears.set(w, wear(w as WearName));
      parts.push(this.part(this.wears.get(w)!, this.materials.of(null), who, list));
    }
    for (const p of parts) root.add(...p.meshes);

    // where everybody is now: walkers go on, others give way and come back
    const at = list.map((p) => ({ x: p.x, z: p.z, y: p.y, heading: p.heading, ox: 0, oz: 0, s: p.path?.from ?? 0, back: p.path?.back ?? false }));
    const [m, q, v, size] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3()];
    const write = (i: number): void => {
      const [a, p] = [at[i]!, list[i]!];
      m.compose(v.set(a.x + a.ox - origin.x, a.y - origin.y, a.z + a.oz - origin.z), q.setFromAxisAngle(UP, a.heading), size.setScalar(p.size));
      for (const part of parts) {
        const drawn = part.slot.get(i);
        if (!drawn) continue;
        drawn[0].setMatrixAt(drawn[1], m);
        drawn[0].instanceMatrix.needsUpdate = true;
      }
    };
    // one sphere for all: whoever walks or steps aside stays in it
    const reach = Math.max(1, ...list.map((p) => Math.hypot(p.x - origin.x, p.z - origin.z))) + 6;
    for (const { meshes } of parts) for (const o of meshes) o.boundingSphere = new THREE.Sphere(new THREE.Vector3(), reach);
    let shown = -1;
    let from = { x: Infinity, z: 0 };
    /** Everybody into the shape for his distance. */
    const deal = (most: number, eye: { x: number; z: number }): void => {
      const shape = at.map((a) => SHAPES.findIndex((o) => Math.hypot(a.x - eye.x, a.z - eye.z) < o.to));
      for (const part of parts) {
        part.slot.clear();
        const count = new Map(part.meshes.map((o) => [o, 0]));
        part.who.forEach((i, k) => {
          if (i >= most) return;
          const mesh = part.meshes[shape[i]!]!;
          const n = count.get(mesh)!;
          count.set(mesh, n + 1);
          part.slot.set(i, [mesh, n]);
          for (const name of LISTS) (mesh.geometry.getAttribute(name).array as Float32Array).set(part.lists[name].subarray(k * 4, k * 4 + 4), n * 4);
        });
        for (const [mesh, n] of count) {
          mesh.count = n;
          mesh.visible = n > 0;
          for (const name of LISTS) mesh.geometry.getAttribute(name).needsUpdate = true;
        }
      }
      for (let i = 0; i < most; i++) write(i);
    };
    return {
      root,
      update: (dt, share, me, eye) => {
        const most = Math.ceil(list.length * Math.min(1, share));
        if (most !== shown || Math.hypot(eye.x - from.x, eye.z - from.z) > MOVED) {
          shown = most;
          from = { x: eye.x, z: eye.z };
          deal(most, eye);
        }
        for (let i = 0; i < most; i++) {
          const [p, a] = [list[i]!, at[i]!];
          let moved = false;
          if (p.path && dt > 0) {
            const { points, length, side } = p.path;
            a.s += dt * STROLL;
            if (a.s >= length) [a.s, a.back] = [0, !a.back];
            // out along one side, back along the other
            const s = a.back ? length - a.s : a.s;
            let k = 1;
            while (k < points.length - 1 && points[k]!.s < s) k++;
            const [u, w] = [points[k - 1]!, points[k]!];
            const t = (s - u.s) / Math.max(0.01, w.s - u.s);
            const [dx, dz] = [((w.x - u.x) / Math.max(0.01, w.s - u.s)) * (a.back ? -1 : 1), ((w.z - u.z) / Math.max(0.01, w.s - u.s)) * (a.back ? -1 : 1)];
            const want = Math.atan2(-dx, -dz);
            a.heading += Math.atan2(Math.sin(want - a.heading), Math.cos(want - a.heading)) * Math.min(1, dt * 4);
            const [tx, tz] = [u.x + (w.x - u.x) * t - dz * side, u.z + (w.z - u.z) * t + dx * side];
            const go = Math.min(1, dt * 3);
            [a.x, a.z, a.y] = [a.x + (tx - a.x) * go, a.z + (tz - a.z) * go, a.y + (u.y + (w.y - u.y) * t - a.y) * go];
            moved = true;
          }
          const [ex, ez] = [a.x - me.x, a.z - me.z];
          const d = Math.hypot(ex, ez);
          const away = d < me.r ? me.r - d : 0;
          const [ox, oz] = away ? [(ex / (d || 1)) * away, (ez / (d || 1)) * away] : [0, 0];
          if (away || Math.abs(a.ox) + Math.abs(a.oz) > 0.005) {
            const go = Math.min(1, dt * (away ? 9 : 1.5));
            a.ox += (ox - a.ox) * go;
            a.oz += (oz - a.oz) * go;
            moved = true;
          }
          if (moved) write(i);
        }
      },
      drop: () => {
        root.removeFromParent();
        // bodies and clothes are shared; what belongs to this market are the lists per person
        for (const { meshes } of parts) for (const mesh of meshes) mesh.geometry.dispose(), mesh.dispose();
      },
    };
  }

  private part(body: THREE.BufferGeometry, material: THREE.Material, who: number[], list: readonly Person[]): Part {
    const n = who.length;
    const lists: Lists = { aTop: new Uint8Array(n * 4), aLegs: new Uint8Array(n * 4), aScarf: new Uint8Array(n * 4), aMove: new Float32Array(n * 4), aWarm: new Float32Array(n * 4) };
    who.forEach((i, k) => {
      const p = list[i]!;
      lists.aTop.set([...bytes(p.top), p.top ? 255 : 0], k * 4);
      lists.aLegs.set([...bytes(p.legs), p.legs ? 255 : 0], k * 4);
      // the last one: what presses on the body (material.ts)
      lists.aScarf.set([...bytes(p.scarf), (p.wear.some((w) => CAPS.includes(w)) ? 85 : 0) + (p.wear.some((w) => OVER.includes(w)) ? 170 : 0)], k * 4);
      const row = this.kinds.get(p.kind)!.rows[p.move];
      lists.aMove.set([row.first, row.count, p.phase * row.count, p.path && row.speed ? STROLL / (row.speed * p.size) : p.pace], k * 4);
      lists.aWarm.set(p.warm, k * 4);
    });
    const mesh = (index: THREE.BufferAttribute | null, shadow: boolean): THREE.InstancedMesh => {
      const g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(body.attributes)) g.setAttribute(k, a);
      g.setIndex(index);
      for (const name of LISTS) g.setAttribute(name, new THREE.InstancedBufferAttribute(lists[name].slice(), 4, lists[name] instanceof Uint8Array));
      const o = new THREE.InstancedMesh(g, material, n);
      o.customDepthMaterial = this.materials.depth;
      o.userData.shadow = shadow ? 'both' : 'receive';
      o.layers.set(LAYER_DETAIL); // no shadows in the far bands
      return o;
    };
    return { meshes: SHAPES.map((o) => mesh(o.cell ? this.coarse(body, body.getAttribute('aJoint').getW(0) > 8 ? o.cell / 2 : o.cell) : body.index, o.shadow)), who, lists, slot: new Map() };
  }

  private rough = new Map<string, THREE.BufferAttribute>();
  /** The same points, fewer triangles: all points of one joint in one cell of a grid are drawn as the first of them. */
  private coarse(g: THREE.BufferGeometry, cell: number): THREE.BufferAttribute {
    const name = `${g.uuid} ${cell}`;
    let index = this.rough.get(name);
    if (index) return index;
    const [p, j] = [g.getAttribute('position'), g.getAttribute('aJoint')];
    const cells = new Map<string, number>();
    const first = Array.from({ length: p.count }, (_, i) => {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v / (j.getW(i) === PART.hair ? cell * 0.4 : cell))).join() + `,${j.getX(i)},${j.getW(i)}`;
      if (!cells.has(key)) cells.set(key, i);
      return cells.get(key)!;
    });
    const out: number[] = [];
    const n = g.index ? g.index.count : p.count;
    for (let i = 0; i < n; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => first[g.index ? g.index.getX(i + k) : i + k]!) as [number, number, number];
      if (a !== b && b !== c && a !== c) out.push(a, b, c);
    }
    index = new THREE.BufferAttribute(new Uint16Array(out), 1);
    this.rough.set(name, index);
    return index;
  }
}
