// No stiff raised arm (src/people/arms.ts): the guard itself, and every movement of the people pack frame by frame.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { softenArms, softened, stiff, type V3 } from '../../src/people/arms';
import { makeLibrary } from './people-helper';

const at = (root: THREE.Object3D, n: string): THREE.Vector3 => root.worldToLocal(root.getObjectByName(n)!.getWorldPosition(new THREE.Vector3()));
const way = (root: THREE.Object3D, a: string, b: string): V3 => at(root, b).sub(at(root, a)).normalize().toArray() as unknown as V3;
const stiffArms = (root: THREE.Object3D): number =>
  ['L', 'R'].filter((k) => stiff(way(root, `${k}_UpperArm`, `${k}_Forearm`), way(root, `${k}_Forearm`, `${k}_Hand`))).length;

it('knows a stiff arm from a bent or a hanging one', () => {
  expect(stiff([0, 0, -1], [0, 0, -1])).toBe(true);
  expect(stiff([0.2, 0.6, -0.8], [0.1, 0.7, -0.7])).toBe(true);
  expect(stiff([0, -1, 0], [0, -1, -0.1])).toBe(false);
  expect(stiff([0.2, -0.9, -0.2], [0, 0.9, -0.3])).toBe(false);
});

it('leaves no direction stiff, and a hanging or bent arm as it is', () => {
  const ways: V3[] = [];
  for (let e = -90; e <= 90; e += 10) for (let a = 0; a < 360; a += 15) {
    const [q, p] = [(e * Math.PI) / 180, (a * Math.PI) / 180];
    ways.push([Math.cos(q) * Math.sin(p), Math.sin(q), Math.cos(q) * Math.cos(p)]);
  }
  let left = 0;
  for (const u of ways) for (const f of ways) {
    const s = softened(u, f);
    if (stiff(s.upper, s.fore)) left++;
  }
  expect(left).toBe(0);
  expect(softened([0, -1, 0], [0, -1, 0]).by).toBe(0);
  expect(softened([0, -1, 0], [0, 0, -1]).by).toBe(0);
});

it.each(['man_vest', 'player'])('%s has none in any movement, blending between two movements included', async (id) => {
  const library = makeLibrary();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 500);
  const f = library.make(id)!;
  scene.add(f.root);
  const draw = (): void => {
    camera.position.set(0, 1.6, -4);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld();
    library.beforeDraw(scene, camera);
    scene.updateMatrixWorld(true);
  };
  for (let i = 0; i < 100 && f.level !== 'near'; i++) (draw(), await new Promise((r) => setTimeout(r, 20)));
  expect(f.level).toBe('near');
  const count = (clip: string): number => {
    f.play(clip);
    let n = 0;
    for (let i = 0; i < 150; i++) {
      f.update(1 / 30);
      draw();
      n += stiffArms(f.root);
    }
    return n;
  };
  const clips = [...(await library.clips(f.info)).keys()].filter((c) => !c.startsWith('aim_') && c !== 'hang_on');
  expect(count('stagger_fall'), 'without the guard the fall has some').toBeGreaterThan(0);
  f.over = () => softenArms(f.root);
  for (const clip of clips) expect(count(clip), clip).toBe(0);
}, 120_000);
