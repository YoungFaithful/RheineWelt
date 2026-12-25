// The ground has more than one level where there are bridges, stairs and floors of landmark
// models: `groundAt` is the terrain (the lower level), the physics know the rest.
import { G_BUILDING, G_GROUND, G_KERB, type Physics } from './physics';

/**
 * Height of the floor to stand on at x, z near the height y: the first solid surface (terrain,
 * deck, stair, pavement) below a point a little above y. Null when there is none within reach.
 */
export function floorNear(physics: Physics, x: number, z: number, y: number, up = 1.2, down = 4): number | null {
  const d = physics.castRay(x, y + up, z, 0, -1, 0, up + down, G_GROUND | G_BUILDING | G_KERB);
  return d === null ? null : y + up - d;
}
