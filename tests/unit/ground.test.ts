// "groundAt equals the physics ground": the height grid maths and Rapier's heightfield
// must describe the same surface (orientation of rows/columns and the cell diagonal).
import { beforeAll, describe, expect, it } from 'vitest';
import { G_GROUND, Physics, RAPIER, groups, initPhysics } from '../../src/player/physics';
import { sampleTile } from '../../src/world/heightgrid';
import { loadWorld, rng } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

function rayDown(p: Physics, x: number, z: number): number | null {
  const hit = p.world.castRay(new RAPIER.Ray({ x, y: 500, z }, { x: 0, y: -1, z: 0 }), 1000, true, undefined, groups(0xffff, G_GROUND));
  return hit ? 500 - hit.timeOfImpact : null;
}

describe('synthetic heightfield', () => {
  // 2 × 3 cells with an asymmetric bump: tells rows from columns and one diagonal from the other.
  it('columns run along x, rows along z, diagonal from (i+1, j) to (i, j+1)', () => {
    const samples = 3;
    const heights = new Float32Array([0, 1, 2, 10, 16, 12, 20, 21, 22]); // j·3 + i
    const tile = { id: 't', x0: 100, z0: -50, size: 20, samples, heights, buildingVertices: null, buildingIndices: null };
    const p = new Physics();
    p.addTile(tile);
    p.step();
    // near the corners: which sample sits where
    expect(rayDown(p, 100.01, -49.99)).toBeCloseTo(0, 1);
    expect(rayDown(p, 119.99, -49.99)).toBeCloseTo(2, 1);
    expect(rayDown(p, 100.01, -30.01)).toBeCloseTo(20, 1);
    // centre of cell (0,0): corners 0, 1, 10, 16 -> 5.5 on the (1,0)-(0,1) diagonal, 8 on the other
    expect(rayDown(p, 105, -45)).toBeCloseTo(5.5, 3);
    let worst = 0;
    const r = rng(1);
    for (let k = 0; k < 2000; k++) {
      const x = 100 + 0.01 + r() * 19.98;
      const z = -50 + 0.01 + r() * 19.98;
      const hit = rayDown(p, x, z);
      expect(hit).not.toBeNull();
      worst = Math.max(worst, Math.abs(hit! - sampleTile(tile, x, z)!));
    }
    expect(worst).toBeLessThan(1e-3);
    p.free();
  });
});

describe('real tiles', () => {
  const { manifest, tiles, field } = loadWorld();
  let p: Physics;
  beforeAll(() => {
    p = new Physics();
    for (const t of tiles) p.addTile(t);
    p.step();
  });

  it('groundAt matches off-grid physics rays at 4000 random points', () => {
    const b = manifest.bounds;
    const r = rng(7);
    let worst = 0;
    let misses = 0;
    for (let k = 0; k < 4000; k++) {
      const x = b.x0 + 0.5 + r() * (b.x1 - b.x0 - 1);
      const z = b.z0 + 0.5 + r() * (b.z1 - b.z0 - 1);
      const g = field.groundAt(x, z);
      expect(g).not.toBeNull();
      const hit = rayDown(p, x, z);
      if (hit === null) {
        misses++;
        continue;
      }
      worst = Math.max(worst, Math.abs(hit - g!));
    }
    console.log(`groundAt vs physics: worst difference ${worst.toFixed(5)} m, ray misses ${misses} of 4000`);
    expect(worst).toBeLessThan(0.002);
    expect(misses).toBeLessThan(40); // rays may slip through exactly on an edge; groundAt never does
  });

  it('documents why groundAt never uses rays: misses at exact grid points', () => {
    const b = manifest.bounds;
    const r = rng(11);
    let misses = 0;
    for (let k = 0; k < 2000; k++) {
      const x = b.x0 + 2 + 2 * Math.floor(r() * ((b.x1 - b.x0) / 2 - 2));
      const z = b.z0 + 2 + 2 * Math.floor(r() * ((b.z1 - b.z0) / 2 - 2));
      if (rayDown(p, x, z) === null) misses++;
      expect(field.groundAt(x, z)).not.toBeNull();
    }
    console.log(`rays at exact grid points: ${misses} of 2000 missed`);
  });

  it('tiles share their edge samples and groundAt is continuous across borders', () => {
    const b = manifest.bounds;
    const size = manifest.tileSize;
    let worst = 0;
    for (let x = b.x0 + size; x < b.x1; x += size) {
      for (let z = b.z0 + 1; z < b.z1; z += 7.3) {
        worst = Math.max(worst, Math.abs(field.groundAt(x - 1e-6, z)! - field.groundAt(x + 1e-6, z)!));
      }
    }
    for (let z = b.z0 + size; z < b.z1; z += size) {
      for (let x = b.x0 + 1; x < b.x1; x += 7.3) {
        worst = Math.max(worst, Math.abs(field.groundAt(x, z - 1e-6)! - field.groundAt(x, z + 1e-6)!));
      }
    }
    expect(worst).toBeLessThan(0.001);
  });

  it('returns null outside the loaded area and a height on its edge', () => {
    const b = manifest.bounds;
    expect(field.groundAt(b.x0 - 0.01, b.z0 + 10)).toBeNull();
    expect(field.groundAt(b.x1 + 0.01, b.z0 + 10)).toBeNull();
    expect(field.groundAt(b.x0 + 10, b.z1 + 0.01)).toBeNull();
    expect(field.groundAt(NaN, 0)).toBeNull();
    expect(field.groundAt(b.x1, b.z1)).not.toBeNull();
    expect(field.groundAt(b.x0, b.z0)).not.toBeNull();
  });
});
