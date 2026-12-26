// The first helicopter, of a few simple bodies: glass cabin, tail boom, two-blade rotor, skids.
import * as THREE from 'three';
import { MAT, Sketch, paint } from '../../sketch';
import type { VehicleView } from '../../view';
import { flying } from './moving';

export function plainHelicopterView(): VehicleView {
  const col = paint(0xb8321f, 0.2);
  const s = new Sketch();
  // cabin: floor, back wall and roof solid, the bubble glass
  s.ball(col, [0.72, 0.42, 1.25], [0, 0.72, -0.5], undefined, 26)
    .box(MAT.interior, [1.15, 0.05, 1.5], [0, 0.72, -0.75], undefined, 0.02)
    .add(MAT.glass, new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(0.7, 0.98, 1.22), [0, 0.8, -0.55])
    .slab(col, [[-0.25, 1.82], [0.1, 1.86], [0.75, 1.62], [1.25, 1.35], [1.25, 0.95], [0.6, 0.55], [0.0, 0.6], [-0.05, 1.5]], 1.12, 0, 0.12)
    .box(col, [0.05, 0.06, 1.35], [0, 1.72, -0.68], [0.42, 0, 0], 0.02);
  for (const x of [-1, 1]) {
    s.pipe(col, [[x * 0.67, 0.85, -0.55], [x * 0.62, 1.35, -0.42], [x * 0.4, 1.74, -0.25]], 0.025)
      .box(MAT.seat, [0.46, 0.12, 0.46], [x * 0.33, 0.78, -0.78], undefined, 0.04)
      .box(MAT.seat, [0.44, 0.68, 0.1], [x * 0.33, 1.12, -0.5], [-0.12, 0, 0], 0.04)
      // skids
      .pipe(MAT.dullSteel, [[x * 1.0, 0.2, -1.65], [x * 1.0, 0.05, -1.4], [x * 1.0, 0.045, 1.2], [x * 1.0, 0.045, 1.45]], 0.035)
      .pipe(MAT.dullSteel, [[x * 1.0, 0.05, -0.95], [x * 0.75, 0.34, -0.95], [x * 0.35, 0.46, -0.95]], 0.028)
      .pipe(MAT.dullSteel, [[x * 1.0, 0.05, 0.75], [x * 0.75, 0.34, 0.75], [x * 0.35, 0.56, 0.75]], 0.028);
  }
  // dashboard, stick
  s.box(MAT.black, [0.5, 0.34, 0.14], [0, 1.0, -1.38], [-0.25, 0, 0], 0.04).tube(MAT.black, [-0.33, 0.75, -1.12], [-0.33, 1.16, -1.16], 0.012).tube(MAT.black, [-0.44, 1.18, -1.17], [-0.22, 1.18, -1.17], 0.014);
  // mast, engine deck, boom, fins
  s.tube(MAT.dullSteel, [0, 1.8, 0.1], [0, 2.72, 0.1], 0.045).slab(col, [[-0.12, 1.8], [0.4, 1.76], [0.32, 2.3], [-0.05, 2.36]], 0.24, 0, 0.04)
    .tube(col, [0, 1.42, 0.95], [0, 1.6, 4.75], 0.2, 14, 0.09)
    .slab(MAT.white, [[4.45, 1.62], [4.85, 2.35], [5.1, 2.35], [4.95, 1.6], [5.0, 1.05], [4.78, 1.05]], 0.05)
    .box(MAT.white, [1.3, 0.035, 0.3], [0, 1.56, 4.1])
    .tube(MAT.dullSteel, [0, 1.58, 4.75], [-0.24, 1.58, 4.75], 0.03).ball(MAT.lampRed, [0.04, 0.04, 0.04], [0, 2.38, 5.0]).ball(MAT.lampWhite, [0.1, 0.07, 0.05], [0, 0.55, -1.52])
    .box(MAT.black, [0.13, 0.13, 0.35], [0.22, 1.2, 1.3], undefined, 0.05);
  const body = s.build('helicopter');

  const blades = new Sketch().box(MAT.frame, [0.34, 0.07, 0.2], [0, 0, 0], undefined, 0.02);
  for (const x of [-1, 1]) blades.box(MAT.black, [4.45, 0.022, 0.24], [x * 2.35, 0, 0]).box(MAT.red, [0.25, 0.024, 0.242], [x * 4.5, 0, 0]);
  const rotor = blades.build('rotor');
  rotor.position.set(0, 2.75, 0.1);
  const tail = new Sketch().box(MAT.black, [0.015, 1.3, 0.11], [0, 0, 0]).drum(MAT.dullSteel, 0.05, 0.06, [0, 0, 0], 10).build('tail rotor');
  tail.position.set(-0.27, 1.58, 4.75);
  return flying(body, rotor, tail);
}
