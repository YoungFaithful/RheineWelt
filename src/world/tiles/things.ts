// What stands in ONE tile, from its files and those of its neighbours: plants, simple furniture,
// fences. The rules are those for the whole world at once (vegetation/plant.ts, furniture.ts); they
// look at most `RIM` metres across the border, so nothing else has to be known. Pure.
import { overTunnels } from '../lids';
import { townOf } from '../town';
import type { BoxCollision, GroundAt, KeepOut, KerbLine, PostCollision, TileData } from '../../core/types';
import { handOver, planBarriers, type BarrierPlan, type BarrierRun } from '../barriers/plan';
import { placeFurniture } from '../furniture';
import { isCleared } from '../clearings';
import { isOn } from '../../core/switches';
import { isDriven } from '../drives/driven';
import { isStand } from '../stops';
import { inStairsWay } from '../underground/plan';
import { keepWays } from '../ways-kept';
import { busNear } from '../line-ways';
import { railBarriers } from '../roads';
import type { PropInstance } from '../props';
import type { TreePlacement } from '../vegetation/forest';
import type { VegetationManifest } from '../vegetation/pick-tree';
import { plantWorld } from '../vegetation/plant';
import { greenOf } from '../trackside/plan';
import { atCrossing } from '../brook-crossings';
import { brookBushes } from '../../water/brook-bushes';
import type { NearFiles } from './near';

/** Farthest look of any rule: a boulder or bench turns to a way 40 m off, a post looks for kerbs within 25 m. */
export const RIM = 60;

export interface Things {
  posts: PostCollision[];
  boxes: BoxCollision[];
  keepOut: KeepOut[];
  props: PropInstance[];
  plants: TreePlacement[];
  fences: BarrierPlan | null;
  /** Barriers for vehicles along open railway tracks. */
  rails: [number, number][][];
  /** Everything was known when it was made. */
  whole: boolean;
}

export interface ThingsFrom {
  id: string;
  x0: number;
  z0: number;
  /** Names of `species` in trees.bin. */
  species: { name: string }[];
  data: TileData | null;
  /** Null only for a neighbour that is not read yet. */
  near: NearFiles | null;
}

export interface ThingsRules {
  size: number;
  /** Null = no plants. */
  vegetation: VegetationManifest | null;
  /** The street kit is there: of the simple furniture only the boulders are left. */
  kit: boolean;
  /** Bushes and young birches beside the railway tracks. */
  trackside?: boolean;
  groundAt: GroundAt;
  standAt: GroundAt;
  /** Is the ground open there (openings.ts)? */
  open?: (x: number, z: number) => boolean;
  classAt(x: number, z: number): number;
}

/** Surveyed fences and walls: what lies behind one stays closed. */
const keepsOut = (r: BarrierRun): boolean => r.from === 'map' && !/^(guard|tube|low_rail)/.test(r.t);

/** `round`: the tile and its neighbours, in the order of the manifest. */
export function makeThings(id: string, round: readonly ThingsFrom[], o: ThingsRules): Things {
  const own = round.find((t) => t.id === id)!;
  if (isOn('realPavements')) for (const t of round) if (t.near) keepWays(t.id, t.near.even?.kerbs ?? t.near.kerbs, t.data);
  const [x0, z0, x1, z1] = [own.x0 - RIM, own.z0 - RIM, own.x0 + o.size + RIM, own.z0 + o.size + RIM];
  const inside = (p: { x: number; z: number }): boolean => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1;
  /** Does the box round a line [x, z, …] touch the tile with its rim? */
  const near = (l: readonly number[]): boolean => {
    let [ax, az, bx, bz] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 1 < l.length; i += 2) {
      ax = Math.min(ax, l[i]!);
      bx = Math.max(bx, l[i]!);
      az = Math.min(az, l[i + 1]!);
      bz = Math.max(bz, l[i + 1]!);
    }
    return bx >= x0 && ax <= x1 && bz >= z0 && az <= z1;
  };
  // what stands here belongs to the street: over a tunnel that is its lid
  const over = round.map((t) => ({ roads: t.data?.roads ?? [], walls: t.near?.walls }));
  const [groundAt, standAt] = [overTunnels(over, o.groundAt), overTunnels(over, o.standAt)];
  const layers = round.map((t) => {
    const mine = t.id === id;
    const d = t.data;
    const town = mine && d && isOn('realPavements') && isOn('cleanGround') ? townOf({ roads: d.roads ?? [], areas: d.areas ?? [], buildings: d.buildings ?? [], pois: d.pois }) : null;
    const layer = {
      id: t.id,
      species: t.species,
      roads: (d?.roads ?? []).filter((r) => mine || near(r.line)),
      buildings: (d?.buildings ?? []).filter((b) => mine || near(b.ring)),
      areas: (d?.areas ?? []).filter((a) => mine || (a.rings[0] && near(a.rings[0]))),
      trees: (mine ? (t.near?.trees ?? []) : (t.near?.trees ?? []).filter(inside)).filter((p) => !isCleared(p) && !isDriven(p.x, p.z, true)),
      water: d?.water ?? [],
      barriers: mine ? (d?.barriers ?? []) : [],
      points: mine ? (d?.points ?? []).filter((p) => !p.modelled) : [],
      shrubs: mine ? (t.near?.shrubs ?? []).filter((p) => !isCleared(p) && !isDriven(p.x, p.z) && !town?.(p.x, p.z)) : [],
      invented: mine ? (t.near?.invented ?? []) : [],
    };
    return mine && t.near?.fences ? handOver(layer, t.near.fences) : layer;
  });
  const kerbs: KerbLine[] = o.kit ? [] : round.flatMap((t) => t.near?.kerbs.filter((k) => near(k.line)) ?? []);
  const furniture = placeFurniture(o.kit ? layers.map((l) => ({ ...l, points: l.points.filter((p) => p.kind === 'boulder'), invented: [], barriers: [] })) : layers, standAt, kerbs);
  if (o.trackside) {
    const mine = layers.find((l) => l.id === id)!;
    const green = greenOf(own.x0, own.z0, o.size, groundAt, own.species.length + 1);
    mine.species = [...own.species, { name: 'Betula pendula' }];
    mine.trees = [...mine.trees, ...green.trees];
    mine.shrubs = [...mine.shrubs, ...green.shrubs];
  }
  if (isOn('brookBushes')) {
    const mine = layers.find((l) => l.id === id)!;
    const here = (x: number, z: number): boolean => x >= own.x0 && x < own.x0 + o.size && z >= own.z0 && z < own.z0 + o.size;
    const bushes = brookBushes(layers.flatMap((l) => l.water).filter((w) => w.line && near(w.line)), layers.flatMap((l) => l.trees), layers.flatMap((l) => l.roads), groundAt, o.classAt, here, layers.flatMap((l) => l.barriers));
    mine.shrubs = [...mine.shrubs, ...bushes.filter((p) => !isCleared(p) && !isDriven(p.x, p.z) && !atCrossing(p.x, p.z))];
  }
  const planted = o.vegetation && plantWorld(layers, o.vegetation, groundAt, o.classAt, id);
  const fences = own.near?.fences ? planBarriers(own.near.fences, standAt, (x, z) => (o.open?.(x, z) ?? false) || inStairsWay(x, z), isStand) : null;
  const [plants, street] = [planted?.tiles[0], furniture.tiles.find((t) => t.id === id)!];
  return {
    posts: [...(plants?.posts ?? []), ...street.posts, ...(fences?.posts ?? [])],
    boxes: [...(plants?.boxes ?? []), ...street.boxes, ...(fences?.boxes ?? [])],
    keepOut: plants?.keepOut ?? [],
    props: furniture.instances,
    plants: planted?.placements ?? [],
    fences,
    rails: own.data?.rails?.length ? railBarriers(own.data.rails, layers.flatMap((l) => l.roads), busNear, { groundAt: o.groundAt, fences: round.flatMap((t) => t.near?.fences?.runs ?? []).filter(keepsOut).map((r) => r.line) }) : [],
    whole: round.every((t) => t.near?.whole),
  };
}
