// Houses of the media harbour that are known by their fronts (switch `harbourHouses`, docs/dev/harbour-houses.md). Meshes with the
// boulevard's material: no shader of their own. The baked houses behind them stay solid and are not drawn.
import type * as THREE from 'three';
import type { Physics } from '../../player/physics';
import { looks } from '../boulevard/look';
import { NearParts } from '../near-parts';
import type { World } from '../world';
import { buildMosaic, buildRound, buildTwins, buildWarehouse } from './build';
import { middle, MOSAIC, ROUND, TWINS, WAREHOUSE } from './plan';

/** Metres at which they are built: towers are seen across the whole harbour. */
const SEEN = 1600;

export class HarbourHouses extends NearParts {
  constructor(scene: THREE.Scene, world: World, physics: Physics) {
    const at = { warehouse: middle(WAREHOUSE.ring), mosaic: middle(MOSAIC.ring), round: middle(ROUND.nose), twins: middle(TWINS.rings.flat()) };
    super('harbour houses', scene, world, physics, looks(world.night).still, [
      { name: 'warehouse', at: at.warehouse, needs: [at.warehouse], build: buildWarehouse },
      { name: 'mosaic tower', at: at.mosaic, needs: [at.mosaic], build: buildMosaic },
      { name: 'round tower', at: at.round, needs: [at.round], build: buildRound },
      { name: 'twin towers', at: at.twins, needs: TWINS.rings.map(middle), build: buildTwins },
    ], SEEN);
  }
}
