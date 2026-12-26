// No stiff raised arm before the pubs: every pose of guests and waiters over every movement, frame by frame.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Patron } from '../../src/game/events/pubs/figures';
import { makeLibrary } from './people-helper';
import { stiff, type V3 } from '../../src/people/arms';

const SIDES = ['L', 'R'] as const;
const at = (root: THREE.Object3D, n: string): THREE.Vector3 => root.worldToLocal(root.getObjectByName(n)!.getWorldPosition(new THREE.Vector3()));
const way = (root: THREE.Object3D, a: string, b: string): V3 => at(root, b).sub(at(root, a)).normalize().toArray() as unknown as V3;

it('no guest and no waiter ever raises a stiff arm, blending between movements included', async () => {
  const library = makeLibrary();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 500);
  const who = new Patron(library.make('man_vest')!, new THREE.MeshBasicMaterial(), []);
  scene.add(who.root);
  const draw = (): void => {
    camera.position.set(0, 1.6, -4);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld();
    library.beforeDraw(scene, camera);
    scene.updateMatrixWorld(true);
  };
  for (let i = 0; i < 100 && who.figure.level !== 'near'; i++) (draw(), await new Promise((r) => setTimeout(r, 20)));
  expect(who.figure.level).toBe('near');
  const bad: string[] = [];
  let frames = 0;
  for (const arm of ['rest', 'hold', 'drink', 'tray', 'fist'] as const) for (const clip of ['idle', 'idle_shift', 'listen', 'lean_wall', 'shove', 'talk', 'wave', 'walk', 'run', 'sprint', 'stagger_fall', 'sit_ground', 'get_up']) {
    who.arm = arm;
    who.figure.play(clip);
    for (let i = 0; i < 150; i++, frames++) {
      who.update(1 / 30);
      draw();
      for (const k of SIDES) if (stiff(way(who.root, `${k}_UpperArm`, `${k}_Forearm`), way(who.root, `${k}_Forearm`, `${k}_Hand`))) bad.push(`${arm} ${clip} ${k} ${i}`);
    }
  }
  expect(frames).toBe(5 * 13 * 150);
  expect(bad).toEqual([]);
}, 120_000);
