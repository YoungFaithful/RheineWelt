// The level of the Rhine for the whole game (switch `riverLevel`): one number, metres above or below the river as the
// world was surveyed. It is said by the calendar (days.ts) or set by hand, and goes there in small steps; with every step
// the ground of the loaded tiles is shaped anew, one tile per picture (river.ts). Who asks for water asks here first.
import type { HeightTile } from '../../world/heightgrid';
import { sampleTile } from '../../world/heightgrid';
import { edgeNear } from '../edge';
import { gaugeOn, type LevelsFile } from './days';
import { River, type RiverFile } from './river';
import { FloodRoads, type RoadsFile } from './roads';
import { riverTint } from './tint';

type P = { x: number; z: number };

/** Metres the ground is shaped in; finer steps nobody sees. */
const STEP = 0.1;
/** A change of more than this (a jump to another day, the debug hook) is made at once. */
const JUMP = 0.45;
/** Brown with loam at high water, clear and green at low water. Linear light; the fourth is how much of it shows at full rise. */
const LOAM: [number, number, number] = [0.13, 0.093, 0.052];
const CLEAR: [number, number, number] = [0.02, 0.045, 0.034];
/** Metres above and below normal at which it shows in full. */
const FULL_HIGH = 3.5;
const FULL_LOW = 3;

interface Shaped {
  ground: HeightTile;
  now: HeightTile;
  water: Float32Array;
  /** The rise its arrays were made for. */
  rise: number;
}

export class RiverLevel {
  /** Metres above (+) or below (−) the surveyed river. */
  rise = 0;
  private byHand: number | null = null;
  private tiles = new Map<string, Shaped>();
  /** The one that was asked for last; a loader asks a quarter of a million times in a row about the same one. */
  private last: { ix: number; iz: number; s: Shaped | undefined } = { ix: NaN, iz: NaN, s: undefined };
  /** Told when a tile has been shaped anew (the world makes it solid and draws it), and when the level has changed. */
  onShape: ((id: string) => void) | null = null;
  readonly onChange: (() => void)[] = [];

  constructor(readonly river: River, readonly file: LevelsFile) {}

  private key(t: { x0: number; z0: number }): string {
    return `${Math.round(t.x0 / this.river.size)}_${Math.round(t.z0 / this.river.size)}`;
  }

  /** The ground of a tile that has just been read, as it is now. Tiles away from the river come back as they are. */
  take(ground: HeightTile): HeightTile {
    const id = this.key(ground);
    if (!this.river.has(id)) return ground;
    const s: Shaped = { ground, now: { ...ground, heights: ground.heights.slice() }, water: new Float32Array(ground.heights.length), rise: 0 };
    this.tiles.set(id, s);
    this.last.ix = NaN;
    this.make(s);
    return s.now;
  }

  drop(t: { x0: number; z0: number }): void {
    this.tiles.delete(this.key(t));
    this.last.ix = NaN;
  }

  shaped(id: string): { now: HeightTile; water: Float32Array } | null {
    return this.tiles.get(id) ?? null;
  }

  private make(s: Shaped): void {
    this.river.shape(s.ground, s.ground.heights, this.rise, { heights: s.now.heights, water: s.water });
    s.rise = this.rise;
  }

  /** By the calendar, unless somebody has set it by hand. */
  day(d: { month: number; day: number; hour: number }): void {
    if (this.byHand === null) this.to((gaugeOn(this.file, d) - this.file.gauge.normal) / 100);
  }

  /** `high`, `low`, `normal`, metres above or below normal, or null: the calendar has it again. */
  set(level: keyof LevelsFile['levels'] | number | null): void {
    this.byHand = level === null ? null : typeof level === 'number' ? level : (this.file.levels[level] - this.file.gauge.normal) / 100;
    if (this.byHand !== null) this.to(this.byHand);
  }

  private to(want: number): void {
    const next = Math.round(want / STEP) * STEP;
    if (Math.abs(next - this.rise) < STEP / 2) return;
    const jump = Math.abs(next - this.rise) > JUMP;
    this.rise = Math.abs(next) < STEP / 2 ? 0 : next;
    const [c, full] = this.rise > 0 ? [LOAM, FULL_HIGH] : [CLEAR, FULL_LOW];
    riverTint.value.set(...c, Math.min(1, Math.abs(this.rise) / full));
    if (jump) while (this.update()) /* all at once */;
    for (const f of this.onChange) f();
  }

  /** Once per picture: shapes one tile anew if one is behind. */
  update(): boolean {
    for (const [id, s] of this.tiles) {
      if (s.rise === this.rise) continue;
      this.make(s);
      this.onShape?.(id);
      return true;
    }
    return false;
  }

  /** Ground as surveyed where a tile of the river is read; null elsewhere. */
  groundAt(x: number, z: number): number | null {
    const ix = Math.floor(x / this.river.size);
    const iz = Math.floor(z / this.river.size);
    const { last } = this;
    if (last.ix !== ix || last.iz !== iz) {
      last.s = this.tiles.get(`${ix}_${iz}`);
      last.ix = ix;
      last.iz = iz;
    }
    const { s } = last;
    return s ? sampleTile(s.ground, x, z) : null;
  }

  /** Metres of water; below 0 = dry bed, or bank that much above the water; null = as the map has it. */
  water(x: number, z: number): number | null {
    if (this.rise === 0) return null;
    const g = this.groundAt(x, z);
    if (g === null) return null;
    const { water } = this.river.at(x, z, g, this.rise);
    return water === 0 ? null : water;
  }

  /** Metres of water over a floor built above the ground (a promenade, steps); below 0 = the floor is that much above it. Null where no high water is. */
  over(x: number, z: number, floor: number): number | null {
    const water = this.rise > 0 ? this.water(x, z) : null;
    return water === null || water < 0 ? null : this.groundAt(x, z)! + water - floor;
  }

  /** Does the level say here where the water is? */
  moves(x: number, z: number): boolean {
    return this.rise !== 0 && this.tiles.has(`${Math.floor(x / this.river.size)}_${Math.floor(z / this.river.size)}`);
  }

  /** How much faster the river runs than on an ordinary day. */
  get pace(): number {
    return this.rise === 0 ? 1 : Math.max(0.7, Math.min(1.7, 1 + this.rise * 0.13));
  }

  /** The nearest place where water ends (from the water) or begins (from the land). `wet` answers where the level has no say. */
  bank(x: number, z: number, reach: number, wet: (x: number, z: number) => boolean): (P & { distance: number }) | null {
    return edgeNear(x, z, reach, wet);
  }

  /** For the debug hook. */
  state(): { rise: number; gauge: number; byHand: boolean; tiles: number } {
    return { rise: this.rise, gauge: Math.round(this.file.gauge.normal + this.rise * 100), byHand: this.byHand !== null, tiles: this.tiles.size };
  }
}

/** The one level of the game; null without the switch or in a region without a river that moves. */
export const level: { now: RiverLevel | null } = { now: null };

/** The roads it covers; null without the switch. */
export const flooded: { roads: FloodRoads | null } = { roads: null };

export async function loadRiverLevel(): Promise<void> {
  const [river, levels, roads] = await Promise.all([import('@region/content/water/river.json'), import('@region/content/water/levels.json'), import('@region/content/water/roads.json')]);
  flooded.roads = new FloodRoads(roads.default as unknown as RoadsFile);
  level.now = new RiverLevel(new River(river.default as unknown as RiverFile), levels.default as unknown as LevelsFile);
}
