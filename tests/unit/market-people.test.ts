// The shared crowd (src/world/market/people/): things handed in from outside, shapes by distance, nothing left over.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lathe, MarketPeople, Sewing, type Person } from '../../src/world/market/people';
import { PeopleMaterials } from '../../src/world/market/people/material';
import { learn, WIDE } from '../../src/world/market/people/moves';
import { KINDS } from '../../src/world/market/people/person';
import { makeLibrary } from './people-helper';

const MOVE = { first: 0, count: 4, speed: 1 };
/** A crowd with one kind of figure, a box: the real figures need files and a browser. */
function crowd(): MarketPeople {
  const body = new Sewing().add('hip', new THREE.BoxGeometry(0.4, 1.7, 0.3), 'own', 0xffffff).done();
  const rows = Object.fromEntries(['idle', 'talk', 'listen', 'cup', 'drink', 'cold', 'walk', 'bag'].map((k) => [k, MOVE]));
  const kinds = new Map([['box', { id: 'box', geometry: body, map: new THREE.Texture(), rows }]]);
  const Make = MarketPeople as unknown as new (k: unknown, m: PeopleMaterials) => MarketPeople;
  return new Make(kinds, new PeopleMaterials(new THREE.DataTexture(new Uint16Array(4), 1, 1), { value: 1 }));
}
const person = (x: number, wear: string[]): Person => ({ x, y: 0, z: 0, heading: 0, kind: 'box', move: 'idle', size: 1, pace: 1, phase: 0, top: 1, legs: 1, scarf: 1, wear, warm: [0, 1, 0, 1] });
const drawn = (root: THREE.Object3D): number[] => (root.children as THREE.InstancedMesh[]).map((o) => o.count);

describe('the shared crowd', () => {
  it('draws a thing another part brought along', () => {
    const people = crowd();
    people.bring('tray', new Sewing().add('right', lathe([[0, 0], [0.2, 0], [0.2, 0.02]]), 'own', 0x777777).done());
    const lot = people.lot([person(0, ['tray', 'cap']), person(1, ['tray'])], { x: 0, y: 0, z: 0 });
    lot.update(0.02, 1, { x: 1e6, z: 0, r: 0 }, { x: 0, z: 0 });
    // three shapes each for the body, the tray, the cap; all of them near
    expect(drawn(lot.root)).toEqual([2, 0, 0, 2, 0, 0, 1, 0, 0]);
  });

  it('gives everybody the shape for his distance, once', () => {
    const lot = crowd().lot([person(0, []), person(15, []), person(60, [])], { x: 0, y: 0, z: 0 });
    lot.update(0.02, 1, { x: 1e6, z: 0, r: 0 }, { x: 0, z: 0 });
    expect(drawn(lot.root)).toEqual([1, 1, 1]);
    lot.update(0.02, 1, { x: 1e6, z: 0, r: 0 }, { x: 60, z: 0 });
    expect(drawn(lot.root)).toEqual([1, 0, 2]);
    lot.update(0.02, 0.3, { x: 1e6, z: 0, r: 0 }, { x: 60, z: 0 });
    expect(drawn(lot.root).reduce((a, b) => a + b)).toBe(1);
  });

  it('steps aside for the player', () => {
    const lot = crowd().lot([person(0, [])], { x: 0, y: 0, z: 0 });
    for (let i = 0; i < 60; i++) lot.update(0.05, 1, { x: -0.3, z: 0, r: 1 }, { x: 0, z: 0 });
    const m = new THREE.Matrix4();
    (lot.root.children[0] as THREE.InstancedMesh).getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).x).toBeGreaterThan(0.6);
  });
});

/** Degrees: how far the hand is raised (0 = the arm hangs, 90 = level with the shoulder), and how far the elbow is bent. */
function arm(shoulder: THREE.Vector3, elbow: THREE.Vector3, hand: THREE.Vector3): { raise: number; bend: number } {
  const deg = (a: THREE.Vector3, b: THREE.Vector3): number => THREE.MathUtils.radToDeg(a.angleTo(b));
  const [upper, lower, all] = [elbow.clone().sub(shoulder), hand.clone().sub(elbow), hand.clone().sub(shoulder)];
  return { raise: deg(all, new THREE.Vector3(0, -1, 0)), bend: deg(upper, lower) };
}
/** Nobody may lift a stiff arm: above the swing of walking the elbow has to be well bent (hand at the mug, at the mouth). */
const forbidden = (a: { raise: number; bend: number }): boolean => a.raise > 52 && a.bend < 80;

describe('no figure ever raises a stiff arm', () => {
  it('the rule finds one, forward, sideways or up, and lets a drinker drink', () => {
    const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    for (const to of [v(0, 0, -1), v(0, 0.6, -0.8), v(0, 1, 0), v(1, 0, 0), v(0, -0.5, -0.87)]) expect(forbidden(arm(v(0, 0, 0), to.clone().multiplyScalar(0.3), to.clone().multiplyScalar(0.55)))).toBe(true);
    expect(forbidden(arm(v(0, 0, 0), v(0.1, -0.2, -0.2), v(0, 0.02, -0.25)))).toBe(false);
    expect(forbidden(arm(v(0, 0, 0), v(0, -0.3, 0), v(0, -0.55, 0)))).toBe(false);
  });

  it('in every movement of every figure, both arms, also half way between two moments', async () => {
    const library = makeLibrary();
    await library.load();
    const { kinds, table } = await learn(library, KINDS);
    expect(kinds.map((k) => k.id)).toEqual([...KINDS]);
    // a picture on the graphics chip has at most 16,384 rows: with more, nobody at all would be drawn
    expect(table.image.height).toBeLessThan(16_384);
    console.info(`table of movements: ${table.image.height} rows`);
    const data = table.image.data as unknown as Uint16Array;
    const bad: string[] = [];
    for (const kind of kinds) {
      const file = await library.file(library.list().find((f) => f.id === kind.id)!.lod.far.file);
      const bodies: THREE.SkinnedMesh[] = [];
      file!.scene.traverse((o) => void ((o as THREE.SkinnedMesh).isSkinnedMesh && bodies.push(o as THREE.SkinnedMesh)));
      const { bones, boneInverses } = bodies.at(-1)!.skeleton;
      const at = (name: string, row: number): THREE.Vector3 => {
        const j = bones.findIndex((b) => b.name === name);
        const e = Array.from({ length: 12 }, (_, i) => THREE.DataUtils.fromHalfFloat(data[(row * WIDE + j * 3) * 4 + i]!));
        const m = new THREE.Matrix4().set(e[0]!, e[1]!, e[2]!, e[3]!, e[4]!, e[5]!, e[6]!, e[7]!, e[8]!, e[9]!, e[10]!, e[11]!, 0, 0, 0, 1);
        return new THREE.Vector3().setFromMatrixPosition(boneInverses[j]!.clone().invert()).applyMatrix4(m);
      };
      for (const [move, row] of Object.entries(kind.rows))
        for (const side of ['L', 'R'])
          for (let i = 0; i < row.count; i++)
            for (const next of [i, (i + 1) % row.count]) {
              const [a, b, c] = ['UpperArm', 'Forearm', 'Hand'].map((n) => at(`${side}_${n}`, row.first + i).lerp(at(`${side}_${n}`, row.first + next), 0.5)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
              const now = arm(a, b, c);
              if (forbidden(now)) bad.push(`${kind.id} ${move} ${side} ${i}: raised ${Math.round(now.raise)}, bent ${Math.round(now.bend)}`);
            }
    }
    expect(bad).toEqual([]);
  }, 60_000);
});
