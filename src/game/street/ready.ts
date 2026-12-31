// Whether room for a vehicle can be looked for at a place yet. Asking the door earlier (`Door.fits`) makes whole tiles solid
// at once, and the game stands still for it, up to two seconds.
import type { World } from '../../world/world';

/** Tiles nearer than this to the place are made solid (MARGIN in src/world/tiles/stream.ts), metres. */
const GROUND = 30;

/** Is the ground a vehicle needs here in the physics already? */
export const isReady = (world: { isSolid?: World['isSolid'] }, x: number, z: number): boolean => [-GROUND, GROUND].every((dx) => [-GROUND, GROUND].every((dz) => world.isSolid?.(x + dx, z + dz) ?? true));
