// A few people wait at the bus stops near the player (switch `wetWalkers`): close to the kerb, looking at the road. They are
// walkers who stand at a place of their own (`Walkers.stand`), count in the same budget and step aside for cars.
import type { TileData, WorldApi } from '../core/types';
import { busStops } from '../world/weather/street-water';

interface Place {
  id: string;
  x: number;
  z: number;
}
interface Waiters {
  stand(id: string, spots: readonly { x: number; z: number; heading: number }[]): void;
  standDown(id: string): void;
  room(x: number, z: number, y: number, boxes: readonly never[]): boolean;
}
type Ground = Pick<WorldApi, 'standAt' | 'nearestRoad'>;

/** Metres from the player at which they come and go: beyond `reach` of the walkers, for nobody appears in view. */
const [COMES, GOES] = [215, 260];
/** Metres along the road from the middle of the stop; metres from the kerb: out of the way of a car that keeps to it (`dangerFrom`), within reach of its water. */
const ALONG = [-3.4, -1.1, 0.5, 2.9];
const OFF = 1.1;

/** The middle of each stop. */
export function stopsOf(tiles: readonly TileData[]): Place[] {
  return busStops({ areas: tiles.flatMap((t) => t.areas ?? []), points: tiles.flatMap((t) => t.points ?? []) }).map(({ id, corners }) => ({
    id: `stop ${id}`, x: corners.reduce((n, c) => n + c.x, 0) / corners.length, z: corners.reduce((n, c) => n + c.z, 0) / corners.length,
  }));
}

/** Their places on the pavement; none where the stop lies away from a road or its ground is not there yet. */
export function spotsAt(world: Ground, free: Waiters['room'], at: { x: number; z: number }): { x: number; z: number; heading: number }[] {
  const road = world.nearestRoad(at.x, at.z, { for: 'car', maxDistance: 16 });
  if (!road) return [];
  const [dx, dz] = [at.x - road.x, at.z - road.z];
  const [fx, fz] = [-Math.sin(road.heading), -Math.cos(road.heading)];
  const k = dx * -fz + dz * fx >= 0 ? 1 : -1;
  const [ox, oz] = [-fz * k, fx * k];
  const middle = dx * fx + dz * fz;
  const far = Math.abs(dx * -fz + dz * fx);
  return ALONG.flatMap((a, i) => {
    const [bx, bz] = [road.x + fx * (middle + a), road.z + fz * (middle + a)];
    // from the pavement towards the road: the first step down is the kerb
    let last = world.standAt(bx + ox * (far + 1), bz + oz * (far + 1));
    for (let side = far + 0.9; side > 1; side -= 0.1) {
      const h = world.standAt(bx + ox * side, bz + oz * side);
      const step = (last ?? 0) - (h ?? 0);
      if (last === null || h === null || step < 0.035 || step > 0.3) {
        last = h;
        continue;
      }
      const out = side + 0.1 + OFF + (i % 2) * 0.35;
      const [x, z] = [bx + ox * out, bz + oz * out];
      const y = world.standAt(x, z);
      return y !== null && free(x, z, y, []) ? [{ x, z, heading: Math.atan2(ox, oz) + ((i % 3) - 1) * 0.35 }] : [];
    }
    return [];
  });
}

export class Waiting {
  private here = new Set<string>();
  private next = 0;
  private stops: Place[] = [];
  private of: readonly TileData[] | null = null;

  constructor(private world: Ground & Pick<WorldApi, 'isSolid'> & { readonly mapTiles: readonly TileData[] }) {}

  update(dt: number, player: { x: number; z: number }, walkers: Waiters | null): void {
    if (!walkers || (this.next -= dt) > 0) return;
    this.next = 1;
    if (this.of !== this.world.mapTiles) this.stops = stopsOf((this.of = this.world.mapTiles));
    for (const s of this.stops) {
      const d = Math.hypot(s.x - player.x, s.z - player.z);
      if (this.here.has(s.id)) {
        if (d > GOES) this.here.delete(s.id), walkers.standDown(s.id);
      } else if (d < COMES && (this.world.isSolid?.(s.x, s.z) ?? true)) {
        const spots = spotsAt(this.world, (x, z, y, b) => walkers.room(x, z, y, b), s);
        if (spots.length) this.here.add(s.id), walkers.stand(s.id, spots);
      }
    }
  }
}
