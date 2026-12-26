// Nobody at the concert stretches an arm out, near or far, at no moment: a straight raised arm is a Nazi salute to whoever sees it.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PLAYERS, strike } from '../../src/game/events/concert/band';
import { ARMS, posed } from '../../src/game/events/concert/crowd';
import { stretched, type Spot3 } from '../../src/game/events/concert/limbs';
import { CAMERA, LOOKS, POSES } from '../../src/game/events/concert/photo';
import { makeLibrary } from './people-helper';

const library = makeLibrary();
/** The figure with a clip of the people pack, at any second of it. */
async function person(look: string, clip: string) {
  const info = library.list().find((f) => f.id === look)!;
  const [file, clips] = await Promise.all([library.file(info.lod.far.file), library.clips(info)]);
  const root = new THREE.Group();
  root.add(clone(file!.scene));
  const mixer = new THREE.AnimationMixer(root.children[0]!);
  const { info: about, far } = clips.get(clip)!;
  mixer.clipAction(far).play();
  return { root, seconds: about.seconds, at: (t: number) => void (mixer.setTime(t), root.updateMatrixWorld(true)) };
}
function wrong(root: THREE.Object3D): string[] {
  root.updateMatrixWorld(true);
  return ['L', 'R'].filter((s) => {
    const [a, b, c] = ['UpperArm', 'Forearm', 'Hand'].map((n) => new THREE.Vector3().setFromMatrixPosition(root.getObjectByName(`${s}_${n}`)!.matrixWorld).toArray() as unknown as Spot3);
    return stretched(a!, b!, c!);
  });
}

describe('arms at the concert', () => {
  it('tells a salute from a cheer', () => {
    expect(stretched([0.19, 1.4, 0], [0.2, 1.55, -0.25], [0.2, 1.7, -0.5])).toBe(true); // forwards and up
    expect(stretched([-0.19, 1.4, 0], [-0.2, 1.7, 0], [-0.25, 1.99, -0.05])).toBe(true); // straight up, left
    expect(stretched([0.19, 1.4, 0], [0.48, 1.55, -0.09], [0.34, 1.84, -0.16])).toBe(false); // a fist over a bent elbow
    expect(stretched([0.19, 1.4, 0], [0.2, 1.12, 0], [0.21, 0.86, -0.05])).toBe(false); // hanging
  });
  it('is bent for every guest, as drawn for the middle and the far distance', () => {
    for (const k of ARMS) for (const [a, b, c] of k.arms) expect(stretched(a, b, c), k.look).toBe(false);
  });
  it('has both arms up or none', () => {
    for (const k of ARMS) expect(k.hands[0][1] > 1.5, k.look).toBe(k.hands[1][1] > 1.5);
  });
  it('is bent for every guest close by, on his real joints', async () => {
    for (const [i, k] of ARMS.entries()) {
      const p = await person(k.look, 'idle');
      p.at(1 + i);
      posed(p.root, k.hands);
      expect(wrong(p.root), k.look).toEqual([]);
    }
  });
  it('is bent for everybody who stands there only for a photograph', async () => {
    for (const look of LOOKS) {
      const p = await person(look, 'idle');
      for (const hands of [...POSES.map((o) => o.hands), CAMERA]) {
        p.at(1);
        posed(p.root, hands);
        expect(wrong(p.root), look).toEqual([]);
      }
    }
  });
  it('is bent for the band at every moment of what it plays', async () => {
    for (const { look, part } of PLAYERS) {
      const p = await person(look, part === 'drums' ? 'sit' : 'idle');
      // the movements come round every four beats; the clip under them goes on
      for (let i = 0; i < 240; i++) {
        p.at(((i / 240) * p.seconds * 7) % p.seconds);
        strike(p.root, part, i / 60);
        expect(wrong(p.root), `${part}, beat ${i / 60}`).toEqual([]);
      }
    }
  }, 60000);
});
