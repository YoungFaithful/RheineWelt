// The current of the Rhine: along the map's line, round its bends, downstream (north from Benrath to the city).
// Fast in the middle and slow along the banks; between the groynes a bank is near on every side, so it is slow
// there too. Harbour basins hardly move, all other waters stand still.
import type { Water } from '../vehicles/water';

type P = { x: number; z: number };

export const STREAM = {
  /** m/s in the middle; the Rhine at Düsseldorf does 1 to 2 at ordinary levels. */
  middle: 1.55,
  /** Share of it right at the bank, and the metres from the bank to full speed. */
  atBank: 0.1,
  full: 90,
  /** m/s in a harbour basin. */
  harbour: 0.08,
};
/** The line of the river is at most this far from its water. */
const REACH = 450;
/** Nearer than this to a bank the current runs along it, not into it. */
const ALONG = 25;
/** Worked out at the corners of a grid and mixed in between: smooth, and cheap to ask at every step. */
const CELL = 8;

export class StreamField {
  /** Lines of the river, drawn downstream: x, z, x, z … */
  readonly lines: number[][] = [];
  private corners = new Map<string, P>();

  constructor(private bed: Pick<Water, 'typeAt' | 'bank'>) {}

  at(x: number, z: number): P {
    if (!this.lines.length) return { x: 0, z: 0 };
    const [u, v] = [x / CELL, z / CELL];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [s, t] = [u - i, v - j];
    const out = { x: 0, z: 0 };
    for (const [a, b, share] of [[0, 0, (1 - s) * (1 - t)], [1, 0, s * (1 - t)], [0, 1, (1 - s) * t], [1, 1, s * t]] as const) {
      const c = this.corner(i + a, j + b);
      out.x += c.x * share;
      out.z += c.z * share;
    }
    return out;
  }

  private corner(i: number, j: number): P {
    const key = `${i},${j}`;
    let c = this.corners.get(key);
    if (!c) {
      if (this.corners.size > 20_000) this.corners.clear();
      this.corners.set(key, (c = this.work(i * CELL, j * CELL)));
    }
    return c;
  }

  private work(x: number, z: number): P {
    const still = { x: 0, z: 0 };
    const type = this.bed.typeAt(x, z);
    if (type !== 'river' && type !== 'harbour') return still;
    const way = this.direction(x, z);
    if (!way) return still;
    const bank = this.bed.bank(x, z, STREAM.full);
    const near = Math.min(1, (bank?.distance ?? STREAM.full) / STREAM.full);
    const speed = type === 'harbour' ? STREAM.harbour : STREAM.middle * (STREAM.atBank + (1 - STREAM.atBank) * near * (2 - near));
    const flow = { x: way.x * speed, z: way.z * speed };
    if (bank && bank.distance > 0.01 && bank.distance < ALONG) {
      const [nx, nz] = [(bank.x - x) / bank.distance, (bank.z - z) / bank.distance];
      const into = Math.max(0, flow.x * nx + flow.z * nz) * (1 - bank.distance / ALONG);
      flow.x -= nx * into;
      flow.z -= nz * into;
    }
    return flow;
  }

  /** Downstream there; the nearest pieces of the line count most, so that it turns gently in a bend. */
  private direction(x: number, z: number): P | null {
    const parts: { d: number; x: number; z: number }[] = [];
    let least = REACH;
    for (const line of this.lines) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        const [ax, az] = [line[i]!, line[i + 1]!];
        const [dx, dz] = [line[i + 2]! - ax, line[i + 3]! - az];
        const len = Math.hypot(dx, dz);
        if (len < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (len * len)));
        const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
        if (d > REACH) continue;
        least = Math.min(least, d);
        parts.push({ d, x: dx / len, z: dz / len });
      }
    }
    const sum = { x: 0, z: 0 };
    for (const p of parts) {
      const w = Math.exp((least - p.d) / 40);
      sum.x += p.x * w;
      sum.z += p.z * w;
    }
    const n = Math.hypot(sum.x, sum.z);
    return n > 1e-6 ? { x: sum.x / n, z: sum.z / n } : null;
  }
}
