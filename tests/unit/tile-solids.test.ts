// Solids that come in piece by piece (loading by distance) against the whole tile at once, real files.
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { G_BUILDING, G_GROUND, G_KERB, G_KERB_FACE, Physics, initPhysics } from '../../src/player/physics';
import { Car } from '../../src/player/car';
import { HeightField, parseBuildingCollision } from '../../src/world/heightgrid';
import { solidPieces } from '../../src/world/tiles/solids';
import { breathe, nextPicture, picture, setStreaming } from '../../src/world/tiles/pace';
import { worldDir } from './helpers';

const W = worldDir();
const streets = existsSync(`${W}/roads/0_-2/collision.bin`);
const buf = (p: string): ArrayBuffer => new Uint8Array(readFileSync(p)).buffer;
const ALL = G_GROUND | G_KERB | G_KERB_FACE | G_BUILDING;

describe.skipIf(!streets)(`a real tile in pieces${streets ? '' : ' (needs public/world with roads/: pnpm world:get)'}`, () => {
  const id = '0_-2';
  const [x0, z0] = [0, -1000];
  let whole: Physics;
  let pieces: Physics;
  const heights = new Float32Array(buf(`${W}/tiles/${id}/height.bin`));
  const walls = parseBuildingCollision(buf(`${W}/tiles/${id}/buildings_col.bin`));
  const road = streets ? parseBuildingCollision(buf(`${W}/roads/${id}/collision.bin`)) : walls;
  const base = { x0, z0, size: 500, samples: 251, heights };
  let slowest = 0;
  const come = (): void => {
    pieces.openTile(id);
    for (const make of solidPieces(walls, road)) {
      const t = performance.now();
      pieces.addMesh(id, make());
      slowest = Math.max(slowest, performance.now() - t);
    }
    pieces.addObjects(id, [{ x: 250, z: -750, y0: 30, y1: 80, radius: 0.3 }], []);
  };
  const down = (p: Physics, x: number, z: number): number | null => p.castRay(x, 120, z, 0, -1, 0, 200, ALL);

  beforeAll(async () => {
    await initPhysics();
    whole = new Physics();
    pieces = new Physics();
    whole.addTile({ id, ...base, buildingVertices: walls.vertices, buildingIndices: walls.indices, streetVertices: road.vertices, streetIndices: road.indices });
    whole.step();
    pieces.addTile({ id: `${id} ground`, ...base, buildingVertices: null, buildingIndices: null });
    pieces.step();
  });

  it('has the terrain before anything else, everywhere', () => {
    for (let i = 0; i < 300; i++) expect(down(pieces, 1.013 + ((i * 83) % 498), -998.971 + ((i * 131) % 498))).not.toBeNull();
  });

  it('is solid at once after `refreshQueries`, without a step, and the same as the whole', () => {
    come();
    pieces.refreshQueries();
    let differ = 0;
    let houses = 0;
    for (let i = 0; i < 4000; i++) {
      // off the lines of the height grid: a ray exactly along one slips through in either version
      const [x, z] = [1.013 + ((i * 7.31) % 497), -998.971 + ((i * 13.7) % 497)];
      const [a, b] = [down(whole, x, z), down(pieces, x, z)];
      if (a === null || b === null || Math.abs(a - b) > 0.001) differ++;
      if (whole.castRay(x, 120, z, 0, -1, 0, 200, G_BUILDING) !== null) houses++;
    }
    expect(houses).toBeGreaterThan(200);
    expect(differ).toBe(0);
    console.log(`slowest piece ${slowest.toFixed(1)} ms`);
  });

  it('goes without a trace and can come back before the old solids are gone', () => {
    const before = pieces.world.colliders.len();
    const old = pieces.detachTile(id);
    come();
    pieces.discard(old, 3);
    pieces.discard(old);
    expect(old).toHaveLength(0);
    expect(pieces.world.colliders.len()).toBe(before);
    pieces.discard(pieces.detachTile(id));
    expect(pieces.world.colliders.len()).toBe(1); // the terrain stays
  });
});

describe('slices', () => {
  it('runs through behind the progress bar and waits for pictures while playing', async () => {
    setStreaming(false);
    expect(breathe()).toBeUndefined();
    expect(nextPicture()).toBeUndefined();
    setStreaming(true);
    let done = 0;
    const work = (async () => {
      for (let i = 0; i < 6; i++) {
        const end = performance.now() + 3;
        while (performance.now() < end);
        await breathe();
        done++;
      }
    })();
    let pictures = 0;
    while (done < 6) {
      picture();
      pictures++;
      await new Promise((r) => setTimeout(r, 0));
    }
    await work;
    expect(pictures).toBeGreaterThanOrEqual(3);
    setStreaming(false);
  });
});

describe('250 km/h where only the terrain has come in', () => {
  it('keeps a car above the ground across the border of two real tiles', async () => {
    await initPhysics();
    const p = new Physics();
    const field = new HeightField();
    for (const [id, x0] of [['0_-2', 0], ['1_-2', 500]] as const) {
      const t = { x0, z0: -1000, size: 500, samples: 251, heights: new Float32Array(buf(`${W}/tiles/${id}/height.bin`)) };
      field.add(t);
      p.addTile({ id: `${id} ground`, ...t, buildingVertices: null, buildingIndices: null });
    }
    const car = new Car(p, field.groundAt, 40, -700, 90);
    const v = 250 / 3.6;
    let least = Infinity;
    let steps = 0;
    while (car.position().x < 960 && steps++ < 3000) {
      // driven by its own speed, with real falls and bumps
      const y = car.body.linvel().y;
      car.body.setLinvel({ x: v, y, z: 0 }, true);
      p.step();
      const at = car.position();
      least = Math.min(least, at.y - field.groundAt(at.x, at.z)!);
    }
    expect(car.position().x).toBeGreaterThanOrEqual(960);
    console.log(`250 km/h over the terrain: lowest ${least.toFixed(2)} m above it`);
    expect(least).toBeGreaterThan(0);
  });
});
