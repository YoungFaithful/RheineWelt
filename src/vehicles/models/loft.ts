// One closed skin lofted through cross sections along z, for hulls of aircraft. It is cut while still unrolled: `q` = metres
// round the section (0 on top, positive to the right, ±half underneath), and z. So windows, gaps and stripes follow the curve,
// and the skin stays closed between them.
import * as THREE from 'three';
import { MAT, type Sketch, type V3 } from '../sketch';
import { curve, cutSurface, even, strip, type Cut, type P2 } from '../shell';

/** Rubber, gaps and openings: dark from both sides, for the skin is open to the cabin. */
export const DARK = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.95, side: THREE.DoubleSide });

export interface Sections {
  tip: number;
  end: number;
  /** A quarter turn is this many metres of `q`: about right in the cabin. */
  round: number;
  /** Half the width, height of the widest place, top and underside, each over z. */
  wide: readonly P2[];
  middle: readonly P2[];
  top: readonly P2[];
  under: readonly P2[];
  /** Shape above and below the middle: 1 = round, less = boxier. */
  upper: readonly P2[];
  lower: readonly P2[];
  /** Grid of the skin: round and along. */
  rows: number;
  rings: number;
}

/** The convex outline drawn in by `d` metres on all sides. */
export function inset(shape: readonly P2[], d: number): P2[] {
  const turn = Math.sign(shape.reduce((sum, p, i) => sum + p[0] * shape[(i + 1) % shape.length]![1] - shape[(i + 1) % shape.length]![0] * p[1], 0));
  let out: P2[] = [...shape];
  shape.forEach((p, i) => {
    const n = shape[(i + 1) % shape.length]!;
    const l = Math.hypot(n[0] - p[0], n[1] - p[1]);
    if (l < 1e-6) return;
    const far = (o: P2): number => (turn * ((n[0] - p[0]) * (o[1] - p[1]) - (n[1] - p[1]) * (o[0] - p[0]))) / l - d;
    out = out.flatMap((o, k) => {
      const m = out[(k + 1) % out.length]!;
      const [a, b] = [far(o), far(m)];
      const keep: P2[] = a >= 0 ? [o] : [];
      if (a * b < 0) keep.push([o[0] + ((m[0] - o[0]) * a) / (a - b), o[1] + ((m[1] - o[1]) * a) / (a - b)]);
      return keep;
    });
  });
  return out;
}

export const cut = (mat: THREE.Material | null, shape: readonly P2[]): Cut[] => [{ face: 'front', shape, mat }, { face: 'front', shape: shape.map(([q, z]) => [-q, z] as const), mat }];
/** Glass with its dark rubber edge. */
export const pane = (shape: readonly P2[], edge = 0.02): Cut[] => [...cut(DARK, shape), ...cut(MAT.glass, inset(shape, edge))];
export const gap = (points: readonly P2[], width = 0.009, closed = false): Cut[] => points.flatMap((p, i) => {
  const n = points[i + 1] ?? (closed ? points[0]! : null);
  return n && Math.hypot(n[0] - p[0], n[1] - p[1]) > 1e-4 ? cut(DARK, strip(p, n, width)) : [];
});

export function loft(o: Sections) {
  const { tip: TIP, end: END, round: ROUND, rows: ROWS, rings: RINGS } = o;
  const HALF = Math.PI * ROUND;
  /** Degrees from the top to `q`. */
  const deg = (d: number): number => (d / 180) * HALF;
  /** Over z, worked out over the root of the distance from the tip: so the nose becomes round and not pointed. */
  const over = (points: readonly P2[]): ((z: number) => number) => {
    const f = curve(points.map(([z, v]) => [Math.sqrt(z - TIP), v] as const));
    return (z) => f(Math.sqrt(Math.max(0, z - TIP)));
  };
  const [wide, middle, top, under, upper, lower] = [over(o.wide), over(o.middle), over(o.top), over(o.under), over(o.upper), over(o.lower)];
  const power = (v: number, e: number): number => Math.sign(v) * Math.abs(v) ** e;
  function skin(q: number, z: number): V3 {
    const [s, c] = [Math.sin(q / ROUND), Math.cos(q / ROUND)];
    const e = (c > 0 ? upper : lower)(z);
    const m = middle(z);
    return [wide(z) * power(s, e), m + (c > 0 ? top(z) - m : m - under(z)) * power(c, e), z];
  }
  const V = (p: V3): THREE.Vector3 => new THREE.Vector3(...p);
  function outward(q: number, z: number): THREE.Vector3 {
    if (z < TIP + 1e-3) return new THREE.Vector3(0, 0, -1);
    const d = Math.min(1e-3, (z - TIP) / 2);
    return V(skin(q, z + d)).sub(V(skin(q, z - d))).cross(V(skin(q + 2e-3, z)).sub(V(skin(q - 2e-3, z)))).normalize();
  }
  /** Where on the right side the skin is `y` high at `z`. */
  function at(z: number, y: number): P2 {
    const m = middle(z);
    const c = y > m ? Math.min(1, (y - m) / (top(z) - m)) ** (1 / upper(z)) : -(Math.min(1, (m - y) / (m - under(z))) ** (1 / lower(z)));
    return [Math.acos(c) * ROUND, z];
  }
  /** Where on the upper right the skin is `x` from the middle. */
  const beside = (z: number, x: number): P2 => [Math.asin(Math.min(1, x / wide(z)) ** (1 / upper(z))) * ROUND, z];
  /** Half the width inside at this height. */
  const room = (z: number, y: number): number => skin(at(z, y)[0], z)[0];
  /** Where along the nose the line `q` is `y` high. */
  function level(q: number, y: number): P2 {
    let [a, b] = [TIP, -0.6];
    for (let i = 0; i < 30; i++) {
      const m = (a + b) / 2;
      if (skin(q, m)[1] < y) a = m;
      else b = m;
    }
    return [q, b];
  }
  /** The unrolled grid; closer rings at the nose. */
  const qs = even(-HALF, HALF, ROWS);
  const zs = even(0, Math.sqrt(END - TIP), RINGS).map((u) => TIP + u * u);
  /** The skin in pieces by material; null stands for the paint, which each vehicle has of its own. */
  function cutHull(cuts: readonly Cut[]): [THREE.Material | null, THREE.BufferGeometry][] {
    const grid = qs.map((q) => zs.map((z) => V(skin(q, z))));
    const flat: number[] = [];
    for (let i = 0; i < ROWS; i++) {
      for (let j = 0; j < RINGS; j++) {
        const c = (a: number, b: number): number[] => [qs[i + a]!, zs[j + b]!, 0];
        flat.push(...c(0, 0), ...c(0, 1), ...c(1, 1), ...c(0, 0), ...c(1, 1), ...c(1, 0));
      }
    }
    const sheet = new THREE.BufferGeometry();
    sheet.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
    sheet.setAttribute('normal', new THREE.Float32BufferAttribute(flat.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    const p = new THREE.Vector3();
    const paint = new THREE.Material(); // only a mark
    return cutSurface(sheet, new THREE.Matrix4(), paint, cuts).map(([mat, g]) => {
      const [pos, nor] = [g.getAttribute('position'), g.getAttribute('normal')];
      for (let k = 0; k < pos.count; k++) {
        const [q, z] = [pos.getX(k), pos.getY(k)];
        // onto the flat triangle it was cut from, not onto the true curve: no slit opens towards the uncut neighbour
        const i = Math.max(0, Math.min(ROWS - 1, Math.floor(((q + HALF) / (2 * HALF)) * ROWS)));
        const j = Math.max(0, Math.min(RINGS - 1, Math.floor((Math.sqrt(Math.max(0, z - TIP)) / Math.sqrt(END - TIP)) * RINGS)));
        const [a, b] = [(q - qs[i]!) / (qs[i + 1]! - qs[i]!), (z - zs[j]!) / (zs[j + 1]! - zs[j]!)];
        p.copy(grid[i]![j]!).multiplyScalar(1 - Math.max(a, b)).addScaledVector(grid[i + 1]![j + 1]!, Math.min(a, b));
        if (b > a) p.addScaledVector(grid[i]![j + 1]!, b - a);
        else p.addScaledVector(grid[i + 1]![j]!, a - b);
        pos.setXYZ(k, p.x, p.y, p.z);
        const n = outward(q, z);
        nor.setXYZ(k, n.x, n.y, n.z);
      }
      return [mat === paint ? null : mat, g];
    });
  }
  /** Puts a shape onto the skin: its y points outwards, its z along the hull to the back. */
  function onSkin(s: Sketch, mat: THREE.Material, g: THREE.BufferGeometry, [q, z]: P2, out = 0): void {
    const n = outward(q, z);
    const back = V(skin(q, z + 0.01)).sub(V(skin(q, z - 0.01))).normalize();
    s.add(mat, g.applyMatrix4(new THREE.Matrix4().makeBasis(n.clone().cross(back), n, back).setPosition(V(skin(q, z)).addScaledVector(n, out))));
  }

  /** Lining inside the skin, `deep` metres from it, seen from inside; `from` and `to` = its upper and lower edge over z. */
  function lining(s: Sketch, mat: THREE.Material, z0: number, z1: number, from: (z: number) => number, to: (z: number) => number, deep: number, n: P2 = [8, 12]): void {
    const [pos, nor, index]: [number[], number[], number[]] = [[], [], []];
    for (let j = 0; j <= n[1]; j++) {
      const z = z0 + ((z1 - z0) * j) / n[1];
      for (let i = 0; i <= n[0]; i++) {
        const q = from(z) + ((to(z) - from(z)) * i) / n[0];
        const o = outward(q, z);
        pos.push(...V(skin(q, z)).addScaledVector(o, -deep).toArray());
        nor.push(-o.x, -o.y, -o.z);
        const k = j * (n[0] + 1) + i;
        if (i < n[0] && j < n[1]) for (const v of to(z) > from(z) ? [k, k + 1, k + n[0] + 2, k, k + n[0] + 2, k + n[0] + 1] : [k, k + n[0] + 2, k + 1, k, k + n[0] + 1, k + n[0] + 2]) index.push(v);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(index);
    s.add(mat, g);
  }
  return { deg, skin, at, beside, room, level, cutHull, onSkin, lining };
}
