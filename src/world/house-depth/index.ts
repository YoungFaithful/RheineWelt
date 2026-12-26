// House fronts with depth: when the baked houses of a tile are there, their fronts get what makes them read as houses.
// Socles, sills, bands, eaves, doors and garage doors stand out of the wall or lie behind it as real blocks; walls that
// the bake left bare get openings with windows on their storeys; neighbours get colours that differ.
// The baked world stays as it is: only what is on its way to the graphics card is changed. Rules: ./rules.ts.
import * as THREE from 'three';
import { RingIndex } from '../lines';
import { LAYER_DETAIL } from '../look';
import { breathe } from '../tiles/pace';
import { areaOf, cutHoles, insideHole, type Cut, type Hole } from './holes';
import { GARAGES } from './parts';
import { dice, linear, looksOf, mix, srgb, type Era, type Facts, type Look, type Rgb } from './rules';

interface Building {
  id: string;
  fn: string;
  h: number;
  ring: number[];
}
interface ChunkLike {
  box: THREE.Box3;
  near: THREE.Group;
  far: THREE.Group;
}
/** One part of the kit in its place: origin, outward direction, size, and the numbers the kit material reads. */
interface Piece {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  h: number;
  d: number;
  param: number;
  seed: number;
  flag: number;
  wall: Rgb;
  tint: Rgb;
}
type Seat = Piece & { part: string; chunk: ChunkLike };
/** All pieces of wall of one building that lie in one plane: t to the right as seen from outside, d = distance from the origin. */
interface Plane {
  nx: number;
  nz: number;
  d: number;
  t0: number;
  t1: number;
  y0: number;
  y1: number;
  /** height of the ground at the wall */
  ground: number;
  /** stretch of the upper edge that lies level under the eaves */
  e0: number;
  e1: number;
  spans: [number, number][];
  tris: { mesh: THREE.Mesh; tri: number }[];
  chunk: ChunkLike;
  wall: string;
  seats: Seat[];
}
interface Home {
  b: Building;
  x: number;
  z: number;
  planes: Plane[];
  far: Plane[];
  seats: Seat[];
  paint: Rgb | null;
}

const WALLS = ['render', 'brick', 'clinker', 'concrete'];
const DOOR = /^door\d/;
const GARAGE = /^garage/;
const WINDOW = /^(win|strip)/;
const OPENING = /^(win|strip|door\d|shop|garage)/;
/** Things on a wall that nothing new may run through. */
const INWAY = /^(win|strip|door\d|shop|garage|balcony|awning|canopy|signarm)/;
const UP = new THREE.Vector3(0, 1, 0);
const isRoom = (s: Piece & { part: string }): boolean => WINDOW.test(s.part) && s.h > 0.9 && s.w > 0.6;
const at = (p: Plane, s: { x: number; z: number }): number => s.x * p.nz - s.z * p.nx;
const DOORS: readonly Rgb[] = [[0.86, 0.86, 0.84], [0.38, 0.24, 0.14], [0.47, 0.31, 0.19], [0.14, 0.24, 0.18], [0.2, 0.21, 0.23], [0.36, 0.11, 0.1], [0.3, 0.19, 0.12]];
const GATES: readonly Rgb[] = [[0.84, 0.84, 0.81], [0.7, 0.71, 0.7], [0.27, 0.28, 0.3], [0.36, 0.25, 0.18], [0.18, 0.27, 0.21], [0.78, 0.75, 0.67]];
const WOODS: readonly Rgb[] = [[0.42, 0.28, 0.18], [0.2, 0.3, 0.24], [0.5, 0.37, 0.25], [0.6, 0.58, 0.53]];

/** The parts all houses share, and what draws them. */
export interface Kit {
  parts: ReadonlyMap<string, THREE.BufferGeometry>;
  material: THREE.Material;
  depth: THREE.Material;
}

function* piecesOf(mesh: THREE.InstancedMesh): Generator<Piece> {
  const m = mesh.instanceMatrix.array;
  const [size, t1, t2] = ['iSize', 'iTint1', 'iTint2'].map((n) => mesh.geometry.getAttribute(n).array) as [THREE.TypedArray, THREE.TypedArray, THREE.TypedArray];
  for (let i = 0; i < mesh.count; i++) {
    const [k, e] = [i * 4, i * 16];
    yield {
      x: m[e + 12]!, y: m[e + 13]!, z: m[e + 14]!, nx: m[e + 8]!, nz: m[e + 10]!, w: size[k]!, h: size[k + 1]!, d: size[k + 2]!, param: size[k + 3]!,
      wall: [t1[k]!, t1[k + 1]!, t1[k + 2]!], seed: t1[k + 3]!, tint: [t2[k]!, t2[k + 1]!, t2[k + 2]!], flag: t2[k + 3]!,
    };
  }
}

function meshOf(part: string, list: readonly Piece[], kit: Kit, box: THREE.Box3): THREE.InstancedMesh {
  const src = kit.parts.get(part)!;
  const g = new THREE.BufferGeometry();
  g.index = src.index;
  for (const [name, a] of Object.entries(src.attributes)) g.setAttribute(name, a);
  const mesh = new THREE.InstancedMesh(g, kit.material, list.length);
  const [size, t1, t2] = [0, 0, 0].map(() => new Float32Array(list.length * 4)) as [Float32Array, Float32Array, Float32Array];
  const [m, q, p, one] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(1, 1, 1)];
  list.forEach((s, i) => {
    mesh.setMatrixAt(i, m.compose(p.set(s.x, s.y, s.z), q.setFromAxisAngle(UP, Math.atan2(s.nx, s.nz)), one));
    size.set([s.w, s.h, s.d, s.param], i * 4);
    t1.set([...s.wall, s.seed], i * 4);
    t2.set([...s.tint, s.flag], i * 4);
  });
  g.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 4));
  g.setAttribute('iTint1', new THREE.InstancedBufferAttribute(t1, 4));
  g.setAttribute('iTint2', new THREE.InstancedBufferAttribute(t2, 4));
  mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  mesh.boundingSphere.radius += 3;
  mesh.customDepthMaterial = kit.depth;
  mesh.name = part;
  mesh.userData.shadow = 'both';
  mesh.layers.set(LAYER_DETAIL);
  return mesh;
}

/** Storeys by the sills of the windows: lowest sill, height of a storey, and how the wide windows look. */
function storeysOf(seats: readonly Seat[]): { first: number; high: number; w: number; h: number; frame: Rgb; param: number } | null {
  const rooms = seats.filter((s) => isRoom(s) && s.h < 2.3);
  if (rooms.length < 2) return null;
  const levels = [...new Set(rooms.map((s) => Math.round(s.y * 10) / 10))].sort((a, b) => a - b);
  const steps = levels.flatMap((y, i) => levels.slice(i + 1).map((o) => o - y)).filter((d) => d > 2.4 && d < 3.9).sort((a, b) => a - b);
  const wide = rooms.map((s) => s).sort((a, b) => a.w - b.w);
  const typical = wide[Math.floor(wide.length * 0.6)]!;
  return { first: levels[0]!, high: steps[steps.length >> 1] ?? 2.85, w: Math.min(2, Math.max(1.05, typical.w)), h: typical.h, frame: typical.tint, param: typical.param };
}

export async function deepenFronts(chunks: readonly ChunkLike[], buildings: readonly Building[], kit: Kit): Promise<void> {
  const index = new RingIndex(buildings.map((b) => b.ring));
  const homes = new Map<string, Home>();
  const homeAt = (x: number, z: number): Home | null => {
    const n = index.at(x, z);
    if (n < 0) return null;
    const b = buildings[n]!;
    const old = homes.get(b.id);
    if (old) return old;
    const home: Home = { b, x: b.ring[0]!, z: b.ring[1]!, planes: [], far: [], seats: [], paint: null };
    homes.set(b.id, home);
    return home;
  };

  // ---- what stands on the walls, and the walls themselves, by house
  const extra = new Map<ChunkLike, Map<string, Piece[]>>();
  const put = (chunk: ChunkLike, part: string, p: Piece): void => {
    const parts = extra.get(chunk) ?? extra.set(chunk, new Map()).get(chunk)!;
    (parts.get(part) ?? parts.set(part, []).get(part)!).push(p);
  };
  type Skin = { mesh: THREE.Mesh; owner: (Home | undefined)[] };
  const skins: Skin[] = [];
  const tints: { a: THREE.InstancedBufferAttribute; i: number; home: Home }[] = [];
  const v = new THREE.Vector3();
  for (const chunk of chunks) {
    for (const o of [...chunk.near.children, ...chunk.far.children] as THREE.Mesh[]) {
      await breathe();
      const parts = o as THREE.InstancedMesh;
      if (parts.isInstancedMesh) {
        let i = 0;
        for (const p of piecesOf(parts)) {
          const home = homeAt(p.x - p.nx * 0.25, p.z - p.nz * 0.25);
          const seat = { ...p, part: o.name, chunk };
          home?.seats.push(seat);
          if (home && OPENING.test(o.name)) tints.push({ a: o.geometry.getAttribute('iTint1') as THREE.InstancedBufferAttribute, i, home });
          else if (!home && (DOOR.test(o.name) || GARAGE.test(o.name))) put(chunk, o.name, p); // stays what it was
          i++;
        }
        if (DOOR.test(o.name) || GARAGE.test(o.name) || o.name === 'doorplate') chunk.near.remove(o);
        continue;
      }
      const [far, wall] = [o.parent === chunk.far, o.name.split('_')[1]!];
      if (!far && !WALLS.includes(wall)) continue;
      const g = o.geometry;
      const [P, N, C, uv] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('color'), g.getAttribute('uv')];
      const tris = g.index!.array;
      const owner: (Home | undefined)[] = new Array(P.count);
      for (let k = 0; k < tris.length; k += 3) {
        if (k % 3000 === 0) await breathe();
        const [a, b, c] = [tris[k]!, tris[k + 1]!, tris[k + 2]!];
        if (Math.abs(N.getY(a)) > 0.2) continue;
        const l = Math.hypot(N.getX(a), N.getZ(a));
        const [nx, nz] = [N.getX(a) / l, N.getZ(a) / l];
        const p = [a, b, c].map((i) => v.fromBufferAttribute(P, i).applyMatrix4(o.matrix).toArray());
        const [cx, cz] = [(p[0]![0] + p[1]![0] + p[2]![0]) / 3, (p[0]![2] + p[1]![2] + p[2]![2]) / 3];
        const home = homeAt(cx - nx * 0.25, cz - nz * 0.25);
        if (!home) continue;
        owner[a] = owner[b] = owner[c] = home;
        const d = cx * nx + cz * nz;
        const list = far ? home.far : home.planes;
        let plane = list.find((q) => q.nx * nx + q.nz * nz > 0.9995 && Math.abs(q.d - d) < 0.012);
        if (!plane) list.push((plane = { nx, nz, d, t0: Infinity, t1: -Infinity, y0: Infinity, y1: -Infinity, ground: 0, e0: Infinity, e1: -Infinity, spans: [], tris: [], chunk, wall, seats: [] }));
        const t = p.map((q) => q[0] * nz - q[2] * nx);
        plane.t0 = Math.min(plane.t0, ...t);
        plane.t1 = Math.max(plane.t1, ...t);
        plane.y0 = Math.min(plane.y0, p[0]![1], p[1]![1], p[2]![1]);
        plane.y1 = Math.max(plane.y1, p[0]![1], p[1]![1], p[2]![1]);
        plane.tris.push({ mesh: o, tri: k / 3 });
        if (far) continue;
        plane.spans.push([Math.min(...t), Math.max(...t)]);
        plane.ground = p[0]![1] - uv.getY(a) / 256;
        [a, b, c].forEach((i, q) => {
          if (C.itemSize > 3 && C.getW(i) < 0.004) [plane.e0, plane.e1] = [Math.min(plane.e0, t[q]!), Math.max(plane.e1, t[q]!)];
        });
        home.paint ??= srgb([C.getX(a), C.getY(a), C.getZ(a)]);
      }
      skins.push({ mesh: o, owner });
    }
  }

  // ---- rules
  const facts: Facts[] = [];
  const dwellings: Home[] = [];
  for (const home of homes.values()) {
    if (!home.paint || !home.planes.length) continue;
    const rooms = home.seats.filter(isRoom);
    const ground = Math.min(...home.planes.map((p) => p.ground));
    const top = Math.max(...home.planes.map((p) => p.y1));
    const has = (part: RegExp): boolean => home.seats.some((s) => part.test(s.part));
    // the outer face of a wall with a plinth in front of it is the one that lies further back
    const size = (p: Plane): number => (p.t1 - p.t0) * (p.y1 - p.y0);
    const main = home.planes.reduce((a, p) => (size(p) > size(a) ? p : a));
    const c = main.tris[0]!.mesh.geometry;
    const C = c.getAttribute('color');
    const i = c.index!.getX(main.tris[0]!.tri * 3);
    home.paint = srgb([C.getX(i), C.getY(i), C.getZ(i)]);
    const era: Era = has(/^(win2t|door4)$/) ? 'old' : has(/^(win2x|surround|shutter)$/) ? 'prewar' : 'postwar';
    facts.push({ id: home.b.id, x: home.x, z: home.z, wall: main.wall, paint: home.paint, era, storeys: Math.round((top - ground) / 3.1), bands: has(/^surround$/), shutters: has(/^shutter$/) });
    if (rooms.length > 1 && home.b.h >= 4) dwellings.push(home);
  }
  const looks = looksOf(facts);
  const eras = new Map(facts.map((f) => [f.id, f]));
  await breathe();

  // ---- paint
  const painted = new Map([...looks].map(([id, l]) => [id, linear(l.paint)]));
  for (const { mesh, owner } of skins) {
    await breathe();
    const C = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    owner.forEach((home, i) => {
      const now = home && painted.get(home.b.id);
      if (!now) return;
      // plinths and other tones of the house move with it
      const was = linear(home.paint!);
      C.setXYZ(i, ...([C.getX(i), C.getY(i), C.getZ(i)].map((c, k) => Math.min(1, c * (now[k]! / Math.max(was[k]!, 0.01)))) as [number, number, number]));
    });
    C.needsUpdate = true;
  }
  for (const { a, i, home } of tints) {
    const now = painted.get(home.b.id);
    if (now) a.setXYZ(i, ...now);
    a.needsUpdate = true;
  }

  // ---- geometry
  const cuts = new Map<THREE.Mesh, Map<number, Cut>>();
  for (const home of homes.values()) {
    const look = looks.get(home.b.id);
    if (!look) continue;
    await breathe();
    for (const s of home.seats) if (OPENING.test(s.part)) s.wall = painted.get(home.b.id)!;
    for (const p of home.planes) p.seats = home.seats.filter((s) => s.nx * p.nx + s.nz * p.nz > 0.99 && Math.abs(s.x * p.nx + s.z * p.nz - p.d) < 0.08 && at(p, s) > p.t0 - 0.2 && at(p, s) < p.t1 + 0.2);
    const wide = home.planes.filter((p) => p.y1 - p.ground > 1.9);
    const plinths = home.planes.filter((p) => !wide.includes(p) && wide.some((q) => q.nx * p.nx + q.nz * p.nz > 0.999 && p.d - q.d > 0.015 && p.d - q.d < 0.05));
    if (dwellings.includes(home)) {
      const from = storeysOf(home.seats);
      if (from) for (const p of wide) openWall(home, p, from, look, eras.get(home.b.id)!);
      for (const p of wide) dress(home, p, look, eras.get(home.b.id)!);
    }
    for (const p of plinths) socle(p, look);
    doors(home, look, eras.get(home.b.id)!.era);
    garages(home, wide, look);
  }
  for (const [mesh, own] of cuts) {
    await breathe();
    const old = mesh.geometry;
    mesh.geometry = cutHoles(old, own);
    old.dispose();
  }

  // ---- one mesh per block of houses and kind of part
  for (const [chunk, parts] of extra) {
    for (const [part, list] of parts) {
      await breathe();
      const old = chunk.near.children.find((o) => o.name === part) as THREE.InstancedMesh | undefined;
      if (old) chunk.near.remove(old);
      chunk.near.add(meshOf(part, [...(old ? piecesOf(old) : []), ...list], kit, chunk.box));
    }
  }

  /** A plain block on a wall: middle, lower edge, size, how far its back lies in front of the wall. */
  function block(p: Plane, t: number, y: number, w: number, h: number, d: number, tint: Rgb, out = 0, part = 'depth_block'): void {
    const o = p.d + out;
    put(p.chunk, part, { x: o * p.nx + t * p.nz, y, z: o * p.nz - t * p.nx, nx: p.nx, nz: p.nz, w, h, d, param: 0, seed: 0.5, flag: 0, wall: [1, 1, 1], tint: linear(tint) });
  }
  function hits(p: Plane, h: Hole, room: number, but?: Seat, what = INWAY): boolean {
    return p.seats.some((s) => {
      if (s === but || !what.test(s.part)) return false;
      const [t, low, high] = [at(p, s), s.part === 'awning' ? s.y - 0.75 : s.part.startsWith('balcony') ? s.y - 0.2 : s.y, s.part.startsWith('canopy') ? s.y + 0.12 : s.part === 'awning' ? s.y + 0.1 : s.y + s.h];
      return t - s.w / 2 - room < h.t1 && t + s.w / 2 + room > h.t0 && low - room < h.y1 && high + room > h.y0;
    });
  }

  /** Nothing built stands close in front of this stretch of wall. */
  function open(p: Plane, t: number): boolean {
    return [0.5, 1.6, 3].every((o) => index.at((p.d + o) * p.nx + t * p.nz, (p.d + o) * p.nz - t * p.nx) < 0);
  }

  /** A bare wall gets the windows its storeys would have: whole rows under the eaves, one or two columns in a gable. */
  function openWall(home: Home, p: Plane, from: NonNullable<ReturnType<typeof storeysOf>>, look: Look, f: Facts): void {
    const long = p.t1 - p.t0;
    if (long < 5 || p.y1 - p.ground < 4.8 || p.seats.some((s) => isRoom(s) || /^(shop|door|garage|balcony)/.test(s.part))) return;
    if (![0.15, 0.5, 0.85].every((k) => open(p, p.t0 + long * k))) return;
    const key = `${home.b.id}${Math.round(p.nx * 9)}${Math.round(p.nz * 9)}${Math.round(p.d)}`;
    const eaves = p.e1 - p.e0 > long * 0.6;
    if (!eaves && dice(`${key}few`) > 0.6) return;
    const columns: { t: number; w: number; balcony: boolean }[] = [];
    if (eaves) {
      const bay = from.w + 1.25 + 0.4 * dice(`${key}bay`);
      const n = Math.max(2, Math.round((long - 0.6) / bay));
      const [house, phase] = [4 + Math.floor(dice(`${home.b.id}flats`) * 2), Math.floor(dice(`${key}phase`) * 4)];
      for (let i = 0; i < n; i++) {
        const k = (i + phase) % house;
        columns.push({ t: p.t0 + (long * (i + 0.5)) / n, w: k === 1 ? 0.88 : from.w, balcony: !!look.balconies && k === 3 && i > 0 && i < n - 1 });
      }
    } else {
      const mid = (p.t0 + p.t1) / 2;
      for (const o of long > 8 ? [-long * 0.2, long * 0.2] : [long * 0.14]) columns.push({ t: mid + o, w: 0.88, balcony: false });
    }
    const holes: Hole[] = [];
    const shape = p.tris.map(({ mesh, tri }) => [0, 1, 2].map((q) => corner(p, mesh, mesh.geometry.index!.getX(tri * 3 + q))));
    for (const c of columns) {
      for (let y = from.first, k = 0; y + from.h < p.y1; y += from.high, k++) {
        const tall = c.balcony && k > 0;
        const [low, h, w] = [tall ? y - 0.86 : y, tall ? from.h + 0.84 : c.w < 1 ? Math.min(from.h, 1.3) : from.h, tall ? Math.max(1.5, from.w) : c.w];
        const hole = { t0: c.t - w / 2, t1: c.t + w / 2, y0: low, y1: low + h };
        const round = { t0: hole.t0 - 0.2, t1: hole.t1 + 0.2, y0: hole.y0 - 0.1, y1: hole.y1 + 0.25 };
        if (low < p.ground + 0.5 || hits(p, hole, 0.2)) continue;
        const [area, full] = [shape.reduce((n, s) => n + areaOf(insideHole(s, round)), 0), (round.t1 - round.t0) * (round.y1 - round.y0)];
        if (area < full * 0.995) continue;
        holes.push(hole);
        const own = `${key}${Math.round(c.t * 10)} ${k}`;
        const seat: Seat = {
          part: f.era === 'old' && h > 1.5 ? 'win2t' : w < 1.02 ? 'win1' : w > 2.1 ? 'win3' : 'win2', chunk: p.chunk, x: p.d * p.nx + c.t * p.nz, z: p.d * p.nz - c.t * p.nx, y: low, nx: p.nx, nz: p.nz,
          w, h, d: 0, param: look.blindBox && !tall && dice(`${own}b`) > 0.8 ? 0.15 + 0.5 * dice(`${own}c`) : 0, seed: Math.round(dice(own) * 255) / 255, flag: 0, wall: linear(look.paint), tint: from.frame,
        };
        p.seats.push(seat);
        home.seats.push(seat);
        put(p.chunk, seat.part, seat);
        if (tall && look.balconies) {
          const slab: Seat = { ...seat, part: look.balconies, y: low - 0.02, w: w + 1.3, h: 1.0, d: 1.35, param: 0, tint: linear(mix(look.paint, look.panels ?? [0.55, 0.56, 0.57], 0.6)) };
          p.seats.push(slab);
          put(p.chunk, slab.part, slab);
        }
      }
    }
    if (!holes.length) return;
    for (const { mesh, tri } of p.tris) {
      const own = cuts.get(mesh) ?? cuts.set(mesh, new Map()).get(mesh)!;
      own.set(tri, { at: (i) => corner(p, mesh, i), holes });
    }
    // the simple level far away paints its windows from a grid
    if (!eaves) return;
    const bay = long / columns.length;
    for (const q of home.far) {
      if (q.nx * p.nx + q.nz * p.nz < 0.999 || Math.abs(q.d - p.d) > 0.02) continue;
      for (const { mesh, tri } of q.tris) {
        const [uv, win] = [mesh.geometry.getAttribute('uv0') as THREE.BufferAttribute, mesh.geometry.getAttribute('_win') as THREE.BufferAttribute];
        for (let c = 0; c < 3; c++) {
          const i = mesh.geometry.index!.getX(tri * 3 + c);
          const [t, y] = corner(p, mesh, i);
          uv.setXY(i, Math.round(((t - p.t0) / bay) * 256), Math.round(((y - from.first) / from.high) * 256));
          win.setXYZW(i, Math.min(1, from.w / bay), from.h / from.high, from.h / 2 / from.high, 0);
        }
        uv.needsUpdate = win.needsUpdate = true;
      }
    }
  }
  function corner(p: Plane, mesh: THREE.Mesh, i: number): readonly [number, number] {
    v.fromBufferAttribute(mesh.geometry.getAttribute('position'), i).applyMatrix4(mesh.matrix);
    return [v.x * p.nz - v.z * p.nx, v.y];
  }

  /** What stands out of the wall round its windows and under its eaves. */
  function dress(home: Home, p: Plane, look: Look, f: Facts): void {
    const windows = p.seats.filter((s) => WINDOW.test(s.part) && s.h > 0.6);
    const brick = p.wall === 'brick' || p.wall === 'clinker';
    for (const s of windows) {
      const t = at(p, s);
      const tall = s.h > 2.05; // a door to a balcony has no sill
      const beside = (room: number): boolean => !hits(p, { t0: t - s.w / 2 - room, t1: t + s.w / 2 + room, y0: s.y, y1: s.y + s.h }, 0.02, s) && t - s.w / 2 - room > p.t0 && t + s.w / 2 + room < p.t1;
      const above = s.y + s.h;
      if (!tall) block(p, t, s.y - 0.055, s.w + 0.14, 0.06, 0.085, look.sill);
      if (look.blindBox && s.w > 0.8 && s.h > 1 && s.part !== 'win2t') block(p, t, above - 0.17, s.w - 0.01, 0.168, 0.09, look.blindBox, -0.105);
      if (look.band && isRoom(s) && beside(look.bandWidth + 0.04) && above + look.bandWidth < p.y1 - 0.1) {
        const w = look.bandWidth;
        for (const side of [-1, 1]) block(p, t + side * (s.w / 2 + w / 2), s.y, w, s.h, 0.028, look.band);
        block(p, t, above, s.w + 2 * w, w, 0.028, look.band);
        if (f.era === 'old' && s.w < 1.4) block(p, t, above + w, s.w + 2 * w + 0.12, 0.07, 0.1, look.band); // drip mould
      } else if (brick && isRoom(s) && above + 0.26 < p.y1 - 0.1 && beside(0.14)) block(p, t, above, s.w + 0.24, 0.23, 0.014, mix(look.paint, [0.25, 0.17, 0.14], 0.2), 0, 'depth_soldiers');
      if (look.shutters && isRoom(s) && s.h < 1.7 && s.w < 1.7 && beside(0.58)) put(p.chunk, 'shutter', { ...s, param: 0, d: 0, tint: linear(look.shutters) });
      if (look.panels && s.w > 1.15) {
        const next = windows.find((o) => o !== s && Math.abs(at(p, o) - t) < 0.12 && o.w > 1.15 && o.y - above > 0.5 && o.y - above < 1.9);
        if (next && !hits(p, { t0: t - s.w / 2, t1: t + s.w / 2, y0: above + 0.02, y1: next.y - 0.1 }, 0)) block(p, t, above + 0.05, Math.min(s.w, next.w), next.y - above - 0.12, 0.022, look.panels);
      }
    }
    const under = p.e1 - p.e0 > 2.5 && !home.seats.some((s) => s.part === 'win2t' && s.chunk === p.chunk && f.bands);
    const head = Math.max(0, ...windows.map((s) => s.y + s.h));
    if (under) {
      const [mid, long] = [(p.e0 + p.e1) / 2, p.e1 - p.e0];
      if (head < p.y1 - 0.5 && f.era !== 'postwar') {
        block(p, mid, p.y1 - 0.34, long, 0.2, 0.13, look.eaves);
        block(p, mid, p.y1 - 0.42, long, 0.09, 0.07, look.eaves);
      } else if (head < p.y1 - 0.2) block(p, mid, p.y1 - 0.2, long, 0.12, 0.05, look.eaves);
    }
    if (look.storeyBand) {
      const lows = windows.filter((s) => s.y < p.ground + 2.6);
      const highs = windows.filter((s) => s.y >= p.ground + 2.6);
      const [a, b] = [Math.max(p.ground + 2.3, ...lows.map((s) => s.y + s.h)), Math.min(p.y1, ...highs.map((s) => s.y))];
      const line = { t0: p.t0, t1: p.t1, y0: (a + b) / 2 - 0.08, y1: (a + b) / 2 + 0.08 };
      if (highs.length && b - a > 0.45 && !hits(p, line, 0.02)) block(p, (p.t0 + p.t1) / 2, line.y0, p.t1 - p.t0, 0.15, 0.055, look.eaves);
    }
    if (look.quoins && under && p.t1 - p.t0 > 4) {
      for (const [end, side] of [[p.t0, 1], [p.t1, -1]] as const) {
        for (let y = p.ground + 0.7, i = 0; y < p.y1 - 0.75; y += 0.36, i++) {
          const w = i % 2 ? 0.3 : 0.46;
          const [t0, t1] = side > 0 ? [end, end + w] : [end - w, end];
          if (!hits(p, { t0, t1, y0: y, y1: y + 0.34 }, 0.03)) block(p, (t0 + t1) / 2, y, w, 0.335, 0.024, look.eaves);
        }
      }
    }
    for (const s of p.seats) {
      if (s.part !== 'shop' || p.seats.some((o) => o.part === 'awning' && Math.abs(at(p, o) - at(p, s)) < 1)) continue;
      const [t, y] = [at(p, s), s.y + s.h + 0.06];
      if (dice(`${home.b.id}roof`) < 0.65 && !hits(p, { t0: t - s.w / 2, t1: t + s.w / 2, y0: y, y1: y + 0.2 }, 0.02, s)) block(p, t, y, s.w + 0.42, 0.13, 1.05, look.canopy);
    }
  }

  /** The baked plinth, only painted a little darker, becomes a socle that stands out. */
  function socle(p: Plane, look: Look): void {
    const spans = [...p.spans].sort((a, b) => a[0] - b[0]);
    const joined: [number, number][] = [];
    for (const [a, b] of spans) {
      const last = joined[joined.length - 1];
      if (last && a < last[1] + 0.02) last[1] = Math.max(last[1], b);
      else joined.push([a, b]);
    }
    for (const [a, b] of joined) block(p, (a + b) / 2, p.y0, b - a, p.y1 - p.y0 + 0.02, 0.03, look.socle);
  }

  function doors(home: Home, look: Look, era: Era): void {
    for (const s of home.seats) {
      if (!DOOR.test(s.part)) continue;
      const p = home.planes.find((q) => q.seats.includes(s));
      const key = `${home.b.id}${Math.round(s.x * 10)}${Math.round(s.z * 10)}`;
      const roll = dice(`${key}type`);
      const part = s.part === 'door5' || s.w > 1.6 ? 'depth_entrance' : s.h > 2.4 ? 'depth_old' : s.w > 1.25 ? 'depth_sidelight' : era === 'postwar' ? (roll < 0.45 ? 'depth_strip' : roll < 0.8 ? 'depth_glazed' : 'depth_panels') : roll < 0.6 ? 'depth_panels' : 'depth_glazed';
      put(s.chunk, part, { ...s, tint: part === 'depth_entrance' ? s.tint : linear(DOORS[Math.floor(dice(`${key}colour`) * DOORS.length)]!) });
      if (!p || home.b.h < 4) continue;
      const t = at(p, s);
      const free = (side: number): boolean => !hits(p, { t0: t + side * (s.w / 2 + 0.28) - 0.1, t1: t + side * (s.w / 2 + 0.28) + 0.1, y0: s.y + 0.9, y1: s.y + 2.05 }, 0.02, s) && t + side * (s.w / 2 + 0.45) > p.t0 && t + side * (s.w / 2 + 0.45) < p.t1;
      const side = [1, -1].find(free);
      const portal = part !== 'depth_entrance' && dice(`${key}portal`) < 0.55 && !hits(p, { t0: t - s.w / 2 - 0.16, t1: t + s.w / 2 + 0.16, y0: s.y, y1: s.y + s.h + 0.13 }, 0, s);
      if (portal) {
        const tint = look.band ?? mix(look.paint, look.sill, 0.7);
        for (const e of [-1, 1]) block(p, t + e * (s.w / 2 + 0.07), s.y - 0.1, 0.14, s.h + 0.1, 0.045, tint);
        block(p, t, s.y + s.h, s.w + 0.28, 0.13, 0.055, tint);
      }
      if (side) {
        const u = t + side * (s.w / 2 + 0.28);
        const there = { ...s, x: p.d * p.nx + u * p.nz, z: p.d * p.nz - u * p.nx, param: 0, flag: 0 };
        put(s.chunk, 'depth_bells', { ...there, y: s.y + 1.18, w: 0.14, h: part === 'depth_entrance' ? 0.42 : 0.24 });
        put(s.chunk, 'depth_lamp', { ...there, y: s.y + 1.84, w: 0.13, h: 0.17 });
      }
    }
  }

  function garages(home: Home, wide: readonly Plane[], look: Look): void {
    const gates = home.seats.filter((s) => GARAGE.test(s.part));
    if (!gates.length) return;
    const roll = dice(`${home.b.id}gate`);
    const usual = gates[0]!.w > 3 ? 'depth_boards5' : GARAGES[roll < 0.34 ? 0 : roll < 0.55 ? 1 : roll < 0.7 ? 2 : roll < 0.83 ? 3 : 4]!;
    const list = usual === 'depth_wooden' ? WOODS : GATES;
    const usually = list[Math.floor(dice(`${home.b.id}gc`) * list.length)]!;
    for (const s of gates) {
      const key = `${home.b.id}${Math.round(s.x * 10)}${Math.round(s.z * 10)}`;
      const part = usual !== 'depth_wooden' && s.w < 3 && dice(`${key}open`) < 0.05 ? 'depth_open' : usual;
      const tint = dice(`${key}other`) < 0.22 ? list[Math.floor(dice(`${key}c`) * list.length)]! : usually;
      put(s.chunk, part, { ...s, tint: linear(mix(tint, [0.5, 0.5, 0.48], 0.12 * dice(`${key}pale`))) });
    }
    if (home.b.h > 4.6) return;
    for (const p of wide) {
      const own = p.seats.filter((s) => GARAGE.test(s.part)).sort((a, b) => at(p, a) - at(p, b));
      own.slice(1).forEach((s, i) => { // a pier between two doors
        const [a, b] = [at(p, own[i]!) + own[i]!.w / 2, at(p, s) - s.w / 2];
        if (b - a > 0.2 && b - a < 1.6) block(p, (a + b) / 2, s.y - 0.1, Math.min(0.3, b - a - 0.08), s.h + 0.28, 0.035, mix(look.paint, look.socle, 0.25));
      });
      if (p.e1 - p.e0 < 1.5) continue;
      const [mid, long] = [(p.e0 + p.e1) / 2, p.e1 - p.e0];
      block(p, mid, p.y1 - 0.17, long + 0.12, 0.15, 0.07, dice(`${home.b.id}edge`) < 0.5 ? [0.45, 0.46, 0.47] : [0.27, 0.28, 0.3]);
    }
  }
}
