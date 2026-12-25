// The shortest way with a given radius from one place and direction to another (Dubins): for a bus
// that has to turn where the map has no road for it. Plain sums.

const TAU = 2 * Math.PI;
const mod = (a: number): number => ((a % TAU) + TAU) % TAU;

export interface Pose2 {
  x: number;
  z: number;
  /** Direction of travel. */
  ux: number;
  uz: number;
}

/** Points about `step` metres apart, without the first and with the last. */
export function turnBetween(from: Pose2, to: Pose2, radius: number, step: number): { x: number; z: number }[] {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const d = Math.hypot(dx, dz) / radius;
  const way = Math.atan2(dz, dx);
  const [a, b] = [mod(Math.atan2(from.uz, from.ux) - way), mod(Math.atan2(to.uz, to.ux) - way)];
  const [sa, sb, ca, cb, cab] = [Math.sin(a), Math.sin(b), Math.cos(a), Math.cos(b), Math.cos(a - b)];
  // three pieces: bends (+1, −1) or a straight (0), each with its length in radii
  const ways: [number, number][][] = [];
  const same = (side: 1 | -1): void => {
    const p2 = 2 + d * d - 2 * cab + 2 * d * side * (sa - sb);
    if (p2 < 0) return;
    const m = side > 0 ? Math.atan2(cb - ca, d + sa - sb) : Math.atan2(ca - cb, d - sa + sb);
    ways.push([[side, mod(side * (m - a))], [0, Math.sqrt(p2)], [side, mod(side * (b - m))]]);
  };
  const loop = (side: 1 | -1): void => {
    const k = (6 - d * d + 2 * cab + 2 * d * side * (sb - sa)) / 8;
    if (Math.abs(k) > 1) return;
    const p = mod(TAU - Math.acos(k));
    const t = side > 0 ? mod(-a - Math.atan2(ca - cb, d + sa - sb) + p / 2) : mod(a - Math.atan2(ca - cb, d - sa + sb) + p / 2);
    ways.push([[side, t], [-side, p], [side, mod(side * (b - a) - t + p)]]);
  };
  for (const side of [1, -1] as const) {
    same(side);
    loop(side);
  }
  const length = (w: [number, number][]): number => w.reduce((n, [, l]) => n + l, 0);
  const best = ways.reduce((m, w) => (length(w) < length(m) ? w : m));
  const out: { x: number; z: number }[] = [];
  let [x, z, h] = [from.x, from.z, Math.atan2(from.uz, from.ux)];
  for (const [side, l] of best) {
    const n = Math.ceil((l * radius) / step);
    for (let i = 0; i < n; i++) {
      const part = l / n;
      const chord = side ? 2 * radius * Math.sin(part / 2) : part * radius;
      const at = h + (side * part) / 2;
      x += Math.cos(at) * chord;
      z += Math.sin(at) * chord;
      h += side * part;
      out.push({ x, z });
    }
  }
  return out;
}
