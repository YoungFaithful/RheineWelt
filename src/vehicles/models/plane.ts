// A small single-engine plane with its wing on top, made here: cabin with doors, struts, nose wheel, two-blade propeller.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import type { Car } from '../../player/car';
import { PLANE, type Plane } from '../air/plane';
import { MAT, Sketch, groundShadow, paint } from '../sketch';
import { drawn, type VehicleView } from '../view';

export function planeView(): VehicleView {
  const [white, blue] = [paint(0xf0ede2, 0.2), paint(0x1f4e8c, 0.2)];
  const w = PLANE.wing;
  const s = new Sketch();
  // cowling, lower half of the cabin (for the pilot's seat an open tub), tail
  if (isOn('airCockpits')) {
    for (const x of [-1, 1]) {
      s.slab(white, [[-1.3, 1.42], [1.1, 1.42], [1.1, 0.62], [-1.3, 0.6]], 0.05, x * 0.505, 0.01)
        .slab(blue, [[-1.3, 1.02], [-1.3, 1.158], [1.05, 1.18], [1.05, 1.04]], 0.015, x * 0.536);
    }
    s.slab(white, [[-2.45, 0.86], [-2.5, 1.3], [-1.35, 1.42], [-1.25, 1.42], [-1.25, 0.6], [-1.5, 0.6]], 1.06, 0, 0.12)
      .box(white, [1.0, 0.06, 2.4], [0, 0.63, -0.1])
      .box(white, [1.0, 0.8, 0.05], [0, 1.02, 1.07])
      .slab(blue, [[-2.3, 1.02], [-2.3, 1.14], [-1.27, 1.158], [-1.27, 1.02]], 1.085, 0, 0.01);
  } else {
    s.slab(white, [[-2.45, 0.86], [-2.5, 1.3], [-1.35, 1.42], [-1.2, 1.42], [1.1, 1.42], [1.1, 0.62], [-1.5, 0.6]], 1.06, 0, 0.12)
      .slab(blue, [[-2.3, 1.02], [-2.3, 1.14], [1.05, 1.18], [1.05, 1.04]], 1.085, 0, 0.01);
  }
  s.tube(white, [0, 1.12, 0.95], [0, 1.4, 4.9], 0.5, 14, 0.14)
    .ball(white, [0.36, 0.33, 0.2], [0, 1.1, -2.48], undefined, 18)
    .box(MAT.black, [0.62, 0.12, 0.05], [0, 0.94, -2.55], undefined, 0.02)
    // glass all round, roof posts
    .slab(MAT.glass, [[-1.28, 1.4], [-0.72, w - 0.06], [0.75, w - 0.06], [1.25, 1.45]], 1.0, 0, 0.03)
    .slab(white, [[0.62, 1.4], [0.7, w - 0.02], [1.0, w - 0.06], [2.2, 1.5], [1.1, 1.3]], 0.86, 0, 0.1)
    .box(MAT.interior, [0.98, 0.05, 1.9], [0, 0.72, -0.2], undefined, 0.02)
    .box(MAT.black, [0.92, 0.26, 0.14], [0, 1.38, -1.12], [-0.2, 0, 0], 0.04);
  // the wing in one piece, with a little lift towards the tips
  for (const x of [-1, 1]) {
    s.box(white, [PLANE.span, 0.13, 1.35], [(x * PLANE.span) / 2, w + 0.1, -0.2], [0, 0, x * 0.025], 0.05)
      .box(blue, [0.55, 0.135, 1.36], [x * (PLANE.span - 0.3), w + 0.22, -0.2], [0, 0, x * 0.025], 0.05)
      .pipe(white, [[x * 0.52, 0.74, -0.15], [x * 2.5, w + 0.08, -0.25]], 0.035)
      .pipe(white, [[x * 0.5, 1.4, -1.24], [x * 0.48, w, -0.7]], 0.028)
      .box(MAT.seat, [0.42, 0.12, 0.44], [x * 0.25, 0.82, -0.38], undefined, 0.04)
      .box(MAT.seat, [0.4, 0.62, 0.1], [x * 0.25, 1.14, -0.12], [-0.12, 0, 0], 0.04)
      .tube(MAT.black, [x * 0.25 - 0.13, 1.2, -0.88], [x * 0.25 + 0.13, 1.2, -0.88], 0.014)
      // the main wheels on their spring legs
      .pipe(MAT.dullSteel, [[x * 0.4, 0.66, 0.45], [x * 0.85, 0.36, 0.5], [x * 1.05, 0.22, 0.5]], 0.035)
      .add(MAT.black, new THREE.TorusGeometry(0.15, 0.07, 10, 20).rotateY(Math.PI / 2), [x * 1.08, 0.22, 0.5])
      .ball(white, [0.12, 0.14, 0.36], [x * 1.08, 0.33, 0.52], undefined, 14)
      .box(white, [1.55, 0.06, 0.75], [x * 0.82, 1.46, 4.55], undefined, 0.03);
  }
  s.pipe(MAT.dullSteel, [[0, 0.72, -1.85], [0, 0.24, -1.95]], 0.035)
    .add(MAT.black, new THREE.TorusGeometry(0.13, 0.06, 10, 20).rotateY(Math.PI / 2), [0, 0.19, -1.95])
    .ball(white, [0.1, 0.13, 0.32], [0, 0.28, -1.93], undefined, 14)
    .slab(white, [[3.6, 1.5], [4.55, 2.7], [5.05, 2.7], [5.12, 1.35], [4.6, 1.3]], 0.08, 0, 0.02)
    .slab(blue, [[4.32, 2.4], [4.55, 2.71], [5.06, 2.71], [5.075, 2.4]], 0.085, 0, 0.01)
    .ball(MAT.lampRed, [0.04, 0.05, 0.04], [0, 2.74, 4.85])
    .ball(MAT.lampWhite, [0.08, 0.08, 0.04], [0, 0.98, -2.6]);
  const body = s.build('plane');

  const blades = new Sketch().ball(blue, [0.13, 0.13, 0.22], [0, 0, 0], undefined, 16);
  for (const y of [-1, 1]) blades.box(MAT.black, [0.12, 0.82, 0.03], [0, y * 0.45, 0], [0, 0.35 * y, 0], 0.01).box(MAT.white, [0.121, 0.1, 0.032], [0, y * 0.84, 0], [0, 0.35 * y, 0]);
  const prop = blades.build('propeller');
  prop.position.set(0, 1.12, -2.74);
  const blur = new THREE.MeshBasicMaterial({ color: 0x20242a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.9, 36), blur);
  disc.position.copy(prop.position);
  disc.userData.shadow = 'none';
  body.add(prop, disc);
  const ground = new THREE.Group();
  ground.add(groundShadow(9, 7));
  return drawn(
    { body, shadow: ground },
    {
      leanHeight: 0,
      animate(car: Car, dt: number) {
        const p = car as Plane;
        prop.rotation.z += p.prop * (14 + 12 * p.lever) * dt;
        blur.opacity = THREE.MathUtils.clamp((p.prop - 0.3) * 0.32, 0, 0.18);
        ground.quaternion.copy(body.parent!.quaternion).invert();
        ground.position.set(0, -p.height, 0).applyQuaternion(ground.quaternion);
        ground.visible = p.height < 40;
      },
    },
  );
}
