// The ground plan every placement asks: is this spot free, where is the kerb, what is a lane.
// Pure: built from the map data and the street files, thrown away when everything is placed.
import type { Beams } from '../tram-wires/beams';
import type { AreaShape, BarrierLine, GroundAt, KerbLine, PointObject, RailLine, RoadLine, WaterShape } from '../../core/types';
import { RingIndex, RoadIndex, Squares } from '../lines';
import { KerbIndex, Taken, pointToSegment, rectSamples, type Rect } from './geometry';
import { Surface, SurfaceMap } from './surface-map';
import type { BarrierRun } from '../barriers/plan';
import type { Door } from './gardens/plots';

export interface SiteTile {
  id: string;
  points: PointObject[];
  invented: PointObject[];
  barriers: BarrierLine[];
  roads: RoadLine[];
  buildings: { id?: string; fn?: string; h?: number; ring: number[] }[];
  areas?: AreaShape[];
  /** Shops, offices, markets: `type` is the value of the map's tag. */
  pois?: readonly { type?: string; x: number; z: number }[];
  water?: WaterShape[];
  /** All the map has, also what another module draws (then `points` and `barriers` have only the rest). */
  mapped?: { points: PointObject[]; barriers: BarrierLine[] };
  /** Fences, walls and guard rails as they are drawn, when their module is on (src/world/barriers/). */
  runs?: BarrierRun[];
  /** Garden gates among them, from post to post. */
  gates?: number[][];
  rails?: RailLine[];
  /** Trunks: nothing is placed into them. */
  trees: { x: number; z: number }[];
  /** Low green measured from the air, 1.5 m cells. */
  shrubs: { x: number; z: number }[];
  /** Doors and garages the houses are drawn with; for the gardens. */
  doors?: Door[];
  /** Ground classes of `surface.png`, a square picture; for the gardens. */
  classes?: Uint8Array;
  /** With `classes`, where their outlines are straight lines: metres into laid ground at the middle of each, below 0 outside, at most REACH (src/world/ground-plan.ts). */
  toLaid?: Float32Array;
}

/** Ground that must stay clear: where people stand, and the way from there to the road. */
export interface KeepFree {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  r: number;
  /** A garage drive and its mouth on the road. */
  drive?: boolean;
}

/** The strips by squares: a town has thousands of them (front walks, drives), and every weed asks. */
export class KeepIndex {
  private squares = new Squares<KeepFree>(8);

  constructor(strips: Iterable<KeepFree>) {
    for (const k of strips) this.squares.add(Math.min(k.ax, k.bx) - k.r, Math.max(k.ax, k.bx) + k.r, Math.min(k.az, k.bz) - k.r, Math.max(k.az, k.bz) + k.r, k);
  }

  /** Does a disc of radius `r` reach into one? */
  touches(x: number, z: number, r: number): boolean {
    const { squares } = this;
    const [i1, j0, j1] = [squares.of(x + r), squares.of(z - r), squares.of(z + r)];
    for (let i = squares.of(x - r); i <= i1; i++) {
      for (let j = j0; j <= j1; j++) for (const k of squares.in(i, j)) if (pointToSegment(x, z, k.ax, k.az, k.bx, k.bz) < k.r + r) return true;
    }
    return false;
  }
}

/** A square of ground. */
export interface Area {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
/** Does a line or outline [x, z, …] reach into it (by its box)? */
export function reaches(a: Area, line: readonly number[]): boolean {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i + 1 < line.length; i += 2) {
    x0 = Math.min(x0, line[i]!);
    x1 = Math.max(x1, line[i]!);
    z0 = Math.min(z0, line[i + 1]!);
    z1 = Math.max(z1, line[i + 1]!);
  }
  return x1 >= a.x0 && x0 <= a.x1 && z1 >= a.z0 && z0 <= a.z1;
}

/** A bridge deck or ramp. The ground heights there belong to the level BELOW. */
export interface Deck {
  /** Map ids of the ways on it. */
  ways: string[];
  /** x, height, z of the road on it. */
  line: [number, number, number][];
  half: number;
}

/** Metres from the road on a deck down to the underside of its beams, and the lowest passage in which anything is placed. */
const DECK_THICKNESS = 1.2;
const LOWEST_PASSAGE = 3.2;

/** Reads the decks from `bridges/crossings.json`; widths come from the roads on them. */
export function readDecks(crossings: { upperLines?: { ways: string[]; line: [number, number, number][] }[] }, roads: readonly RoadLine[]): Deck[] {
  const width = new Map(roads.map((r) => [r.id, r.width]));
  return (crossings.upperLines ?? []).map((u) => ({ ways: u.ways, line: u.line, half: Math.max(1.5, ...u.ways.map((w) => (width.get(w) ?? 0) / 2)) + 0.8 }));
}

/** Roads one drives on, by class. */
export const CAR_ROAD = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)/;
export const STREET = /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street)/;
export const MAIN = /^(trunk|primary|secondary|tertiary)/;
/** Area kinds where only what the map has stands. */
const GROUNDS = /^(park|garden|nature_reserve)$/;

const NO_POST = [Surface.lane, Surface.drive, Surface.track] as const;

/** Metres between a carriageway and anything that stands beside it. */
export const FROM_LANE = 0.5;

/** A post inside a carriageway is moved to a kerb no further away than this, or left out. */
export const TO_KERB = 6;
/** Half of the widest carriageway, with some to spare. */
const WIDEST = 15;
/** Signals, sign posts and lamps by the names of their models. */
export const POST = /^(traffic-light|lamp-|sign-|stop-sign|board-sign|arm-sign|guidepost|hydrant-sign)/;

export class Site {
  readonly roads: RoadIndex;
  readonly streets: RoadIndex;
  readonly ways: RoadIndex;
  readonly kerbs: KerbIndex;
  /** Beds of trams: no patched holes or cracks of the street on them. */
  tramBed: (x: number, z: number) => boolean = () => false;
  /** Where trams run: nothing grows there. */
  swept: (x: number, z: number) => boolean = () => false;
  /** Kerbs that are no longer there, because a tram runs through them (src/world/tracks/). */
  gone: (k: { x: number; z: number; nx: number; nz: number }) => boolean = () => false;
  /** Undersides of the drawn bridges (src/world/tram-wires/beams.ts); null = only their decks are known. */
  beams: Beams | null = null;
  readonly houses: RingIndex;
  readonly grounds: RingIndex;
  readonly taken = new Taken();
  private trunks = new Taken();
  /** Reach of each deck, so that far ones cost nothing. */
  private deckBoxes: { x0: number; x1: number; z0: number; z1: number }[];
  private green = new Taken();
  private strips: KeepIndex;
  /** Garage drives are laid here (switch `garageDrives`). */
  readonly hasDrives: boolean;

  constructor(
    readonly tiles: readonly SiteTile[],
    kerbs: readonly KerbLine[],
    readonly surface: SurfaceMap,
    readonly standAt: GroundAt,
    keepFree: readonly KeepFree[] = [],
    /** Outlines that are left out of the houses (bus shelters, which get their own model). */
    leftOut: ReadonlySet<number[]> = new Set(),
    readonly decks: readonly Deck[] = [],
    /** Only what reaches into this is placed; the tiles round it are there to look at. None = everything. */
    readonly area: Area | null = null,
  ) {
    const lines = tiles.flatMap((t) => t.roads).filter((r) => !r.bridge && (r.layer ?? 0) <= 0);
    this.roads = new RoadIndex(lines.filter((r) => CAR_ROAD.test(r.class)));
    this.streets = new RoadIndex(lines.filter((r) => STREET.test(r.class)));
    this.ways = new RoadIndex(lines);
    this.kerbs = new KerbIndex(kerbs);
    this.strips = new KeepIndex(keepFree);
    this.hasDrives = keepFree.some((k) => k.drive);
    this.deckBoxes = decks.map((d) => {
      const [xs, zs] = [d.line.map((p) => p[0]), d.line.map((p) => p[2])];
      return { x0: Math.min(...xs) - d.half, x1: Math.max(...xs) + d.half, z0: Math.min(...zs) - d.half, z1: Math.max(...zs) + d.half };
    });
    this.houses = new RingIndex(tiles.flatMap((t) => t.buildings.map((b) => b.ring).filter((r) => !leftOut.has(r))));
    this.grounds = new RingIndex(tiles.flatMap((t) => (t.areas ?? []).filter((a) => GROUNDS.test(a.kind) && a.rings[0]).map((a) => a.rings[0]!)));
    for (const t of tiles) {
      for (const p of t.trees) this.trunks.add({ x: p.x, z: p.z, hx: 0.3, hz: 0.3, r: 0 });
      for (const p of t.shrubs) this.green.add({ x: p.x, z: p.z, hx: 0.75, hz: 0.75, r: 0 });
    }
  }

  /** Is a line, an outline or a point part of what is placed? */
  wants(line: readonly number[]): boolean {
    return !this.area || reaches(this.area, line);
  }

  /**
   * On a carriageway, a yard or a track, or closer to one than `r`. Without street files: by the mapped width.
   * The mapped width also counts where nothing is drawn: between the end of a tunnel ramp and the street it
   * joins the drawn lane has a hole, and that is no free ground.
   */
  onRoad(x: number, z: number, r: number): boolean {
    if (!this.surface.empty) return this.surface.touches(x, z, r, NO_POST) || (this.surface.at(x, z) === Surface.none && this.roads.clearance(x, z, WIDEST) < 0);
    const n = this.roads.nearest(x, z, 12);
    return !!n && n.distance < n.road.width / 2 + r;
  }

  /**
   * The rule for every post (signal, sign, lamp), whatever way it found its place: none stands inside a
   * carriageway or track. One that does goes behind the nearest kerb at which `fits` holds; null = there is none within `TO_KERB`.
   */
  offLanes(foot: Rect, fits: (x: number, z: number) => boolean): { x: number; z: number; moved: boolean } | null {
    const inside = (x: number, z: number): boolean => rectSamples({ ...foot, x, z }, 0.1).some(([a, b]) => this.onRoad(a, b, 0));
    if (!inside(foot.x, foot.z)) return { x: foot.x, z: foot.z, moved: false };
    for (const { p } of this.kerbs.near(foot.x, foot.z, TO_KERB)) {
      const d = 0.15 + FROM_LANE + Math.max(foot.hx, foot.hz);
      const [x, z] = [p.x + p.nx * d, p.z + p.nz * d];
      if (!inside(x, z) && fits(x, z)) return { x, z, moved: true };
    }
    return null;
  }

  inHouse(q: Rect): boolean {
    return rectSamples(q, 0.6).some(([x, z]) => this.houses.has(x, z));
  }

  kept(x: number, z: number, r: number): boolean {
    return this.strips.touches(x, z, r);
  }

  /** On or beside a bridge deck, unless the deck is high enough for something `height` metres tall to stand under it. */
  atDeck(x: number, z: number, r: number, height: number): boolean {
    for (const [n, d] of this.decks.entries()) {
      const b = this.deckBoxes[n]!;
      if (x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r) continue;
      for (let i = 0; i + 1 < d.line.length; i++) {
        const [a, b] = [d.line[i]!, d.line[i + 1]!];
        if (pointToSegment(x, z, a[0], a[2], b[0], b[2]) >= d.half + r) continue;
        const clear = Math.min(a[1], b[1]) - (this.standAt(x, z) ?? Infinity) - DECK_THICKNESS;
        if (clear < Math.max(LOWEST_PASSAGE, height + 0.4)) return true;
      }
    }
    return false;
  }

  /** Heights of the roads on all decks over or under a point; the deck that carries the way `but` is left out. */
  decksOver(x: number, z: number, r: number, but: string | null = null): number[] {
    const out: number[] = [];
    for (const [n, d] of this.decks.entries()) {
      const b = this.deckBoxes[n]!;
      if (x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r || (but && d.ways.includes(but))) continue;
      for (let i = 0; i + 1 < d.line.length; i++) {
        const [a, c] = [d.line[i]!, d.line[i + 1]!];
        if (pointToSegment(x, z, a[0], a[2], c[0], c[2]) < d.half + r) out.push(Math.min(a[1], c[1]));
      }
    }
    return out;
  }

  /** A lowered kerb in front (crossing, driveway, garage): people and cars pass here. */
  inPassage(x: number, z: number): boolean {
    const k = this.kerbs.nearest(x, z, 4);
    if (!k) return false;
    if (k.p.drop && k.p.drop !== 'corner') return true;
    return false;
  }

  trunk(q: Rect, gap = 0.1): boolean {
    return this.trunks.touches(q, gap);
  }
  bush(q: Rect, gap = 0): boolean {
    return this.green.touches(q, gap);
  }

  /** May this footprint stand here? `gap` = distance to other things; `height` = of the object, for bridges. */
  free(q: Rect, gap = 0.15, height = 1): boolean {
    return !this.taken.touches(q, gap) && this.allows(q, height);
  }

  /** Could it stand here, whatever else has been placed? */
  allows(q: Rect, height = 1): boolean {
    if (this.standAt(q.x, q.z) === null) return false;
    // finer for small things: a house corner must not slip between two points
    const pts = rectSamples(q, Math.max(q.hx, q.hz) < 0.5 ? 0.2 : 0.4);
    if (pts.some(([x, z]) => this.onRoad(x, z, FROM_LANE))) return false;
    if (pts.some(([x, z]) => this.houses.has(x, z))) return false;
    if (this.atDeck(q.x, q.z, Math.hypot(q.hx, q.hz), height)) return false;
    if (this.kept(q.x, q.z, Math.hypot(q.hx, q.hz))) return false;
    return !this.trunk(q);
  }
}
