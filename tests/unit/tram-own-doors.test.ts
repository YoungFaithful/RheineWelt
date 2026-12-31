// Every kind of tram keeps its own doors: the leaves and lit buttons made for the U car are drawn on no other body.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, expect, it, vi } from 'vitest';

vi.stubGlobal('location', { search: '?on=tramModels,railBodies' });
const { SHAPES, StockView } = await import('../../src/traffic/stock/view');
const { part } = await import('../../src/traffic/stock/parts');
const { DOORS, doorsOf } = await import('../../src/traffic/stock/tram-doors');
const { doorShape, takeTrams, tramFile, tramLevel, tramShape } = await import('../../src/traffic/stock/tram-models');
type Id = keyof typeof SHAPES;

const EYE = new THREE.Vector3(12, 1.7, 0);
const FINE = (Object.keys(SHAPES) as Id[]).filter((id) => /^(low|new|old|u)_/.test(id));

beforeAll(async () => {
  for (const name of ['trams', 'lightrail']) {
    const bytes = readFileSync(`public/models/vehicles/${name}.glb`);
    const file = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer, '');
    takeTrams(file.scene, (file.asset.extras as { seats: Parameters<typeof takeTrams>[1] }).seats);
  }
});

/** Pieces of the U car's door set on one body near by, and whether the body itself is drawn. */
function drawn(id: Id, within = false): { leaves: number; rings: number; body: number } {
  const view = new StockView(new THREE.Scene());
  const camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 2000);
  camera.position.copy(EYE);
  camera.lookAt(0, 1, 0);
  const p = Object.assign(part(id), { within });
  view.update([{ id: 1, parts: [p], braking: false, display: 'x' }], camera);
  const count = (...g: (THREE.BufferGeometry | undefined)[]): number => (view.group.children as THREE.InstancedMesh[]).filter((m) => g.includes(m.geometry)).reduce((n, m) => n + m.count, 0);
  return { leaves: count(doorShape('wing_a')!.paint, doorShape('wing_b')!.paint), rings: count(doorShape('ring')!.lamp), body: count(tramShape(tramFile(p), 'near').paint) };
}

it('puts the doors of the U car on the U car only', () => {
  const [leaves, rings] = [2 * 2 * DOORS.length, 2 * 2 * DOORS.length];
  const got = Object.fromEntries(FINE.map((id) => [id, drawn(id)]));
  expect(got).toEqual(Object.fromEntries(FINE.map((id) => [id, id.startsWith('u_') ? { leaves, rings, body: 1 } : { leaves: 0, rings: 0, body: 1 }])));
  // from inside only the rings, and those only in the U car
  expect(FINE.filter((id) => drawn(id, true).rings > 0)).toEqual(['u_front', 'u_rear']);
  expect(FINE.filter((id) => doorsOf(part(id)).length > 0)).toEqual(['u_front', 'u_rear']);
});

it('leaves the other trams the doors that are a part of their own body', () => {
  // where a leaf of the U car would stand, 1 m over the rail, the side of these bodies is closed without it
  const ray = new THREE.Raycaster();
  for (const id of FINE.filter((k) => !k.startsWith('u_'))) {
    expect(tramLevel(part(id), EYE)).toBe('near');
    const shape = tramShape(id, 'near');
    const body = [shape.paint!, shape.glass!].map((g) => new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
    let open = 0;
    shape.paint!.computeBoundingBox();
    const { min, max } = shape.paint!.boundingBox!;
    for (let z = min.z + 1.6; z < max.z - 1.6; z += 0.1) for (const side of [1, -1]) {
      ray.set(new THREE.Vector3(3 * side, 1.1, z), new THREE.Vector3(-side, 0, 0));
      if (!ray.intersectObjects(body).some((h) => Math.abs(h.point.x) > 0.95)) open++;
    }
    expect(open, id).toBe(0);
  }
});
