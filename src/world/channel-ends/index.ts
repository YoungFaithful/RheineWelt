// The walls at the ends of streams and ditches as one mesh per tile (switch `channelEnds`; where they stand: src/water/channel-ends.ts).
// Drawn with the material of the plain walls: its corners carry the colour, a height below -0.5 in `uv` says "no windows".
import * as THREE from 'three';
import { WALL, type ChannelEnd } from '../../water/channel-ends';
import { geometryOf, still } from '../meshes';

type Rgb = readonly [number, number, number];
type P = readonly [across: number, up: number, into: number];
const CONCRETE: Rgb = [0.34, 0.325, 0.28];
const COPING: Rgb = [0.43, 0.415, 0.365];
const WET: Rgb = [0.105, 0.112, 0.075];
const DARK: Rgb = [0.006, 0.007, 0.007];
/** A small pipe has a low head wall of old stone, with turf on what fills it. */
const STONE: Rgb = [0.17, 0.158, 0.128];
const STONE_TOP: Rgb = [0.215, 0.2, 0.162];
const TURF: Rgb = [0.085, 0.1, 0.034];
const SOIL: Rgb = [0.05, 0.042, 0.026];
const STEEL: Rgb = [0.06, 0.07, 0.062];
/** Up to here the wall is wet and a little green. */
const DAMP = 0.12;

export function channelEndMesh(ends: readonly ChannelEnd[], material: THREE.Material): THREE.Mesh | null {
  if (!ends.length) return null;
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const e of ends) {
    const [FACE, TOP] = e.pipe ? [STONE, STONE_TOP] : [CONCRETE, COPING];
    /** Four corners, with the clock seen from outside; a colour for each. */
    const quad = (p: readonly [P, P, P, P], c: readonly [Rgb, Rgb, Rgb, Rgb] | Rgb): void => {
      const w = p.map(([a, u, d]) => [e.x - e.fz * a + e.fx * d, e.y + u, e.z + e.fx * a + e.fz * d] as const);
      const [i, j] = [[0, 1, 2].map((k) => w[1]![k]! - w[0]![k]!), [0, 1, 2].map((k) => w[3]![k]! - w[0]![k]!)];
      const n = [i[1]! * j[2]! - i[2]! * j[1]!, i[2]! * j[0]! - i[0]! * j[2]!, i[0]! * j[1]! - i[1]! * j[0]!];
      const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
      const first = pos.length / 3;
      w.forEach((q, k) => {
        pos.push(...q);
        nor.push(-n[0]! / l, -n[1]! / l, -n[2]! / l);
        col.push(...(typeof c[0] === 'number' ? (c as Rgb) : (c as readonly Rgb[])[k]!));
        uv.push(p[k]![0] + p[k]![2] + e.x, -3 - p[k]![1] - p[k]![2] * 0.3);
      });
      idx.push(first, first + 2, first + 1, first, first + 3, first + 2);
    };
    /** Upright faces of a block seen from the water and from the sides, and its top. */
    const block = (a0: number, a1: number, u0: number, u1: number, d0: number, d1: number, c: Rgb): void => {
      const cuts = u0 < DAMP && u1 > DAMP ? [u0, DAMP * 0.6, DAMP * 1.6, u1].filter((u) => u >= u0 && u <= u1) : [u0, u1];
      const shade = (u: number): Rgb => (u <= DAMP ? WET : c);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const [b, t] = [cuts[k]!, cuts[k + 1]!];
        const s = [shade(b), shade(b), shade(t), shade(t)] as const;
        quad([[a1, b, d0], [a0, b, d0], [a0, t, d0], [a1, t, d0]], s);
        quad([[a0, b, d0], [a0, b, d1], [a0, t, d1], [a0, t, d0]], s);
        quad([[a1, b, d1], [a1, b, d0], [a1, t, d0], [a1, t, d1]], s);
        quad([[a0, b, d1], [a1, b, d1], [a1, t, d1], [a0, t, d1]], s);
      }
      quad([[a1, u1, d0], [a0, u1, d0], [a0, u1, d1], [a1, u1, d1]], c);
      if (u0 > DAMP) quad([[a0, u0, d0], [a1, u0, d0], [a1, u0, d1], [a0, u0, d1]], c);
    };
    const { foot, thick } = WALL;
    const body = e.top - 0.12;
    if (e.pipe) {
      block(-e.left, e.right, foot, body, 0, e.depth, FACE);
      const r = e.pipe / 2;
      const mid = e.under - r;
      const round = (k: number, radius: number, d: number): P => [Math.sin((k / 16) * Math.PI * 2) * radius, mid + Math.cos((k / 16) * Math.PI * 2) * radius, d];
      for (let k = 0; k < 16; k++) {
        quad([round(k, r + 0.07, -0.16), round(k + 1, r + 0.07, -0.16), round(k + 1, r, -0.16), round(k, r, -0.16)], FACE);
        quad([round(k + 1, r + 0.07, -0.16), round(k, r + 0.07, -0.16), round(k, r + 0.07, 0), round(k + 1, r + 0.07, 0)], FACE);
        quad([round(k, r, -0.16), round(k + 1, r, -0.16), round(k + 1, r, -0.01), round(k, r, -0.01)], [WET, WET, DARK, DARK]);
        quad([round(k, r, -0.01), round(k + 1, r, -0.01), [0, mid, -0.01], [0, mid, -0.01]], DARK);
      }
    } else {
      // the block behind, black where the openings are, and before it piers and the beam
      block(-e.left, e.right, foot, body, thick, Math.max(e.depth, thick + 0.1), FACE);
      let from = -e.left;
      for (const [a, w] of [...e.openings, [e.right + 0.5, 1] as const]) {
        block(from, a - w / 2, foot, e.under, 0, thick, FACE);
        from = a + w / 2;
      }
      block(-e.left, e.right, e.under, body, 0, thick, FACE);
      for (const [a, w] of e.openings) {
        quad([[a + w / 2, foot, thick - 0.01], [a - w / 2, foot, thick - 0.01], [a - w / 2, e.under, thick - 0.01], [a + w / 2, e.under, thick - 0.01]], DARK);
        if (!e.inlet) continue;
        // a grating keeps branches out where the water goes in: it leans against the wall
        const n = Math.round(w / 0.15);
        for (let k = 0; k <= n; k++) {
          const x = a - w / 2 + (w * k) / n;
          const [b, t] = [[-0.45, -0.32], [e.under + 0.12, -0.02]] as const;
          quad([[x + 0.012, b[0], b[1]], [x - 0.012, b[0], b[1]], [x - 0.012, t[0], t[1]], [x + 0.012, t[0], t[1]]], STEEL);
          quad([[x - 0.012, b[0], b[1]], [x - 0.012, b[0], b[1] + 0.05], [x - 0.012, t[0], t[1] + 0.02], [x - 0.012, t[0], t[1]]], STEEL);
          quad([[x + 0.012, b[0], b[1] + 0.05], [x + 0.012, b[0], b[1]], [x + 0.012, t[0], t[1]], [x + 0.012, t[0], t[1] + 0.02]], STEEL);
        }
        block(a - w / 2 - 0.05, a + w / 2 + 0.05, e.under + 0.08, e.under + 0.13, -0.05, 0, STEEL);
      }
    }
    // a coping a foot wide on the wall and on its two ends, which run back into the bank; between them it is filled with earth
    block(-e.left - 0.04, e.right + 0.04, body, e.top, -0.05, thick, TOP);
    if (e.depth > thick + 0.2) {
      const side = 0.2;
      block(-e.left - 0.04, -e.left + side, body, e.top, thick, e.depth, TOP);
      block(e.right - side, e.right + 0.04, body, e.top, thick, e.depth, TOP);
      quad([[e.right - side, e.top - 0.05, thick], [-e.left + side, e.top - 0.05, thick], [-e.left + side, e.top - 0.05, e.depth], [e.right - side, e.top - 0.05, e.depth]], e.pipe ? TURF : SOIL);
    }
    // wings run out along the banks and down with them
    for (const way of [-1, 1]) {
      const a0 = way < 0 ? -e.left : e.right;
      const long = e.pipe ? 1 : 2;
      const [s, c] = [Math.sin(0.61) * long * way, -Math.cos(0.61) * long];
      const t = 0.22;
      const end = Math.min(0.3, e.top);
      const p = [[a0, 0], [a0 + s, c], [a0 + s + t * way, c + 0.1], [a0 + t * way, thick]] as const;
      const face = (i: number, j: number, hi: number, hj: number): void => {
        const q: [P, P, P, P] = [[p[i]![0], foot, p[i]![1]], [p[j]![0], foot, p[j]![1]], [p[j]![0], hj, p[j]![1]], [p[i]![0], hi, p[i]![1]]];
        quad(way > 0 ? q : [q[1], q[0], q[3], q[2]], [WET, WET, FACE, FACE]);
      };
      face(1, 0, end, body);
      face(2, 1, end, end);
      face(3, 2, body, end);
      const lid: [P, P, P, P] = [[p[0]![0], body, p[0]![1]], [p[1]![0], end, p[1]![1]], [p[2]![0], end, p[2]![1]], [p[3]![0], body, p[3]![1]]];
      quad(way > 0 ? lid : [lid[1], lid[0], lid[3], lid[2]], TOP);
    }
  }
  const g = geometryOf({ position: [pos, 3], normal: [nor, 3], color: [col, 3], uv: [uv, 2] }, idx);
  g.computeBoundingSphere();
  return still(new THREE.Mesh(g, material), 'channel ends', 'both');
}
