// Rows of graves in the mapped cemeteries: along both sides of their ways, each with its foot to the way
// and the stone at the far end. The map has only the outline and the ways, so every grave is invented and
// none is anybody's: no names, no inscriptions. Pure; runs with the other placements (plan.ts).
import type { ObjectCollision } from '../../core/types';
import { RingIndex } from '../lines';
import type { Placed } from './catalogue';
import { Taken, along, face, hash, rectCorners, rectPoint, rectSamples, type Rect } from './geometry';
import type { Site } from './site';
import { Surface } from './surface-map';

export interface GraveKind {
  /** Plot in metres: across, foot to head. */
  plot: [number, number];
  /** Upright stone: across, height, thickness; null = a plate in the lawn. */
  stone: [number, number, number] | null;
}
/** What grave-look.ts builds. `slab…` are plain stones in the lawn, without a bed and without planting. */
export const GRAVES = {
  straight: { plot: [0.95, 2], stone: [0.6, 0.85, 0.15] },
  round: { plot: [0.95, 2], stone: [0.62, 0.95, 0.14] },
  gravel: { plot: [0.95, 2], stone: [0.5, 1.05, 0.16] },
  slant: { plot: [0.95, 2], stone: [0.66, 0.9, 0.15] },
  cross: { plot: [0.95, 2], stone: [0.62, 1.15, 0.14] },
  double: { plot: [2.05, 2], stone: [1.3, 0.8, 0.17] },
  doubleround: { plot: [2.05, 2], stone: [1.1, 0.95, 0.17] },
  urn: { plot: [0.75, 0.95], stone: [0.42, 0.34, 0.2] },
  plate: { plot: [0.5, 0.4], stone: null },
  slablow: { plot: [0.5, 0.25], stone: [0.45, 0.6, 0.14] },
  slabtall: { plot: [0.65, 0.3], stone: [0.58, 1.1, 0.16] },
} satisfies Record<string, GraveKind>;
export type GraveModel = keyof typeof GRAVES;

/** Granite greys, black, red and brown granite, sandstone. */
const STONES = ['#6d6e70', '#85868a', '#4a4b4e', '#2f3033', '#6e4c45', '#7d6f63', '#a39a88', '#94918a'];
const OLD_STONES = ['#8b877c', '#7c796f', '#979183'];

/** Metres of way that two single graves or one double take; between the way and the foot; from row to row. */
const BAY = 2.9;
const FROM_WAY = 0.35;
const FROM_DRIVE = 0.8;
const ROW = 3.1;
const ROWS = 2;
/** Distance to the cemetery's border (walls and hedges stand there), to buildings, to ways. */
const FROM_BORDER = 0.8;
const FROM_HOUSE = 2;
const FROM_ANY_WAY = 0.25;
/** A cemetery up to this size (m²) without mapped ways gets plain rows. */
const SMALL = 5000;
/** Most the ground may fall within a grave. */
const SLOPE = 0.28;

/** Mapped areas inside a cemetery that stay as they are. */
const BARE = /^(parking|bicycle_parking|square|road_area|platform|allotments|grass|flowerbed|hedge_area|scrub|playground|pitch|sand|fountain|wetland|farmland|farmyard|industrial|construction)$/;
/** Metres kept free round mapped things. */
const ROOM: Record<string, number> = { gate: 5, memorial: 3.5, toilets: 3, shelter: 3, fountain: 3, water_tap: 1.5, info_board: 1.5, bench: 1.2, recycling: 1.5, waste_container: 2 };
const PAVED = [Surface.lane, Surface.drive, Surface.kerb, Surface.pavement, Surface.path, Surface.track] as const;

type Style = 'town' | 'orthodox' | 'plain' | 'war' | 'animals';
const styleOf = (name = ''): Style =>
  /jüdisch/i.test(name) ? 'plain' : /krieg|soldat|ehrenfriedhof/i.test(name) ? 'war' : /orthodox/i.test(name) ? 'orthodox' : /tierfriedhof/i.test(name) ? 'animals' : 'town';

/** What stands in one bay of a row: where across it (metres from its middle), and which. */
function bay(style: Style, x: number, z: number): { at: number; model: GraveModel }[] {
  const h = hash(x, z);
  const one = (k: number): number => hash(x + 3.7 * (k + 1), z - 1.9 * (k + 1));
  if (style === 'war') return [-1, 1].map((s) => ({ at: s * 0.72, model: 'slablow' }));
  if (style === 'plain') return [-1, 1].flatMap((s, k) => (one(k) < 0.35 ? [] : [{ at: s * 0.72, model: 'slabtall' as const }]));
  if (style === 'animals') return [-1, 0, 1].flatMap((s, k) => (one(k) < 0.15 ? [] : [{ at: s * 0.95, model: 'urn' as const }]));
  // fields of 36 m: urns, plates in the lawn, or what is usual; some bays are empty lawn
  const field = hash(Math.floor(x / 36) + 0.5, Math.floor(z / 36) + 0.5);
  if (hash(Math.floor(x / 9), Math.floor(z / 9) + 0.3) < 0.1) return [];
  if (field < 0.1) return [-1, 0, 1].flatMap((s, k) => (one(k) < 0.1 ? [] : [{ at: s * 0.95, model: 'urn' as const }]));
  if (field < 0.14) return [-1, 0, 1].flatMap((s, k) => (one(k) < 0.12 ? [] : [{ at: s * 0.95, model: 'plate' as const }]));
  if (h < 0.3) return [{ at: 0, model: h < 0.18 ? 'double' : 'doubleround' }];
  const singles: GraveModel[] = style === 'orthodox' ? ['cross', 'cross', 'cross', 'straight', 'round'] : ['straight', 'straight', 'round', 'round', 'gravel', 'gravel', 'slant', 'slant', 'cross'];
  return [-1, 1].flatMap((s, k) => (one(k) < 0.07 ? [] : [{ at: s * 0.72, model: singles[Math.floor(hash(x - k, z + 5.3) * singles.length)]! }]));
}

const ringArea = (r: readonly number[]): number => {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j]! * r[i + 1]! - r[i]! * r[j + 1]!;
  return Math.abs(a / 2);
};

export function placeGraves(site: Site): Placed[] {
  const areas = site.tiles.flatMap((t) => t.areas ?? []);
  // the smallest outline round a point decides: a small cemetery may lie in a large one
  const yards = areas.filter((a) => a.kind === 'cemetery' && a.rings[0]).map((a) => ({ id: a.id, style: styleOf(a.name), ring: a.rings[0]!, size: ringArea(a.rings[0]!) })).sort((a, b) => a.size - b.size);
  if (!yards.some((y) => site.wants(y.ring))) return [];
  const inside = new RingIndex(yards.map((y) => y.ring));
  const bare = new RingIndex([
    ...areas.filter((a) => a.kind === 'cemetery').flatMap((a) => a.rings.slice(1)),
    ...areas.filter((a) => BARE.test(a.kind) && a.rings[0]).map((a) => a.rings[0]!),
    ...site.tiles.flatMap((t) => (t.water ?? []).flatMap((w) => (w.rings?.[0] ? [w.rings[0]] : []))),
  ]);
  const yardAt = (x: number, z: number): (typeof yards)[number] | null => yards[inside.at(x, z)] ?? null;

  const things = new Taken();
  for (const t of site.tiles) {
    const { points, barriers } = t.mapped ?? t;
    for (const p of points) {
      const r = ROOM[p.kind];
      if (r && inside.has(p.x, p.z)) things.add({ x: p.x, z: p.z, hx: r, hz: r, r: 0 });
    }
    for (const line of [...barriers.map((b) => b.line), ...(t.water ?? []).flatMap((w) => (w.line ? [w.line] : []))]) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
        const l = Math.hypot(bx - ax, bz - az);
        if (l > 0.01) things.add({ x: (ax + bx) / 2, z: (az + bz) / 2, hx: l / 2, hz: 0.5, r: along((bx - ax) / l, (bz - az) / l) });
      }
    }
  }

  const out: Placed[] = [];
  const put = (model: GraveModel, id: string, x: number, z: number, rotation: number, style: Style): void => {
    const [w, l] = GRAVES[model].plot;
    const q: Rect = { x, z, hx: w / 2, hz: l / 2, r: rotation };
    if (site.area && (x < site.area.x0 || x > site.area.x1 || z < site.area.z0 || z > site.area.z1)) return;
    const corners = rectCorners(q);
    if ([[x, z] as const, ...rectCorners(q, FROM_BORDER)].some(([a, b]) => yardAt(a, b)?.id !== id || bare.has(a, b))) return;
    if (site.taken.touches(q, 0.25) || things.touches(q) || site.trunk(q, 0.25) || site.bush(q)) return;
    if (rectCorners(q, FROM_HOUSE).some(([a, b]) => site.houses.has(a, b))) return;
    const pts = rectSamples(q, 0.45);
    if (pts.some(([a, b]) => site.ways.clearance(a, b, 6) < FROM_ANY_WAY || site.surface.touches(a, b, FROM_ANY_WAY, PAVED))) return;
    if (!site.allows(q, 1.2)) return;
    const heights = corners.map(([a, b]) => site.standAt(a, b));
    if (heights.some((y) => y === null)) return;
    const [low, high] = [Math.min(...(heights as number[])), Math.max(...(heights as number[]))];
    if (high - low > SLOPE) return;
    site.taken.add(q);
    const h = hash(x + 0.7, z - 0.4);
    const stones = style === 'plain' || style === 'war' ? OLD_STONES : STONES;
    out.push({
      id: `grave ${x.toFixed(2)},${z.toFixed(2)}`, model, x, y: (low + high) / 2, z, invented: true,
      rotation: rotation + (style === 'war' ? 0 : (hash(z, x) - 0.5) * 0.05),
      scale: style === 'war' ? 1 : 0.94 + 0.12 * h,
      paint: style === 'war' ? stones[0]! : stones[Math.floor(hash(z + 2.1, x) * stones.length)]!,
    });
  };

  // along the ways: the first row everywhere, then the ones behind, so that no second row takes the place at a way.
  // Every bay has its fixed place on its way, so what stands there never depends on how far the plan reaches.
  const walked = new Set<string>();
  const ways = site.tiles.flatMap((t) => t.roads).filter((r) => !r.bridge && !r.tunnel && (r.layer ?? 0) === 0 && r.class !== 'steps');
  const lines = ways.flatMap((r) => bays(r.line).flatMap((b) => {
    const yard = yardAt(b.x, b.z);
    if (yard) walked.add(yard.id);
    return yard && site.wants([b.x, b.z]) ? [{ ...b, yard, off: r.width / 2 + (r.width > 2.5 ? FROM_DRIVE : FROM_WAY) }] : [];
  }));
  for (let row = 0; row < ROWS; row++) {
    for (const b of lines) {
      for (const side of [1, -1]) {
        // away from the way
        const [nx, nz] = [-b.uz * side, b.ux * side];
        const d = b.off + row * ROW;
        const [mx, mz] = [b.x + nx * d, b.z + nz * d];
        for (const g of bay(b.yard.style, mx, mz)) {
          const deep = GRAVES[g.model].plot[1] / 2;
          put(g.model, b.yard.id, mx + b.ux * g.at + nx * deep, mz + b.uz * g.at + nz * deep, face(-nx, -nz), b.yard.style);
        }
      }
    }
  }

  // small old ones without ways: rows along the longest side
  for (const id of new Set(yards.map((y) => y.id))) {
    const own = yards.filter((y) => y.id === id);
    if (walked.has(id) || own.reduce((s, y) => s + y.size, 0) > SMALL || !own.some((y) => site.wants(y.ring))) continue;
    let edge = { l: 0, x: 0, z: 0, ux: 1, uz: 0 };
    for (const { ring } of own) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const [dx, dz] = [ring[i]! - ring[j]!, ring[i + 1]! - ring[j + 1]!];
        const l = Math.hypot(dx, dz);
        if (l > edge.l) edge = { l, x: ring[j]!, z: ring[j + 1]!, ux: dx / l, uz: dz / l };
      }
    }
    const reach = Math.ceil(Math.max(...own.flatMap((y) => y.ring.map((v, i) => Math.abs(v - (i % 2 ? edge.z : edge.x))))) * 1.5);
    for (let v = -reach; v <= reach; v += ROW) {
      for (let u = -reach; u <= reach; u += BAY) {
        const [mx, mz] = [edge.x + edge.ux * u - edge.uz * v, edge.z + edge.uz * u + edge.ux * v];
        if (yardAt(mx, mz)?.id !== id) continue;
        for (const g of bay(own[0]!.style, mx, mz)) put(g.model, id, mx + edge.ux * g.at, mz + edge.uz * g.at, face(edge.uz, -edge.ux), own[0]!.style);
      }
    }
  }
  return out;
}

/** Middles of the bays along a line, with the direction there; what is left over is shared between both ends. */
function bays(line: readonly number[]): { x: number; z: number; ux: number; uz: number }[] {
  const out: { x: number; z: number; ux: number; uz: number }[] = [];
  let length = 0;
  for (let i = 0; i + 3 < line.length; i += 2) length += Math.hypot(line[i + 2]! - line[i]!, line[i + 3]! - line[i + 1]!);
  const n = Math.floor(length / BAY);
  let next = (length - n * BAY) / 2 + BAY / 2;
  let at = 0;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az] = [line[i]!, line[i + 1]!];
    const [dx, dz] = [line[i + 2]! - ax, line[i + 3]! - az];
    const l = Math.hypot(dx, dz);
    for (; out.length < n && next <= at + l && l > 0; next += BAY) out.push({ x: ax + (dx * (next - at)) / l, z: az + (dz * (next - at)) / l, ux: dx / l, uz: dz / l });
    at += l;
  }
  return out;
}

/** Middle of the stone's back, measured from the middle of the plot towards the head. */
export const stoneAt = (k: GraveKind): number => (k.stone && k.plot[1] > 0.5 ? k.plot[1] / 2 - 0.12 - k.stone[2] / 2 : 0);

/** Upright stones are solid and stand fast, like benches and bollards; beds and plates are not in the way. */
export function graveBodies(graves: readonly Placed[]): ObjectCollision[] {
  return graves.flatMap((g): ObjectCollision[] => {
    const k: GraveKind = GRAVES[g.model as GraveModel];
    if (!k.stone) return [];
    const s = g.scale ?? 1;
    const [w, h, d] = k.stone.map((v) => (v * s) / 2) as [number, number, number];
    const [x, z] = rectPoint({ x: g.x, z: g.z, hx: 0, hz: 0, r: g.rotation }, 0, stoneAt(k) * s);
    return [{ id: g.id, model: g.model, x, y: g.y, z, rotation: g.rotation, shape: { kind: 'box', half: [w, h, d], centre: [0, h, 0] }, knock: 'solid', mass: 300 }];
  });
}
