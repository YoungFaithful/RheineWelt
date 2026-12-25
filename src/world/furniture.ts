// Street furniture: turns the mapped points (real) and `furniture.json` (invented) into instances
// for props.ts and into what the player bumps into. Pure.
import type { BarrierLine, BoxCollision, GroundAt, KerbLine, PointObject, PostCollision, RoadLine } from '../core/types';
import { KerbIndex, pointToSegment } from './dressing/geometry';
import { RingIndex, RoadIndex } from './lines';
import type { PropInstance } from './props';

/** What stands in the way: a post of a radius, or a box [across, front to back]; and its height. */
interface Body {
  radius?: number;
  size?: [number, number];
  height: number;
}

const BODY: Record<string, Body> = {
  'lamp-gas': { radius: 0.12, height: 3.5 },
  'lamp-gas-bent': { radius: 0.12, height: 3.5 },
  'lamp-gas-twin': { radius: 0.12, height: 3.5 },
  'lamp-modern': { radius: 0.12, height: 5 },
  bench: { size: [1.8, 0.6], height: 0.9 },
  bin: { radius: 0.24, height: 0.95 },
  bollard: { radius: 0.1, height: 0.95 },
  'bicycle-stand': { size: [0.08, 0.8], height: 0.8 },
  shelter: { size: [3.7, 0.5], height: 2.4 },
  'post-box': { size: [0.42, 0.34], height: 1.5 },
  'advertising-column': { radius: 0.7, height: 3 },
  'info-board': { size: [1.3, 0.15], height: 2 },
  'picnic-table': { size: [1.8, 1.6], height: 0.75 },
  'traffic-signal': { radius: 0.12, height: 3.3 },
  'bus-stop': { radius: 0.08, height: 2.6 },
  boulder: { radius: 0.5, height: 0.6 },
  'recycling-container': { size: [1.5, 1.15], height: 1.6 },
  'street-cabinet': { size: [0.8, 0.35], height: 1.2 },
};

/** Kinds whose model id differs from the kind, or that carry one over. Kinds not listed are not drawn. */
const MODEL: Record<string, string> = {
  bench: 'bench',
  bin: 'bin',
  bollard: 'bollard',
  shelter: 'shelter',
  bicycle_parking: 'bicycle-stand',
  post_box: 'post-box',
  advertising_column: 'advertising-column',
  info_board: 'info-board',
  picnic_table: 'picnic-table',
  traffic_signal: 'traffic-signal',
  bus_stop: 'bus-stop',
  boulder: 'boulder',
  recycling: 'recycling-container',
  street_cabinet: 'street-cabinet',
};

export function modelFor(p: PointObject): string | null {
  if (p.kind !== 'lamp') return MODEL[p.kind] ?? null;
  if (p.type !== 'gaslight') return 'lamp-modern';
  if (p.mount?.includes('twin')) return 'lamp-gas-twin';
  return p.mount === 'bent_mast' ? 'lamp-gas-bent' : 'lamp-gas';
}

export interface FurnitureTile {
  id: string;
  points: PointObject[];
  invented: PointObject[];
  barriers: BarrierLine[];
  roads: RoadLine[];
  buildings: { ring: number[] }[];
  /** Mapped areas; invented furniture keeps out of parks and gardens. */
  areas?: { kind: string; rings: number[][] }[];
}

const count = (of: Record<string, number>, key: string): void => void (of[key] = (of[key] ?? 0) + 1);

export interface FurnitureStats {
  real: Record<string, number>;
  invented: Record<string, number>;
  /** Mapped kinds that have no shape. */
  notDrawn: Record<string, number>;
  /** The point lies inside a building outline (most shelters are buildings in the state data). */
  insideBuildings: number;
  /** Signals and lamps mapped within a carriageway that were set beside it. */
  movedOffRoad: number;
}

/** Area kinds where rule-invented furniture is left out. */
const NO_INVENTED = /^(park|garden|nature_reserve)$/;
/** Models on a post that must not stand in a lane. */
const POSTS = /^(traffic-signal|lamp-)/;
const DRIVEN = /^(motorway|trunk|residential|tertiary|secondary|primary|unclassified|living_street|service)/;
/** Metres to keep from the mapped width of a motorway (its hard shoulder is not part of it), and of a street beyond the end of its kerb. */
const SHOULDER = 4;
const END = 2;
/** Bicycle parks with hundreds of places are halls; more hoops than this are not set. */
const MAX_HOOPS = 12;

/** `kerbs`: of the real streets, which are often wider than the mapped width. */
export function placeFurniture(tiles: readonly FurnitureTile[], groundAt: GroundAt, kerbs: readonly KerbLine[] = []): { instances: PropInstance[]; tiles: { id: string; posts: PostCollision[]; boxes: BoxCollision[] }[]; stats: FurnitureStats } {
  const instances: PropInstance[] = [];
  const stats: FurnitureStats = { real: {}, invented: {}, notDrawn: {}, insideBuildings: 0, movedOffRoad: 0 };
  const streets = new RoadIndex(tiles.flatMap((t) => t.roads).filter((r) => DRIVEN.test(r.class)));
  const ways = new RoadIndex(tiles.flatMap((t) => t.roads));
  const buildings = new RingIndex(tiles.flatMap((t) => t.buildings.map((b) => b.ring)));
  // palace grounds, parks and gardens show only what is really mapped there
  const parks = new RingIndex(tiles.flatMap((t) => (t.areas ?? []).filter((a) => NO_INVENTED.test(a.kind) && a.rings[0]).map((a) => a.rings[0]!)));

  /** Heading that makes a model (facing −z) look at the nearest way; 0 when there is none. */
  const towardsWay = (p: PointObject): number => {
    const near = (p.kind === 'bench' ? ways : streets).nearest(p.x, p.z, 25) ?? ways.nearest(p.x, p.z, 40);
    if (!near || near.distance < 0.05) return 0;
    return Math.atan2(-(near.x - p.x), -(near.z - p.z));
  };

  /** Beside every driven street, not only beside the nearest: at a junction and between slip roads several lie round a post. */
  const stones = new KerbIndex(kerbs);
  const motorways = new RoadIndex(tiles.flatMap((t) => t.roads).filter((r) => /^motorway/.test(r.class)));
  /** Streets by 10 m squares. */
  const squares = new Map<string, Set<RoadLine>>();
  if (kerbs.length) {
    for (const r of tiles.flatMap((t) => t.roads)) {
      if (!DRIVEN.test(r.class)) continue;
      for (let i = 0; i + 3 < r.line.length; i += 2) {
        const [ax, az, bx, bz] = [r.line[i]!, r.line[i + 1]!, r.line[i + 2]!, r.line[i + 3]!];
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 5) || 1;
        for (let k = 0; k <= n; k++) {
          const key = `${Math.floor((ax + ((bx - ax) * k) / n) / 10)}_${Math.floor((az + ((bz - az) * k) / n) / 10)}`;
          const set = squares.get(key);
          if (set) set.add(r);
          else squares.set(key, new Set([r]));
        }
      }
    }
  }
  /** Do the middle lines of two or more streets run within 9 m? */
  const junction = (x: number, z: number): boolean => {
    const near = new Set<RoadLine>();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const r of squares.get(`${Math.floor(x / 10) + i}_${Math.floor(z / 10) + j}`) ?? []) near.add(r);
    return [...near].filter(({ line }) => line.some((_, i) => i % 2 === 0 && i + 3 < line.length && pointToSegment(x, z, line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!) < 9)).length > 1;
  };
  const clear = (x: number, z: number): boolean => {
    const room = streets.clearance(x, z, 14);
    if (!kerbs.length) return room > 0.3;
    if (motorways.clearance(x, z, 14) <= SHOULDER) return false;
    const k = stones.nearest(x, z, 25)?.p;
    const [away, behind] = k ? [Math.hypot(x - k.x, z - k.z), (x - k.x) * k.nx + (z - k.z) * k.nz] : [Infinity, 0];
    if (away <= 5) return room > (Math.abs(behind) < away / 4 ? END : 0.3) && behind > 0.3;
    // without kerb stones the built road reaches up to a metre over the mapped width
    if (room <= 1.2) return false;
    if (!k || behind > -away / 2) return true;
    // the nearest kerb lies across the lanes: behind the far edge of a single street that is right, amid several it is still the junction
    return !junction(x, z);
  };
  /**
   * Signals are mapped on the middle line of their street, and some lamps lie within the carriageway
   * as it is built: such a post goes to the roadside, about a metre behind the edge, on the side it leans to
   * (on the right of the direction of travel when it lies on the line itself). Where another street
   * lies there, it goes to the nearest place beside all of them; without one it is left out (null).
   * The street kit's own placement rules replace this.
   */
  const besideTheRoad = (p: PointObject): PointObject | null => {
    if (clear(p.x, p.z)) return p;
    const near = streets.nearest(p.x, p.z, 14);
    if (!near) return p;
    const half = (near.road.width ?? 6) / 2;
    let [nx, nz] = [(p.x - near.x) / (near.distance || 1), (p.z - near.z) / (near.distance || 1)];
    if (near.distance < 0.3) {
      // the way's direction at this place
      const l = near.road.line;
      let best = Infinity;
      for (let i = 0; i + 3 < l.length; i += 2) {
        const [ax, az, bx, bz] = [l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const t = Math.min(1, Math.max(0, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / (len * len)));
        const d = Math.hypot(p.x - ax - (bx - ax) * t, p.z - az - (bz - az) * t);
        if (d < best) [best, nx, nz] = [d, -(bz - az) / len, (bx - ax) / len]; // right of a to b (x east, z south)
      }
    }
    const out = half + (kerbs.length ? 1.3 : 0.8);
    const spots = [1, -1].map((side) => ({ x: near.x + nx * out * side, z: near.z + nz * out * side }));
    const fits = (q: { x: number; z: number }): boolean => clear(q.x, q.z) && !buildings.has(q.x, q.z);
    let spot = spots.find(fits);
    for (let d = 0.5; d <= 16 && !spot; d += 0.5) {
      for (let a = 0; a < 24 && !spot; a++) {
        const q = { x: p.x + Math.cos((a * Math.PI) / 12) * d, z: p.z + Math.sin((a * Math.PI) / 12) * d };
        if (fits(q)) spot = q;
      }
    }
    if (!spot) return null;
    stats.movedOffRoad++;
    return { ...p, x: spot.x, z: spot.z };
  };

  const out = tiles.map((tile) => {
    const posts: PostCollision[] = [];
    const boxes: BoxCollision[] = [];
    const place = (model: string, x: number, z: number, rotation: number, invented: boolean): boolean => {
      const y = groundAt(x, z);
      if (y === null) return false;
      instances.push({ model, x, y, z, rotation, ...(invented ? { invented } : {}) });
      const b = BODY[model]!;
      const [y0, y1] = [y - 0.3, y + b.height];
      if (b.radius) posts.push({ x, z, y0, y1, radius: b.radius });
      if (b.size) {
        // only the glass wall and the seat of a shelter stand in the way, not the space in front
        const back = model === 'shelter' ? 0.55 : 0;
        boxes.push({ x: x + Math.sin(rotation) * back, z: z + Math.cos(rotation) * back, y0, y1, hx: b.size[0] / 2, hz: b.size[1] / 2, rotation });
      }
      return true;
    };

    const add = (at: PointObject, invented: boolean): void => {
      if (at.underground) return;
      const model = modelFor(at);
      if (!model) return count(stats.notDrawn, at.kind);
      const p = POSTS.test(model) ? besideTheRoad(at) : at;
      if (!p) return count(stats.notDrawn, 'no place beside the road');
      if (buildings.has(p.x, p.z)) {
        stats.insideBuildings++;
        return;
      }
      let rotation = p.dir !== undefined ? (-p.dir * Math.PI) / 180 : towardsWay(p);
      // a bench mapped as a line: the seat runs along `axis`, the front is the side nearer a way
      if (p.dir === undefined && p.axis !== undefined) {
        const side = (-(p.axis + 90) * Math.PI) / 180;
        rotation = Math.cos(side - rotation) >= 0 ? side : side + Math.PI;
      }
      const hoops = model === 'bicycle-stand' ? Math.min(MAX_HOOPS, Math.max(1, Math.round((p.capacity ?? 6) / 2))) : 1;
      let done = false;
      for (let i = 0; i < hoops; i++) {
        const off = (i - (hoops - 1) / 2) * 0.9;
        done = place(model, p.x + Math.cos(rotation) * off, p.z - Math.sin(rotation) * off, rotation, invented) || done;
      }
      if (done) count(invented ? stats.invented : stats.real, model);
    };
    for (const p of tile.points) add(p, false);
    for (const p of tile.invented) {
      if (parks.has(p.x, p.z)) count(stats.notDrawn, 'invented-in-park');
      else add(p, true);
    }

    // rows of bollards are mapped as lines
    for (const b of tile.barriers) {
      if (b.kind !== 'bollard_row') continue;
      for (let i = 0; i + 3 < b.line.length; i += 2) {
        const [ax, az, bx, bz] = [b.line[i]!, b.line[i + 1]!, b.line[i + 2]!, b.line[i + 3]!];
        const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 1.6));
        for (let k = i === 0 ? 0 : 1; k <= n; k++) {
          if (place('bollard', ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, 0, false)) count(stats.real, 'bollard');
        }
      }
    }
    return { id: tile.id, posts, boxes };
  });
  return { instances, tiles: out, stats };
}
