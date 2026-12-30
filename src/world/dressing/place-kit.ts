// Where the street kit stands (rules: docs/research/assets/street/placement-rules.md). Pure: the same
// world in, the same list out. Mapped things keep their place unless it lies on a carriageway or in a
// house; then they move to the post line half a metre behind the kerb. Inside mapped parks, gardens and
// nature reserves nothing is invented.
import { BIN } from './shelter-fit';
import type { PointObject, RoadLine } from '../../core/types';
import type { Decal, KitModel, Placed, StreetCatalogue } from './catalogue';
import { along, face, hash, pointToSegment, rectPoint, rectSamples, type KerbPoint, type Rect } from './geometry';
import { RoadIndex, Squares, addTo, type Segment } from '../lines';
import { placeSigns, type SignStats } from './place-signs';
import { postSigns } from './cycle-signs';
import { binAtKerb, binPlace, binRows } from './reasons/bins';
import { poseOf } from './reasons/pose';
import type { Door } from './gardens/plots';
import type { SignBook } from './sign-facts';
import { FROM_LANE, MAIN, POST, STREET, type Site, type SiteTile } from './site';
import { Surface, SurfaceMap } from './surface-map';

export interface KitStats {
  placed: Record<string, number>;
  mapped: number;
  invented: number;
  /** Mapped things that stood on a carriageway or track and were moved behind the kerb. */
  moved: Record<string, number>;
  /** Mapped things for which no free spot was found nearby. */
  dropped: Record<string, number>;
  /** Mapped kinds the kit has no model for, or that are left out on purpose. */
  notDrawn: Record<string, number>;
  /** Traffic signs, when they are switched on. */
  signs?: SignStats;
}
export interface KitPlan {
  placed: Placed[];
  decals: Decal[];
  /** Invented hedges at plot borders, drawn and made solid by the vegetation like mapped ones. */
  hedges: { line: number[]; height: number; tile: string; own?: number }[];
  /** Where a bicycle may stand; `share` = chance that one does. */
  bikes: { id: string; x: number; z: number; r: number; share: number }[];
  stats: KitStats;
}

/** Metres within which a shelter at a stop and a canopy of its size are the same thing: the two sources are of different years. */
const SAME_STOP = 25;
/** Stops the map says have a shelter, without one of its own on the map within `SAME_STOP`: one stands there all the same. */
export function stopShelters(points: readonly PointObject[]): PointObject[] {
  const known = points.filter((p) => p.kind === 'shelter');
  return points
    .filter((p) => p.kind === 'bus_stop' && p.shelter === 'yes' && !known.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < SAME_STOP))
    .map((p): PointObject => ({ id: `${p.id}#shelter`, kind: 'shelter', type: 'public_transport', x: p.x, z: p.z }));
}
/** Outline of the state's building data that is really a bus shelter: function "canopy", at a mapped shelter. */
export function shelterOutlines(site: { points: PointObject[]; buildings: { fn?: string; ring: number[] }[] }[]): Map<string, number[]> {
  const SQUARE = 8;
  const canopies = new Map<string, { ring: number[]; x: number; z: number; length: number }[]>();
  for (const { ring } of site.flatMap((t) => t.buildings.filter((b) => b.fn === '51009_1610'))) {
    const o = outline(ring);
    const k = `${Math.floor(o.x / SQUARE)}_${Math.floor(o.z / SQUARE)}`;
    canopies.set(k, [...(canopies.get(k) ?? []), { ring, x: o.x, z: o.z, length: o.length }]);
  }
  const out = new Map<string, number[]>();
  const used = new Set<number[]>();
  const points = site.flatMap((t) => t.points);
  const all = [...points.filter((p) => p.kind === 'shelter'), ...stopShelters(points)];
  const find = (p: PointObject, reach: number, fits: (o: { ring: number[]; length: number }) => boolean): void => {
    const n = Math.ceil(reach / SQUARE);
    let best: { ring: number[]; d: number } | null = null;
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) {
        for (const o of canopies.get(`${Math.floor(p.x / SQUARE) + i}_${Math.floor(p.z / SQUARE) + j}`) ?? []) {
          const d = Math.hypot(o.x - p.x, o.z - p.z);
          if (d < reach && !used.has(o.ring) && fits(o) && (!best || d < best.d)) best = { ring: o.ring, d };
        }
      }
    }
    if (best) {
      out.set(p.id, best.ring);
      used.add(best.ring);
    }
  };
  for (const p of all) find(p, 6, (o) => o.length < 9);
  // else the canopy stays as a bare slab on posts and a second shelter stands beside it
  for (const p of all) if (!out.has(p.id) && p.type === 'public_transport') find(p, SAME_STOP, (o) => o.length >= 3 && o.length <= 6 && areaOf(o.ring) >= o.length && areaOf(o.ring) <= 2.2 * o.length);
  return out;
}

function areaOf(ring: readonly number[]): number {
  let twice = 0;
  for (let i = 0, n = ring.length; i < n; i += 2) twice += ring[i]! * ring[(i + 3) % n]! - ring[(i + 2) % n]! * ring[i + 1]!;
  return Math.abs(twice) / 2;
}

/** Middle, long side and direction of a small outline. */
function outline(ring: readonly number[]): { x: number; z: number; ux: number; uz: number; length: number } {
  const n = ring.length / 2;
  let [x, z, length, ux, uz] = [0, 0, 0, 1, 0];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    x += ring[2 * i]! / n;
    z += ring[2 * i + 1]! / n;
    const [dx, dz] = [ring[2 * j]! - ring[2 * i]!, ring[2 * j + 1]! - ring[2 * i + 1]!];
    const l = Math.hypot(dx, dz);
    if (l > length) [length, ux, uz] = [l, dx / l, dz / l];
  }
  return { x, z, ux, uz, length };
}

const FENCE: Record<string, { piece: string; length: number; post: string | null }> = {
  panel: { piece: 'fence-panel', length: 2.5, post: 'fence-panel-post' },
  railing: { piece: 'fence-railing', length: 2, post: 'fence-railing-post' },
  picket: { piece: 'fence-picket', length: 2, post: 'fence-picket-post' },
  chain: { piece: 'fence-chainlink', length: 2.5, post: 'fence-chainlink-post' },
  park: { piece: 'railing-park', length: 2, post: 'railing-park-post' },
  brick: { piece: 'wall-brick', length: 2.8, post: null },
  render: { piece: 'wall-render', length: 2.8, post: null },
};

/** Ways for walkers, and the metres beside their middle line that stay free for one person. */
const WALKED = /^(footway|path|pedestrian|steps|cycleway|bridleway|track)/;
const STEP = 0.6;

/** Same-named or simple cases. */
const DIRECT: Record<string, string> = {
  post_box: 'post-box', advertising_column: 'litfass', clock: 'clock', picnic_table: 'picnic-table', grit_bin: 'grit-bin',
  street_cabinet: 'cabinet-power', fountain: 'fountain', cycle_barrier: 'cycle-barrier', small_pitch: 'play-table-tennis',
};

export function placeKit(site: Site, kit: StreetCatalogue, shelters: Map<string, number[]>, options: { plots: boolean; wear: boolean; borders?: boolean; reasons?: boolean; stops?: boolean; signs?: SignBook | null; sharePosts?: boolean; shelters?: boolean } = { plots: true, wear: true }): KitPlan {
  const placed: Placed[] = [];
  const decals: Decal[] = [];
  const hedges: KitPlan['hedges'] = [];
  const bikes: KitPlan['bikes'] = [];
  const stats: KitStats = { placed: {}, mapped: 0, invented: 0, moved: {}, dropped: {}, notDrawn: {} };
  const count = (r: Record<string, number>, k: string): void => void (r[k] = (r[k] ?? 0) + 1);
  const model = (id: string): KitModel => {
    const m = kit.models[id];
    if (!m) throw new Error(`street kit: no model "${id}"`);
    return m;
  };

  /** The ground a model covers when it stands at (x, z); a lamp's arm and a sign's face hang above. */
  const footprint = (id: string, x: number, z: number, r: number, scaleX = 1): Rect => {
    const c = model(id).collision;
    if (c.shape === 'cylinder') return { x, z, hx: c.radius!, hz: c.radius!, r };
    const [w, , d] = c.size ?? [0.2, 0, 0.2];
    const [cx, , cz] = c.center ?? [0, 0, 0];
    const q = { x, z, hx: (w / 2) * scaleX, hz: d / 2, r };
    [q.x, q.z] = rectPoint(q, cx * scaleX, cz);
    return q;
  };

  interface More {
    scale?: number;
    scaleX?: number;
    blades?: Placed['blades'];
    /** Do not book the ground (a bicycle at its stand, the posts of a fence). */
    ghost?: boolean;
    pitch?: number;
    roll?: number;
  }
  const put = (id: string, name: string, x: number, z: number, rotation: number, invented: boolean, more: More = {}): boolean => {
    if (POST.test(name)) {
      const foot = footprint(name, x, z, rotation);
      const at = site.offLanes(foot, (px, pz) => !site.inPassage(px, pz) && site.free({ ...foot, x: px, z: pz }, 0.15, model(name).size[1]));
      if (at?.moved) count(stats.moved, name);
      if (!at) {
        count(stats.dropped, name);
        return false;
      }
      [x, z] = [x + at.x - foot.x, z + at.z - foot.z];
    }
    const y = site.standAt(x, z);
    if (y === null || (name !== 'shelter' && rectSamples(footprint(name, x, z, rotation, more.scaleX), 0.2).some(([a, b]) => site.houses.has(a, b))) || site.atDeck(x, z, 0, model(name).size[1])) return false;
    const { ghost, ...rest } = more;
    const pose = options.reasons && !/^wheelie/.test(name) ? poseOf(name, x, z) : null;
    if (pose) {
      rotation += pose.turn;
      [rest.pitch, rest.roll] = [pose.pitch, pose.roll];
    }
    // areas cut at a tile border come twice under one map id
    if (ids.has(id)) id = `${id}@${key(x, z)}`;
    if (ids.has(id)) return false;
    ids.add(id);
    placed.push({ id, model: name, x, y, z, rotation, ...rest, ...(invented ? { invented: true } : {}) });
    if (!ghost && model(name).collision.shape !== 'none') site.taken.add(footprint(name, x, z, rotation, more.scaleX));
    count(stats.placed, name);
    stats[invented ? 'invented' : 'mapped']++;
    return true;
  };
  const ids = new Set<string>();
  let screens: Squares<Segment> | null = null;
  const doors = options.reasons ? site.tiles.flatMap((t) => t.doors ?? []) : [];
  /** The post that was just put there gets the boards of its place in the cycle network. */
  const cyclePost = (id: string): void => {
    const post = options.signs?.cycle?.posts[id];
    const o = placed[placed.length - 1];
    if (post && o?.model === 'guidepost' && o.id.startsWith(id)) Object.assign(o, { model: 'sign-mast', signs: postSigns(post, o.rotation) });
  };
  const key = (x: number, z: number): string => `${Math.round(x * 10)}_${Math.round(z * 10)}`;

  /** A litter bin at the open end of a shelter, where none is on record near it and there is room. */
  const litter = (p: PointObject, x: number, z: number, r: number, scaleX = 1): void => {
    if (!options.shelters || all.some((o) => o.kind === 'bin' && Math.hypot(o.x - x, o.z - z) < 10)) return;
    for (const u of [-1, 1]) {
      const [bx, bz] = rectPoint({ x, z, hx: 0, hz: 0, r }, u * (2 * scaleX + 0.55), 0.15);
      if (!site.free(footprint(BIN, bx, bz, r), 0.1)) continue;
      put(`${p.id}#litter`, BIN, bx, bz, r, true);
      return;
    }
  };

  /** Direction from a point to the road (or path) it belongs to. */
  const toRoad = (x: number, z: number, paths = false): number => {
    const n = (paths ? site.ways : site.streets).nearest(x, z, 25) ?? site.ways.nearest(x, z, 40);
    return n && n.distance > 0.05 ? face(n.x - x, n.z - z) : 0;
  };

  /** The post line: `gap` behind the kerb stones at a kerb point. */
  const post = (k: KerbPoint, gap = 0.5): [number, number] => [k.x + k.nx * (0.15 + gap), k.z + k.nz * (0.15 + gap)];

  /**
   * The free spot for an object mapped at (x, z): there, if nothing speaks against it; else the nearest one
   * on the post line (not further than `FAR` if there is one close by); else the nearest within 4 m. `wants` narrows the kerb points (a signal's side).
   */
  const FAR = 8;
  const settle = (name: string, x: number, z: number, r: (x: number, z: number) => number, wants?: (k: KerbPoint) => boolean, invented = false): { x: number; z: number; r: number; moved: boolean } | null => {
    const fits = (px: number, pz: number, passage: boolean): boolean => {
      if ((passage && site.inPassage(px, pz)) || (invented && site.grounds.has(px, pz))) return false;
      const q = footprint(name, px, pz, r(px, pz));
      return site.free(q, 0.15, model(name).size[1]);
    };
    // seats, bins and boards are often mapped on the middle of a path: they stand at its edge, and off the middle line of a way that crosses a square
    const wide = footprint(name, x, z, 0);
    const inWay = (px: number, pz: number): boolean => WALKED.test(site.ways.nearest(px, pz, STEP + Math.min(wide.hx, wide.hz))?.road.class ?? '');
    const onPath = (px: number, pz: number): boolean => inWay(px, pz) || rectSamples(footprint(name, px, pz, r(px, pz)), 0.3).some(([a, b]) => site.surface.at(a, b) === Surface.path);
    const aside = !wants && /^(bench|bin|info|guide|picnic|litfass|post-box|recycling|cabinet)/.test(name);
    if (aside && fits(x, z, false) && onPath(x, z)) {
      for (let d = 0.25; d <= 3; d += 0.25) {
        for (let a = 0; a < 16; a++) {
          const [px, pz] = [x + Math.cos((a * Math.PI) / 8) * d, z + Math.sin((a * Math.PI) / 8) * d];
          if (!onPath(px, pz) && fits(px, pz, false)) return { x: px, z: pz, r: r(x, z), moved: false };
        }
      }
    }
    if (!wants && fits(x, z, false)) return { x, z, r: r(x, z), moved: false };
    /** The nearest free place round it, `lane` metres from every carriageway (the map of the ground is a cell coarse). */
    const beside = (lane = 0): { x: number; z: number; r: number; moved: boolean } | null => {
      for (let d = 0.5; d <= 4; d += 0.5) {
        for (let a = 0; a < 16; a++) {
          const [px, pz] = [x + Math.cos((a * Math.PI) / 8) * d, z + Math.sin((a * Math.PI) / 8) * d];
          if (fits(px, pz, false) && !(aside && inWay(px, pz)) && !(lane && site.onRoad(px, pz, lane))) return { x: px, z: pz, r: r(px, pz), moved: true };
        }
      }
      return null;
    };
    const small = Math.max(...[0, 2].map((i) => model(name).size[i]!)) < 2.5;
    if (wants || site.onRoad(x, z, FROM_LANE) || !small) {
      for (const { p } of site.kerbs.near(x, z, wants ? 22 : 12)) {
        if ((wants && !wants(p)) || p.depth < 0.8) continue;
        const [px, pz] = post(p, small ? 0.5 : 1);
        if (!fits(px, pz, true)) continue;
        // a kerb so far away may belong to another street
        return (!wants && !invented && Math.hypot(px - x, pz - z) > FAR && beside(FROM_LANE + SurfaceMap.CELL)) || { x: px, z: pz, r: r(px, pz), moved: true };
      }
    }
    return beside();
  };

  // ------------------------------------------------------------------ what the map has
  const mapped = site.tiles.flatMap((t) => t.points);
  const all = [...mapped, ...stopShelters(mapped)];
  const streetOf = (streets: RoadIndex, x: number, z: number): string | undefined => streets.nearest(x, z, 14)?.road.name;
  /** Kinds of gas light by street name, counted in one tile with that tile's own streets: what stands there depends on nothing far away. */
  const census = new Map<SiteTile, { streets: RoadIndex; lamps: Map<string, Map<string, number>> }>();
  const lampsOf = (t: SiteTile): { streets: RoadIndex; lamps: Map<string, Map<string, number>> } => {
    let c = census.get(t);
    if (c) return c;
    c = { streets: new RoadIndex(t.roads.filter((r) => STREET.test(r.class) && !r.bridge && (r.layer ?? 0) <= 0)), lamps: new Map() };
    census.set(t, c);
    for (const p of t.points) {
      const m = p.kind === 'lamp' ? kit.lamps[p.id] : undefined;
      const name = m?.startsWith('lamp-gas') && streetOf(c.streets, p.x, p.z);
      if (!m || !name) continue;
      const per = c.lamps.get(name) ?? new Map<string, number>();
      per.set(m, (per.get(m) ?? 0) + 1);
      c.lamps.set(name, per);
    }
    return c;
  };
  const home = new Map(site.tiles.flatMap((t) => t.points.map((p) => [p, t] as const)));

  /** The year is 2005: gas light in side streets, tall electric masts only on the main roads. */
  const lampModel = (p: PointObject): string => {
    const known = kit.lamps[p.id];
    if (known === 'removed' || (!known && p.type === 'gaslight')) {
      return p.mount?.includes('twin') ? 'lamp-gas-reihen-twin' : p.mount === 'bent_mast' ? 'lamp-gas-reihen' : 'lamp-gas-aufsatz';
    }
    if (known && !known.startsWith('lamp-led')) return known;
    const near = site.streets.nearest(p.x, p.z, 14);
    if (!near) return 'lamp-park';
    if (/^(trunk|primary|secondary)/.test(near.road.class)) return 'lamp-led-street';
    const per = [...(lampsOf(home.get(p) ?? site.tiles[0]!).lamps.get(near.road.name ?? '') ?? [])].filter(([m]) => m !== 'lamp-gas-reihen-twin').sort((a, b) => b[1] - a[1]);
    return per[0]?.[0] ?? 'lamp-gas-ansatz';
  };

  // ---- a stop (reasons): one bin, beside the shelter if it has one, else at its post; nothing invented where people get on
  const isStop = (p: PointObject): boolean => p.kind === 'bus_stop' || p.kind === 'tram_stop';
  const near = (p: { x: number; z: number }, reach: number, fits: (q: PointObject) => boolean): boolean => all.some((q) => q !== p && !q.underground && fits(q) && Math.hypot(q.x - p.x, q.z - p.z) < reach);
  /** Beside a mapped stop, or one that is known only by its platform. */
  const atStop = (p: PointObject, reach: number): boolean => near(p, reach, isStop) || (options.signs?.facts.stops ?? []).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < reach);
  const roofed = (p: { x: number; z: number }): boolean => near(p, 12, (q) => q.kind === 'shelter' && (shelters.has(q.id) || q.type === 'public_transport'));
  const hasBin = (p: { x: number; z: number }): boolean => near(p, 8, (q) => q.kind === 'bin');
  const binBeside = (id: string): void => {
    const s = placed.find((o) => o.id === id);
    if (!s) return;
    const half = 2 * (s.scaleX ?? 1);
    const bin = options.shelters ? BIN : 'bin-green-single'; // the one modelled with the shelter (shelter-fit.ts)
    // the open end first, then behind the poster case
    for (const [u, v] of [[-half - 0.4, 0.4], [-half - 0.4, 0], [half + 0.45, 0.4], [half + 0.45, 0]] as const) {
      const [x, z] = rectPoint({ x: s.x, z: s.z, hx: 0, hz: 0, r: s.rotation }, u, v);
      if (site.free(footprint(bin, x, z, s.rotation), 0.1) && !site.onRoad(x, z, FROM_LANE) && put(`${id}#bin`, bin, x, z, s.rotation, false)) return;
    }
  };
  const add = (p: PointObject, invented: boolean): void => {
    if (p.underground) return;
    if (options.reasons && invented && (p.kind === 'bin' || p.kind === 'bench') && atStop(p, 10)) return count(stats.notDrawn, 'invented-at-stop');
    if (options.signs && /^(stop_sign|give_way_sign|crossing|bus_stop|tram_stop)$/.test(p.kind)) {
      // the pole comes with the traffic signs; here only the bin beside it
      const wants = options.reasons ? isStop(p) && p.bin !== 'no' && !roofed(p) && !hasBin(p) : p.bin === 'yes' && !all.some((o) => o.kind === 'bin' && Math.hypot(o.x - p.x, o.z - p.z) < 10);
      const s = wants ? settle('bin-green-pole', p.x, p.z, toRoad) : null;
      if (s) put(`${p.id}#bin`, 'bin-green-pole', s.x, s.z, s.r, false);
      return;
    }
    const dir = p.dir === undefined ? null : (-p.dir * Math.PI) / 180;
    const single = (name: string, r: (x: number, z: number) => number, wants?: (k: KerbPoint) => boolean): Placed | null => {
      const s = settle(name, p.x, p.z, r, wants, invented);
      if (!s) {
        count(stats.dropped, p.kind);
        return null;
      }
      if (s.moved && !invented) count(stats.moved, p.kind);
      put(p.id, name, s.x, s.z, s.r, invented);
      return placed[placed.length - 1]!;
    };
    switch (p.kind) {
      case 'lamp':
        single(lampModel(p), (x, z) => toRoad(x, z, !site.streets.nearest(x, z, 14)));
        return;
      case 'bench': {
        const name = p.colour === 'lime' ? 'bench-lime' : p.material === 'concrete' ? 'bench-concrete' : p.material === 'metal' ? 'bench-street' : p.material === 'wood' ? 'bench-classic' : 'bench-modern';
        single(name, (x, z) => {
          if (dir !== null) return dir;
          const front = toRoad(x, z, true);
          if (p.axis === undefined) return front;
          const side = (-(p.axis + 90) * Math.PI) / 180; // the seat runs along `axis`; the front is the side nearer a way
          return Math.cos(side - front) >= 0 ? side : side + Math.PI;
        });
        return;
      }
      case 'bin':
        single(p.waste ? 'bin-city' : 'bin-green-single', (x, z) => dir ?? toRoad(x, z, true));
        return;
      case 'bus_stop':
      case 'tram_stop': {
        const s = single('stop-sign', (x, z) => toRoad(x, z) + Math.PI / 2);
        if (s && p.bin === 'yes' && !all.some((o) => o.kind === 'bin' && Math.hypot(o.x - p.x, o.z - p.z) < 10)) {
          const [x, z] = rectPoint({ x: s.x, z: s.z, hx: 0, hz: 0, r: s.rotation }, 0, 1.2);
          if (site.free(footprint('bin-green-pole', x, z, s.rotation))) put(`${p.id}#bin`, 'bin-green-pole', x, z, s.rotation, false);
        }
        return;
      }
      case 'shelter': {
        const ring = shelters.get(p.id);
        if (!ring) {
          if (p.type !== 'public_transport') return count(stats.notDrawn, 'shelter (not at a stop)');
          const s = single('shelter', toRoad);
          if (options.reasons) {
            if (atStop(p, 12) && !hasBin(p)) binBeside(p.id);
          } else if (s) litter(p, s.x, s.z, s.rotation);
          return;
        }
        const o = outline(ring);
        const n = site.roads.nearest(o.x, o.z, 40);
        let [nx, nz] = [-o.uz, o.ux];
        if (n && nx * (n.x - o.x) + nz * (n.z - o.z) < 0) [nx, nz] = [-nx, -nz];
        const scaleX = Math.max(0.7, Math.min(1.7, o.length / 4.1));
        // the roof on record can reach over the gutter: the shelter then stands a step back from the road
        const over = (d: number): boolean => rectSamples(footprint('shelter', o.x - nx * d, o.z - nz * d, face(nx, nz), scaleX), 0.25).some(([x, z]) => site.surface.at(x, z) === Surface.lane || site.surface.at(x, z) === Surface.track);
        let back = 0;
        while (back < 2 && over(back)) back += 0.25;
        let [x, z] = [o.x - nx * back, o.z - nz * back];
        if (over(back)) {
          // at a corner of the kerb the way back is no way out: the nearest place clear of the lanes; none = a bus station, between the lanes
          [x, z] = [o.x, o.z];
          search: for (let d = 0.5; d <= 4; d += 0.25) {
            for (let a = 0; a < 16; a++) {
              const [px, pz] = [o.x + Math.cos((a * Math.PI) / 8) * d, o.z + Math.sin((a * Math.PI) / 8) * d];
              if (!site.free(footprint('shelter', px, pz, face(nx, nz), scaleX), 0.15, model('shelter').size[1])) continue;
              [x, z] = [px, pz];
              break search;
            }
          }
        }
        const stands = put(p.id, 'shelter', x, z, face(nx, nz), false, { scaleX });
        if (options.reasons) {
          if (atStop(p, 12) && !hasBin(p)) binBeside(p.id);
        } else if (stands) litter(p, x, z, face(nx, nz), scaleX);
        return;
      }
      case 'traffic_signal':
        signal(p);
        return;
      case 'stop_sign':
      case 'give_way_sign': {
        const way = travel(p);
        single(p.kind === 'stop_sign' ? 'sign-stop' : 'sign-give-way', () => (way ? face(-way.ux, -way.uz) : toRoad(p.x, p.z)), way ? rightOf(p, way) : undefined);
        return;
      }
      case 'crossing': {
        if (p.type !== 'zebra' && p.markings !== 'zebra' && p.crossing !== 'zebra' && (options.reasons || p.crossing !== 'uncontrolled')) return;
        const n = site.streets.nearest(p.x, p.z, 6);
        if (!n) return;
        const [ux, uz] = roadDirection(n.road, n.x, n.z);
        for (const k of [1, -1]) {
          const way = { ux: ux * k, uz: uz * k };
          const s = settle('sign-crossing', p.x - way.ux * 2.6, p.z - way.uz * 2.6, () => face(-way.ux, -way.uz), rightOf(p, way));
          if (s) put(`${p.id}#${k > 0 ? 'a' : 'b'}`, 'sign-crossing', s.x, s.z, s.r, false);
        }
        return;
      }
      case 'recycling': {
        const r = toRoad(p.x, p.z, true);
        const [c, s] = [Math.cos(r), -Math.sin(r)];
        ['recycling-glass', 'recycling-glass', 'recycling-paper', 'recycling-clothes'].forEach((name, i) => {
          const at = settle(name, p.x + c * (i * 1.9 - 2.85), p.z + s * (i * 1.9 - 2.85), () => r);
          if (at && Math.hypot(at.x - p.x, at.z - p.z) < 7) put(`${p.id}#${i}`, name, at.x, at.z, r, false);
        });
        return;
      }
      case 'bicycle_parking':
        stands(p.id, p.x, p.z, p.capacity ?? 6);
        return;
      case 'info_board':
        single(p.type === 'guidepost' || p.type === 'route_marker' ? 'guidepost' : 'info-board', (x, z) => dir ?? toRoad(x, z, true));
        cyclePost(p.id);
        return;
      case 'vending_machine':
        single(p.vending === 'parking_tickets' ? 'parking-meter' : 'ticket-machine', (x, z) => dir ?? toRoad(x, z) + Math.PI);
        return;
      case 'fire_hydrant':
        decals.push({ kind: 'decal-hydrant', x: p.x, z: p.z, rotation: toRoad(p.x, p.z), scale: 1, alpha: 0.95 });
        single('hydrant-sign', toRoad);
        return;
      case 'bollard': {
        // stands in the middle of the way it closes: only off the carriageway
        const name = /red|white/.test(p.colour ?? '') || p.bollard === 'removable' ? 'bollard-redwhite' : 'bollard-steel';
        single(name, (x, z) => toRoad(x, z, true));
        return;
      }
      case 'charging_station':
        return count(stats.notDrawn, 'charging_station (not in 2005)');
      case 'gate':
      case 'lift_gate':
        return count(stats.notDrawn, `${p.kind} (would close the way)`);
      default: {
        const name = DIRECT[p.kind];
        if (!name) return p.kind === 'boulder' ? undefined : count(stats.notDrawn, p.kind);
        single(name, (x, z) => dir ?? toRoad(x, z, p.kind === 'picnic_table'));
      }
    }
  };

  // ---- traffic: who a sign or signal speaks to
  interface Way {
    ux: number;
    uz: number;
  }
  function roadDirection(road: RoadLine, x: number, z: number): [number, number] {
    let best: [number, number] = [1, 0];
    let d0 = Infinity;
    for (let i = 0; i + 3 < road.line.length; i += 2) {
      const [ax, az, bx, bz] = [road.line[i]!, road.line[i + 1]!, road.line[i + 2]!, road.line[i + 3]!];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const t = Math.max(0, Math.min(l, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l));
      const d = Math.hypot(x - ax - ((bx - ax) * t) / l, z - az - ((bz - az) * t) / l);
      if (d < d0) [d0, best] = [d, [(bx - ax) / l, (bz - az) / l]];
    }
    return best;
  }
  const junctions = findJunctions(site.tiles.flatMap((t) => t.roads));
  function travel(p: PointObject): Way | null {
    const n = site.roads.nearest(p.x, p.z, 12);
    if (!n) return null;
    const [ux, uz] = roadDirection(n.road, n.x, n.z);
    let k = p.side === 'backward' ? -1 : 1;
    if (n.road.onewayReversed) k = -1;
    else if (n.road.oneway) k = 1;
    else if (!p.side) {
      // towards the junction it stands before
      const j = junctions.filter((q) => q.arms.length > 2).map((q) => ({ q, d: Math.hypot(q.x - p.x, q.z - p.z) })).sort((a, b) => a.d - b.d)[0];
      if (j && j.d < 40 && (j.q.x - n.x) * ux + (j.q.z - n.z) * uz < 0) k = -1;
    }
    return { ux: ux * k, uz: uz * k };
  }
  /** Kerb points on the right-hand side of the traffic, level with the stop line. */
  function rightOf(p: { x: number; z: number }, w: Way): (k: KerbPoint) => boolean {
    return (k) => {
      const [dx, dz] = [k.x - p.x, k.z - p.z];
      const right = dx * -w.uz + dz * w.ux;
      const ahead = dx * w.ux + dz * w.uz;
      return right > -0.5 && right < 13 && ahead < 1.5 && ahead > -9 && k.nx * -w.uz + k.nz * w.ux > 0.6;
    };
  }
  function signal(p: PointObject): void {
    const way = travel(p);
    if (!way) return count(stats.dropped, p.kind);
    // one axis has green while the other waits
    const name = Math.abs(way.uz) > Math.abs(way.ux) ? 'traffic-light-green' : 'traffic-light-red';
    const r = face(-way.ux, -way.uz);
    let s = settle(name, p.x, p.z, () => r, rightOf(p, way));
    if (!s) {
      // no kerb there: walk out of the lane to the right
      for (let d = 1; d < 14 && !s; d += 0.25) {
        const [x, z] = [p.x - way.uz * d, p.z + way.ux * d];
        if (!site.onRoad(x, z, 0.5) && site.free(footprint(name, x, z, r), 0.15, model(name).size[1])) s = { x, z, r, moved: true };
      }
    }
    if (!s) return count(stats.dropped, p.kind);
    if (Math.hypot(s.x - p.x, s.z - p.z) > 0.3) count(stats.moved, p.kind);
    put(p.id, name, s.x, s.z, s.r, false);
  }

  /** Bicycle stands in a row along the road, some with a bicycle. */
  function stands(id: string, x: number, z: number, capacity: number, ux?: number, uz?: number): void {
    const n = Math.min(12, Math.max(1, Math.ceil(capacity / 2)));
    const near = site.ways.nearest(x, z, 25);
    if (ux === undefined || uz === undefined) [ux, uz] = near ? roadDirection(near.road, near.x, near.z) : [1, 0];
    const r = near && near.distance > 0.3 ? face(near.x - x, near.z - z) : face(-uz, ux);
    let done = 0;
    for (let i = 0; i < n; i++) {
      const [px, pz] = [x + ux * (i - (n - 1) / 2), z + uz * (i - (n - 1) / 2)];
      const rr = Math.cos(r - face(-uz, ux)) >= 0 ? face(-uz, ux) : face(uz, -ux);
      if (!site.free({ x: px, z: pz, hx: 0.3, hz: 0.75, r: rr }, 0)) continue;
      put(`${id}#${i}`, 'bike-stand', px, pz, rr, false, { ghost: true });
      done++;
      bikes.push({ id: `${id}#bike${i}@${key(px, pz)}`, x: px + ux * 0.2, z: pz + uz * 0.2, r: rr + (hash(i, px) < 0.5 ? Math.PI : 0) + 0.06 * (hash(i, 9) - 0.5), share: 0.6 });
    }
    if (done) site.taken.add({ x, z, hx: n / 2 + 0.2, hz: 0.95, r: along(ux, uz) });
    else count(stats.dropped, 'bicycle_parking');
  }

  // mapped hedges take their ground before anything is invented there
  for (const t of site.tiles) {
    for (const b of t.barriers) {
      if (b.kind !== 'hedge' || !site.wants(b.line)) continue;
      for (let i = 0; i + 3 < b.line.length; i += 2) {
        const [ax, az, bx, bz] = [b.line[i]!, b.line[i + 1]!, b.line[i + 2]!, b.line[i + 3]!];
        site.taken.add({ x: (ax + bx) / 2, z: (az + bz) / 2, hx: Math.hypot(bx - ax, bz - az) / 2, hz: 0.4, r: along(bx - ax, bz - az) });
      }
    }
  }

  // lamps and signals first: they have the least choice
  const rank = (p: PointObject): number => (p.kind === 'shelter' ? 0 : p.kind === 'traffic_signal' ? 1 : p.kind === 'lamp' ? 2 : 3);
  for (const p of all.filter((q) => site.wants([q.x, q.z])).sort((a, b) => rank(a) - rank(b))) add(p, false);
  for (const t of site.tiles) {
    for (const p of t.invented) {
      if (!site.wants([p.x, p.z])) continue;
      if (site.grounds.has(p.x, p.z)) count(stats.notDrawn, 'invented-in-park');
      else add(p, true);
    }
  }

  for (const t of site.tiles) {
    for (const a of t.areas ?? []) {
      if (!site.wants(a.rings[0] ?? [])) continue;
      if (a.kind === 'bicycle_parking' && a.rings[0]) {
        const o = outline(a.rings[0]);
        stands(a.id, o.x, o.z, Math.min(24, 2 * Math.floor(o.length)), o.ux, o.uz);
      } else if (a.kind === 'playground' && a.rings[0]) {
        const o = outline(a.rings[0]);
        ['play-swing', 'play-slide', 'play-sandbox'].forEach((name, i) => {
          const at = settle(name, o.x + (i - 1) * 4.5 * o.ux, o.z + (i - 1) * 4.5 * o.uz, () => along(o.ux, o.uz));
          if (at) put(`${a.id}#${i}`, name, at.x, at.z, at.r, true);
        });
      }
    }
  }

  // ---- lines: fences, walls and rows of bollards
  const motorways = new RoadIndex(site.tiles.flatMap((t) => t.roads).filter((r) => /^motorway/.test(r.class)));
  const run = (id: string, kind: string, ax: number, az: number, bx: number, bz: number, invented: boolean, lastPost: boolean): void => {
    const f = FENCE[kind]!;
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.4) return;
    const n = Math.max(1, Math.round(l / f.length));
    const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
    const r = along(ux, uz);
    const stretch = l / n / f.length;
    /** Beside a motorway, which has no kerb, the posts keep their distance as well; a cell more, so coarse is the map of the ground. */
    const clear = (x: number, z: number): boolean => !motorways.nearest(x, z, 18) || !site.onRoad(x, z, FROM_LANE + SurfaceMap.CELL);
    let open = true;
    for (let q = 0; q < n; q++) {
      const [x, z] = [ax + (ux * l * q) / n, az + (uz * l * q) / n];
      const body = footprint(f.piece, x, z, r, stretch);
      const way = [0.15, 0.5, 0.85].some((k) => {
        const s = site.surface.at(ax + ux * l * ((q + k) / n), az + uz * l * ((q + k) / n));
        return s === Surface.path || s === Surface.pavement;
      });
      const fits = !way && site.free(body, invented ? 0.1 : -0.05) && (!f.post || clear(x, z));
      if (fits) {
        put(`${id}/${q}`, f.piece, x, z, r, invented, { scaleX: stretch });
        if (f.post) put(`${id}/${q}p`, f.post, x, z, r, invented, { ghost: true });
      } else if (!open && f.post && clear(x, z)) put(`${id}/${q}p`, f.post, x, z, r, invented, { ghost: true });
      open = !fits;
    }
    if (f.post && lastPost && !open && clear(bx, bz)) put(`${id}/end`, f.post, bx, bz, r, invented, { ghost: true });
  };
  for (const t of site.tiles) {
    for (const b of t.barriers) {
      if (!site.wants(b.line)) continue;
      if (b.kind === 'bollard_row') {
        let s = 0;
        for (let i = 0; i + 3 < b.line.length; i += 2) {
          const [ax, az, bx, bz] = [b.line[i]!, b.line[i + 1]!, b.line[i + 2]!, b.line[i + 3]!];
          const l = Math.hypot(bx - ax, bz - az);
          for (; s <= l; s += 1.5) {
            const [x, z] = [ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l];
            const name = b.material === 'wood' ? 'bollard-wood' : 'bollard-steel';
            if (site.free(footprint(name, x, z, 0), 0)) put(`${b.id}#${key(x, z)}`, name, x, z, face(bx - ax, bz - az), false);
          }
          s -= l;
        }
        continue;
      }
      const h = b.height ?? 1.2;
      const kind = b.kind === 'wall' ? (h > 1.3 ? null : hash(b.line[0]!, b.line[1]!) < 0.5 ? 'brick' : 'render') : b.kind !== 'fence' ? null : b.type === 'railing' ? (h <= 1.05 && b.material === 'metal' ? 'park' : 'railing') : b.material === 'wood' ? 'picket' : h >= 1.5 ? 'panel' : 'chain';
      if (!kind) continue;
      for (let i = 0; i + 3 < b.line.length; i += 2) run(`${b.id}/${key(b.line[i]!, b.line[i + 1]!)}`, kind, b.line[i]!, b.line[i + 1]!, b.line[i + 2]!, b.line[i + 3]!, false, i + 5 > b.line.length);
    }
  }

  // ------------------------------------------------------------------ junctions: name posts, give way, zone 30
  const signals = all.filter((p) => p.kind === 'traffic_signal');
  for (const j of junctions) {
    if (!site.wants([j.x, j.z])) continue;
    const streets = j.arms.filter((a) => STREET.test(a.road.class) && !a.road.bridge && !a.road.tunnel);
    const names = [...new Set(streets.map((a) => a.road.name).filter((n): n is string => !!n))];
    if (names.length < 2 || site.grounds.has(j.x, j.z)) continue;
    // the corner between two differently named streets: the kerb point nearest to it that fits
    let target = { x: j.x, z: j.z };
    let square = 0.4;
    for (const a of streets) {
      for (const b of streets) {
        const across = Math.abs(a.ux * b.uz - a.uz * b.ux);
        if (a.road.name === b.road.name || !a.road.name || !b.road.name || across <= square) continue;
        square = across + 0.05; // the squarer corner wins, the first of equals
        const [ka, kb] = [(b.road.width / 2 + 1.5) / across, (a.road.width / 2 + 1.5) / across];
        target = { x: j.x + a.ux * ka + b.ux * kb, z: j.z + a.uz * ka + b.uz * kb };
      }
    }
    const corner = site.kerbs.near(target.x, target.z, 14).filter(({ p }) => p.depth > 0.9 && (p.drop === null || p.drop === 'corner'));
    for (const { p } of corner) {
      const [x, z] = post(p, 0.5);
      if (site.grounds.has(x, z) || !site.free(footprint('sign-street-post', x, z, 0), 0.5)) continue;
      const blades = names.slice(0, 2).map((name, i) => {
        const a = streets.find((s) => s.road.name === name)!;
        // the board points along its street, away from the lanes
        const k = site.onRoad(x + a.ux * 0.9, z + a.uz * 0.9, 0) ? -1 : 1;
        return { name, y: i ? 2.55 : 2.85, rotation: along(a.ux * k, a.uz * k) };
      });
      put(`name:${key(x, z)}`, 'sign-street-post', x, z, 0, true, { blades });
      break;
    }
    if (options.signs || !streets.some((a) => MAIN.test(a.road.class)) || signals.some((s) => Math.hypot(s.x - j.x, s.z - j.z) < 25)) continue;
    for (const a of streets) {
      if (MAIN.test(a.road.class) || a.road.oneway) continue;
      const stop = { x: j.x + a.ux * 8, z: j.z + a.uz * 8 };
      const inbound = { ux: -a.ux, uz: -a.uz };
      const g = settle('sign-give-way', stop.x, stop.z, () => face(a.ux, a.uz), rightOf(stop, inbound));
      if (g) put(`give:${key(g.x, g.z)}`, 'sign-give-way', g.x, g.z, g.r, true);
      const entry = { x: j.x + a.ux * 11, z: j.z + a.uz * 11 };
      const o = settle('sign-zone-30', entry.x, entry.z, () => face(-a.ux, -a.uz), rightOf(entry, { ux: a.ux, uz: a.uz }));
      if (o) put(`zone:${key(o.x, o.z)}`, 'sign-zone-30', o.x, o.z, o.r, true);
    }
  }

  if (options.signs) {
    const signs = placeSigns(site, options.signs, site.surface.bounds, travel, options.reasons, !!options.stops);
    // most stand as placeSigns set them, a degree off; one here and there was run into
    if (options.reasons) for (const o of signs.placed) {
      const pose = poseOf(o.model, o.x, o.z);
      if (pose) Object.assign(o, { rotation: o.rotation + pose.turn, pitch: (o.pitch ?? 0) + pose.pitch, roll: (o.roll ?? 0) + pose.roll });
    }
    if (options.sharePosts) sharePosts(signs.placed);
    placed.push(...signs.placed);
    // the stops without a mapped pole get their bin now that the post is known
    if (options.reasons) for (const o of signs.placed) {
      if (!o.id.startsWith('stop:') || roofed(o) || hasBin(o)) continue;
      const s = settle('bin-green-pole', o.x, o.z, toRoad);
      if (s && Math.hypot(s.x - o.x, s.z - o.z) < 2.5) put(`${o.id}#bin`, 'bin-green-pole', s.x, s.z, s.r, false);
    }
    stats.signs = signs.stats;
    for (const o of signs.placed) stats[o.invented ? 'invented' : 'mapped']++;
    if (signs.placed.length) stats.placed['traffic signs'] = signs.placed.length;
  }
  /** Where a traffic sign came to stand within a blade's length of a street-name post, the names go on top of the sign's post instead. */
  function sharePosts(signs: readonly Placed[]): void {
    for (const s of signs) {
      if (s.model !== 'sign-mast' || !s.signs || s.signs.faces.some((f) => f.cell.startsWith('stop:'))) continue;
      const n = placed.findIndex((o) => o.blades && Math.hypot(o.x - s.x, o.z - s.z) < 1.2);
      if (n < 0) continue;
      const [{ blades }] = placed.splice(n, 1) as [Placed & { blades: NonNullable<Placed['blades']> }];
      const over = s.signs.height + 0.1;
      s.blades = blades.map((b, i) => ({ ...b, y: over + 0.3 * (blades.length - 1 - i) }));
      s.signs.height = over + 0.3 * (blades.length - 1) + 0.14;
      // whoever sets a street-name post sets it upright
      delete s.pitch;
      delete s.roll;
      stats.placed['sign-street-post'] = (stats.placed['sign-street-post'] ?? 1) - 1;
    }
  }

  if (options.plots) plots();
  if (options.wear && !options.reasons) wear(); // else reasons/marks.ts

  /** Garden borders and wheelie bins along house plots, from the kerb outwards. */
  function plots(): void {
    const tileOf = (x: number, z: number): string => site.tiles.find((t) => t.id === `${Math.floor(x / 500)}_${Math.floor(z / 500)}`)?.id ?? site.tiles[0]!.id;
    const solid = new Set([Surface.kerb, Surface.verge, Surface.pavement, Surface.path, Surface.lane, Surface.drive]);
    for (const kerbRun of site.kerbs.runs) {
      const k0 = kerbRun[0];
      if (!k0 || k0.kerb.behind !== 'pavement' || !/^(residential|living_street|unclassified|tertiary)/.test(k0.kerb.class) || !site.wants(k0.kerb.line)) continue;
      // outer edge of the pavement and the house behind it, every half metre
      interface Edge {
        x: number;
        z: number;
        k: KerbPoint;
        house: number;
        front: number;
      }
      const edges: (Edge | null)[] = kerbRun.map((k) => {
        let out = 0;
        for (let d = 0.2; d < 9; d += 0.25) if (solid.has(site.surface.at(k.x + k.nx * d, k.z + k.nz * d))) out = d;
        if (out < 1.2 || out > 8.5) return null;
        const [x, z] = [k.x + k.nx * (out + 0.4), k.z + k.nz * (out + 0.4)];
        if (site.grounds.has(x, z)) return null;
        for (let d = 0.4; d < 13; d += 0.4) {
          const h = site.houses.at(x + k.nx * d, z + k.nz * d);
          if (h >= 0) return d < 1.4 ? null : { x, z, k, house: h, front: d };
        }
        return null;
      });
      let from = 0;
      while (from < edges.length) {
        const first = edges[from];
        if (!first) {
          from++;
          continue;
        }
        let to = from;
        while (to + 1 < edges.length && edges[to + 1]?.house === first.house) to++;
        const plot = edges.slice(from, to + 1) as Edge[];
        from = to + 1;
        if (plot.length < 9) continue;
        dressPlot(plot, site.houses.ring(first.house));
      }
    }

    function dressPlot(plot: { x: number; z: number; k: KerbPoint; house: number; front: number }[], ring: readonly number[]): void {
      // the number that decides about this plot comes from the place of the house
      const house = Math.floor(hash(ring[0]!, ring[1]!) * 100000);
      const h = hash(house, 3);
      const style = options.borders === false || h < 0.3 ? 'open' : h < 0.62 ? 'hedge' : h < 0.74 ? 'brick' : h < 0.82 ? 'render' : h < 0.92 ? 'railing' : 'picket';
      const gate = Math.floor(plot.length * (0.35 + 0.3 * hash(house, 5)));
      const passage = (e: { k: KerbPoint }): boolean => e.k.drop !== null && e.k.drop !== 'corner';
      if (style !== 'open') {
        // straight stretches of the border between the gate, driveways and corners
        const gap = (i: number): boolean => Math.abs(i - gate) <= 1 || passage(plot[i]!) || site.kept(plot[i]!.x, plot[i]!.z, 0.5);
        for (let i = 0; i < plot.length; i++) {
          if (gap(i)) continue;
          let j = i;
          const a = plot[i]!;
          while (j + 1 < plot.length && !gap(j + 1) && Math.hypot(plot[j + 1]!.x - plot[j]!.x, plot[j + 1]!.z - plot[j]!.z) < 0.9 && plot[j + 1]!.k.nx * a.k.nx + plot[j + 1]!.k.nz * a.k.nz > 0.985) j++;
          const b = plot[j]!;
          if (Math.hypot(b.x - a.x, b.z - a.z) > 1.2) {
            if (style === 'hedge') {
              // in pieces of about 2 m, and not where measured green already grows
              const l = Math.hypot(b.x - a.x, b.z - a.z);
              const n = Math.max(1, Math.round(l / 2));
              const r = along((b.x - a.x) / l, (b.z - a.z) / l);
              const height = 0.9 + 0.7 * hash(house, 7);
              const at = (t: number): [number, number] => [a.x + (b.x - a.x) * t + a.k.nx * 0.35, a.z + (b.z - a.z) * t + a.k.nz * 0.35];
              let line: number[] | null = null;
              for (let q = 0; q <= n; q++) {
                const [mx, mz] = at((q + 0.5) / n);
                const body = { x: mx, z: mz, hx: l / n / 2, hz: 0.3, r };
                const grows = q < n && !site.bush(body, -0.1) && site.free(body, 0.05);
                if (grows) line ??= [...at(q / n)];
                else if (line) {
                  const [ex, ez] = at(q / n);
                  const [sx, sz] = line as [number, number];
                  hedges.push({ line: [sx, sz, ex, ez], height, tile: tileOf(sx, sz), own: hash(house, 37) });
                  site.taken.add({ x: (sx + ex) / 2, z: (sz + ez) / 2, hx: Math.hypot(ex - sx, ez - sz) / 2, hz: 0.3, r });
                  line = null;
                }
              }
            } else run(`plot${key(a.x, a.z)}`, style, a.x, a.z, b.x, b.z, true, true);
          }
          i = j;
        }
      }
      if (options.reasons) bins(plot, ring, gate, house);
      // bins by the house wall, handles to the wall
      const at = plot[Math.min(plot.length - 1, gate + 3)]!;
      const wall = at.front;
      ['wheelie-rest', 'wheelie-paper', 'wheelie-bio', 'wheelie-yellow'].forEach((name, q) => {
        if (options.reasons || hash(house, q + 20) >= 0.7) return;
        const e = at;
        const off = q * 0.62;
        const [x, z] = [e.x + e.k.nx * (wall - 0.55) + e.k.nz * off, e.z + e.k.nz * (wall - 0.55) - e.k.nx * off];
        const r = face(-e.k.nx, -e.k.nz) + 0.15 * (hash(q, house) - 0.5);
        const body = footprint(name, x, z, r);
        if (site.free(body, 0.02) && !site.bush(body)) put(`bin:${key(x, z)}`, name, x, z, r, true);
      });
      if (hash(house, 33) < 0.18) {
        const e = plot[1]!;
        const [x, z] = [e.x - e.k.nx * 0.1, e.z - e.k.nz * 0.1];
        const r = face(-e.k.nx, -e.k.nz);
        if (!passage(e) && site.free(footprint('cabinet-small', x, z, r), 0.1)) put(`box:${key(x, z)}`, 'cabinet-small', x, z, r, true);
      }
      if (style !== 'open' && style !== 'hedge' && hash(house, 31) < 0.4) {
        const e = plot[Math.max(0, gate - 5)]!;
        const [x, z] = [e.x - e.k.nx * 0.42, e.z - e.k.nz * 0.42];
        if (!passage(e)) bikes.push({ id: `bike:${key(x, z)}`, x, z, r: face(-e.k.nz, e.k.nx) + (house % 2 ? Math.PI : 0), share: 1 });
      }
    }
  }

  /** The bins of a house where they are out of the way, as people leave them (reasons/bins.ts). */
  function bins(plot: { x: number; z: number; k: KerbPoint; house: number; front: number }[], ring: readonly number[], gate: number, house: number): void {
    let kinds = ['wheelie-rest', 'wheelie-paper', 'wheelie-bio', 'wheelie-yellow'].filter((_, q) => hash(house, q + 20) < 0.5);
    const at = plot[gate]!;
    const near = doors.filter((d) => Math.hypot(d.x - at.x, d.z - at.z) < 30);
    const stand = (name: string, p: { x: number; z: number; r: number }, onPavement = false): boolean => {
      const body = footprint(name, p.x, p.z, p.r);
      const ways = [Surface.path, Surface.pavement, Surface.drive] as const;
      return site.free(body, 0.02) && !site.bush(body) && (onPavement || !rectSamples(body, 0.3).some(([x, z]) => ways.includes(site.surface.at(x, z) as (typeof ways)[number]))) && put(`bin:${key(p.x, p.z)}`, name, p.x, p.z, p.r, true, { pitch: 0.02 * (hash(p.x, 3) - 0.5), roll: 0.02 * (hash(p.z, 3) - 0.5) });
    };
    const left = binAtKerb(plot, gate, house);
    if (left && kinds[0] && stand(kinds[0], left, true)) kinds = kinds.slice(1);
    if (!kinds.length) return;
    // the row with room for all of them, else the one with room for most
    const fits = (row: ReturnType<typeof binRows>[number]): number => {
      let n = 0;
      while (n < Math.min(row.most, kinds.length)) {
        const p = binPlace(row, n, house, 1);
        // room to pull one out as well
        const front = { x: p.x + row.fx * 0.75, z: p.z + row.fz * 0.75 };
        const body = footprint(kinds[n]!, p.x, p.z, p.r);
        if (!site.free(body, 0.02) || site.bush(body) || site.houses.has(front.x, front.z) || blocksDoor(near, p.x, p.z, row.why)) break;
        n++;
      }
      return n;
    };
    let best: { row: ReturnType<typeof binRows>[number]; n: number } | null = null;
    for (const row of binRows(ring, plot, gate, near, fenced)) {
      const n = fits(row);
      if (n > (best?.n ?? 0)) best = { row, n };
      if (n === kinds.length) break;
    }
    if (!best) return;
    for (let i = 0; i < best.n; i++) for (const calm of [0, 0.5, 1]) if (stand(kinds[i]!, binPlace(best.row, i, house, calm))) break;
  }
  /** A hedge, fence or wall at least waist-high stands within a step. */
  function fenced(x: number, z: number): boolean {
    if (!screens) {
      screens = new Squares(8);
      for (const t of site.tiles) {
        const high = [...(t.runs ?? []).filter((b) => b.h >= 0.7), ...t.barriers.filter((b) => b.kind === 'hedge')];
        for (const { line } of high) for (let i = 0; i + 3 < line.length; i += 2) addTo(screens, { ax: line[i]!, az: line[i + 1]!, bx: line[i + 2]!, bz: line[i + 3]! });
      }
      for (const { line } of hedges) addTo(screens, { ax: line[0]!, az: line[1]!, bx: line[2]!, bz: line[3]! });
    }
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const s of screens.in(screens.of(x) + i, screens.of(z) + j)) if (pointToSegment(x, z, s.ax, s.az, s.bx, s.bz) < 1.2) return true;
    return false;
  }
  /** In the way of a door: before a garage, or closer to a front door than a bin beside it stands. */
  function blocksDoor(near: readonly Door[], x: number, z: number, why: string): boolean {
    return near.some((d) => {
      const [ahead, aside] = [(x - d.x) * d.nx + (z - d.z) * d.nz, Math.abs((x - d.x) * d.nz - (z - d.z) * d.nx)];
      return ahead > -0.3 && ahead < (d.garage ? 5 : 2) && aside < (d.garage ? 1.6 : why === 'door' ? 0.95 : 0.9);
    });
  }

  /** Covers, drains, cracks, patches and leaves on every carriageway. */
  function wear(): void {
    const onLane = (x: number, z: number): boolean => site.surface.at(x, z) === Surface.lane;
    for (const t of site.tiles) {
      for (const road of t.roads) {
        if (!STREET.test(road.class) || road.bridge || road.tunnel || (road.layer ?? 0) !== 0 || !site.wants(road.line)) continue;
        let s0 = 0;
        for (let i = 0; i + 3 < road.line.length; i += 2) {
          const [ax, az, bx, bz] = [road.line[i]!, road.line[i + 1]!, road.line[i + 2]!, road.line[i + 3]!];
          const l = Math.hypot(bx - ax, bz - az);
          if (l < 0.1) continue;
          const [ux, uz] = [(bx - ax) / l, (bz - az) / l];
          const set = (kind: string, s: number, o: number, rotation: number, scale: number, alpha: number): void => {
            const [x, z] = [ax + ux * s - uz * o, az + uz * s + ux * o];
            if (onLane(x, z) && !site.tramBed(x, z)) decals.push({ kind, x, z, rotation, scale, alpha });
          };
          for (let m = Math.ceil((s0 - 14) / 45) * 45 + 14; m < s0 + l; m += 45) if (m >= s0) set('decal-manhole', m - s0, 0.6, m, 1, 1);
          for (let m = Math.ceil(s0 / 9) * 9; m < s0 + l; m += 9) {
            const [a, b, c] = [hash(m, i + ax), hash(m, ax + 7), hash(m, az + 3)];
            if (a < 0.72) set(['decal-crack-long', 'decal-crack-cross', 'decal-patch', 'decal-patch', 'decal-stain'][Math.floor(b * 5)]!, m - s0 + 3 * c, (c - 0.5) * road.width * 0.6, along(ux, uz) + (hash(m, 5) < 0.5 ? Math.PI : 0), 0.75 + 0.75 * hash(m, 9), 0.55 + 0.4 * hash(m, 11));
          }
          s0 += l;
        }
      }
    }
    // drains in the gutter, leaves against the kerb
    for (const kerbRun of site.kerbs.runs) {
      if (!kerbRun[0] || !site.wants(kerbRun[0].kerb.line)) continue;
      for (let i = 9; i < kerbRun.length; i++) {
        const k = kerbRun[i]!;
        const step = Math.round(k.at / 0.5);
        if (site.gone(k)) continue;
        const [gx, gz] = [k.x - k.nx * 0.27, k.z - k.nz * 0.27];
        if (step % 54 === 20 && k.drop === null) decals.push({ kind: 'decal-drain', x: gx, z: gz, rotation: face(k.nx, k.nz), scale: 1, alpha: 1 });
        else if (step % 31 === 7 && hash(k.x, k.z) < 0.6 && site.trunk({ x: k.x, z: k.z, hx: 5, hz: 5, r: 0 })) decals.push({ kind: 'decal-leaves', x: gx - k.nx * 0.2, z: gz - k.nz * 0.2, rotation: k.at, scale: 0.7 + 0.5 * hash(k.z, 4), alpha: 0.85 });
      }
    }
  }

  return { placed, decals, hedges, bikes, stats };
}

/** Bicycles at the stands and leaning at fences; part of phase 2. */
export function placeBicycles(site: Site, plan: KitPlan, kit: StreetCatalogue): Placed[] {
  const out: Placed[] = [];
  for (const b of plan.bikes) {
    if (hash(b.x + 1, b.z) >= b.share) continue;
    const y = site.standAt(b.x, b.z);
    const model = ['bicycle-city', 'bicycle-basket', 'bicycle-sport'][Math.floor(hash(b.z, b.x) * 3)]!;
    if (y === null || !kit.models[model]) continue;
    const q = { x: b.x, z: b.z, hx: 0.22, hz: 0.88, r: b.r };
    if (b.share === 1 && !site.free(q, -0.05)) continue;
    if (site.onRoad(b.x, b.z, 0.3) || site.inHouse(q)) continue;
    out.push({ id: b.id, model, x: b.x, y, z: b.z, rotation: b.r, invented: true });
    if (b.share === 1) site.taken.add(q);
  }
  return out;
}

export interface Junction {
  x: number;
  z: number;
  /** Roads leaving it, as unit vectors. */
  arms: { road: RoadLine; ux: number; uz: number }[];
}

/** Points where roads for cars meet: three or more arms, or two with different names. */
export function findJunctions(roads: readonly RoadLine[]): Junction[] {
  const at = new Map<string, Junction>();
  for (const road of roads) {
    if (!STREET.test(road.class)) continue;
    const L = road.line;
    for (let i = 0; i < L.length; i += 2) {
      const k = `${Math.round(L[i]! * 5)},${Math.round(L[i + 1]! * 5)}`;
      let j = at.get(k);
      if (!j) at.set(k, (j = { x: L[i]!, z: L[i + 1]!, arms: [] }));
      for (const n of [i - 2, i + 2]) {
        if (n < 0 || n >= L.length) continue;
        const [dx, dz] = [L[n]! - L[i]!, L[n + 1]! - L[i + 1]!];
        const l = Math.hypot(dx, dz);
        if (l > 0.3) j.arms.push({ road, ux: dx / l, uz: dz / l });
      }
    }
  }
  return [...at.values()].filter((j) => j.arms.length >= 3 || j.arms.some((a) => a.road.name !== j.arms[0]!.road.name));
}
