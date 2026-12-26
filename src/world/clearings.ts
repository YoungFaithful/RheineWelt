// Strips where no tree and no shrub stands, though the map has some there: a trail through a wood. Whoever needs one says
// so before the world is loaded; the plants of a tile are planned without what stands in it (tiles/things.ts).
// Beside them, strips closed only to the people of the town, for as long as an event lasts.
interface Strip {
  /** Points [x, z] in turn, and metres to each side. */
  line: readonly (readonly number[])[];
  half: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
const strips: Strip[] = [];
const closed = new Set<Strip>();

function strip(line: readonly (readonly number[])[], half: number): Strip {
  const [xs, zs] = [line.map((p) => p[0]!), line.map((p) => p[1]!)];
  return { line, half, x0: Math.min(...xs) - half, x1: Math.max(...xs) + half, z0: Math.min(...zs) - half, z1: Math.max(...zs) + half };
}

export function clearStrip(line: readonly (readonly number[])[], half: number): void {
  strips.push(strip(line, half));
}

/** Nobody of the town walks here until the returned function is called; plants stay. */
export function closeToWalkers(line: readonly (readonly number[])[], half: number): () => void {
  const s = strip(line, half);
  closed.add(s);
  return () => void closed.delete(s);
}

export const isCleared = (p: { x: number; z: number }): boolean => within(strips, p);
export const isClosedToWalkers = (p: { x: number; z: number }): boolean => within(closed, p);

function within(some: Iterable<Strip>, p: { x: number; z: number }): boolean {
  for (const s of some) {
    if (p.x < s.x0 || p.x > s.x1 || p.z < s.z0 || p.z > s.z1) continue;
    for (let i = 0; i + 1 < s.line.length; i++) {
      const [[ax, az], [bx, bz]] = [s.line[i] as [number, number], s.line[i + 1] as [number, number]];
      const [dx, dz] = [bx - ax, bz - az];
      const t = Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
      if ((ax + dx * t - p.x) ** 2 + (az + dz * t - p.z) ** 2 < s.half ** 2) return true;
    }
  }
  return false;
}

/** For tests only. */
export const forgetClearings = (): void => {
  strips.length = 0;
  closed.clear();
};
