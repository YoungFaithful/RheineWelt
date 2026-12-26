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
import type { EventPart } from '../calendar';
import type { Closures } from './closures';

export interface EventContext {
  scene: THREE.Scene;
  camera: THREE.Camera;
  events: Events;
  world: World;
  player: Player;
  models: Models;
  quality(): Quality;
  /** To close streets that the event's file does not name in `closed`, or not all the time (a parade that moves on). */
  streets: Closures;
  desk(): { ctx: BaseAudioContext; effects: AudioNode } | null;
}

/** By the name the event's file gives in `part`. `make` runs once while the game loads, and only when the switch is on. */
export const EVENT_PARTS: Readonly<Record<string, { switch: SwitchName; make(c: EventContext): EventPart }>> = {
  // concert: { switch: 'concert', make: (c) => new Concert(c) },
};
