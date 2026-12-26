// The inside of the arena as numbers, without three.js: bowl, stage, what stands on the floor, and where people are.
//
// Frame of the hall: metres from the middle of the pitch, floor at y = 0, the stage at the end towards −z.
// Outer walls and roof follow the building model (tools/bake/landmarks/arena.py): 245 × 202 m, roof 41 m over the floor.

/** The edge of the lowest row: half width, half length, radius of the corners. */
const INNER = { a: 39.5, b: 59, r: 11 };
export const ROOF = 40;

export interface Tier {
  /** Metres from the inner edge to the front of the first row, and its height. */
  from: number;
  base: number;
  rows: number;
  depth: number;
  rise: number;
}
export const TIERS: readonly Tier[] = [
  { from: 0, base: 1.4, rows: 24, depth: 0.8, rise: 0.42 },
  { from: 17.5, base: 15.2, rows: 25, depth: 0.8, rise: 0.56 },
];
/** Behind the last row. */
export const BACK = TIERS[1]!.from + TIERS[1]!.rows * TIERS[1]!.depth + 2.5;

export const STAGE = { half: 26, back: -57.5, front: -40, height: 2.2, walk: { half: 1.6, end: -10, round: 3.6 } } as const;
/** Mixing desk and the two towers with more loudspeakers: middle and half size. */
export const TOWERS = [
  { x: 0, z: 33, hx: 4.5, hz: 3 },
  { x: -23, z: 6, hx: 2.2, hz: 2.2 },
  { x: 23, z: 6, hx: 2.2, hz: 2.2 },
] as const;
/** An open ring in the crowd where people run round. */
export const PIT = { x: -13, z: -17, r: 4.6 } as const;
/** Red hand flares in the crowd: x, z on the floor. */
export const FLARES = [[-21, -9], [-17.5, -6], [12, -14], [17, -3], [-6, -1], [26, 14], [-28, 16], [6, 21], [-12, 24]] as const;
/** People behind this line would only see the side of the stage: cloth hangs there. */
export const BLIND = -38;

export interface Spot {
  x: number;
  z: number;
  /** Outwards. */
  nx: number;
  nz: number;
}

/** Length of the line `off` metres outside the inner edge. */
export function round(off: number): number {
  const { a, b, r } = INNER;
  return 4 * (a - r) + 4 * (b - r) + 2 * Math.PI * (r + off);
}

/** The point `s` metres along that line; it starts in the middle of the side opposite the stage. */
export function along(off: number, s: number): Spot {
  const { a, b, r } = INNER;
  const R = r + off;
  const [w, l, q] = [a - r, b - r, (Math.PI / 2) * R];
  s = ((s % round(off)) + round(off)) % round(off);
  const arc = (cx: number, cz: number, from: number, t: number): Spot => {
    const [nx, nz] = [Math.cos(from + t / R), Math.sin(from + t / R)];
    return { x: cx + nx * R, z: cz + nz * R, nx, nz };
  };
  // from +z to −x, −z, +x and back
  if (s < w) return { x: -s, z: b + off, nx: 0, nz: 1 };
  if ((s -= w) < q) return arc(-w, l, Math.PI / 2, s);
  if ((s -= q) < 2 * l) return { x: -a - off, z: l - s, nx: -1, nz: 0 };
  if ((s -= 2 * l) < q) return arc(-w, -l, Math.PI, s);
  if ((s -= q) < 2 * w) return { x: -w + s, z: -b - off, nx: 0, nz: -1 };
  if ((s -= 2 * w) < q) return arc(w, -l, -Math.PI / 2, s);
  if ((s -= q) < 2 * l) return { x: a + off, z: -l + s, nx: 1, nz: 0 };
  if ((s -= 2 * l) < q) return arc(w, l, 0, s);
  return { x: w - (s - q), z: b + off, nx: 0, nz: 1 };
}

/** Is a place on the floor inside the bowl, `edge` metres from the first row? */
export function onFloor(x: number, z: number, edge = 1.2): boolean {
  const { a, b, r } = INNER;
  const [dx, dz] = [Math.max(0, Math.abs(x) - (a - r)), Math.max(0, Math.abs(z) - (b - r))];
  return Math.hypot(dx, dz) < r - edge;
}

/** Metres from the stage with its walk out into the crowd; below 0 = on it. */
export function fromStage(x: number, z: number): number {
  const { half, front, walk } = STAGE;
  const deck = Math.hypot(Math.max(0, Math.abs(x) - half), Math.max(0, z - front));
  const out = Math.hypot(Math.max(0, Math.abs(x) - walk.half), Math.max(0, z - walk.end));
  return Math.min(deck, out, Math.hypot(x, z - walk.end) - walk.round);
}

export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Where = 'floor' | 'lower' | 'upper';
export interface Guest {
  x: number;
  y: number;
  z: number;
  where: Where;
}

/** Everybody in the hall. `full` 0 … 1 = how many places are taken. */
export function guests(seed: number, full = 1): Guest[] {
  const next = random(seed);
  const out: Guest[] = [];
  // the floor: shoulder to shoulder before the stage, looser towards the back
  for (let z = STAGE.front; z < 59; ) {
    const step = 0.56 + 0.0042 * Math.max(0, z - STAGE.front);
    for (let x = -39; x < 39; x += step) {
      const [px, pz] = [x + (next() - 0.5) * step * 0.7, z + (next() - 0.5) * step * 0.7];
      if (next() > 0.96 * full || !onFloor(px, pz) || fromStage(px, pz) < 2.4) continue;
      if (TOWERS.some((t) => Math.abs(px - t.x) < t.hx + 1 && Math.abs(pz - t.z) < t.hz + 1)) continue;
      const pit = Math.hypot(px - PIT.x, pz - PIT.z);
      if (pit < PIT.r && (pit < PIT.r - 2 || next() > 0.35)) continue;
      out.push({ x: px, y: 0, z: pz, where: 'floor' });
    }
    z += step * 0.95;
  }
  TIERS.forEach((t, k) => {
    for (let i = 0; i < t.rows; i++) {
      const off = t.from + (i + 0.55) * t.depth;
      const length = round(off);
      const blocks = Math.round(round(t.from) / 15);
      for (let s = 0; s < length; s += 0.52) {
        const inBlock = ((s / length) * blocks) % 1;
        const aisle = 0.65 / (length / blocks);
        const p = along(off, s);
        if (next() > 0.965 * full || inBlock < aisle || inBlock > 1 - aisle || p.z < BLIND) continue;
        out.push({ x: p.x + (next() - 0.5) * 0.12, y: t.base + i * t.rise, z: p.z + (next() - 0.5) * 0.12, where: k ? 'upper' : 'lower' });
      }
    }
  });
  return out;
}

/** Metres somebody who walks through the crowd has to himself. */
const ROOM = 0.8;
/** Where a guest steps to while the player's feet are at `me`; null = he can stay. */
export function asideOf(g: Guest, me: readonly [number, number, number]): [number, number] | null {
  if (Math.abs(g.y - me[1]) > 1.2) return null;
  const [dx, dz] = [g.x - me[0], g.z - me[2]];
  const d = Math.hypot(dx, dz);
  if (d >= ROOM * 1.6) return null;
  // those next to him move by almost all of it, those behind them a little: nobody ends up in his neighbour
  const to = ROOM + (d / (ROOM * 1.6)) * ROOM * 0.6;
  return d < 0.01 ? [me[0] + to, me[2]] : [me[0] + (dx / d) * to, me[2] + (dz / d) * to];
}

/** Does this guest stand between the camera and the player? */
export function hides(g: Guest, eye: { x: number; y: number; z: number }, me: readonly [number, number, number]): boolean {
  const [vx, vy, vz] = [me[0] - eye.x, me[1] + 1.3 - eye.y, me[2] - eye.z];
  const long = vx * vx + vy * vy + vz * vz;
  const t = Math.max(0, Math.min(1, ((g.x - eye.x) * vx + (g.y + 1.2 - eye.y) * vy + (g.z - eye.z) * vz) / (long || 1)));
  if (t > 0.95) return false;
  return Math.hypot(eye.x + vx * t - g.x, eye.z + vz * t - g.z) < 0.8 && eye.y + vy * t < g.y + 3 && eye.y + vy * t > g.y - 0.2;
}
