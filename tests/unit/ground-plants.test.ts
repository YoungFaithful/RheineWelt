// Grass and small plants wait for the ground: after a jump on the map the classes of the squares come a moment later.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Grass, type GrassWorld } from '../../src/world/vegetation/grass';
import { Scatter } from '../../src/world/vegetation/scatter';

/** Meadow everywhere; east of x = 0 (or everywhere) it is known only once it is read. */
function field(unread: (x: number) => boolean): { world: GrassWorld; read(): void } {
  let here = false;
  const known = (x: number): boolean => here || !unread(x);
  return {
    world: { heightAt: () => 0, groundAt: (x) => (known(x) ? 'meadow' : 'none'), known, color: new THREE.Texture(), colorScale: new THREE.Vector2(1, 1), colorOffset: new THREE.Vector2() },
    read: () => void (here = true),
  };
}

function eye(x: number): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(60, 1.6, 0.1, 500);
  c.position.set(x, 2, 0);
  c.updateMatrixWorld();
  return c;
}

const KINDS = ['daisy_a', 'buttercup_a', 'seedhead_a', 'seedhead_b'];
const models = (): ConstructorParameters<typeof Scatter>[0] => new Map(KINDS.map((k) => [k, [{ geometry: new THREE.BoxGeometry(), material: new THREE.MeshBasicMaterial() }]])) as unknown as ConstructorParameters<typeof Scatter>[0];
const layers = {
  grass: (w: GrassWorld) => new Grass(w),
  plants: (w: GrassWorld) => new Scatter(models(), w),
};
const look = (l: Grass | Scatter, c: THREE.PerspectiveCamera): number => {
  for (let i = 0; i < 3000 && l.update(c); i++);
  return l.drawn.instances;
};

for (const [name, make] of Object.entries(layers)) {
  it(`${name}: laid out when the ground has been read, though nobody moves`, () => {
    const truth = look(make(field(() => false).world), eye(0));
    expect(truth).toBeGreaterThan(50);
    for (const unread of [() => true, (x: number) => x > 0]) {
      const f = field(unread);
      const l = make(f.world);
      const before = look(l, eye(0));
      expect(before).toBeLessThan(truth);
      expect(l.update(eye(0)), 'no work while waiting').toBe(false);
      f.read();
      expect(look(l, eye(0))).toBe(truth);
    }
  });
}
