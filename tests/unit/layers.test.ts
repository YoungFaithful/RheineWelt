// The plant and furniture layers of real tiles: reading, planting, and what they put in the way.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { InventedFurniture, TileData } from '../../src/core/types';
import { Car } from '../../src/player/car';
import { Foliage, insideKeepOut } from '../../src/player/foliage';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';
import { placeFurniture } from '../../src/world/furniture';
import { parseShrubs, parseTrees } from '../../src/world/layers';
import { RingIndex } from '../../src/world/lines';
import type { VegetationManifest } from '../../src/world/vegetation/pick-tree';
import { plantWorld } from '../../src/world/vegetation/plant';
import { loadWorld, worldDir } from './helpers';

const world = loadWorld();
const file = (id: string, name: string): ArrayBuffer => {
  const b = readFileSync(join(worldDir(), 'tiles', id, name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(id: string, name: string): T => JSON.parse(new TextDecoder().decode(file(id, name))) as T;

const layers = world.manifest.tiles.map((t) => {
  const data = json<TileData>(t.id, 'data.json');
  return {
    id: t.id,
    x0: t.x0,
    z0: t.z0,
    buildings: data.buildings ?? [],
    roads: data.roads ?? [],
    barriers: data.barriers ?? [],
    areas: data.areas ?? [],
    points: data.points ?? [],
    invented: json<InventedFurniture>(t.id, 'furniture.json').points,
    trees: parseTrees(file(t.id, 'trees.bin'), t.x0, t.z0),
    shrubs: parseShrubs(file(t.id, 'shrubs.bin'), t.x0, t.z0),
    species: t.treeSpecies ?? [],
  };
});
const models = JSON.parse(readFileSync(join(import.meta.dirname, '../../public/vegetation/manifest.json'), 'utf8')) as VegetationManifest;
const planted = plantWorld(layers, models, world.field.groundAt, () => 0);
const street = placeFurniture(layers, world.field.groundAt);

describe('plant layers', () => {
  it('reads every record, inside its tile and on the ground', () => {
    for (const t of layers) {
      expect(t.trees.length).toBeGreaterThan(100);
      expect(t.shrubs.length).toBeGreaterThan(100);
      for (const p of [...t.trees, ...t.shrubs]) {
        expect(p.x >= t.x0 && p.x <= t.x0 + 500 && p.z >= t.z0 && p.z <= t.z0 + 500).toBe(true);
        expect(p.h).toBeGreaterThan(0.2);
        expect(p.h).toBeLessThan(50);
      }
    }
    // rows are evened after the reading, so the height that counts is the one a tree is planted at
    const sunk = (bush: boolean): number[] => planted.placements.filter((p) => !p.along && p.species.startsWith('shrub') === bush).map((p) => p.y - world.field.groundAt(p.x, p.z)!);
    const off = sunk(false);
    expect(off.length).toBeGreaterThan(1000);
    expect(Math.max(...off)).toBeLessThan(0.05);
    // on a slope a tree stands a little deeper, so that no root hangs in the air
    expect(Math.min(...off)).toBeGreaterThan(-0.75);
    expect(off.filter((d) => d < -0.05).length).toBeLessThan(off.length * 0.05);
    // a bush goes down to the lowest ground round its foot, for its bed of earth would stand out of the slope; on flat ground it stays
    const bushes = sunk(true);
    expect(bushes.length).toBeGreaterThan(1000);
    expect(Math.max(...bushes)).toBeLessThan(0.05);
    expect(Math.min(...bushes)).toBeGreaterThan(-0.55);
    expect(bushes.filter((d) => d < -0.05).length).toBeLessThan(bushes.length * 0.2);
  });

  it('refuses a file cut short', () => {
    const whole = file(layers[0]!.id, 'trees.bin');
    expect(() => parseTrees(whole.slice(0, whole.byteLength - 3), 0, 0)).toThrow(/trees\.bin/);
    expect(() => parseShrubs(new ArrayBuffer(2), 0, 0)).toThrow(/shrubs\.bin/);
  });

  it('plants every tree that is not inside a house, at its real height', () => {
    const trees = layers.flatMap((t) => t.trees);
    expect(planted.stats.trees + planted.stats.treesInBuildings).toBe(trees.length);
    expect(planted.stats.treesInBuildings).toBeLessThan(trees.length * 0.01);
    const at = new Map(trees.map((t) => [`${t.x},${t.z}`, t]));
    let checked = 0;
    for (const p of planted.placements) {
      const t = at.get(`${p.x},${p.z}`);
      if (!t || p.species === 'hedge') continue;
      expect(models.species[p.species]!.variants[p.variant]!.height * p.scale).toBeCloseTo(t.h, 0);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(planted.stats.trees);
  });
});

describe('street furniture', () => {
  it('keeps mapped and invented pieces apart', () => {
    const invented = street.instances.filter((i) => i.invented).length;
    const count = (r: Record<string, number>): number => Object.values(r).reduce((a, b) => a + b, 0);
    expect(invented).toBe(count(street.stats.invented));
    expect(count(street.stats.real)).toBeGreaterThan(50);
  });

  it('puts nothing into a house', () => {
    const houses = new RingIndex(layers.flatMap((t) => t.buildings.map((b) => b.ring)));
    const inside = street.instances.filter((i) => i.model !== 'bollard' && i.model !== 'bicycle-stand' && houses.has(i.x, i.z));
    expect(inside).toEqual([]);
  });
});

describe('collision with objects', () => {
  // open gravel east of the Schloss, heading east
  const [X, Z] = [215, -893];
  const g = world.field.groundAt(X, Z)!;
  beforeAll(initPhysics);

  const build = (what: { post?: boolean; hedge?: boolean }): Physics => {
    const physics = new Physics();
    const y0 = g - 1;
    for (const t of world.tiles) {
      const mine = X >= t.x0 && X < t.x0 + t.size && Z >= t.z0 && Z < t.z0 + t.size;
      physics.addTile({
        ...t,
        posts: mine && what.post ? [{ x: X + 12, z: Z, y0, y1: g + 4, radius: 0.3 }] : [],
        boxes: mine && what.hedge ? [{ x: X + 12, z: Z, y0, y1: g + 1.5, hx: 4, hz: 0.4, rotation: Math.PI / 2 }] : [],
      });
    }
    physics.setBounds(world.manifest.bounds, 30, 50);
    physics.step();
    return physics;
  };
  const walked = (physics: Physics): number => {
    const w = new Walker(physics, world.field.groundAt, () => world.manifest.bounds, X, Z, 0);
    for (let f = 0; f < 6 / FIXED_DT; f++) {
      w.fixedUpdate({ x: 1, z: 0, run: true, jump: false }, FIXED_DT);
      physics.step();
    }
    return w.curr.x - X;
  };
  const driven = (physics: Physics): number => {
    const car = new Car(physics, world.field.groundAt, X, Z, -Math.PI / 2);
    let far = 0;
    for (let f = 0; f < 5 / FIXED_DT; f++) {
      car.fixedUpdate({ throttle: 0.6, steer: 0, handbrake: false }, FIXED_DT);
      physics.step();
      car.afterStep(FIXED_DT);
      far = Math.max(far, car.position().x - X);
    }
    return far;
  };

  it('a hedge across the way stops walker and car, an empty square does not', () => {
    expect(walked(build({}))).toBeGreaterThan(14);
    expect(driven(build({}))).toBeGreaterThan(14);
    expect(walked(build({ hedge: true }))).toBeLessThan(12);
    expect(driven(build({ hedge: true }))).toBeLessThan(11);
  });

  it('a trunk stops the car', () => {
    expect(driven(build({ post: true }))).toBeLessThan(11);
  });

  it('objects go away with their tile', () => {
    const physics = build({ hedge: true });
    const before = physics.world.colliders.len();
    const id = world.tiles.find((t) => X >= t.x0 && X < t.x0 + t.size && Z >= t.z0 && Z < t.z0 + t.size)!.id;
    physics.removeTile(id);
    expect(physics.world.colliders.len()).toBeLessThan(before - 1);
  });
});

describe('camera and leaves', () => {
  const crown = { shape: 'cylinder', x: 0, z: 6, y0: 2, y1: 10, radius: 2, trunk: 0.5, foot: 0 } as const;

  it('stays in front of a crown, but never comes closer than its share', () => {
    const f = new Foliage();
    f.add('t', [crown]);
    const reach = f.clear({ x: 0, y: 3, z: 0 }, { x: 0, y: 0, z: 1 }, 5);
    expect(insideKeepOut(crown, 0, 3, reach)).toBe(false);
    expect(reach).toBeGreaterThanOrEqual(3);
    expect(f.clear({ x: 0, y: 3, z: 2 }, { x: 0, y: 0, z: 1 }, 5)).toBe(3); // 60 % of 5
    f.remove('t');
    expect(f.clear({ x: 0, y: 3, z: 0 }, { x: 0, y: 0, z: 1 }, 5)).toBe(5);
  });

  it('ignores a crown the player stands in', () => {
    const f = new Foliage();
    f.add('t', [crown]);
    expect(f.clear({ x: 0, y: 3, z: 6 }, { x: 0, y: 0, z: 1 }, 5)).toBe(5);
  });
});
