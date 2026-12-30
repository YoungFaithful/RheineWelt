// What lies on pavements and parking lanes of a used town (switch `realPavements`): caps of valves and house connections, oil where
// cars stand and cross, leaves under trees, moss on the shady side at the back, gum, litter at the kerb. Every mark has its reason
// in the place; which of the possible places carry one is the same in every run. The pictures are those of the street kit
// (materials.ts) and lie in the same layer as the wear of the carriageway. Pure.
import type { ParkingRow } from '../../core/types';
import type { Decal } from './catalogue';
import { along, hash, type KerbPoint } from './geometry';
import type { Site } from './site';
import { Surface } from './surface-map';

/** The sun stands in the south: what has a house so close on its south side is damp. */
const SHADE = 5;
/** From one stain to the next, metres (their middles; each may lie a little off). */
const APART = 11.5;

export function placeWear(site: Site, parking: readonly ParkingRow[]): Decal[] {
  const out: Decal[] = [];
  const put = (kind: string, on: Surface, x: number, z: number, rotation: number, scale: number, alpha: number): void => {
    if (site.surface.at(x, z) === on) out.push({ kind, x, z, rotation, scale, alpha });
  };
  /** A spot `d` metres behind the kerb; in front of it below zero. */
  const spot = (k: KerbPoint, d: number): [number, number] => [k.x + k.nx * d, k.z + k.nz * d];
  for (const run of site.kerbs.runs) {
    if (!run[0] || !site.wants(run[0].kerb.line)) continue;
    // a side of a street has its own character: some are swept, some are not
    const side = hash(run[0].x, run[0].z);
    for (const k of run) {
      const step = Math.round(k.at / 0.5);
      const [a, b, c] = [hash(k.x, k.z), hash(k.z, k.x + 3), hash(k.x + 7, k.z)];
      const ahead = along(k.nz, -k.nx);
      if (k.drop && k.drop !== 'corner') continue;
      if (k.depth < 1) continue;
      const back = k.depth - 0.25;
      if (step % 24 === 5 && a < 0.7) put('decal-valve', Surface.pavement, ...spot(k, 0.5 + 0.3 * b), ahead, 0.9 + 0.2 * c, 1);
      if (step % 38 === 17 && a < 0.6 && back > 1.2) put('decal-hydrant', Surface.pavement, ...spot(k, 0.7 + (back - 1.1) * b), ahead + (c < 0.5 ? Math.PI / 2 : 0), 0.8 + 0.3 * c, 0.95);
      if (step % 92 === 40 && a < 0.7 && back > 1.6) put('decal-manhole', Surface.pavement, ...spot(k, 1 + (back - 1.6) * b), ahead, 0.95, 1);
      if (step % 7 === 3 && a < 0.12 + 0.3 * side) put('decal-gum', Surface.pavement, ...spot(k, 0.7 + (back - 0.7) * b), c * 6, 0.8 + 0.5 * c, 0.75);
      if (step % 13 === 6 && a < 0.05 + 0.25 * side) put('decal-litter', Surface.pavement, ...spot(k, 0.5 + b * 0.5), c * 6, 0.6 + 0.4 * c, 0.95);
      if (step % 6 === 2 && site.trunk({ x: k.x + k.nx, z: k.z + k.nz, hx: 3.5, hz: 3.5, r: 0 }) && a < 0.75) {
        put('decal-leaves', Surface.pavement, ...spot(k, 0.4 + (back - 0.4) * b * b), c * 6, 0.6 + 0.7 * c, 0.6 + 0.35 * b);
      }
      if (step % 3 === 1) {
        const [x, z] = spot(k, k.depth - 0.12);
        const damp = site.houses.has(x, z + SHADE) || site.houses.has(x, z + SHADE / 2);
        if (a < (damp ? 0.6 : 0.1)) put('decal-moss', Surface.pavement, x, z, ahead + (b - 0.5) * 0.1, 0.45 + 0.6 * c, damp ? 0.6 : 0.4);
      }
    }
  }
  // the only stains without a drain or a bin at hand: where cars stand they drip, mostly under the engine, and never two close together
  const stains: [number, number][] = [];
  for (const row of parking) {
    if (!site.wants(row.line)) continue;
    for (let i = 0, next = 1.5, s0 = 0; i + 3 < row.line.length; i += 2) {
      const [ax, az, bx, bz] = [row.line[i]!, row.line[i + 1]!, row.line[i + 2]!, row.line[i + 3]!];
      const l = Math.hypot(bx - ax, bz - az);
      for (; next < s0 + l; next += 2.9) {
        const t = (next - s0) / l;
        const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
        const [a, b] = [hash(x, z), hash(z, x)];
        if (a > 0.6 || stains.some(([p, q]) => Math.hypot(p - x, q - z) < APART)) continue;
        stains.push([x, z]);
        for (const on of [Surface.lane, Surface.pavement]) put('decal-stain', on, x + (b - 0.5) * 0.9, z + (a - 0.3) * 1.2, b * 6, 0.3 + 0.55 * b, 0.3 + 0.5 * a);
      }
      s0 += l;
    }
  }
  return out;
}
