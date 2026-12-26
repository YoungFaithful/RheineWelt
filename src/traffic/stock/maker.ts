// Vehicle bodies in code: a skin over cross-sections, boxes, bars and wheels, everything of one
// surface in one shape with the colour in its corners. Local: rail or road at 0, −z is forwards.
import * as THREE from 'three';

/** `lamp` is lit white or red, `tail` red and brighter when braking; `display` shows line and destination, `rollsign` the same as printed cloth; `name` and `number` are
 * plain letters in the colour of the piece (texts: view.ts). */
export type Surface = 'paint' | 'glass' | 'lamp' | 'tail' | 'display' | 'rollsign' | 'name' | 'number';
export type Shape = Partial<Record<Surface, THREE.BufferGeometry>>;
export type P3 = [number, number, number];
export type Look = string | { colour: string; surface: Surface };

/** Cross-section from the lower edge to the middle of the roof: half width and height. */
export type Section = readonly (readonly [number, number])[];
/** A place along the body: share of the width, and metres the front leans back per metre above `waist`. */
export interface Station { z: number; wide: number; lean: number }

export const GLASS: Look = { colour: '#1a2126', surface: 'glass' };
export const DARK = '#232527';
export const LAMP: Look = { colour: '#ffffff', surface: 'lamp' };

export const sorted = (z: number[]): number[] => [...new Set(z.map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b);
export const within = (list: readonly (readonly [number, number])[], z: number): boolean => list.some(([a, b]) => z > a && z < b);

export const upright = (z: number): Station => ({ z, wide: 1, lean: 0 });
/** The nose, and a station at every cut behind it up to `end`. */
export const stations = (nose: readonly Station[], cuts: number[], end = Infinity): Station[] => [...nose, ...sorted(cuts).filter((z) => z > nose[nose.length - 1]!.z + 0.005 && z <= end).map(upright)];

/** Windows of about `wide` metres from a to b, with posts of `post` metres between them. */
export function panes(a: number, b: number, wide: number, post: number): [number, number][] {
  const n = Math.max(1, Math.round((b - a) / wide));
  return Array.from({ length: n }, (_, k) => [a + ((b - a) * k) / n + post / 2, a + ((b - a) * (k + 1)) / n - post / 2]);
}

export class Maker {
  private bags = new Map<Surface, { pos: number[]; nor: number[]; uv: number[]; col: number[] }>();
  private tint = new THREE.Color();

  /** A flat piece with its corners in order; it faces away from `inside`. */
  face(p: readonly [P3, P3, P3, P3], look: Look, inside: P3): void {
    const { colour, surface } = typeof look === 'string' ? { colour: look, surface: 'paint' as const } : look;
    const [a, b, c, d] = p.map((q) => new THREE.Vector3(...q)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const n = c.clone().sub(a).cross(d.clone().sub(b));
    if (n.lengthSq() < 1e-10) return;
    n.normalize();
    const middle = a.clone().add(b).add(c).add(d).multiplyScalar(0.25);
    const flip = middle.sub(new THREE.Vector3(...inside)).dot(n) < 0;
    if (flip) n.negate();
    let bag = this.bags.get(surface);
    if (!bag) this.bags.set(surface, (bag = { pos: [], nor: [], uv: [], col: [] }));
    this.tint.set(colour);
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
    for (const i of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
      bag.pos.push(...p[i]!);
      bag.nor.push(n.x, n.y, n.z);
      bag.uv.push(...uv[i]!);
      bag.col.push(this.tint.r, this.tint.g, this.tint.b);
    }
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, look: Look): void {
    const m: P3 = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    for (const z of [z0, z1]) this.face([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], look, m);
    for (const x of [x0, x1]) this.face([[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]], look, m);
    for (const y of [y0, y1]) this.face([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], look, m);
  }

  /** A block over a convex outline [x, z]; its top is `inset` metres smaller all round. */
  block(outline: readonly (readonly [number, number])[], y0: number, y1: number, look: Look, inset = 0): void {
    const n = outline.length;
    const cx = outline.reduce((s, p) => s + p[0], 0) / n;
    const cz = outline.reduce((s, p) => s + p[1], 0) / n;
    const m: P3 = [cx, (y0 + y1) / 2, cz];
    const top = outline.map(([x, z]): readonly [number, number] => {
      const d = Math.hypot(x - cx, z - cz) || 1;
      return [x - ((x - cx) / d) * inset, z - ((z - cz) / d) * inset];
    });
    outline.forEach((p, i) => {
      const [q, tp, tq] = [outline[(i + 1) % n]!, top[i]!, top[(i + 1) % n]!];
      this.face([[p[0], y0, p[1]], [q[0], y0, q[1]], [tq[0], y1, tq[1]], [tp[0], y1, tp[1]]], look, m);
      this.face([[tp[0], y1, tp[1]], [tq[0], y1, tq[1]], [cx, y1, cz], [cx, y1, cz]], look, m);
    });
  }

  /** A thin bar between two points. */
  bar(a: P3, b: P3, thick: number, look: Look): void {
    const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize();
    const u = new THREE.Vector3(Math.abs(d.x) > 0.9 ? 0 : 1, Math.abs(d.x) > 0.9 ? 1 : 0, 0).cross(d).normalize().multiplyScalar(thick / 2);
    const w = d.clone().cross(u);
    const c = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, k]) => u.clone().multiplyScalar(i!).addScaledVector(w, k!));
    const at = (q: P3, k: number): P3 => [q[0] + c[k % 4]!.x, q[1] + c[k % 4]!.y, q[2] + c[k % 4]!.z];
    const m: P3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    for (let k = 0; k < 4; k++) this.face([at(a, k), at(a, k + 1), at(b, k + 1), at(b, k)], look, m);
  }

  /** What one sees through a window of a tram by day: the light of the windows across, seats before it, now and then a pole.
   *  Flat pieces on the pane, in its own material: no further mesh and no further draw call. `x` = half width at the pane. */
  room(side: number, x: number, z0: number, z1: number, y0: number, y1: number, seats: readonly [string, string] | null): void {
    const plate = (a: number, b: number, low: number, high: number, off: number, colour: string, slant = 0): void => {
      const w = side * (x + off);
      if (b - a > 0.02) this.face([[w, low, a], [w, low, b], [w, high, b - slant], [w, high, a + slant]], { colour, surface: 'glass' }, [0, (low + high) / 2, (a + b) / 2]);
    };
    const [a, b] = [z0 + 0.05, z1 - 0.05];
    const sill = y0 + (y1 - y0) * 0.3;
    plate(a, b, sill, y1 - 0.12, 0.002, '#4b565c'); // the panes across
    plate(a, b, y1 - 0.2, y1 - 0.15, 0.003, '#8f928c'); // the row of lamps under the ceiling
    if (seats) for (let z = a + 0.12; z + 0.42 < b; z += 0.78) {
      plate(z, z + 0.42, y0 + 0.02, y0 + (y1 - y0) * 0.44, 0.004, seats[0], 0.035);
      plate(z + 0.09, z + 0.33, y0 + (y1 - y0) * 0.44, y0 + (y1 - y0) * 0.55, 0.004, seats[1], 0.03);
    }
    const pole = seats ? b - 0.1 : (a + b) / 2;
    plate(pole - 0.018, pole + 0.018, y0 + 0.02, y1 - 0.05, 0.005, '#a98a2c');
  }

  /** A round plate or drum on the axis `along` (x: a wheel, z: a lamp). */
  drum(x: number, y: number, z: number, r: number, thick: number, along: 'x' | 'z', rim: Look, face: Look = rim, sides = 12): void {
    const p = (i: number, side: number, k = 1): P3 => {
      const [c, s] = [Math.cos((i / sides) * 2 * Math.PI) * r * k, Math.sin((i / sides) * 2 * Math.PI) * r * k];
      return along === 'x' ? [x + (side * thick) / 2, y + s, z + c] : [x + c, y + s, z + (side * thick) / 2];
    };
    const m: P3 = [x, y, z];
    for (let i = 0; i < sides; i++) {
      this.face([p(i, -1), p(i, 1), p(i + 1, 1), p(i + 1, -1)], rim, m);
      for (const side of [-1, 1]) this.face([p(i, side), p(i + 1, side), p(i, side, 0), p(i, side, 0)], face, m);
    }
  }

  /** Railway wheels: two axles in a frame. */
  bogie(z: number, base: number, r: number, wide: number): void {
    for (const dz of [-base / 2, base / 2]) for (const x of [-0.75, 0.75]) this.drum(x, r, z + dz, r, 0.13, 'x', '#77726b', '#3f3c39', 10);
    for (const side of [-1, 1]) this.box(side * wide - 0.06, r * 0.7, z - base / 2 - r, side * wide + 0.06, r * 1.7, z + base / 2 + r, DARK);
    this.box(-wide, r * 0.8, z - 0.3, wide, r * 1.5, z + 0.3, DARK);
  }

  /** Current collector with one bent arm. */
  collector(y: number, z: number, top: number): void {
    const dark = '#2e2f31';
    this.box(-0.55, y, z - 0.5, 0.55, y + 0.14, z + 0.5, '#55585a');
    const knee = (y + top) / 2;
    for (const x of [-0.3, 0.3]) this.bar([x, y + 0.14, z + 0.4], [x * 0.5, knee, z - 0.9], 0.07, dark);
    for (const x of [-0.15, 0.15]) this.bar([x, knee, z - 0.9], [x * 2, top, z + 0.2], 0.05, dark);
    for (const dz of [-0.15, 0.15]) this.bar([-0.8, top, z + 0.2 + dz], [0.8, top, z + 0.2 + dz], 0.05, dark);
  }

  /** The old kind: two arms that open like scissors. */
  scissors(y: number, z: number, top: number): void {
    const dark = '#3b3d3e';
    const knee = y + (top - y) * 0.5;
    for (const x of [-0.7, 0.7]) {
      for (const end of [-1, 1]) {
        this.bar([x, y, z + end * 0.45], [x * 0.85, knee, z + end * 1.15], 0.06, dark);
        this.bar([x * 0.85, knee, z + end * 1.15], [x * 0.7, top, z + end * 0.15], 0.045, dark);
      }
    }
    for (const end of [-1, 1]) {
      this.bar([-0.6, knee, z + end * 1.15], [0.6, knee, z + end * 1.15], 0.04, dark);
      this.bar([-0.6, knee, z + end * 1.15], [0.5, top, z + end * 0.15], 0.03, dark);
      this.bar([-0.8, top, z + end * 0.15], [0.8, top, z + end * 0.15], 0.06, '#8a8c8a');
    }
  }

  /** Draws the sides and the roof between the stations. `look`: what is at this height, place and side (1 = right). */
  skin(section: Section, at: readonly Station[], waist: number, look: (y: number, z: number, side: number) => Look): void {
    const point = (s: Station, i: number, side: number): P3 => [side * section[i]![0] * s.wide, section[i]![1], s.z + s.lean * Math.max(0, section[i]![1] - waist)];
    for (let k = 0; k + 1 < at.length; k++) {
      const [a, b] = [at[k]!, at[k + 1]!];
      const z = (a.z + b.z) / 2;
      for (let i = 0; i + 1 < section.length; i++) {
        const y = (section[i]![1] + section[i + 1]![1]) / 2;
        for (const side of [-1, 1]) this.face([point(a, i, side), point(b, i, side), point(b, i + 1, side), point(a, i + 1, side)], look(y, z, side), [0, Math.min(y, 1.8), z]);
      }
    }
  }

  /** Closes the body at a station. `into` = which way the body lies: 1 behind it, −1 before it. */
  cap(section: Section, s: Station, waist: number, into: 1 | -1, look: (y: number) => Look): void {
    for (let i = 0; i + 1 < section.length; i++) {
      const [[x0, y0], [x1, y1]] = [section[i]!, section[i + 1]!];
      const [z0, z1] = [y0, y1].map((y) => s.z + s.lean * Math.max(0, y - waist)) as [number, number];
      this.face([[-x0 * s.wide, y0, z0], [x0 * s.wide, y0, z0], [x1 * s.wide, y1, z1], [-x1 * s.wide, y1, z1]], look((y0 + y1) / 2), [0, (y0 + y1) / 2, s.z + into * 3]);
    }
  }

  /** A sign on the leaning front, `off` metres before it, readable from outside. */
  sign(s: Station, waist: number, half: number, y0: number, y1: number, surface: 'display' | 'rollsign', off = 0.03): void {
    const z = (y: number): number => s.z + s.lean * Math.max(0, y - waist) - off;
    // seen from the front, +x is on the left
    this.face([[half, y0, z(y0)], [-half, y0, z(y0)], [-half, y1, z(y1)], [half, y1, z(y1)]], { colour: '#ffffff', surface }, [0, (y0 + y1) / 2, s.z + 3]);
  }

  /** Letters on a side (1 = right), `long` metres, their middle at z. Upright for who stands there. */
  label(side: number, x: number, y: number, z: number, long: number, high: number, surface: 'name' | 'number', colour: string): void {
    const [a, b, w] = [z + (side * long) / 2, z - (side * long) / 2, side * (x + 0.012)];
    this.face([[w, y - high / 2, a], [w, y - high / 2, b], [w, y + high / 2, b], [w, y + high / 2, a]], { colour, surface }, [0, y, z]);
  }

  /** The same on the front, its middle at x. */
  plate(x: number, y: number, z: number, long: number, high: number, surface: 'name' | 'number', colour: string): void {
    const [a, b, w] = [x + long / 2, x - long / 2, z - 0.015];
    this.face([[a, y - high / 2, w], [b, y - high / 2, w], [b, y + high / 2, w], [a, y + high / 2, w]], { colour, surface }, [x, y, z + 3]);
  }

  shape(): Shape {
    const out: Shape = {};
    for (const [s, b] of this.bags) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      out[s] = g;
    }
    return out;
  }
}
