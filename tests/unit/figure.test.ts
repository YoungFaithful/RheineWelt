// The figures of the people pack without a browser: the real files, the real clips, no pictures.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAST } from '../../src/people/cast';
import type { Figure } from '../../src/people/figure';
import type { FigureLibrary } from '../../src/people/library';
import { Manner } from '../../src/people/manner';
import { asPersonModel } from '../../src/people/person-model';
import { makeLibrary } from './people-helper';

/** A scene with one figure at the origin and a camera 4 m in front of it. */
async function stage(id: string, at = 4): Promise<{ library: FigureLibrary; f: Figure; scene: THREE.Scene; camera: THREE.PerspectiveCamera; draw(): void }> {
  const library = makeLibrary();
  const f = library.make(id)!;
  const scene = new THREE.Scene();
  scene.add(f.root);
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 500);
  const draw = (): void => {
    camera.position.set(f.root.position.x, 1.6, f.root.position.z - at);
    camera.lookAt(f.root.position.x, 1, f.root.position.z);
    camera.updateMatrixWorld();
    library.beforeDraw(scene, camera);
    scene.updateMatrixWorld();
  };
  draw();
  for (let i = 0; i < 50 && (!f.ready || f.level === null || f.level !== (at < 10 ? 'near' : 'far')); i++) {
    await new Promise((r) => setTimeout(r, 20));
    draw();
  }
  expect(f.ready, id).toBe(true);
  return { library, f, scene, camera, draw };
}
const joint = (f: Figure, name: string): THREE.Vector3 => f.root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());

/** Lowest point of the skin, metres over the origin. */
function lowest(f: Figure): number {
  let y = Infinity;
  const p = new THREE.Vector3();
  f.root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    m.skeleton.update();
    const n = m.geometry.getAttribute('position').count;
    for (let i = 0; i < n; i += 3) {
      m.getVertexPosition(i, p);
      y = Math.min(y, p.applyMatrix4(m.matrixWorld).y);
    }
  });
  return y;
}

describe('every named person', () => {
  it.each(Object.entries(CAST))('%s stands on the soles, near and far', async (_who, id) => {
    for (const at of [4, 30]) {
      const { f, draw } = await stage(id, at);
      expect(f.level).toBe(at < 10 ? 'near' : 'far');
      for (let i = 0; i < 4; i++) {
        f.update(0.4);
        draw();
      }
      expect(Math.abs(lowest(f)), `${id} at ${at} m`).toBeLessThan(0.03);
      expect(joint(f, 'Head').y).toBeGreaterThan(f.height * 0.8);
    }
  });
});

describe('legs', () => {
  it.each([
    ['teen_player', 1.2], ['teen_player', 4], ['teen_player', 5.8], ['man_senior', 0.95], ['woman_cardigan', 1.3], ['teen_fips_summer', 1.2],
  ])('%s at %f m/s: the planted foot stays on its spot', async (id, speed) => {
    const { f, draw } = await stage(id);
    const dt = 1 / 60;
    const slips: number[] = [];
    let was: THREE.Vector3[] | null = null;
    for (let i = 0; i < 240; i++) {
      f.move(speed);
      f.root.position.z -= speed * dt;
      f.update(dt);
      draw();
      const is = ['L_Toe0', 'R_Toe0'].map((n) => joint(f, n));
      if (was && i > 40) {
        const low = is[0]!.y < is[1]!.y ? 0 : 1;
        if (is[low]!.y < 0.035 && was[low]!.y < 0.035) slips.push(Math.hypot(is[low]!.x - was[low]!.x, is[low]!.z - was[low]!.z) / dt);
      }
      was = is;
    }
    slips.sort((a, b) => a - b);
    const median = slips[slips.length >> 1]!;
    console.log(`${id} at ${speed} m/s: ${f.playing.clip}, rate ${f.playing.rate.toFixed(2)}, planted foot ${median.toFixed(2)} m/s (${slips.length} looks)`);
    expect(slips.length).toBeGreaterThan(15);
    expect(median / speed).toBeLessThan(0.2);
  });

  it('change from walk to run to sprint without a stumble: the feet keep alternating', async () => {
    const { f, draw } = await stage('teen_player');
    let v = 0;
    let gap = 0;
    let longest = 0;
    let side = 0;
    for (let i = 0; i < 300; i++) {
      v = Math.min(5.8, v + 0.04);
      f.move(v);
      f.update(1 / 60);
      draw();
      const d = joint(f, 'L_Foot').z - joint(f, 'R_Foot').z;
      gap += 1 / 60;
      if (Math.abs(d) > 0.12 && Math.sign(d) !== side) {
        side = Math.sign(d);
        if (i > 60) longest = Math.max(longest, gap);
        gap = 0;
      }
    }
    expect(f.gait).toBe('sprint');
    expect(longest).toBeLessThan(0.75);
  });
});

describe('head', () => {
  const facing = (f: Figure): number => {
    const eyes = joint(f, 'LEye').add(joint(f, 'REye')).multiplyScalar(0.5);
    const d = eyes.sub(joint(f, 'Head'));
    return Math.atan2(-d.x, -d.z);
  };
  it('turns to somebody on the left, stays there, and comes back', async () => {
    // against a twin who does not look, because the clip moves the head as well
    const looks = await stage('teen_mo');
    const twin = await stage('teen_mo');
    for (const s of [looks, twin]) s.f.play('idle', { at: 0 });
    const by = (): number => {
      const d = facing(looks.f) - facing(twin.f);
      return Math.atan2(Math.sin(d), Math.cos(d));
    };
    const run = (target: { x: number; y: number; z: number } | null, seconds: number): void => {
      for (let i = 0; i < seconds * 60; i++) {
        looks.f.lookAt(target);
        for (const s of [looks, twin]) {
          s.f.update(1 / 60);
          s.draw();
        }
      }
    };
    run({ x: -2, y: 1.67, z: -2 }, 3); // north-west: left of somebody facing north
    expect(by()).toBeCloseTo(Math.PI / 4, 1);
    run({ x: -2, y: 1.67, z: -2 }, 3);
    expect(by()).toBeCloseTo(Math.PI / 4, 1);
    run({ x: 2, y: 1.67, z: -2 }, 3);
    expect(by()).toBeCloseTo(-Math.PI / 4, 1);
    run(null, 3);
    expect(Math.abs(by())).toBeLessThan(0.02);
  });
});

describe('manner', () => {
  it('turns round to the player to talk, with steps, and back again', async () => {
    const { f, draw } = await stage('man_vest');
    const m = new Manner(f, 0);
    const behind = { x: 0, y: 0, z: 2 };
    const run = (seconds: number, talking: boolean): void => {
      for (let i = 0; i < seconds * 60; i++) {
        m.update(1 / 60, behind, talking);
        draw();
      }
    };
    run(0.5, false);
    expect(f.root.rotation.y).toBe(0);
    run(4, true);
    expect(Math.abs(Math.cos(f.root.rotation.y) + 1)).toBeLessThan(0.01);
    expect(f.playing.clip).toBe('talk');
    run(5, false);
    expect(Math.cos(f.root.rotation.y)).toBeCloseTo(1, 2);
    expect(f.playing.clip).toMatch(/^idle/);
  });
});

describe('drawing', () => {
  it('nothing is drawn or moved out of sight, and each figure has its soft shadow', async () => {
    const { library, f, scene, camera } = await stage('teen_kira');
    f.update(0.02);
    library.beforeDraw(scene, camera);
    expect(library.stats).toMatchObject({ near: 1, far: 0, posed: 1 });
    expect(library.shadows.mesh.count).toBeGreaterThanOrEqual(1);
    camera.position.set(0, 1.6, -30);
    camera.lookAt(0, 1.6, -60); // away from it
    camera.updateMatrixWorld();
    library.beforeDraw(scene, camera);
    expect(library.stats).toMatchObject({ near: 0, far: 0, posed: 0 });
    expect(f.root.children.length).toBe(0);
    expect(library.shadows.mesh.count).toBe(0);
  });

  it('a figure at the wheel has no shadow on the road and no bag', async () => {
    const { library, f, scene, camera } = await stage('teen_juno');
    const model = asPersonModel(f);
    model.setMotion('drive');
    model.update(0.3);
    library.beforeDraw(scene, camera);
    expect(f.playing.clip).toBe('drive');
    expect(library.shadows.mesh.count).toBe(0);
    let bag = false;
    f.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m?.name === 'gear' && o.visible) bag = true;
    });
    expect(bag).toBe(false);
  });
});
