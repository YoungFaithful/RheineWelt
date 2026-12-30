// The lattice masts of the railway's overhead line, for the street kit's own lists and material. Its wires are in the one mesh
// of all wires of a tile (../tram-wires/look.ts).
import * as THREE from 'three';
import { RAIL_MASTS, type RailMast } from './mast-model';

/** Weathered grey-green paint, linear; and what the ageing of the kit's posts knows a shaft by (../finer/posts.ts). */
const PAINT = [0.1, 0.13, 0.11] as const;
const SHAFT = 0.06;
/** Half the width of a corner post along the lattice, and of a lattice bar. */
const POST = 0.05;
const BAR = 0.025;
/** The foot goes on into the ground, for slopes. */
const DEEP = 0.6;

type P3 = readonly [number, number, number];

/** Two posts that lean towards each other, z across the track, with a zigzag of flat bars on both faces. */
export function mastShape(m: RailMast, near: boolean, uv: readonly [number, number]): THREE.BufferGeometry {
  const [p, n]: [number[], number[]] = [[], []];
  const quad = (a: P3, b: P3, c: P3, d: P3, way: P3): void => {
    const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]] as const;
    const faces = (u[1]! * v[2]! - u[2]! * v[1]!) * way[0] + (u[2]! * v[0]! - u[0]! * v[2]!) * way[1] + (u[0]! * v[1]! - u[1]! * v[0]!) * way[2] > 0;
    for (const q of faces ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) {
      p.push(...q);
      n.push(...way);
    }
  };
  /** Half the width at a height. */
  const half = (y: number): number => m.foot + ((m.top - m.foot) * y) / m.high;
  const top = m.high;
  for (const side of [-1, 1]) {
    const [z0, z1] = [side * half(-DEEP), side * half(top)];
    const [i0, i1] = [z0 - side * 2 * POST, z1 - side * 2 * POST];
    const x = m.deep;
    quad([-x, -DEEP, z0], [x, -DEEP, z0], [x, top, z1], [-x, top, z1], [0, 0, side]);
    quad([-x, -DEEP, i0], [x, -DEEP, i0], [x, top, i1], [-x, top, i1], [0, 0, -side]);
    for (const k of [-1, 1]) quad([k * x, -DEEP, z0], [k * x, -DEEP, i0], [k * x, top, i1], [k * x, top, z1], [k, 0, 0]);
    quad([-x, top, i1], [x, top, i1], [x, top, z1], [-x, top, z1], [0, 1, 0]);
  }
  if (near) for (const face of [-1, 1]) for (let i = 0; i < m.fields; i++) {
    const [y0, y1] = [BAR + ((top - 2 * BAR) * i) / m.fields, BAR + ((top - 2 * BAR) * (i + 1)) / m.fields];
    const dir = i % 2 ? 1 : -1;
    const [z0, z1] = [-dir * (half(y0) - POST), dir * (half(y1) - POST)];
    const x = face * (m.deep - 0.005);
    for (const way of [-1, 1]) quad([x, y0 - BAR, z0], [x, y0 + BAR, z0], [x, y1 + BAR, z1], [x, y1 - BAR, z1], [way, 0, 0]);
  }
  const count = p.length / 3;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => uv).flat(), 2));
  g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(Array.from({ length: count }, () => [...PAINT, SHAFT]).flat().map((v) => Math.round(v * 255))), 4, true));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Adds the masts to the meshes of the kit, named as its own are. */
export function addRailMasts(kit: Map<string, THREE.BufferGeometry>): void {
  // the kit's paint lies in one cell of its picture: every point takes the spot of a painted post
  const painted = kit.get('lamp-park.near.opaque')?.getAttribute('uv');
  const uv: [number, number] = painted ? [painted.getX(0), painted.getY(0)] : [0.25, 0.4];
  for (const [name, m] of Object.entries(RAIL_MASTS)) for (const level of ['near', 'far'] as const) kit.set(`${name}.${level}.opaque`, mastShape(m, level === 'near', uv));
}
