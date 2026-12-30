// Which timetable somebody on foot stands in front of. Pure.

export interface Case {
  /** Id of the stop's pole. */
  id: string;
  x: number;
  z: number;
  /** The way the sheet faces. */
  nx: number;
  nz: number;
  /** A sheet on the back as well. */
  both: boolean;
}

/** Metres from which a timetable can be opened, and the widest angle between the look and the case (cosine). */
export const REACH = 3;
const LOOK = Math.cos((35 * Math.PI) / 180);
/** From this side of the sheet it can still be read: 75 degrees off its middle. */
const SIDE = Math.cos((75 * Math.PI) / 180);

/** The nearest case within reach whose sheet shows to the reader and which he looks at. (lx, lz) = the way he looks, any length. */
export function inFront(cases: readonly Case[], x: number, z: number, lx: number, lz: number): Case | null {
  const look = Math.hypot(lx, lz);
  let best: [number, Case] | null = null;
  for (const c of cases) {
    const [dx, dz] = [c.x - x, c.z - z];
    const d = Math.hypot(dx, dz);
    if (d > REACH || d < 0.05 || look < 1e-6) continue;
    const facing = -(dx * c.nx + dz * c.nz) / (d * Math.hypot(c.nx, c.nz));
    if ((c.both ? Math.abs(facing) : facing) < SIDE || (dx * lx + dz * lz) / (d * look) < LOOK) continue;
    if (!best || d < best[0]) best = [d, c];
  }
  return best && best[1];
}
