import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CarLamps, lampsOn } from '../../src/world/night/car-lamps';
import { headlightShader } from '../../src/world/night/headlight';
import { lampOn } from '../../src/world/night/dark';
import { unlit } from '../../src/world/night/unlit';
import { lampSpots } from '../../src/world/night/lamp-spots';
import { Models } from '../../src/core/models';
import { KINDS } from '../../src/vehicles/kinds';

/** Those whose shape is made in code. */
const IN_CODE = ['suv_turbo', 'gt_track', 'saloon_80s', 'saloon_diesel', 'mini_retro', 'hatch_turbo', 'roadster', 'rally_awd', 'coupe_v6', 'muscle_v8', 'coupe_six', 'coupe_biturbo', 'saloon_v8', 'wedge_v10', 'hatch_2000', 'saloon_1997', 'lorry', 'tipper', 'bus'];

describe('lamps of a vehicle', () => {
  const box = (name: string, at: [number, number, number], size: [number, number, number]): THREE.Mesh => {
    const m = new THREE.MeshStandardMaterial();
    m.userData.night = name;
    return new THREE.Mesh(new THREE.BoxGeometry(...size).translate(...at), m);
  };

  it('are read from the materials of a file, just outside the glass', () => {
    const car = new THREE.Group();
    car.add(box('head', [-0.65, 0.7, -1.9], [0.2, 0.1, 0.2]), box('head', [0.65, 0.7, -1.9], [0.2, 0.1, 0.2]));
    car.add(box('brake', [-0.65, 0.9, 1.65], [0.12, 0.18, 0.2]), box('brake', [0.65, 0.9, 1.65], [0.12, 0.18, 0.2]), box('brake', [0, 1.4, 1.5], [0.2, 0.02, 0.02]));
    car.add(box('ind_l', [-0.8, 0.7, -1.7], [0.1, 0.1, 0.1]));
    const s = lampSpots(car)!;
    expect(s.front.map((p) => p.x.toFixed(2))).toEqual(['-0.65', '0.65']);
    expect(s.front[0]!.z).toBeCloseTo(-2.03);
    expect(s.rear).toHaveLength(2); // the third brake lamp in the middle does not count
    expect(s.rear[1]!.z).toBeCloseTo(1.78);
    expect(s.rear[1]!.y).toBeCloseTo(0.9);
    // the place goes with its mesh when that one moves
    const { mesh, at } = s.on.get(s.rear[1]!)!;
    mesh.position.x = 3;
    mesh.updateMatrixWorld();
    expect(at.clone().applyMatrix4(mesh.matrixWorld).x).toBeCloseTo(3.65);
  });

  it('nothing found: null', () => {
    expect(lampSpots(new THREE.Group())).toBeNull();
  });

  it.each(IN_CODE)('%s, made in code, has two in front and two behind, on its ends', (id) => {
    const kind = KINDS.get(id)!;
    const halfLength = kind.profile.frame?.half.z ?? 2;
    const s = lampSpots(kind.view(new Models()).root)!;
    expect(s.front).toHaveLength(2);
    expect(s.rear).toHaveLength(2);
    expect(-s.front[0]!.z).toBeGreaterThan(halfLength - 1);
    // the bus's second body only takes its place when it is drawn
    if (id !== 'bus') expect(s.rear[0]!.z).toBeGreaterThan(halfLength - 1);
  });
});

describe('the beam in a lit shader', () => {
  it('finds its places in the shaders of three.js and hands over shared values', () => {
    for (const lib of ['standard', 'lambert', 'phong'] as const) {
      const make = () => ({ uniforms: {} as Record<string, unknown>, fragmentShader: THREE.ShaderLib[lib].fragmentShader });
      const [a, b] = [make(), make()];
      headlightShader(a as never);
      headlightShader(b as never);
      expect(a.fragmentShader).toContain('uniform vec3 hlAt');
      expect(a.fragmentShader.indexOf('hlPower')).toBeLessThan(a.fragmentShader.indexOf('#include <lights_fragment_maps>'));
      expect(a.fragmentShader).toContain('hlPower');
      expect(a.uniforms.hlLight).toBe(b.uniforms.hlLight);
    }
  });
});

describe('marks that shine by themselves', () => {
  it('keep their colour by day; at night darker by the longer exposure, and richer when asked', () => {
    const [base, out] = [new THREE.Color(0xff3fa0), new THREE.Color()];
    unlit(out, base, 1.3);
    expect(out.equals(base)).toBe(true);
    lampsOn.value = true;
    unlit(out, base);
    expect(out.r).toBeCloseTo(base.r / 1.75);
    const share = out.g / out.r;
    unlit(out, base, 1.3);
    lampsOn.value = false;
    expect(out.g / out.r).toBeLessThan(share);
  });
});

describe('lamps of other vehicles', () => {
  const spots = { front: [new THREE.Vector3(-0.6, 0.7, -2), new THREE.Vector3(0.6, 0.7, -2)], rear: [new THREE.Vector3(-0.6, 0.9, 1.8), new THREE.Vector3(0.6, 0.9, 1.8)], on: new Map() };
  /** One car at the origin that looks north (−z), seen from (0, z). */
  const seen = (night: boolean, braking: boolean, z: number) => {
    lampsOn.value = night;
    const lamps = new CarLamps(new THREE.Scene(), 4);
    lamps.begin();
    lamps.add(new THREE.Matrix4(), spots, braking, { x: 0, z });
    lamps.end();
    lampsOn.value = false;
    const [points, beams] = lamps.group.children as [THREE.Points, THREE.InstancedMesh];
    const [at, colour] = [points.geometry.getAttribute('position'), points.geometry.getAttribute('color')];
    return { glows: points.visible ? points.geometry.drawRange.count : 0, beams: beams.count, z: at.getZ(0), red: colour.getX(0), green: colour.getY(0) };
  };

  it('by day only a faint glow on the brake lamps, seen from behind', () => {
    expect(seen(false, false, 20)).toMatchObject({ glows: 0, beams: 0 });
    expect(seen(false, true, -20)).toMatchObject({ glows: 0, beams: 0 });
    const brake = seen(false, true, 20);
    expect(brake).toMatchObject({ glows: 2, beams: 0 });
    expect(brake.z).toBeCloseTo(1.8);
    expect(brake.red).toBeLessThan(0.3);
  });

  it('at night white from the front, red from behind, and light on the road', () => {
    const front = seen(true, false, -20);
    expect(front).toMatchObject({ glows: 2, beams: 1 });
    expect(front.green).toBeGreaterThan(1);
    const rear = seen(true, false, 20);
    expect(rear.z).toBeCloseTo(1.8);
    expect(rear.green).toBeLessThan(0.1);
    expect(seen(true, true, 20).red).toBeGreaterThan(rear.red * 2);
    expect(seen(true, false, 200)).toMatchObject({ glows: 2, beams: 0 });
  });
});

describe('lamps in the dusk', () => {
  it('each has its own moment: none in the first trace of dark, all on by half of the way, and none jumps', () => {
    const seeds = Array.from({ length: 50 }, (_, i) => i / 49);
    const on = (now: number) => seeds.map((s) => lampOn(s, now));
    expect(Math.max(...on(0), ...on(0.001))).toBe(0);
    expect(Math.min(...on(0.5))).toBe(1);
    let last = 0;
    for (let n = 0; n <= 0.5; n += 0.005) {
      const lit = on(n).reduce((a, b) => a + b, 0) / seeds.length;
      expect(lit - last).toBeGreaterThanOrEqual(0);
      expect(lit - last).toBeLessThan(0.03);
      last = lit;
    }
  });
});
