// House fronts from layers: when the houses of a tile are there, those on the streets of the region's list get a plan
// (plan.ts), their walls the numbers of their layers, and their windows and doors pictures in the openings (look.ts).
// The baked world stays as it is: only what is on its way to the graphics card is changed.
import * as THREE from 'three';
import listed from '@region/content/fronts/streets.json';
import { insideRing } from '../lines';
import { LAYER_DETAIL } from '../look';
import { breathe } from '../tiles/pace';
import { DRESSED, EMPTY, MODE, layers, pictureGeometry } from './look';
import { dice, isRoomWindow, planFronts, storeysOf, type Front, type House, type Opening } from './plan';

interface TileData {
  buildings: { id: string; fn: string; h: number; ring: number[] }[];
  roads: { name?: string | null; class: string; line: number[] }[];
}
interface Outline {
  ring: number[];
  box: [number, number, number, number];
}
interface Home extends House {
  rings: Outline[];
  toRoad: [number, number];
}
interface ChunkLike {
  id: string;
  box: THREE.Box3;
  near: THREE.Group;
  far: THREE.Group;
}
interface Picture {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  h: number;
  layer: number;
  mode: number;
  tint: readonly [number, number, number];
  seed: number;
}
/** A flat piece of wall without any opening that looks at the street. */
interface Blank {
  home: Home;
  nx: number;
  nz: number;
  d: number;
  t0: number;
  t1: number;
  y0: number;
  y1: number;
  area: number;
}

const WALLS = ['render', 'brick', 'clinker', 'concrete'];
/** Metres behind the wall's face where a picture of a window or a door lies. */
const DEEP = 0.105;
/** What was chosen, by house: for tests and pictures. */
export const chosen = new Map<string, Front>();

/** Nearest point of a named street, null when it is out of reach. */
function streetNear(x: number, z: number, roads: TileData['roads']): [number, number, number] | null {
  let best: [number, number, number] | null = null;
  for (const { line } of roads) {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, dx, dz] = [line[i]!, line[i + 1]!, line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const [px, pz] = [ax + dx * t - x, az + dz * t - z];
      const d = Math.hypot(px, pz);
      if (d < listed.reach && (!best || d < best[2])) best = [px / (d || 1), pz / (d || 1), d];
    }
  }
  return best;
}

function homesOf(data: TileData): Home[] {
  const roads = data.roads.filter((r) => r.name && listed.streets.includes(r.name) && !['path', 'footway', 'cycleway', 'service', 'steps'].includes(r.class));
  if (!roads.length) return [];
  const homes = new Map<string, Home>();
  for (const b of data.buildings) {
    if (!b.fn.startsWith('31001_1') || b.h < 4) continue;
    const xs = b.ring.filter((_, i) => i % 2 === 0);
    const zs = b.ring.filter((_, i) => i % 2 === 1);
    const outline: Outline = { ring: b.ring, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] };
    const old = homes.get(b.id);
    if (old) {
      old.rings.push(outline);
      continue;
    }
    // some point of the outline is near enough
    const street = xs.map((x, i) => streetNear(x, zs[i]!, roads)).reduce((a, c) => (c && (!a || c[2] < a[2]) ? c : a), null);
    if (street) homes.set(b.id, { id: b.id, x: (outline.box[0] + outline.box[1]) / 2, z: (outline.box[2] + outline.box[3]) / 2, ground: 0, eaves: 0, openings: [], rings: [outline], toRoad: [street[0], street[1]] });
  }
  return [...homes.values()];
}

const at = (homes: readonly Home[], x: number, z: number): Home | undefined =>
  homes.find((h) => h.rings.some(({ ring, box }) => x >= box[0] && x <= box[1] && z >= box[2] && z <= box[3] && insideRing(x, z, ring)));

const linear = (c: readonly number[]): [number, number, number] => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];

export async function dressFronts(dataUrl: string, chunks: readonly ChunkLike[], kitMaterial: THREE.Material): Promise<void> {
  const homes = homesOf((await (await fetch(dataUrl)).json()) as TileData);
  if (!homes.length) return;

  // ---- which openings and which corners of the walls belong to which house
  type Seat = { o: Opening; mesh: THREE.InstancedMesh; i: number; chunk: ChunkLike };
  const seats = new Map<Home, Seat[]>(homes.map((h) => [h, []]));
  for (const chunk of chunks) {
    for (const mesh of chunk.near.children as THREE.InstancedMesh[]) {
      if (!mesh.isInstancedMesh) continue;
      const size = mesh.geometry.getAttribute('iSize');
      const e = mesh.instanceMatrix.array;
      for (let i = 0; i < mesh.count; i++) {
        const [x, y, z, nx, nz] = [e[i * 16 + 12]!, e[i * 16 + 13]!, e[i * 16 + 14]!, e[i * 16 + 8]!, e[i * 16 + 10]!];
        const home = at(homes, x - nx * 0.25, z - nz * 0.25);
        if (home) seats.get(home)!.push({ o: { part: mesh.name, x, y, z, nx, nz, w: size.getX(i), h: size.getY(i) }, mesh, i, chunk });
      }
      await breathe();
    }
  }
  type Skin = { mesh: THREE.Mesh; owner: (Home | undefined)[]; far: boolean; trim: boolean };
  const skins: Skin[] = [];
  const blanks = new Map<string, Blank>();
  const low = new Map<Home, number[]>();
  const v = new THREE.Vector3();
  for (const chunk of chunks) {
    for (const mesh of [...chunk.near.children, ...chunk.far.children] as THREE.Mesh[]) {
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) continue;
      const mat = mesh.name.split('_')[1]!;
      const far = mesh.parent === chunk.far;
      if (!far && !WALLS.includes(mat) && mat !== 'trim') continue;
      const P = mesh.geometry.getAttribute('position');
      const N = mesh.geometry.getAttribute('normal');
      const uv = mesh.geometry.getAttribute('uv');
      const C = mesh.geometry.getAttribute('color');
      const index = mesh.geometry.index!.array;
      const owner: (Home | undefined)[] = new Array(P.count);
      let any = false;
      for (let k = 0; k < index.length; k += 3) {
        if (k % 6000 === 0) await breathe();
        const [nx, ny, nz] = [N.getX(index[k]!), N.getY(index[k]!), N.getZ(index[k]!)];
        if (Math.abs(ny) > 0.3) continue;
        const p = [0, 1, 2].map((q) => v.fromBufferAttribute(P, index[k + q]!).applyMatrix4(mesh.matrix).toArray());
        const [cx, cz] = [(p[0]![0] + p[1]![0] + p[2]![0]) / 3, (p[0]![2] + p[1]![2] + p[2]![2]) / 3];
        const home = at(homes, cx - nx * 0.25, cz - nz * 0.25);
        if (!home) continue;
        any = true;
        for (let q = 0; q < 3; q++) owner[index[k + q]!] = home;
        if (far || mat === 'trim') continue;
        for (let q = 0; q < 3; q++) {
          low.set(home, low.get(home) ?? []);
          low.get(home)!.push(p[q]![1] - uv.getY(index[k + q]!) / 256);
          if (C.getW(index[k + q]!) < 0.01) home.eaves = Math.max(home.eaves, p[q]![1]);
        }
        const t = p.map((c) => c[0] * nz - c[2] * nx);
        const d = cx * nx + cz * nz;
        const key = `${home.id} ${Math.round(Math.atan2(nx, nz) * 30)} ${Math.round(d * 5)}`;
        const area = Math.abs((t[1]! - t[0]!) * (p[2]![1] - p[0]![1]) - (t[2]! - t[0]!) * (p[1]![1] - p[0]![1])) / 2;
        const b = blanks.get(key) ?? { home, nx, nz, d, t0: Infinity, t1: -Infinity, y0: Infinity, y1: -Infinity, area: 0 };
        blanks.set(key, { ...b, t0: Math.min(b.t0, ...t), t1: Math.max(b.t1, ...t), y0: Math.min(b.y0, ...p.map((c) => c[1])), y1: Math.max(b.y1, ...p.map((c) => c[1])), area: b.area + area });
      }
      if (any) skins.push({ mesh, owner, far, trim: mat === 'trim' });
    }
  }
  for (const h of homes) {
    const l = (low.get(h) ?? []).sort((a, b) => a - b);
    h.ground = l[l.length >> 1] ?? 0;
    h.openings = seats.get(h)!.map((s) => s.o);
    if (!h.eaves) h.eaves = h.ground + 60;
  }
  const real = homes.filter((h) => low.has(h));
  const plans = planFronts(real);
  for (const [id, f] of plans) chosen.set(id, f);

  // ---- walls
  const number = (name: string | null): number => (name ? (layers.get(name)?.index ?? -1) : -1);
  for (const { mesh, owner, far, trim } of skins) {
    await breathe();
    const g = mesh.geometry;
    const C = g.getAttribute('color') as THREE.BufferAttribute;
    if (trim) { // the painted foot of the wall makes room for the socle layer
      const P = g.getAttribute('position');
      const index = g.index!;
      for (let k = 0; k < index.count; k += 3) {
        const home = owner[index.getX(k)];
        if (home && [0, 1, 2].every((q) => v.fromBufferAttribute(P, index.getX(k + q)).applyMatrix4(mesh.matrix).y < home.ground + 1.3)) for (let q = 1; q < 3; q++) index.setX(k + q, index.getX(k));
      }
      index.needsUpdate = true;
      continue;
    }
    const a = far ? null : new Float32Array(owner.length * 4);
    const to = far ? null : new Float32Array(owner.length * 4);
    owner.forEach((home, i) => {
      const f = home && plans.get(home.id);
      if (!f) return;
      const [r, green, b] = linear(f.paint);
      C.setXYZ(i, r, green, b);
      a?.set([number(f.wall), number(f.base), number(f.socle), DRESSED], i * 4);
      to?.set([f.socleTop, f.baseTop, (f.cornice ? 1 : 0) + Math.min(0.98, f.dirt), f.seed], i * 4);
    });
    C.needsUpdate = true;
    if (a && to) {
      g.setAttribute('aFront', new THREE.BufferAttribute(a, 4));
      g.setAttribute('aFrontTo', new THREE.BufferAttribute(to, 4));
    }
  }

  // ---- openings
  const pictures = new Map<ChunkLike, Picture[]>();
  const put = (chunk: ChunkLike, p: Picture): void => void (pictures.get(chunk) ?? pictures.set(chunk, []).get(chunk)!).push(p);
  const none = [1, 1, 1] as const;
  for (const home of real) {
    const f = plans.get(home.id)!;
    const own = seats.get(home)!;
    const frame = linear(f.frame);
    const paint = linear(f.paint);
    const canopy = own.some((s) => s.o.part.startsWith('canopy'));
    /** Free wall round an opening, metres to each side and above and below. */
    const room = (o: Opening, side: number, up: number, down: number): boolean => {
      const t = (q: Opening): number => (q.x - o.x) * o.nz - (q.z - o.z) * o.nx;
      const flat = (q: Opening): boolean => q.nx * o.nx + q.nz * o.nz > 0.99 && Math.abs((q.x - o.x) * o.nx + (q.z - o.z) * o.nz) < 0.3;
      if (own.some(({ o: q }) => q !== o && /^(win|strip|door|shop|garage|balcony|awning)/.test(q.part) && flat(q) && Math.abs(t(q)) < o.w / 2 + q.w / 2 + side && Math.abs(t(q)) + Math.abs(q.y - o.y) > 0.05 && q.y < o.y + o.h + up && q.y + q.h > o.y - down)) return false;
      if (o.y + o.h + up > home.eaves - (f.cornice ? 0.4 : 0.05)) return false;
      return [-1, 1].every((s) => !!at([home], o.x + o.nz * s * (o.w / 2 + side) - o.nx * 0.2, o.z - o.nx * s * (o.w / 2 + side) - o.nz * 0.2) && !at([home], o.x + o.nz * s * (o.w / 2 + side) + o.nx * 0.2, o.z - o.nx * s * (o.w / 2 + side) + o.nz * 0.2));
    };
    const pane = (chunk: ChunkLike, o: Opening, layer: string, deep: number, seed: number): void =>
      put(chunk, { x: o.x - o.nx * deep, y: o.y, z: o.z - o.nz * deep, nx: o.nx, nz: o.nz, w: o.w, h: o.h, layer: number(layer), mode: seed * 7 % 1 < 0.5 && !/^d_/.test(layer) ? MODE.paneTurned : MODE.pane, tint: none, seed });
    /** A band whose hole is exactly the opening; false when it does not fit. */
    const fits = (o: Opening, name: string): boolean => {
      const [x0, y0, x1, y1] = layers.get(name)!.hole!;
      return room(o, (Math.max(x0, 1 - x1) * o.w) / (x1 - x0) + 0.04, (y0 * o.h) / (y1 - y0) + 0.05, ((1 - y1) * o.h) / (y1 - y0));
    };
    const round = (chunk: ChunkLike, o: Opening, name: string, anyway = false): boolean => {
      const l = layers.get(name)!;
      const [x0, y0, x1, y1] = l.hole!;
      const w = o.w / (x1 - x0);
      if (!anyway && !fits(o, name)) return false;
      const shift = (x0 - (1 - x1)) / 2 * w; // hole not in the middle
      put(chunk, { x: o.x + o.nx * 0.03 - o.nz * shift, y: o.y - (1 - y1) * (o.h / (y1 - y0)), z: o.z + o.nz * 0.03 + o.nx * shift, nx: o.nx, nz: o.nz, w, h: o.h / (y1 - y0), layer: l.index, mode: MODE.cut, tint: none, seed: 0 });
      return true;
    };
    const fitting = (names: readonly string[], o: Opening, most: number): string[] => names.filter((n) => Math.abs(Math.log(o.w / o.h / layers.get(n)!.aspect!)) < Math.log(most));
    const pick = <T>(list: readonly T[], key: string): T => list[Math.floor(dice(key) * list.length)]!;
    // a band that suits (nearly) all windows of the house, or none: single bare ones look forgotten
    const most = own.filter((s) => isRoomWindow(s.o)).map((s) => s.o);
    const band = f.band && ([f.band, 'c_plain'].find((name) => most.filter((o) => fits(o, name)).length >= most.length * 0.85) ?? null);
    const clear = (s: Seat): void => {
      s.mesh.setMatrixAt(s.i, new THREE.Matrix4().makeScale(0, 0, 0));
    };
    for (const s of own) {
      const { o, mesh, i, chunk } = s;
      const [t1, t2] = [mesh.geometry.getAttribute('iTint1') as THREE.BufferAttribute, mesh.geometry.getAttribute('iTint2') as THREE.BufferAttribute];
      const key = `${home.id}${Math.round(o.x * 10)}${Math.round(o.y * 10)}${Math.round(o.z * 10)}`;
      if (/^(win|strip|door|garage|shop)/.test(o.part)) t1.setXYZ(i, ...paint);
      if (o.part === 'surround' || o.part === 'shutter') clear(s);
      if (/^(win|strip)/.test(o.part)) {
        t2.setXYZ(i, ...frame);
        const fit = fitting(f.windows, o, 1.5);
        const wide = o.w / o.h > 2.4 ? ['w_band'] : fit;
        if (isRoomWindow(o) && wide.length && dice(`${key}p`) >= f.plain) {
          pane(chunk, o, pick(wide, key), DEEP, dice(`${key}s`));
          t2.setW(i, EMPTY.window);
        }
        const banded = isRoomWindow(o) && !!band && round(chunk, o, band);
        if (f.shutters && isRoomWindow(o) && o.w < 1.8) {
          const [leaf, off] = [Math.min(0.62, o.w / 2), banded ? 0.16 : 0.05];
          if (room(o, leaf + off, 0, 0)) {
            for (const side of [-1, 1]) {
              const m = side * (o.w / 2 + off + leaf / 2);
              put(chunk, { x: o.x + o.nz * m + o.nx * 0.05, y: o.y, z: o.z - o.nx * m + o.nz * 0.05, nx: o.nx, nz: o.nz, w: leaf, h: o.h, layer: number('c_shutters'), mode: side < 0 ? MODE.leftHalf : MODE.rightHalf, tint: f.shutters, seed: 0 });
            }
          }
        }
        // a cellar light in the socle below
        if (isRoomWindow(o) && o.y - home.ground > 1.25 && o.y - home.ground < 2.2 && f.socleTop > 0.4 && dice(`${key}c`) < 0.45) {
          const h = f.socleTop - 0.08;
          const cellar: Opening = { ...o, part: 'cellar', y: home.ground + 0.05, w: h * 1.25, h };
          if (room(cellar, 0.1, 0, 0)) put(chunk, { ...cellar, x: o.x + o.nx * 0.015, z: o.z + o.nz * 0.015, layer: number('c_cellar'), mode: MODE.cut, tint: none, seed: 0 });
        }
      } else if (/^door/.test(o.part)) {
        const fit = fitting(f.door, o, 1.45);
        if (fit.length) {
          pane(chunk, o, pick(fit, key), DEEP + 0.03, dice(`${key}s`));
          t2.setW(i, EMPTY.door);
          if (f.doorBand && !canopy) round(chunk, o, f.doorBand);
        }
      }
      t1.needsUpdate = t2.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
    }
    // ---- a wide bare wall to the street gets the windows its storeys would have
    const storeys = storeysOf(home);
    const typical = own.filter((s) => isRoomWindow(s.o) && s.o.w < 1.9).map((s) => s.o).sort((a, b) => a.w - b.w);
    const size = typical[typical.length >> 1] ?? { w: 1.3, h: 1.38 };
    for (const b of blanks.values()) {
      const [long, high] = [b.t1 - b.t0, b.y1 - b.y0];
      if (b.home !== home || long < 6 || high < 5 || b.area < 0.8 * long * high || b.nx * home.toRoad[0] + b.nz * home.toRoad[1] < 0.6) continue;
      const on = (o: Opening): boolean => o.nx * b.nx + o.nz * b.nz > 0.98 && Math.abs(o.x * b.nx + o.z * b.nz - b.d) < 0.3;
      if (own.some((s) => (isRoomWindow(s.o) || /^(door|shop|balcony)/.test(s.o.part)) && on(s.o))) continue;
      const n = Math.max(2, Math.round((long - 1) / 3.1));
      for (const y of storeys) {
        if (y + size.h > b.y1 - 0.35 || y < b.y0 + 0.3) continue;
        for (let k = 0; k < n; k++) {
          const t = b.t0 + (long * (k + 0.5)) / n;
          const o: Opening = { part: 'added', x: b.d * b.nx + t * b.nz, z: b.d * b.nz - t * b.nx, y, nx: b.nx, nz: b.nz, w: size.w, h: size.h };
          const chunk = chunks.find((c) => own.some((s) => s.chunk === c)) ?? chunks[0]!;
          const key = `${home.id}${y.toFixed(1)}${k}`;
          const fit = fitting(f.windows, o, 1.6);
          pane(chunk, o, pick(fit.length ? fit : f.windows, key), -0.015, dice(key));
          round(chunk, o, band === 'c_brick_arch' ? band : 'c_plain', true);
        }
      }
    }
  }

  // ---- one mesh per block of houses, in the material of the kit
  const m = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const turn = new THREE.Quaternion();
  for (const [chunk, list] of pictures) {
    const g = pictureGeometry();
    const mesh = new THREE.InstancedMesh(g, kitMaterial, list.length);
    const [size, t1, t2] = [0, 0, 0].map(() => new Float32Array(list.length * 4)) as [Float32Array, Float32Array, Float32Array];
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, m.compose(v.set(p.x, p.y, p.z), turn.setFromAxisAngle(up, Math.atan2(p.nx, p.nz)), one));
      size.set([p.w, p.h, 0, p.layer], i * 4);
      t1.set([1, 1, 1, p.seed], i * 4);
      t2.set([...p.tint, p.mode], i * 4);
    });
    g.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 4));
    g.setAttribute('iTint1', new THREE.InstancedBufferAttribute(t1, 4));
    g.setAttribute('iTint2', new THREE.InstancedBufferAttribute(t2, 4));
    mesh.boundingSphere = chunk.box.getBoundingSphere(new THREE.Sphere());
    mesh.boundingSphere.radius += 3;
    mesh.name = 'front pictures';
    mesh.userData.shadow = 'receive';
    mesh.layers.set(LAYER_DETAIL);
    chunk.near.add(mesh);
  }
}
