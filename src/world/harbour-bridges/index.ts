// Bridges of the harbour built here after the air photo and the building model (switch `harbourBridges`, docs/dev/harbour-bridges.md).
// What they change in the world's files is in tile.ts. Meshes with the boulevard's two materials: no shader of their own.
import type * as THREE from 'three';
import type { Physics } from '../../player/physics';
import { looks } from '../boulevard/look';
import { NearParts } from '../near-parts';
import type { World } from '../world';
import { buildMast, buildMouthDeck } from './mouth';
import { buildDeck, buildDeckGlass, buildHouse, buildHouseGlass, buildPlatform } from './pavilion';
import { MOUTH_AXIS, PAVILION, PAVILION_AXIS } from './plan';

/** Metres at which they are built: what stands for them in the distance is gone by then. */
const SEEN = 1600;

export class HarbourBridges extends NearParts {
  constructor(scene: THREE.Scene, world: World, physics: Physics) {
    const { still, glass } = looks(world.night);
    // as the panes of the boulevard, but lighter and with more of the sky in them
    const panes = glass.clone();
    panes.name = 'harbour glass';
    panes.color.set(0x9fb7bd);
    panes.opacity = 0.3;
    const axis = PAVILION_AXIS;
    const at = axis.at(74, 0);
    const needs = [at];
    const house = axis.at((PAVILION.house.s[0] + PAVILION.house.s[1]) / 2, (PAVILION.house.o[0] + PAVILION.house.o[1]) / 2);
    const mouth = MOUTH_AXIS.at(51, 0);
    const ends = [MOUTH_AXIS.at(0, 0), MOUTH_AXIS.at(103, 0)];
    const clear = { material: panes, shadow: 'none' } as const;
    super('harbour bridges', scene, world, physics, still, [
      { name: 'pavilion deck', at, needs, build: buildDeck },
      { name: 'pavilion house', at: house, needs, build: buildHouse },
      { name: 'pavilion platform', at: house, needs, build: buildPlatform },
      { name: 'pavilion deck glass', at, needs, build: buildDeckGlass, ...clear },
      { name: 'pavilion house glass', at: house, needs, build: buildHouseGlass, ...clear },
      { name: 'mouth deck', at: mouth, needs: ends, build: buildMouthDeck },
      { name: 'mouth mast', at: mouth, needs: ends, build: buildMast },
    ], SEEN);
  }
}
