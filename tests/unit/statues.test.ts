// Statues in the place of the simple ones of a landmark: what goes, the other hand, and where they look.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import finish from '@region/content/landmarks/finish.json';
import data from '@region/content/landmarks/statues.json';
import { mirrored, statueItems, type Statue } from '../../src/world/statues';

const statues = data.schloss as unknown as Statue[];

test('the mirrored shape still shows its outside', () => {
  const g = mirrored(new THREE.BoxGeometry(1, 1, 1).translate(2, 0, 0));
  g.computeBoundingBox();
  expect(g.boundingBox!.max.x).toBeCloseTo(-1.5);
  const [p, n, i] = [g.getAttribute('position'), g.getAttribute('normal'), g.getIndex()!];
  const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i.getX(k)));
  expect(b!.sub(a!).cross(c!.sub(a!)).dot(new THREE.Vector3().fromBufferAttribute(n, i.getX(0)))).toBeGreaterThan(0);
});

test('looks where the compass says, stands once each, and the lions are two pairs', () => {
  const items = statueItems([{ id: 'e', model: 'lion', at: [0, 0, 0], front: 90 }]);
  const look = new THREE.Vector3(0, 0, -1).transformDirection(items[0]!.matrix);
  expect(look.x).toBeCloseTo(1);
  expect(new Set(statues.map((s) => s.id)).size).toBe(statues.length);
  const lions = statues.filter((s) => s.model === 'lion');
  expect([lions.length, lions.filter((s) => s.mirror).length]).toEqual([4, 2]);
});

test('every model is there in three levels, each lighter', () => {
  for (const [file, name] of [['lion', 'lion'], ['figure-pan', 'pan'], ['figure-flora', 'flora'], ['garland-plinth', 'garland-plinth']] as const) {
    const glb = readFileSync(`public/models/props/${file}.glb`);
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as { meshes: { name: string; primitives: { indices: number }[] }[]; accessors: { count: number }[] };
    const [near, mid, far] = ['near', 'mid', 'far'].map((l) => json.accessors[json.meshes.find((m) => m.name === `${name}.${l}`)!.primitives[0]!.indices]!.count / 3);
    expect(near).toBeLessThanOrEqual(12000);
    expect(mid).toBeLessThanOrEqual(near! / 3);
    expect(far).toBeLessThan(800);
  }
});

test('the simple one goes wherever a new one stands', () => {
  for (const name of ['statues', 'gardenFigures'] as const) {
    const boxes = finish.schloss.find((f) => f.switch === name)!.cut!;
    const works = statues.filter((s) => (s.switch ?? 'statues') === name && s.model !== 'garland-plinth');
    expect(boxes).toHaveLength(works.length);
    for (const { at } of works) {
      const [x, y, z] = [at[0] - 100, at[1] + 0.5, at[2] + 900]; // the frame of the landmark
      expect(boxes.filter((b) => [x, y, z].every((v, i) => v > b.min[i]! && v < b.max[i]!))).toHaveLength(1);
    }
  }
});

test('every figure in the garden stands on a plinth of its own', () => {
  const figures = statues.filter((s) => s.switch === 'gardenFigures');
  const plinths = figures.filter((s) => s.model === 'garland-plinth');
  expect(plinths).toHaveLength(figures.length / 2);
  for (const p of plinths) expect(figures.filter((s) => s !== p && s.at.every((v, i) => v === p.at[i]) && s.front === p.front)).toHaveLength(1);
});
