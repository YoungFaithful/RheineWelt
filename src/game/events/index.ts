// The parts that show dated events of a town: one line each (docs/contracts/calendar.md).
// A part is engine code: it knows a stage, a crowd, a parade. What the town is called, where things stand, who plays and
// what is written on a float comes from the region's content.
import type * as THREE from 'three';
import type { Events } from '../../core/events';
import type { Models } from '../../core/models';
import type { SwitchName } from '../../core/switches';
import type { Player } from '../../player/player';
import type { Quality } from '../../world/look';
import type { World } from '../../world/world';
import type { SaveService } from '../../core/save';
import type { Markets } from '../../world/market';
import type { EventPart } from '../calendar';
import { evening } from './pubs/evening';
import type { MenuSpec } from '../menu';
import type { Closures } from './closures';
import { ConcertEvening } from './concert/evening';

/** What E would do right now. */
export interface Action {
  hint: string;
  run: () => void;
}

export interface EventContext {
  scene: THREE.Scene;
  camera: THREE.Camera;
  events: Events;
  world: World;
  player: Player;
  models: Models;
  quality(): Quality;
  save: SaveService;
  /** Asked before each picture what E does; the key's name goes into the hint. Null = nothing of this part here. */
  actions: ((key: string) => Action | null)[];
  /** Takes money and saves; false = he has not enough, and nothing was taken. */
  pay(cents: number, label: string): boolean;
  openList(spec: MenuSpec): boolean;
  closeList(): void;
  /** The wooden stalls (switch `xmas`), or null. */
  markets(): Markets | null;
  /** To close streets that the event's file does not name in `closed`, or not all the time (a parade that moves on). */
  streets: Closures;
  desk(): { ctx: BaseAudioContext; effects: AudioNode } | null;
}

/** By the name the event's file gives in `part`. `make` runs once while the game loads, and only when the switch is on. */
export const EVENT_PARTS: Readonly<Record<string, { switch: SwitchName; make(c: EventContext): EventPart }>> = {
  pubs: { switch: 'pubs', make: () => evening },
  concert: { switch: 'concert', make: (c) => new ConcertEvening(c) },
  // nothing of its own: the river follows the calendar by itself (src/water/level/), the event only names the days
  river: { switch: 'riverLevel', make: () => ({ begin() {}, end() {} }) },
};
