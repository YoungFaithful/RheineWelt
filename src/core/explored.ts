// Where the player has been (switch `mapFog`): a coarse grid over the world, one bit per cell. Being
// somewhere uncovers a circle. The big map, the marks, the race list and the way-point ask `uncovered`.
import { recordOf } from './check';
import { apart, type XZ } from './coords';
import type { Events } from './events';
import type { SaveService } from './save';
import { isOn } from './switches';
import type { Bounds } from './types';

/** Metres round the player that get uncovered. */
export const UNCOVER_RADIUS = 2000;
/** Side of a cell, metres. */
export const CELL = 250;
/** Metres to go before the circle is drawn again. */
const STEP = 60;

interface ExploredSave {
  /** Side of a cell, and the first cell and size of the grid, counted in cells from the world's origin: a world that grew keeps the old places. */
  cell: number;
  x: number;
  z: number;
  w: number;
  h: number;
  /** One bit per cell, row by row, as hexadecimal bytes. */
  bits: string;
  /** Uncovered by the cheat; the grid below stays as it was driven. */
  all?: boolean;
}

export class Explored {
  /** First cell and size of the grid. */
  x: number;
  z: number;
  w: number;
  h: number;
  /** Counts up with every change. */
  version = 0;
  private bits: Uint8Array;
  private everything = false;

  constructor(bounds: Bounds) {
    this.x = Math.floor(bounds.x0 / CELL);
    this.z = Math.floor(bounds.z0 / CELL);
    this.w = Math.ceil(bounds.x1 / CELL) - this.x;
    this.h = Math.ceil(bounds.z1 / CELL) - this.z;
    this.bits = new Uint8Array(Math.ceil((this.w * this.h) / 8));
  }

  /** By column and row of the grid; outside of it nothing is uncovered. */
  cell(i: number, j: number): boolean {
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return false;
    const n = j * this.w + i;
    return this.everything || (this.bits[n >> 3]! & (1 << (n & 7))) !== 0;
  }

  has(x: number, z: number): boolean {
    return this.cell(Math.floor(x / CELL) - this.x, Math.floor(z / CELL) - this.z);
  }

  /** True when something new came to light. */
  uncover(x: number, z: number, radius = UNCOVER_RADIUS): boolean {
    let fresh = false;
    for (let n = 0; n < this.w * this.h; n++) {
      const middle = { x: (this.x + (n % this.w) + 0.5) * CELL, z: (this.z + Math.floor(n / this.w) + 0.5) * CELL };
      if (Math.hypot(middle.x - x, middle.z - z) <= radius) fresh = this.set(n) || fresh;
    }
    if (fresh) this.version++;
    return fresh;
  }

  private set(n: number): boolean {
    const bit = 1 << (n & 7);
    if (this.bits[n >> 3]! & bit) return false;
    this.bits[n >> 3]! |= bit;
    return true;
  }

  get all(): boolean {
    return this.everything;
  }
  set all(on: boolean) {
    this.everything = on;
    this.version++;
  }

  save(): ExploredSave {
    const { x, z, w, h } = this;
    return { cell: CELL, x, z, w, h, bits: [...this.bits].map((b) => b.toString(16).padStart(2, '0')).join(''), ...(this.everything && { all: true }) };
  }

  /** Forgets everything and takes over what was saved, also beyond a world that is smaller now; something unreadable counts as nothing. */
  restore(raw: unknown): void {
    this.bits.fill(0);
    this.everything = false;
    this.version++;
    const { cell, x, z, w, h, bits, all } = recordOf(raw) as Partial<ExploredSave>;
    if (cell !== CELL || typeof bits !== 'string' || ![x, z, w, h].every(Number.isInteger) || bits.length !== 2 * Math.ceil((w! * h!) / 8)) return;
    this.everything = all === true;
    const [x0, z0] = [Math.min(this.x, x!), Math.min(this.z, z!)];
    this.w = Math.max(this.x + this.w, x! + w!) - x0;
    this.h = Math.max(this.z + this.h, z! + h!) - z0;
    this.x = x0;
    this.z = z0;
    this.bits = new Uint8Array(Math.ceil((this.w * this.h) / 8));
    for (let j = 0; j < h!; j++) {
      for (let i = 0; i < w!; i++) {
        const n = j * w! + i;
        if (parseInt(bits.slice((n >> 3) * 2, (n >> 3) * 2 + 2), 16) & (1 << (n & 7))) this.set((z! + j - z0) * this.w + x! + i - x0);
      }
    }
  }
}

let grid: Explored | null = null;

/** The grid, for what draws or switches it; null while the switch is off or the world is not loaded. */
export const explored = (): Explored | null => grid;

/** True when the map knows this place. With the switch `mapFog` off it knows all of them. */
export const uncovered = (x: number, z: number): boolean => !isOn('mapFog') || (grid?.has(x, z) ?? false);

/** Follows the player. `home` = where a new game begins; `before` = where the games began whose saves are older than the grid. */
export function trackExplored(events: Events, save: SaveService, home: () => XZ, before: () => XZ = home): void {
  if (!isOn('mapFog')) return;
  let last: XZ | null = null;
  /** The save is read. The player moves before that already (he is put in his place), and must not write over it. */
  let started = false;
  events.on('area.ready', ({ bounds }) => (grid = new Explored(bounds)));
  events.on('game.start', ({ fresh }) => {
    // a fresh start has cleared the save already (main.ts)
    const kept = save.get('explored');
    grid?.restore(kept);
    const known = fresh ? home() : kept ? null : before();
    if (known) grid?.uncover(known.x, known.z);
    last = null;
    started = true;
  });
  events.on('player.moved', (p) => {
    if (!grid || !started || (last && apart(p, last) < STEP)) return;
    last = { x: p.x, z: p.z };
    if (grid.uncover(p.x, p.z) || !save.get('explored')) save.set('explored', grid.save());
  });
}

/** The map learns of a place the player was told about, without his having been there: the place itself, not the country round it. */
export function uncoverAt(x: number, z: number, save: SaveService): void {
  if (grid?.uncover(x, z, 2 * CELL)) save.set('explored', grid.save());
}

/** The cheat: shows everything, or again only what was driven. */
export function uncoverAll(on: boolean, save: SaveService): void {
  if (!grid) return;
  grid.all = on;
  save.set('explored', grid.save());
}
