// The one save service (PLAN.md section 7, rule 9). Sections keep the parts apart:
// only Game writes 'game' (money, things) and 'blaulicht', only Player writes 'player' (position),
// only the cheats write 'cheats'.
import { REGION } from './region';
import type { VehicleLook } from '../vehicles/street';
import type { Damage } from '../crash/rules';

export interface SaveSections {
  player: { x: number; z: number; /** Height of the floor where it is not the topmost: on a deck, in a tunnel. */ y?: number; heading: number; mode: 'foot' | 'car'; /** The car driven last. */ vehicle?: string; vehicles: Record<string, { x: number; z: number; heading: number; profile?: string; y?: number; /** Points per side (src/crash/rules.ts). */ damage?: Damage; /** Paint, plate, bus line of a taken one. */ look?: VehicleLook }>; /** State of vehicles that are not in the world, by id (src/crash/stored.ts). */ stored?: Record<string, Damage> };
  game: unknown;
  /** Only the cheats write this (src/cheats/): being there at all marks the save as "mit Schummeln". */
  cheats: { used: string[] };
  /** Only the weather writes it (src/world/weather/). */
  weather: unknown;
  /** Police and paint shop (src/game/blaulicht). */
  blaulicht: unknown;
  /** Ids of parked cars that were taken (src/player/parked.ts). */
  parked: { gone: string[] };
  /** Garage, wear and race results (src/game/street). */
  street: unknown;
  /** Best jumps by place (src/game/street/stunts/). */
  stunts: unknown;
  /** Best rides down the trail (src/game/trail/). */
  trail: unknown;
  /** Tickets for the town's events: event id → the day it is for (src/game/events/). */
  events: Record<string, string>;
  /** What the player has uncovered of the map (src/core/explored.ts). */
  explored: unknown;
  /** Where the containers stand and whether the hint was shown (src/vehicles/air/hoist.ts). */
  winch: unknown;
  /** Best results at the drums and the firing desk, in percent, by piece (src/game/events/japan-day/play.ts). */
  japanDay: unknown;
  /** Best time at the cartwheel contest, seconds (src/game/events/cartwheel/). */
  cartwheel: unknown;
  /** Strokes on the beer mat and the round (src/game/events/pubs). */
  pubs: unknown;
}

const KEY = REGION.saveKey ?? `rheinewelt.save.v1.${REGION.id}`;

interface Store {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export class SaveService {
  private data: Partial<Record<keyof SaveSections, unknown>> = {};
  private store: Store | null;

  constructor(store?: Store | null) {
    this.store = store === undefined ? defaultStore() : store;
    try {
      const raw = this.store?.getItem(KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') this.data = parsed as typeof this.data;
      }
    } catch {
      this.data = {};
    }
  }

  get<K extends keyof SaveSections>(section: K): SaveSections[K] | null {
    return (this.data[section] as SaveSections[K] | undefined) ?? null;
  }

  set<K extends keyof SaveSections>(section: K, value: SaveSections[K]): void {
    this.data[section] = value;
    this.flush();
  }

  /** True when there is anything to continue from. */
  hasSave(): boolean {
    return Object.keys(this.data).length > 0;
  }

  clear(): void {
    this.data = {};
    try {
      this.store?.removeItem(KEY);
    } catch {
      /* storage not available: nothing to clear */
    }
  }

  private flush(): void {
    try {
      this.store?.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or blocked: the game goes on without saving */
    }
  }
}

function defaultStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
