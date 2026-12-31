// The bins beside the front doors: from a fitting of the wall to things a car knocks over.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { TileCollision } from '../../src/core/types';
import { Car } from '../../src/player/car';
import { Knocks, type Pose } from '../../src/player/knock';
import { FIXED_DT, Physics, initPhysics } from '../../src/player/physics';
import type { CarCatalogue, StreetCatalogue } from '../../src/world/dressing/catalogue';
import { doorBins, kindOfLid } from '../../src/world/dressing/door-bins';
import { collisionOf } from '../../src/world/dressing/plan';
import { worldDir } from './helpers';

beforeAll(initPhysics);

const kit = JSON.parse(readFileSync('public/models/street/street.json', 'utf8')) as StreetCatalogue;
const LID = { rest: [0.24, 0.25, 0.26], paper: [0.12, 0.26, 0.52], yellow: [0.85, 0.7, 0.1], bio: [0.36, 0.23, 0.14] } as const;

/** As the houses make it: each at the wall, turned by `yaw`, its lid in the second tint. */
function fitting(list: { x: number; y?: number; z: number; yaw: number; lid: readonly [number, number, number]; hidden?: boolean }[]): THREE.InstancedMesh {
  const g = new THREE.BufferGeometry();
  const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial(), list.length);
  const tint = new Float32Array(list.length * 4);
  list.forEach((b, i) => {
    mesh.setMatrixAt(i, b.hidden ? new THREE.Matrix4().makeScale(0, 0, 0) : new THREE.Matrix4().makeRotationY(b.yaw).setPosition(b.x, b.y ?? 0, b.z));
    const c = new THREE.Color().setRGB(...b.lid, THREE.SRGBColorSpace);
    tint.set([c.r, c.g, c.b, 1], i * 4);
  });
  g.setAttribute('iTint2', new THREE.InstancedBufferAttribute(tint, 4));
  return mesh;
}

describe('bins at the doors', () => {
  it('stand out from the wall with their backs to it, of the kind their lid shows', () => {
    const [a, b] = doorBins([fitting([{ x: 10, y: 3, z: 20, yaw: 0, lid: LID.paper }, { x: 30, z: 20, yaw: Math.PI / 2, lid: LID.bio }])]);
    expect(a).toMatchObject({ model: 'wheelie-paper', x: 10, y: 3 });
    expect(a!.z).toBeCloseTo(20.41, 2);
    expect(b).toMatchObject({ model: 'wheelie-bio' });
    expect(b!.x).toBeCloseTo(30.41, 2);
    // the front of a model of the kit is −z
    for (const [o, x, z] of [[a!, 0, 1], [b!, 1, 0]] as const) {
      const front = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), o.rotation);
      expect(front.x).toBeCloseTo(x, 5);
      expect(front.z).toBeCloseTo(z, 5);
    }
    for (const [kind, c] of Object.entries(LID)) expect(kindOfLid(new THREE.Color().setRGB(...(c as [number, number, number]), THREE.SRGBColorSpace))).toBe(kind);
  });

  it('are left out where a pass has hidden them, or where the kit has put one', () => {
    const mesh = fitting([{ x: 0, z: 0, yaw: 0, lid: LID.rest, hidden: true }, { x: 5, z: 0, yaw: 0, lid: LID.rest }, { x: 9, z: 0, yaw: 0, lid: LID.rest }]);
    expect(doorBins([mesh], [{ model: 'wheelie-bio', x: 5.2, z: 0.5 }, { model: 'bench-wood', x: 9, z: 0.4 }]).map((o) => o.x)).toEqual([9]);
  });

  it('fall when a car comes, and hold it at walking pace', () => {
    const drive = (v: number): { up: number; way: number; car: number } => {
      const objects = collisionOf({ objects: doorBins([fitting([{ x: 0.2, z: 94, yaw: 0, lid: LID.yellow }])]), cars: [] }, kit, { models: {} } as unknown as CarCatalogue);
      expect(objects).toMatchObject([{ light: true, knock: 'loose' }]);
      const tile: TileCollision = { id: 't', x0: -250, z0: -250, size: 500, samples: 251, heights: new Float32Array(251 * 251), buildingVertices: null, buildingIndices: null, objects };
      const physics = new Physics();
      physics.addTile(tile);
      let pose: Pose | null = null;
      physics.onStep = new Knocks(physics, (_, p) => (pose = { position: { ...p.position }, rotation: { ...p.rotation } }));
      const car = new Car(physics, () => 0, 0, 100, 0);
      const run = (seconds: number, each?: () => void): void => {
        for (let i = 0; i < seconds / FIXED_DT; i++) {
          each?.();
          car.fixedUpdate({ throttle: 0, steer: 0, handbrake: false }, FIXED_DT);
          physics.step();
          car.afterStep(FIXED_DT);
        }
      };
      run(1);
      run(Math.min(3, 9 / v), () => car.body.setLinvel({ x: 0, y: car.body.linvel().y, z: -v }, true));
      run(4);
      const p = pose as Pose | null;
      return { up: p ? 1 - 2 * (p.rotation.x ** 2 + p.rotation.z ** 2) : 1, way: p ? Math.hypot(p.position.x - 0.2, p.position.z - 94.41) : 0, car: car.body.translation().z };
    };
    expect(drive(1)).toMatchObject({ up: 1, way: 0 });
    expect(drive(8).way).toBeGreaterThan(1);
  });

  const dir = join(worldDir(), 'houses');
  it.skipIf(!existsSync(join(dir, '0_-2', 'instances.bin')))('become things one by one in the real tiles', () => {
    for (const id of ['0_-1', '0_-2', '1_-1', '1_-2']) {
      const index = JSON.parse(readFileSync(join(dir, id, 'index.json'), 'utf8')) as { recordBytes: number; chunks: Record<string, { parts: [string, number, number][] }> };
      const file = readFileSync(join(dir, id, 'instances.bin'));
      const list: Parameters<typeof fitting>[0] = [];
      for (const c of Object.values(index.chunks)) for (const [part, from, n] of c.parts) {
        if (part !== 'bin') continue;
        for (let i = from; i < from + n; i++) {
          const o = i * index.recordBytes;
          list.push({ x: file.readFloatLE(o), y: file.readFloatLE(o + 4), z: file.readFloatLE(o + 8), yaw: file.readInt16LE(o + 12) / 1e4, lid: [file[o + 28]! / 255, file[o + 29]! / 255, file[o + 30]! / 255] });
        }
      }
      const made = doorBins([fitting(list)]);
      expect(made.length).toBeGreaterThan(list.length * 0.95);
      expect(new Set(made.map((o) => o.id)).size).toBe(made.length);
      expect(new Set(made.map((o) => o.model)).size).toBe(4);
    }
  });
});
