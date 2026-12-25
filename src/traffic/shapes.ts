// Vehicles of the traffic that are not in the vehicle pack: the player's own shapes made in code, in the form the pack's
// files have (named wheels, lamps marked with `night`), and a plain one for the distance.
import * as THREE from 'three';
import { HAULAGE_SHAPES } from '../vehicles/models/haulage';
import { lorryView } from '../vehicles/models/heavy';
import { mopedView, motorbikeView } from '../vehicles/models/two-wheels';
import { CarLens } from '../vehicles/paint';
import { MORE_PROFILES } from '../vehicles/profiles';
import { MAT, Sketch, paint } from '../vehicles/sketch';
import type { VehicleView } from '../vehicles/view';

export interface Levels {
  near: THREE.Object3D;
  far: THREE.Object3D;
  /** The same without the one who rides it. */
  bare?: THREE.Object3D;
}

const lamp = (m: THREE.MeshStandardMaterial, night: string): THREE.MeshStandardMaterial => {
  const own = m.clone();
  own.userData = { ...own.userData, night, nightIntensity: 1.6 };
  return own;
};

/** Head and tail lamps of its own for this view, the red glass as brake light, and the shadow under it by its name. */
function nightLamps(view: VehicleView): [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] {
  const [head, tail] = [lamp(MAT.lampWhite, 'head'), lamp(MAT.lampRed, 'tail')];
  view.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.material === MAT.lampWhite) mesh.material = head;
    else if (mesh.material === MAT.lampRed) mesh.material = tail;
    else if (mesh.material instanceof CarLens && mesh.material.color.equals(MAT.lampRed.color)) mesh.material = lamp(mesh.material, 'brake'); // the one red glass of its own
    else if (mesh.material instanceof THREE.MeshBasicMaterial) {
      mesh.material = mesh.material.clone();
      mesh.material.name = 'contact_shadow';
    }
  });
  return [head, tail];
}

function lorry(): Levels {
  const view = lorryView();
  const [head, tail] = nightLamps(view);
  const { wheels, wheelRadius } = MORE_PROFILES.lorry;
  view.wheels.forEach((w, i) => {
    const at = wheels[i]!;
    w.position.set(at.x, wheelRadius, at.z);
    w.name = `wheel_${at.z < 0 ? 'f' : 'r'}${at.x < 0 ? 'l' : 'r'}`;
  });
  const col = paint(0x2f5f86, 0.1);
  const far = new Sketch()
    .box(col, [2.2, 1.5, 1.7], [0, 1.77, -2.9])
    .box(MAT.black, [2.1, 0.75, 0.04], [0, 2.05, -3.76])
    .box(MAT.white, [2.4, 2.3, 5.45], [0, 2.2, 1.02])
    .box(MAT.black, [2.1, 0.55, 7.1], [0, 0.72, 0])
    .box(head, [1.9, 0.14, 0.04], [0, 0.85, -3.77])
    .box(tail, [2.1, 0.12, 0.04], [0, 0.72, 3.77]);
  for (const { x, z } of wheels) far.box(MAT.rubber, [0.26, 0.84, 0.84], [x, 0.42, z]);
  return { near: view.root, far: far.build('lorry.far') };
}

const jacket = new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.75 });
const jeans = new THREE.MeshStandardMaterial({ color: 0x34435c, roughness: 0.9 });
const visor = new THREE.MeshStandardMaterial({ color: 0x0c0e11, roughness: 0.15 });

type At = [number, number, number];
interface Seat {
  hip: At;
  /** Right hand and right foot. */
  grip: At;
  peg: At;
  /** Metres the shoulders are before the hip. */
  lean: number;
}
/** Somebody in jacket and helmet; the helmet has the colour of the machine. */
function rider({ hip, grip, peg, lean }: Seat, plain: boolean): Sketch {
  const sides = plain ? 5 : 10;
  const neck: At = [0, hip[1] + 0.5, hip[2] - lean];
  const s = new Sketch()
    .tube(jacket, hip, neck, 0.15, sides, 0.17)
    .ball(paint(0x808080, 0.1), [0.135, 0.15, 0.155], [0, neck[1] + 0.2, neck[2] - 0.04], [0, 0, 0], plain ? 6 : 18)
    .box(visor, [0.2, 0.09, 0.04], [0, neck[1] + 0.21, neck[2] - 0.18]);
  for (const x of [-1, 1]) {
    const knee: At = [x * 0.19, (hip[1] + peg[1]) / 2 + 0.12, Math.min(hip[2], peg[2]) - 0.17];
    const elbow: At = [x * 0.3, (neck[1] + grip[1]) / 2 - 0.08, (neck[2] + grip[2]) / 2 + 0.06];
    s.tube(jeans, [x * 0.09, hip[1] - 0.02, hip[2]], knee, 0.06, sides, 0.075)
      .tube(jeans, knee, [x * peg[0], peg[1] + 0.06, peg[2]], 0.045, sides, 0.055)
      .box(visor, [0.09, 0.08, 0.26], [x * peg[0], peg[1] + 0.03, peg[2] - 0.05])
      .tube(jacket, [x * 0.17, neck[1] - 0.06, neck[2]], elbow, 0.045, sides, 0.055)
      .tube(jacket, elbow, [x * grip[0], grip[1], grip[2]], 0.035, sides, 0.045);
  }
  return s;
}

function twoWheeler(view: VehicleView, seat: Seat, [zf, zr]: [number, number], r: number): Levels {
  const [head, tail] = nightLamps(view);
  // the wheels hang in the fork and in the frame: whatever has its middle at an axle
  view.root.updateMatrixWorld(true);
  const at = new THREE.Vector3();
  for (const [name, z] of [['wheel_fl', zf], ['wheel_rl', zr]] as const) {
    let found = false;
    view.root.traverse((o) => {
      if (found || at.setFromMatrixPosition(o.matrixWorld).distanceTo(new THREE.Vector3(0, r, z)) > 0.01) return;
      if (view.wheels.includes(o) || o.children.some((c) => at.setFromMatrixPosition(c.matrixWorld).distanceTo(new THREE.Vector3(0, r, z)) > 0.05)) return;
      [o.name, found] = [name, true];
    });
  }
  const near = new THREE.Group();
  near.add(view.root.clone(true), rider(seat, false).build('rider'));
  near.getObjectByName('leg')?.removeFromParent(); // the stand is up while it drives
  const far = rider(seat, true)
    .box(paint(0x808080, 0.1), [0.18, 0.28, 0.75], [0, 0.65, 0.05])
    .box(MAT.black, [0.2, 0.3, 0.5], [0, 0.4, 0])
    .box(head, [0.13, 0.12, 0.04], [0, 0.78, zf + 0.02])
    .box(tail, [0.12, 0.07, 0.04], [0, 0.6, zr + 0.28]);
  for (const z of [zf, zr]) far.box(MAT.rubber, [0.08, r * 1.7, r * 1.7], [0, r, z]);
  return { near, far: far.build('two.far'), bare: view.root };
}

const MADE: Readonly<Record<string, () => Levels>> = {
  ...HAULAGE_SHAPES,
  lorry,
  moped: () => twoWheeler(mopedView(false), { hip: [0, 0.9, 0.35], grip: [0.28, 0.97, -0.3], peg: [0.17, 0.27, 0.02], lean: 0.12 }, [-0.6, 0.57], 0.28),
  motorbike: () => twoWheeler(motorbikeView(), { hip: [0, 0.92, 0.32], grip: [0.32, 1.0, -0.34], peg: [0.2, 0.32, 0.15], lean: 0.22 }, [-0.72, 0.7], 0.31),
};
const made = new Map<string, Levels>();

/** Null: no such shape. */
export function shapeOf(id: string): Levels | null {
  const make = MADE[id];
  if (!make) return null;
  if (!made.has(id)) made.set(id, make());
  return made.get(id)!;
}
