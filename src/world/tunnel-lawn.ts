// Grass goes on over a road tunnel. The ground classes of the baked world have asphalt wherever the map has a road, also where that road
// runs in a tunnel: a dark band as wide as a motorway lay across the park on the Rhine. Over a tunnel the ground takes the kind that
// grows beside the band; where paving, a house or a mapped square is beside it, it stays. Runs in the picture worker
// (tiles/worker.ts), so nothing of its own is drawn for it. Only over the tunnels named in the region's content/ground/laid.json: whether
// the traffic of another one keeps below the ground has to be looked at first. Pure.
import data from '@region/content/ground/laid.json';
import type { AreaShape, RoadLine } from '../core/types';
import { borders, GROWN, type Layers } from './laid-ground';

const ASPHALT = 1;
const GRAVEL = 3;
/** Metres beside the mapped width of a tunnel where the bake still has asphalt, and beside an open road where it is that road's. */
const BESIDE = 10;
const OPEN = 2.5;
/** Ways whose own asphalt it may be. */
const CARS = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street|busway)(_link)?$/;
const LAID = /^(parking|road_area|square|pedestrian)$/;

const NAMED = new Set(data.lawnOver);

type Way = Pick<RoadLine, 'line' | 'width' | 'class' | 'name'> & { tunnel?: unknown; passage?: unknown };
type Area = Pick<AreaShape, 'kind' | 'rings'>;

/** `x0`, `z0`: corner of the tile, `metres`: size of a pixel. Changes the layers it is given; returns how many pixels. */
export function lawnOverTunnels(g: Layers, roads: readonly Way[], areas: readonly Area[], x0: number, z0: number, metres: number): number {
  const tunnels = roads.filter((r) => r.tunnel && !r.passage && CARS.test(r.class) && NAMED.has(r.name ?? ''));
  if (!tunnels.length) return 0;
  const n = Math.sqrt(g.classes.length);
  const near = (ways: readonly Way[], more: number): Uint8Array => {
    const out = new Uint8Array(n * n);
    for (const { line, width } of ways) {
      const r = ((width || 5) / 2 + more) / metres;
      for (let s = 0; s + 3 < line.length; s += 2) {
        const [ax, az, bx, bz] = [(line[s]! - x0) / metres, (line[s + 1]! - z0) / metres, (line[s + 2]! - x0) / metres, (line[s + 3]! - z0) / metres];
        const [dx, dz] = [bx - ax, bz - az];
        const long = dx * dx + dz * dz || 1;
        for (let j = Math.max(0, Math.floor(Math.min(az, bz) - r)); j < Math.min(n, Math.max(az, bz) + r); j++) {
          for (let i = Math.max(0, Math.floor(Math.min(ax, bx) - r)); i < Math.min(n, Math.max(ax, bx) + r); i++) {
            const t = Math.max(0, Math.min(1, ((i + 0.5 - ax) * dx + (j + 0.5 - az) * dz) / long));
            if (Math.hypot(i + 0.5 - ax - dx * t, j + 0.5 - az - dz * t) < r) out[j * n + i] = 1;
          }
        }
      }
    }
    return out;
  };
  const band = near(tunnels, BESIDE);
  const open = near(roads.filter((r) => !r.tunnel && CARS.test(r.class)), OPEN);
  // foot and cycle paths across it stay as wide as they are mapped
  near(roads.filter((r) => !r.tunnel && !CARS.test(r.class)), 0.2).forEach((is, k) => is && (open[k] = 1));
  const laid = areas.filter((a) => LAID.test(a.kind)).flatMap((a) => a.rings.slice(0, 1));
  const onArea = (x: number, z: number): boolean => laid.some((r) => {
    let is = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1]! > z !== r[j + 1]! > z && x < ((r[j]! - r[i]!) * (z - r[i + 1]!)) / (r[j + 1]! - r[i + 1]!) + r[i]!) is = !is;
    return is;
  });
  const strip = new Uint8Array(n * n);
  for (let k = 0; k < n * n; k++) if (band[k] && !open[k] && g.classes[k] === ASPHALT && !onArea(x0 + ((k % n) + 0.5) * metres, z0 + (Math.floor(k / n) + 0.5) * metres)) strip[k] = 1;
  // from its edge inwards every pixel takes the kind of the ground nearest to it
  const kind = new Uint8Array(n * n);
  /** Is it a lawn, or a paved place and no thin line of a path or a track? */
  const counts = (k: number): boolean => {
    if (!g.classes[k] || (GROWN.has(g.classes[k]!) && g.classes[k] !== GRAVEL)) return true;
    let same = 0;
    for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) {
      const [i, j] = [(k % n) + a, Math.floor(k / n) + b];
      if (i >= 0 && j >= 0 && i < n && j < n && !strip[j * n + i] && g.classes[j * n + i] === g.classes[k]) same++;
    }
    return same > 24;
  };
  const round = (k: number): number[] => [k % n ? k - 1 : -1, k % n < n - 1 ? k + 1 : -1, k - n, k + n < n * n ? k + n : -1].filter((q) => q >= 0);
  let edge: number[] = [];
  for (let k = 0; k < n * n; k++) if (strip[k]) {
    const beside = round(k).find((q) => !strip[q] && !(open[q] && g.classes[q] === ASPHALT) && counts(q)); // an open road beside it says nothing about the ground
    if (beside !== undefined) (kind[k] = g.classes[beside]! || ASPHALT), edge.push(k);
  }
  /** Paving or gravel beside it reaches so many pixels in, a lawn as far as it can. */
  const margin = Math.round(1 / metres);
  for (let step = 0; edge.length; step++) {
    const next: number[] = [];
    for (const k of edge) if (step < margin || (GROWN.has(kind[k]!) && kind[k] !== GRAVEL)) for (const q of round(k)) if (strip[q] && !kind[q]) (kind[q] = kind[k]!), next.push(q);
    edge = next;
  }
  const touched: number[] = [];
  for (let k = 0; k < n * n; k++) if (GROWN.has(kind[k]!)) {
    g.classes[k] = kind[k]!;
    if (g.drawn) g.drawn[k] = kind[k]!;
    touched.push(k);
  }
  borders(g, touched, metres);
  return touched.length;
}
