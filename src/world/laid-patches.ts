// Paved places the ground classes of the baked world have as gravel, soil or lawn, drawn by hand from the air photo: the promenade and the
// paths of red clinker round the Rheinturm. Outlines in the region's content/ground/laid.json. Runs in the picture worker
// (tiles/worker.ts), so nothing of its own is drawn for it. Pure.
import data from '@region/content/ground/laid.json';
import { borders, GROWN, PAVED, type Layers } from './laid-ground';

export interface LaidPatch {
  name: string;
  /** Corners x, z, x, z, … */
  ring: number[];
}
export const PATCHES: readonly LaidPatch[] = data.patches;

const boxOf = ({ ring }: LaidPatch): [number, number, number, number] => {
  const [x, z] = [ring.filter((_, i) => i % 2 === 0), ring.filter((_, i) => i % 2 === 1)];
  return [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)];
};
/** Those that reach into a tile. */
export const patchesIn = (x0: number, z0: number, size: number): LaidPatch[] => PATCHES.filter((p) => {
  const [ax, az, bx, bz] = boxOf(p);
  return ax < x0 + size && bx > x0 && az < z0 + size && bz > z0;
});

/** `x0`, `z0`: corner of the tile, `metres`: size of a pixel. Changes the layers it is given; returns how many pixels. */
export function layPatches(g: Layers, patches: readonly LaidPatch[], x0: number, z0: number, metres: number): number {
  const n = Math.sqrt(g.classes.length);
  const touched: number[] = [];
  for (const p of patches) {
    const { ring: r } = p;
    const [ax, az, bx, bz] = boxOf(p);
    // the stones lie along its longest side
    let [long, way] = [0, 0];
    for (let i = 0; i < r.length; i += 2) {
      const [dx, dz] = [r[(i + 2) % r.length]! - r[i]!, r[(i + 3) % r.length]! - r[i + 1]!];
      if (Math.hypot(dx, dz) > long) [long, way] = [Math.hypot(dx, dz), Math.atan2(dz, dx)];
    }
    const quarter = Math.PI / 2;
    const angle = Math.round((((way % quarter) + quarter) % quarter) / quarter * 256) & 255;
    for (let j = Math.max(0, Math.floor((az - z0) / metres)); j < Math.min(n, (bz - z0) / metres); j++) {
      const z = z0 + (j + 0.5) * metres;
      for (let i = Math.max(0, Math.floor((ax - x0) / metres)); i < Math.min(n, (bx - x0) / metres); i++) {
        const x = x0 + (i + 0.5) * metres;
        let is = false;
        for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) if (r[a + 1]! > z !== r[b + 1]! > z && x < ((r[b]! - r[a]!) * (z - r[a + 1]!)) / (r[b + 1]! - r[a + 1]!) + r[a]!) is = !is;
        const k = j * n + i;
        if (!is || ![g.classes, g.drawn].some((l) => l && GROWN.has(l[k]!))) continue;
        for (const l of [g.classes, g.drawn]) if (l && GROWN.has(l[k]!)) l[k] = PAVED;
        if (g.angle) g.angle[k] = angle;
        touched.push(k);
      }
    }
  }
  borders(g, touched, metres);
  return touched.length;
}
