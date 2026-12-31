// Houses of a row in calm colours: when a tile's baked houses are there, their walls, roofs, edges and chimneys are
// repainted before they reach the graphics card. Shapes, textures and the baked files stay as they are.
// Which colours: ./rules.ts. The far view's plain blocks are toned in its shader (CALM_BLOCKS).
import * as THREE from 'three';
import type { RoadLine } from '../../core/types';
import own from '@region/content/house-families.json';
import { RingIndex, grow, noBounds } from '../lines';
import { breathe as pause, type Rest } from '../tiles/pace';
import { BRICK, FLAT, PLASTER, ROOF, dressRows, hsv, pull, rgb, type Dress, type House, type Range, type Rgb } from './rules';

interface ChunkLike {
  near: THREE.Group;
  far: THREE.Group;
}
/** What the bake gave a house: its largest wall and its largest pitched roof, linear. */
interface Baked {
  dress: Dress;
  wall: Rgb | null;
  roof: Rgb | null;
  brick: boolean;
  /** Its colours were read from pictures of this very house: they stay (switch `realHouseColours`). */
  real?: boolean;
}

const WALLS = /^(render|brick|clinker|concrete)$/;
const PITCHED = /^(tiles|slate)$/;
const LEVEL = /^(gravel|bitumen)$/;
/** Metres beyond the tile within which the neighbours' houses have a say. More changes nothing in the four middle tiles. */
const RIM = 200;
/** From this share upwards of its normal a face is a roof. */
const UP = 0.2;
const KINDS = ['', 'render', 'brick', 'clinker', 'concrete', 'tiles', 'slate', 'gravel', 'bitumen', 'trim'];
/** One number for a colour (8 bits each, as in the files) on one kind of face of one house. */
const keyOf = (c: Rgb, n: number, kind: string, up: boolean): number =>
  (((n + 1) * KINDS.length + Math.max(0, KINDS.indexOf(kind))) * 2 + Number(up)) * 0x1000000 + Math.round(c[0] * 255) * 0x10000 + Math.round(c[1] * 255) * 0x100 + Math.round(c[2] * 255);
/** The palace has a colour of its own. */
const APART = /^31001_3031/;

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const linear = (c: Rgb): Rgb => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as unknown as Rgb;
export const srgb = (c: Rgb): Rgb => c.map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) as unknown as Rgb;
const apart = (a: Rgb, b: Rgb): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/** Colours nobody could give to a house: loud ones lose strength, the rest stays. `most` = strength allowed. */
export function calm(c: Rgb, most = 0.36): Rgb {
  const [h, s, v] = hsv(c);
  return s > most && v > 0.25 ? rgb(h, most, v * (1 - 0.35 * (s - most))) : c;
}

/** Is `c` this wall, a little lighter or darker as the walls of one house are? */
function shadeOf(c: Rgb, wall: Rgb): boolean {
  const [r, g, b] = [c[0] / Math.max(wall[0], 0.004), c[1] / Math.max(wall[1], 0.004), c[2] / Math.max(wall[2], 0.004)];
  const middle = (r + g + b) / 3;
  return middle > 0.7 && middle < 1.35 && Math.max(Math.abs(r - middle), Math.abs(g - middle), Math.abs(b - middle)) < 0.09;
}
/** A tone of the house moves with it. All linear. */
const move = (c: Rgb, was: Rgb, now: Rgb): Rgb => [0, 1, 2].map((k) => Math.min(1, c[k]! * (now[k]! / Math.max(was[k]!, 0.004)))) as unknown as Rgb;

/** Plinths and shaded walls may be darker than the family's own walls, not stronger or of another hue. */
const darker = (r: Range): Range => ({ h: r.h, s: r.s, v: [r.v[0] * 0.55, Math.min(0.94, r.v[1] * 1.05)] });

/** The new colour of a corner; `kind` = material of the mesh, '' in the far level. All linear. */
export function repaint(c: Rgb, kind: string, up: boolean, house: Baked | null): Rgb {
  if (!house) return linear(calm(srgb(c), (up && !WALLS.test(kind)) || /^(render|concrete)$/.test(kind) ? 0.2 : 0.36));
  if (house.real) return linear(calm(srgb(c), 0.5));
  const { dress } = house;
  const now = linear(house.brick ? dress.brick : dress.plaster);
  const range = darker(house.brick ? BRICK : PLASTER[dress.family]);
  if (WALLS.test(kind)) return house.wall ? linear(pull(srgb(move(c, house.wall, now)), range)) : now;
  const tiles = (was: Rgb): Rgb => linear(pull(srgb(move(c, was, linear(dress.roof))), darker(ROOF[dress.roofFamily])));
  if (PITCHED.test(kind)) return house.roof ? tiles(house.roof) : linear(dress.roof);
  if (LEVEL.test(kind)) return linear(pull(mix(srgb(c), dress.flat, 0.5), FLAT[dress.roofFamily]));
  // edges, and the far level where everything is one mesh
  if (!up && house.wall && shadeOf(c, house.wall)) return linear(pull(srgb(move(c, house.wall, now)), range));
  if (house.roof) {
    if (shadeOf(c, house.roof)) return tiles(house.roof);
    // boards along the verge are mixed from the tiles (facade_gen.py, roof_edge)
    if (apart(srgb(c), mix(srgb(house.roof), [0.2, 0.2, 0.2], 0.3)) < 0.03) return linear(mix(dress.roof, [0.2, 0.2, 0.2], 0.3));
  }
  if (kind === '' && up) return linear(pull(mix(srgb(c), dress.flat, 0.5), FLAT[dress.roofFamily]));
  return linear(calm(srgb(c), hsv(srgb(c))[2] > 0.55 ? 0.2 : 0.4));
}

/** Simple houses without their detailed ones, which alone say what each house wears: loud colours lose their strength, no more. */
export async function calmFar(meshes: readonly THREE.Mesh[], breathe: Rest = pause): Promise<void> {
  const made = new Map<number, Rgb>();
  for (const { geometry } of meshes) {
    const [C, N] = [geometry.getAttribute('color') as THREE.BufferAttribute, geometry.getAttribute('normal')];
    for (let i = 0; i < C.count; i++) {
      if (i % 3000 === 2999) await breathe();
      const [c, up]: [Rgb, boolean] = [[C.getX(i), C.getY(i), C.getZ(i)], N.getY(i) > UP];
      const key = keyOf(c, -1, '', up);
      let now = made.get(key);
      if (!now) made.set(key, (now = repaint(c, '', up, null)));
      C.setXYZ(i, ...now);
    }
    C.needsUpdate = true;
  }
}

/** Models that stand in an ordinary street: red cladding becomes the red of bricks. */
export const calmsLandmark = (name: string): boolean => own.landmarks.includes(name);
export function calmLandmark(geometry: THREE.BufferGeometry, material: string): void {
  const C = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!C || !/^(trim|render|brick)$/.test(material)) return;
  for (let i = 0; i < C.count; i++) {
    const c = srgb([C.getX(i), C.getY(i), C.getZ(i)]);
    const [h, s] = hsv(c);
    if ((h < 28 || h > 335) && s > BRICK.s[1]) C.setXYZ(i, ...linear(pull(c, { h: BRICK.h, s: [0, BRICK.s[1]], v: [0, BRICK.v[1]] })));
  }
  C.needsUpdate = true;
}

/** What a tile's loader knows of the map around it. */
export interface Around {
  /** The tile's own buildings. */
  own: readonly House[];
  /** Those of the tiles beside it. */
  near: readonly House[];
  roads: readonly RoadLine[];
  /** Ids of the houses that keep the colours of the bake. */
  real?: ReadonlySet<string>;
}

export async function calmHouses(chunks: readonly ChunkLike[], map: Around, breathe: Rest = pause): Promise<void> {
  if (!map.own.length) return;
  const index = new RingIndex(map.own.map((b) => b.ring));
  /** Number of the building at a point; roofs reach a little over their walls. */
  const at = (x: number, z: number): number => {
    const n = index.at(x, z);
    if (n >= 0) return n;
    for (const r of [0.5, 1.1]) {
      for (let k = 0; k < 8; k++) {
        const o = index.at(x + r * Math.cos((k * Math.PI) / 4), z + r * Math.sin((k * Math.PI) / 4));
        if (o >= 0) return o;
      }
    }
    return -1;
  };

  // ---- whose corner is it, and what did the bake give each house
  const skins: { mesh: THREE.Mesh; kind: string; owner: Int32Array }[] = [];
  const area = new Map<number, { n: number; roof: boolean; kind: string; c: Rgb; size: number }>();
  for (const chunk of chunks) {
    for (const o of [...chunk.near.children, ...chunk.far.children] as THREE.Mesh[]) {
      if ((o as THREE.InstancedMesh).isInstancedMesh) continue;
      const far = o.parent === chunk.far;
      const kind = far ? '' : o.name.split('_')[1]!;
      const g = o.geometry;
      const [P, N, C] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('color')];
      const tris = g.index!.array;
      const owner = new Int32Array(P.count).fill(-1);
      const m = o.matrix.elements;
      const place = (i: number): [number, number, number] => {
        const [x, y, z] = [P.getX(i), P.getY(i), P.getZ(i)];
        return [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!];
      };
      const walls = WALLS.test(kind);
      const pitched = PITCHED.test(kind);
      for (let k = 0; k < tris.length; k += 3) {
        if (k % 600 === 0) await breathe();
        const [a, b, c] = [tris[k]!, tris[k + 1]!, tris[k + 2]!];
        const up = N.getY(a) > UP;
        const votes = (pitched && up) || (walls && !up);
        // the corners of one face belong to one house
        let n = Math.max(owner[a]!, owner[b]!, owner[c]!);
        if (n >= 0 && !votes) {
          owner[a] = owner[b] = owner[c] = n;
          continue;
        }
        const [p, q, r] = [place(a), place(b), place(c)];
        const back = up ? 0 : 0.25;
        if (n < 0) n = at((p[0] + q[0] + r[0]) / 3 - N.getX(a) * back, (p[2] + q[2] + r[2]) / 3 - N.getZ(a) * back);
        owner[a] = owner[b] = owner[c] = n;
        if (n < 0 || !votes) continue;
        const [e, f] = [[q[0] - p[0], q[1] - p[1], q[2] - p[2]], [r[0] - p[0], r[1] - p[1], r[2] - p[2]]] as [Rgb, Rgb];
        const size = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]);
        const tone: Rgb = [C.getX(a), C.getY(a), C.getZ(a)];
        const key = keyOf(tone, n, kind, up);
        const sum = area.get(key);
        if (sum) sum.size += size;
        else area.set(key, { n, roof: up, kind, c: tone, size });
      }
      skins.push({ mesh: o, kind, owner });
    }
  }
  const bakes = new Map<string, Omit<Baked, 'dress'>>();
  const largest = new Map<string, number>();
  for (const { n, roof, kind, c, size } of area.values()) {
    const { id } = map.own[n]!;
    const key = `${id}${roof}`;
    if (size <= (largest.get(key) ?? 0)) continue;
    largest.set(key, size);
    const bake = bakes.get(id) ?? bakes.set(id, { wall: null, roof: null, brick: false }).get(id)!;
    if (roof) bake.roof = c;
    else [bake.wall, bake.brick] = [c, kind === 'brick' || kind === 'clinker'];
  }

  // ---- which colours the rows wear
  const box = noBounds();
  for (const b of map.own) for (let i = 0; i < b.ring.length; i += 2) grow(box, b.ring[i]!, b.ring[i + 1]!);
  const houses: House[] = [];
  for (const { id, fn, h, ring } of map.own) {
    const bake = bakes.get(id);
    houses.push({ id, fn, h, ring, ...(bake?.wall && !bake.brick && { wall: srgb(bake.wall) }), ...(bake?.roof && { roof: srgb(bake.roof) }) });
  }
  for (const { id, fn, h, ring } of map.near) if (ring[0]! > box.x0 - RIM && ring[0]! < box.x1 + RIM && ring[1]! > box.z0 - RIM && ring[1]! < box.z1 + RIM) houses.push({ id, fn, h, ring, beside: true });
  const dresses = await dressRows(houses, map.roads, breathe);
  const baked = map.own.map((b): Baked | null => {
    const dress = dresses.get(b.id);
    return dress && !APART.test(b.fn) ? { dress, ...(bakes.get(b.id) ?? { wall: null, roof: null, brick: false }), ...(map.real?.has(b.id) && { real: true }) } : null;
  });

  // ---- paint. A house has few colours: each is worked out once
  const made = new Map<number, Rgb>();
  const once = (c: Rgb, kind: string, up: boolean, n: number): Rgb => {
    const house = n < 0 ? null : baked[n]!;
    if (n >= 0 && !house) return c;
    const key = keyOf(c, n, kind, up);
    let now = made.get(key);
    if (!now) made.set(key, (now = repaint(c, kind, up, house)));
    return now;
  };
  for (const { mesh, kind, owner } of skins) {
    const C = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const N = mesh.geometry.getAttribute('normal');
    for (let i = 0; i < owner.length; i++) {
      if (i % 1500 === 0) await breathe();
      C.setXYZ(i, ...once([C.getX(i), C.getY(i), C.getZ(i)], kind, N.getY(i) > UP, owner[i]!));
    }
    C.needsUpdate = true;
  }
  // parts: the wall round an opening, and what is painted or built like the house
  for (const chunk of chunks) {
    for (const o of chunk.near.children as THREE.InstancedMesh[]) {
      if (!o.isInstancedMesh) continue;
      const [t1, t2] = ['iTint1', 'iTint2'].map((n) => o.geometry.getAttribute(n) as THREE.InstancedBufferAttribute) as [THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute];
      const m = o.instanceMatrix.array;
      for (let i = 0; i < o.count; i++) {
        if (i % 500 === 0) await breathe();
        const e = i * 16;
        const n = at(m[e + 12]! - m[e + 8]! * 0.25, m[e + 14]! - m[e + 10]! * 0.25);
        const house = n < 0 ? null : baked[n]!;
        if (!house?.wall) continue;
        const [wall, own]: [Rgb, Rgb] = [[t1.getX(i), t1.getY(i), t1.getZ(i)], [t2.getX(i), t2.getY(i), t2.getZ(i)]];
        if (shadeOf(wall, house.wall)) t1.setXYZ(i, ...once(wall, '', false, n));
        // window frames, doors and gutters keep their paint
        if (o.name === 'chimney') t2.setXYZ(i, ...once(own, '', false, n));
      }
      t1.needsUpdate = t2.needsUpdate = true;
    }
  }
}

/** GLSL for the plain blocks of the far view (`vColor` still sRGB): the same roofs lose their orange, loud walls their strength. */
export const CALM_BLOCKS = /* glsl */ `
{ float top = max( vColor.r, max( vColor.g, vColor.b ) ), strong = ( top - min( vColor.r, min( vColor.g, vColor.b ) ) ) / max( top, 0.001 );
  float most = normal.y > 0.5 ? 0.22 : 0.3;
  if ( strong > most ) vColor.rgb = ( top - ( top - vColor.rgb ) * most / strong ) * ( 1.0 - 0.35 * ( strong - most ) ); }
`;
