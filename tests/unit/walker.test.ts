// Headless tests for the walker on the real terrain.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import { WALKER, Walker } from '../../src/player/walker';
import { loadWorld } from './helpers';

const world = loadWorld();
let physics: Physics;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  for (const t of world.tiles) physics.addTile(t);
  physics.setBounds(world.manifest.bounds, 30, 50);
  physics.step();
});

function walk(w: Walker, seconds: number, input: Parameters<Walker['fixedUpdate']>[0], each?: () => void): void {
  for (let f = 0; f < seconds / FIXED_DT; f++) {
    w.fixedUpdate(input, FIXED_DT);
    physics.step();
    each?.();
  }
}

const bounds = () => world.manifest.bounds;

describe('walker', () => {
  it('walks 200 m across the park with its feet on the ground', () => {
    // from the forecourt of the Schloss east along the gravel square
    const w = new Walker(physics, world.field.groundAt, bounds, 140, -905, 0);
    let worst = 0;
    walk(w, 35, { x: 1, z: 0, run: true, jump: false }, () => {
      const g = world.field.groundAt(w.curr.x, w.curr.z)!;
      worst = Math.max(worst, Math.abs(w.curr.y - g));
    });
    console.log(`walker: went ${(w.curr.x - 140).toFixed(1)} m, feet at most ${worst.toFixed(3)} m from the ground`);
    expect(w.curr.x - 140).toBeGreaterThan(150);
    expect(worst).toBeLessThan(0.25);
    expect(w.grounded).toBe(true);
  });

  it('jumps about a metre and lands again', () => {
    const w = new Walker(physics, world.field.groundAt, bounds, 250, -893, 0);
    walk(w, 0.5, { x: 0, z: 0, run: false, jump: false });
    const g = world.field.groundAt(250, -893)!;
    let top = 0;
    walk(w, 0.05, { x: 0, z: 0, run: false, jump: true });
    walk(w, 1.5, { x: 0, z: 0, run: false, jump: false }, () => {
      top = Math.max(top, w.curr.y - g);
    });
    expect(top).toBeGreaterThan(0.7);
    expect(top).toBeLessThan(1.5);
    expect(w.grounded).toBe(true);
    expect(Math.abs(w.curr.y - g)).toBeLessThan(0.1);
  });

  it('is stopped by a building wall', () => {
    // walking south from the forecourt, up the steps of the Schloss, into its north face
    // (x 73..122, z −905..−875); the start lies in front of the lowest step (z about −919)
    const w = new Walker(physics, world.field.groundAt, bounds, 100, -925, 0);
    walk(w, 8, { x: 0, z: 1, run: true, jump: false });
    expect(w.curr.z).toBeLessThan(-903);
    expect(w.curr.z).toBeGreaterThan(-912);
  });

  it('cannot leave the loaded area', () => {
    const b = world.manifest.bounds;
    const w = new Walker(physics, world.field.groundAt, bounds, b.x0 + 6, -700, 0);
    walk(w, 5, { x: -1, z: 0, run: true, jump: false });
    expect(w.curr.x).toBeGreaterThan(b.x0);
    expect(w.curr.x).toBeLessThan(b.x0 + 3);
    expect(world.field.groundAt(w.curr.x, w.curr.z)).not.toBeNull();
    expect(WALKER.runSpeed).toBeGreaterThan(WALKER.walkSpeed);
  });
});
