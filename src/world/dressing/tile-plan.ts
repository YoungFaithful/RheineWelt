// Decides what stands in ONE tile, from that tile and its eight neighbours alone. The rules are those
// for the whole world at once (plan.ts); they run over the tile and a strip round it, and what lies
// outside the tile is thrown away. So the answer never depends on which tiles were planned before, a
// thing at a border belongs to exactly one tile, and the cost does not grow with the world.
// Pure: worker.ts gives it the files, the unit tests read them from disk.
import type { GroundAt, KerbLine, Manifest, ParkingRow, StreetEdges } from '../../core/types';
import { HeightField, parseBuildingCollision } from '../heightgrid';
import { Lids, highest, tubesOf } from '../lids';
import { RaisedGround } from '../raised';
import type { CarCatalogue, Decal, Placed, StreetCatalogue } from './catalogue';
import { planTown, type DressingPlan } from './plan';
import type { Poster } from './posters/place';
import { facesOf, type Faces, type Graffito } from './place-graffiti';
import type { Weeds } from './place-weeds';
import type { Carport } from '../carports/choose';
import { beamsIn } from '../tram-wires/beams';
import { isRailMast } from '../rail-wires/mast-model';
import { wiredIn } from '../rail-wires/plan';
import { isMast } from '../tram-wires/mast-model';
import { wired } from '../tram-wires/tracks';
import type { GardenPart } from './gardens/design';
import type { PitPlan } from './pits/place';
import type { SignBook } from './sign-facts';
import { lowered, slabsOf, stripsOf, type Drive, type Slab } from '../drives/plan';
import { EvenKerbs } from '../kerb-line';
import { Levels, type Still } from '../levels';
import type { KeepFree, SiteTile, readDecks } from './site';
import { SurfaceMap } from './surface-map';
import type { DressingParts } from './switches';
import { turn, until } from '../give-up';

/**
 * Metres round a tile in which things are placed too: each has a say only in what stands next to it.
 * Longest reach: a parking row that begins 81 m outside the tile (tests/unit/tile-plan.test.ts).
 */
export const STRIP = 120;
/** Tiles kept read: a drive comes past the same ones again. */
const KEEP = 30;

type Entry = Manifest['tiles'][number];
export type Crossings = Parameters<typeof readDecks>[0];

/** What one tile's files say about its ground. */
export interface TileGround {
  heights: Float32Array;
  raised: RaisedGround | null;
  surface: SurfaceMap;
  kerbs: KerbLine[];
  /** Drives: nothing is put on them. */
  driven: KeepFree[];
  /** … and gardens leave their paving as it is. */
  slabs: Slab[];
  parking: ParkingRow[];
  layer: SiteTile;
  /** Solid houses and bridges, where a road tunnel runs: its lid is among them. */
  lids: RaisedGround | null;
  /** Walls of bridges and underpasses. */
  faces: Faces[];
  /** Undersides of bridges (../tram-wires/beams.ts), read when a plan first needs them. */
  beams: () => Float32Array;
}

/** What stands in one tile. */
export interface TilePart {
  objects: Placed[];
  cars: Placed[];
  decals: Decal[];
  hedges: DressingPlan['hedges'];
  graves: Placed[];
  weeds: Weeds | null;
  graffiti: Graffito[];
  posters: Poster[];
  /** Of the houses that stand in the tile; their ground may reach over its border. */
  gardens: GardenPart | null;
  /** Of the trees that stand in the tile. */
  pits: PitPlan | null;
  /** Carports in the tile's own list of buildings. */
  carports: Carport[];
  /** Pieces of the overhead lines of trams and railway (../tram-wires/, ../rail-wires/); their masts are among the objects. */
  wires: Float32Array | null;
}

export interface Books {
  keepFree: KeepFree[];
  kit: StreetCatalogue;
  cars: CarCatalogue;
  /** Traffic signs; null = the kit's simple ones. */
  signs: SignBook | null;
  on: DressingParts;
}

export interface TileFiles {
  /** What the map has in the tile, without what others take care of. */
  layer: SiteTile;
  heights: ArrayBuffer;
  solid: ArrayBuffer | null;
  edges: StreetEdges | null;
  /** Streets are laid even (switch `levelStreets`), but not there. */
  level?: Still | null;
  /** What moved when the kerbs lost their jags; `edges` holds them already. */
  even?: EvenKerbs;
  drives?: Drive[];
  /** `buildings_col.bin`, asked for only where `hasTunnel`. */
  lids?: ArrayBuffer | null;
  /** `roads.glb` and `bridges.glb`. */
  streets: ArrayBuffer[];
}

/** The eight tiles round one and itself, in the order of the manifest: it decides who comes first where two meet. */
export function neighbourhood<T extends { x0: number; z0: number }>(tiles: readonly T[], t: { x0: number; z0: number }, size: number): T[] {
  return tiles.filter((o) => Math.abs(o.x0 - t.x0) < size * 1.5 && Math.abs(o.z0 - t.z0) < size * 1.5);
}

/** Does a road tunnel run through this tile? */
export const hasTunnel = (t: Pick<SiteTile, 'roads'>): boolean => tubesOf(t.roads).length > 0;

const once = <T>(make: () => T): (() => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};

export class TilePlanner {
  private grounds = new Map<string, Promise<TileGround>>();

  constructor(
    private manifest: Manifest,
    private read: (t: Entry) => Promise<TileFiles>,
    private crossings: Promise<Crossings | null>,
    private books: Promise<Books>,
  ) {}

  /** Reads and paints a tile's ground, once. */
  ground(t: Entry): Promise<TileGround> {
    const known = this.grounds.get(t.id);
    if (known) {
      this.grounds.delete(t.id); // to the end: used last
      this.grounds.set(t.id, known);
      return known;
    }
    const made = this.read(t).then((f): TileGround => {
      const surface = new SurfaceMap(this.manifest.bounds);
      for (const s of f.streets) surface.add(s);
      let raised: RaisedGround | null = null;
      let lids: RaisedGround | null = null;
      const over = f.lids ? parseBuildingCollision(f.lids) : null;
      let heights = new Float32Array(f.heights);
      const solid = f.solid && parseBuildingCollision(f.solid);
      if (f.even && solid) solid.vertices = f.even.move(solid.vertices);
      if (f.level && solid && !f.level.tiles.includes(t.id)) {
        const levels = new Levels({ x0: t.x0, z0: t.z0, size: this.manifest.tileSize, heights, roads: f.layer.roads, kerbs: f.edges?.kerbs ?? [], still: f.level.round });
        heights = levels.heights as Float32Array<ArrayBuffer>;
        for (const c of [solid, over]) if (c) c.vertices = levels.lift(c.vertices);
      }
      if (solid) (raised = new RaisedGround()).add(solid);
      if (over) (lids = new RaisedGround()).add(over);
      const drives = f.drives ?? [];
      const bridges = f.streets.slice(f.edges ? 1 : 0); // `roads.glb` comes first, where there is one
      return { heights, raised, lids, surface, driven: drives.flatMap(stripsOf), slabs: drives.flatMap(slabsOf), kerbs: lowered(f.edges?.kerbs ?? [], drives), parking: f.edges?.parking ?? [], layer: f.layer, faces: f.streets.map(facesOf), beams: once(() => beamsIn(bridges)) };
    });
    made.catch(() => this.grounds.delete(t.id)); // may be tried again
    this.grounds.set(t.id, made);
    for (const id of this.grounds.keys()) {
      if (this.grounds.size <= KEEP) break;
      this.grounds.delete(id);
    }
    return made;
  }

  /** The ground a plan needs: begins to read what is not there. */
  look(id: string): Promise<{ own: Entry; round: Entry[]; grounds: TileGround[] }> {
    const { tiles, tileSize } = this.manifest;
    const own = tiles.find((t) => t.id === id)!;
    const round = neighbourhood(tiles, own, tileSize);
    const all = Promise.all(round.map((t) => this.ground(t))).then((grounds) => ({ own, round, grounds }));
    all.catch(() => undefined); // told by `plan`
    return all;
  }

  /** `ms` = for deciding, without the reading. */
  async plan(id: string, signal?: AbortSignal): Promise<{ part: TilePart; ms: number }> {
    const m = this.manifest;
    const size = m.tileSize;
    const [{ own, round, grounds }, books, all] = await until(Promise.all([this.look(id), this.books, this.crossings]), signal);
    await turn(signal);
    const t0 = performance.now();
    const field = new HeightField();
    round.forEach((t, i) => field.add({ x0: t.x0, z0: t.z0, size, samples: m.samples, heights: grounds[i]!.heights }));
    const raised = grounds.flatMap((g) => g.raised ?? []);
    const tiles = grounds.map((g) => g.layer);
    const solid = grounds.flatMap((g) => g.lids ?? []);
    const lids = solid.length ? new Lids(tubesOf(tiles.flatMap((t) => t.roads)), (x, z, below) => highest(solid, x, z, below)) : null;
    // all that stands here belongs to the street: over a tunnel that is its lid, not the ground dug out under it
    const standAt: GroundAt = (x, z) => {
      let y = field.groundAt(x, z);
      if (y !== null) for (const r of raised) y = Math.max(y, r.topAt(x, z) ?? y);
      return lids ? lids.streetAt(x, z, y) : y;
    };
    const near = (x: number, z: number): boolean => x > own.x0 - size && x < own.x0 + 2 * size && z > own.z0 - size && z < own.z0 + 2 * size;
    const crossings = all && { upperLines: (all.upperLines ?? []).filter((u) => u.line.some((p) => near(p[0], p[2]))) };
    const onRail = wiredIn(tiles);
    const plan = planTown({
      tiles, standAt,
      edges: { kerbs: grounds.flatMap((g) => g.kerbs), parking: grounds.flatMap((g) => g.parking) },
      surface: SurfaceMap.join(grounds.map((g) => g.surface)),
      keepFree: [...books.keepFree.filter((k) => near(k.ax, k.az)), ...grounds.flatMap((g) => g.driven)],
      slabs: grounds.flatMap((g) => g.slabs),
      kit: books.kit, cars: books.cars, signs: books.signs,
      area: { x0: own.x0 - STRIP, z0: own.z0 - STRIP, x1: own.x0 + size + STRIP, z1: own.z0 + size + STRIP },
      faces: grounds.flatMap((g) => g.faces),
      // most of the city has no wires
      beams: tiles.some((t) => t.rails?.some((r) => (books.on.tramWires && wired(r)) || (books.on.railWires && onRail(r)))) ? grounds.map((g) => g.beams()) : undefined,
      quiet: (m.landmarks ?? []).map((l) => ({ x: l.anchor[0], z: l.anchor[2] })),
      own: { x0: own.x0, z0: own.z0, x1: own.x0 + size, z1: own.z0 + size },
    }, crossings, books.on);
    const here = (o: { x: number; z: number }): boolean => o.x >= own.x0 && o.x < own.x0 + size && o.z >= own.z0 && o.z < own.z0 + size;
    // a pit and its hoops belong to the tile of the trunk
    const mine = plan.pits?.pits.filter((p) => here(p.tree)) ?? [];
    const trunks = new Set(mine.map((p) => `${p.tree.x.toFixed(2)} ${p.tree.z.toFixed(2)}`));
    const pits = plan.pits && { pits: mine, hoops: plan.pits.hoops.filter((h) => trunks.has(h.id.slice(5, -2))) };
    const wires = [...(plan.tramWires?.wires ?? []), ...(plan.railWires?.wires ?? [])];
    const part = { objects: plan.objects.filter((o) => isMast(o.model) || isRailMast(o.model) || here(o)), cars: plan.cars.filter(here), decals: plan.decals.filter(here), hedges: [...plan.hedges.filter((h) => here({ x: h.line[0]!, z: h.line[1]! })), ...(plan.gardens?.hedges ?? [])], graves: plan.graves.filter(here), weeds: plan.weeds, graffiti: plan.graffiti, posters: plan.posters, gardens: plan.gardens, pits, carports: plan.carports.filter((c) => c.tile === own.id), wires: wires.length ? Float32Array.from(wires) : null };
    return { part, ms: performance.now() - t0 };
  }
}
