// Tractor and three-axle lorry: a plain cab over the engine as they looked about 2003, no maker's shape.
import * as THREE from 'three';
import { DRAWBAR, RIGID, TRACTOR } from '../../../traffic/haulage';
import { Maker, type P3 } from '../../../traffic/stock/maker';
import { MAT, Sketch } from '../../sketch';
import { COL, HEAD, Placed, PlacedMaker, WHEEL, across, far, near, tailBoard, turn } from './parts';
import { curtainBody, farCurtainBody } from './trailers';

const [NOSE, BACK] = [-TRACTOR.length / 2, -0.72];
/** The windscreen leans back above this height. */
const SILL = 1.95;
const lean = (y: number): number => NOSE + 0.05 + Math.max(0, y - SILL) * 0.17;

/** Radius of the cab's edges; the outline grows by it. */
const EDGE = 0.1;
/** Side view of the cab with the arch of the front wheel. */
function cabOutline(): [number, number][] {
  const axle = TRACTOR.axles[0]!;
  const e = EDGE;
  const arch = Array.from({ length: 11 }, (_, i): [number, number] => [axle - Math.cos((i * Math.PI) / 10) * 0.7, WHEEL + Math.sin((i * Math.PI) / 10) * 0.7]);
  return [[NOSE + 0.12 + e, 0.42 + e], ...arch.map(([z, y]): [number, number] => [z, Math.max(0.42 + e, y)]), [BACK - e, 0.6 + e], [BACK - e, 3.79 - e], [BACK - 0.6, 3.8 - e], [lean(3.2) + 0.5 + e, 3.62 - e], [lean(3.2) + 0.12 + e, 3.36 - e], [lean(3.1) + e, 3.08], [lean(SILL) + e, SILL], [NOSE + 0.05 + e, 0.62 + e]];
}

/** The cab, where the tractor has it. */
function cab(s: Sketch): void {
  s.slab(COL, cabOutline(), 2.44, 0, EDGE);
  const slope = Math.atan(0.17);
  // windscreen, visor over it, wipers under it
  s.box(MAT.darkGlass, [2.2, 1.12, 0.03], [0, 2.5, lean(2.5) - 0.005], [slope, 0, 0], 0.012)
    .box(MAT.black, [2.2, 0.17, 0.03], [0, 3.13, lean(3.1) - 0.07], [0.7, 0, 0], 0.02)
    .box(MAT.black, [2.24, 0.07, 0.05], [0, 1.9, NOSE + 0.03], undefined, 0.02);
  for (const x of [-0.55, 0.35]) s.tube(MAT.black, [x, 1.97, NOSE], [x + 0.5, 2.22, lean(2.22) - 0.03], 0.011, 5);
  // grille, bumper, step
  s.box(MAT.black, [1.5, 0.5, 0.03], [0, 1.3, NOSE + 0.045], undefined, 0.012);
  for (let i = 0; i < 4; i++) s.box(COL, [1.44, 0.035, 0.04], [0, 1.12 + i * 0.12, NOSE + 0.03], undefined, 0.015);
  s.box(COL, [2.46, 0.44, 0.2], [0, 0.72, NOSE + 0.07], undefined, 0.07)
    .box(MAT.black, [1.2, 0.2, 0.03], [0, 0.72, NOSE - 0.04], undefined, 0.01)
    .box(MAT.black, [2.36, 0.16, 0.16], [0, 0.43, NOSE + 0.11], undefined, 0.05)
    .box(MAT.plate, [0.52, 0.11, 0.01], [0, 0.72, NOSE - 0.06]);
  for (const x of [-1, 1]) {
    s.box(MAT.black, [0.46, 0.26, 0.03], [x * 0.95, 0.76, NOSE - 0.02], undefined, 0.012)
      .box(HEAD, [0.3, 0.19, 0.04], [x * 0.89, 0.76, NOSE - 0.03], undefined, 0.018)
      .box(turn(x), [0.1, 0.19, 0.04], [x * 1.11, 0.76, NOSE - 0.03], undefined, 0.018)
      .box(turn(x), [0.03, 0.08, 0.16], [x * 1.23, 1.2, NOSE + 0.4], undefined, 0.01)
      .box(HEAD, [0.1, 0.05, 0.03], [x * 0.8, 3.36, lean(3.1) + 0.2], [0.8, 0, 0], 0.01);
    // door: window, joints, handle, steps
    s.slab(MAT.darkGlass, [[lean(2.95) + 0.2, 2.95], [-1.4, 2.95], [-1.4, 1.98], [lean(2.0) + 0.16, 1.88]], 0.02, x * 1.222)
      .box(MAT.black, [0.014, 2.0, 0.014], [x * 1.22, 2.0, -1.24]).box(MAT.black, [0.014, 1.75, 0.014], [x * 1.22, 2.05, NOSE + 0.2]).box(MAT.black, [0.014, 0.014, 1.5], [x * 1.22, 1.17, -2.0])
      .box(MAT.black, [0.035, 0.04, 0.17], [x * 1.23, 1.82, -1.4], undefined, 0.012)
      .box(MAT.black, [0.05, 0.07, 0.42], [x * 1.2, 0.86, NOSE + 0.42], undefined, 0.02).box(MAT.black, [0.05, 0.07, 0.42], [x * 1.2, 0.56, NOSE + 0.42], undefined, 0.02)
      // mirrors
      .tube(MAT.black, [x * 1.2, 2.78, NOSE + 0.3], [x * 1.42, 2.72, NOSE + 0.1], 0.016, 6).tube(MAT.black, [x * 1.2, 2.05, NOSE + 0.22], [x * 1.42, 2.12, NOSE + 0.1], 0.016, 6)
      .box(MAT.black, [0.22, 0.62, 0.1], [x * 1.41, 2.42, NOSE + 0.08], undefined, 0.04).box(MAT.steel, [0.18, 0.55, 0.01], [x * 1.41, 2.42, NOSE + 0.135]);
  }
  s.box(MAT.engine, [0.8, 0.5, 1.7], [0, 0.95, -1.4]).drum(MAT.frame, 0.07, 1.8, [0, WHEEL, TRACTOR.axles[0]!], 10);
}

function tractor(): THREE.Group {
  const s = new Sketch();
  cab(s);
  // panels that lead the wind past the gap, tanks, mudguards
  for (const x of [-1, 1]) {
    s.box(COL, [0.04, 2.75, 0.42], [x * 1.19, 2.36, BACK + 0.2], undefined, 0.018)
      .box(COL, [0.05, 0.5, 1.62], [x * 1.18, 0.72, 0.18], undefined, 0.02)
      .box(MAT.dullSteel, [0.5, 0.54, 1.2], [x * 0.88, 0.78, 0.2], undefined, 0.1)
      .slab(MAT.black, [[1.4, 0.75], [1.48, 1.0], [1.72, 1.1], [2.38, 1.1], [2.62, 1.0], [2.7, 0.75], [2.66, 0.75], [2.58, 0.97], [2.36, 1.06], [1.74, 1.06], [1.52, 0.97], [1.44, 0.75]], 0.62, x * 0.93);
  }
  // frame, engine tunnel, air tank, coupling plate and hoses
  for (const x of [-0.42, 0.42]) s.box(MAT.frame, [0.09, 0.26, 5.3], [x, 0.86, 0.2]);
  s.box(MAT.frame, [0.9, 0.12, 0.9], [0, 1.08, 1.6], undefined, 0.03).box(MAT.black, [0.98, 0.05, 0.82], [0, 1.16, TRACTOR.hitch!], [0.03, 0, 0])
    .drum(MAT.frame, 0.12, 1.5, [0, WHEEL, TRACTOR.axles[1]!], 12).ball(MAT.frame, [0.25, 0.25, 0.25], [0, WHEEL, TRACTOR.axles[1]!])
    .box(MAT.frame, [1.9, 0.08, 0.5], [0, 1.03, -0.2]).tube(MAT.dullSteel, [-0.75, 0.9, -0.5], [-0.75, 3.3, -0.5], 0.07, 12);
  [MAT.red, MAT.cream, MAT.black].forEach((hose, i) => s.pipe(hose, [[-0.25 + i * 0.2, 1.75, BACK + 0.03], [-0.25 + i * 0.2, 1.3, -0.35], [-0.2 + i * 0.16, 1.4, -0.05]], 0.016, 5));
  tailBoard(s, TRACTOR.length / 2 - 0.05, 0.8);
  return near(s, TRACTOR, { width: 0.3, twin: (i) => i > 0 });
}

function farCab(s: Sketch, m: Maker): void {
  s.slab(COL, [[NOSE, 0.45], [BACK, 0.45], [BACK, 3.76], [BACK - 0.5, 3.78], [lean(3.05), 3.05], [lean(SILL), SILL], [NOSE, 1.0]], 2.46);
  const inside: P3 = [0, 2, 0];
  const front = (w: number, y0: number, y1: number, colour: string, off = 0.02): void => m.face([[-w, y0, lean(y0) - off - 0.05], [w, y0, lean(y0) - off - 0.05], [w, y1, lean(y1) - off], [-w, y1, lean(y1) - off]], colour, inside);
  front(1.12, 1.98, 3.0, '#0c1013');
  front(0.76, 1.05, 1.55, '#26282a');
  front(1.2, 0.36, 0.56, '#1d1e20');
  for (const x of [-1, 1]) {
    m.face([[x * 1.245, 2.02, NOSE + 0.2], [x * 1.245, 2.02, -1.35], [x * 1.245, 2.9, -1.35], [x * 1.245, 2.9, lean(2.9) + 0.2]], '#0c1013', inside);
    m.face([[x * 1.25, 2.1, NOSE + 0.02], [x * 1.52, 2.1, NOSE + 0.02], [x * 1.52, 2.75, NOSE + 0.02], [x * 1.25, 2.75, NOSE + 0.02]], '#1b1c1e', [0, 2.4, 0]);
    across(s, HEAD, 0.34, 0.2, x * 0.89, 0.76, NOSE - 0.03);
    across(s, turn(x), 0.1, 0.2, x * 1.12, 0.76, NOSE - 0.03);
  }
}

function farTractor(): THREE.Group {
  const [s, m] = [new Sketch(), new Maker()];
  farCab(s, m);
  m.box(-1.15, 0.45, BACK, 1.15, 1.08, TRACTOR.length / 2 - 0.04, '#2b2d30');
  tailBoard(s, TRACTOR.length / 2 - 0.05, 0.8, true);
  return far(s, m, TRACTOR, 1.25);
}

// ------------------------------------------------------------------ three axles, about 10 m, and its trailer on a drawbar
/** How much further forward the cab stands than in the tractor. */
const AHEAD = -(RIGID.length - TRACTOR.length) / 2;
const BODY = [BACK + AHEAD + 0.2, RIGID.length / 2] as const;
const DRAWN = [DRAWBAR.length / 2 - 7.55, DRAWBAR.length / 2] as const;

function guards(s: Sketch, axles: readonly number[]): void {
  const [a, b] = [axles[0]!, axles[axles.length - 1]!];
  for (const x of [-1, 1]) {
    s.box(MAT.black, [0.62, 0.03, b - a + 1.1], [x * 0.93, 1.07, (a + b) / 2]).box(MAT.black, [0.62, 0.4, 0.02], [x * 0.93, 0.8, b + 0.62]).box(MAT.black, [0.62, 0.3, 0.02], [x * 0.93, 0.92, a - 0.56]);
  }
  for (const z of axles) s.drum(MAT.frame, 0.12, 1.5, [0, WHEEL, z], 12);
}

function rigid(): THREE.Group {
  const s = new Placed();
  s.dz = AHEAD;
  cab(s);
  s.dz = 0;
  for (const x of [-0.42, 0.42]) s.box(MAT.frame, [0.09, 0.26, 9.2], [x, 0.98, 0.3]);
  guards(s, RIGID.axles.slice(1));
  for (const x of [-1, 1]) {
    s.box(MAT.dullSteel, [0.5, 0.52, 1.1], [x * 0.88, 0.8, -1.7], undefined, 0.1);
    for (const y of [0.55, 0.86]) s.box(MAT.dullSteel, [0.03, 0.11, 2.1], [x * 1.18, y, 0]);
    for (const z of [-0.8, 0.8]) s.box(MAT.frame, [0.04, 0.7, 0.06], [x * 1.15, 0.85, z]);
  }
  curtainBody(s, BODY[0], BODY[1], RIGID.height, 6.2);
  tailBoard(s, RIGID.length / 2 - 0.05, 0.8);
  return near(s, RIGID, { width: 0.3, twin: (i) => i > 0 });
}
function farRigid(): THREE.Group {
  const [s, m] = [new Placed(), new PlacedMaker()];
  s.dz = m.dz = AHEAD;
  farCab(s, m);
  s.dz = m.dz = 0;
  m.box(-1.15, 0.5, BODY[0], 1.15, 1.2, BODY[1] - 0.04, '#2b2d30');
  farCurtainBody(s, m, BODY[0], BODY[1], RIGID.height, 6.2);
  tailBoard(s, BODY[1] - 0.05, 0.8, true);
  return far(s, m, RIGID, 1.25);
}

function drawbar(): THREE.Group {
  const s = new Sketch();
  const eye = DRAWBAR.pin!;
  for (const x of [-0.42, 0.42]) s.box(MAT.frame, [0.09, 0.26, 7.4], [x, 0.98, 0.8]);
  s.box(MAT.frame, [0.16, 0.16, 3.4], [0, 0.72, eye + 1.75]).box(MAT.frame, [1, 0.3, 0.16], [0, 0.85, eye + 3.3]).ring(MAT.dullSteel, 0.06, 0.02, [0, 0.72, eye], Math.PI * 2, 0, 12)
    .pipe(MAT.red, [[0.2, 1.1, DRAWN[0] + 0.05], [0.2, 0.86, eye + 0.9], [0.15, 0.95, eye + 0.1]], 0.015, 5);
  guards(s, DRAWBAR.axles);
  curtainBody(s, DRAWN[0], DRAWN[1], DRAWBAR.height, 6.2);
  tailBoard(s, DRAWN[1] - 0.05, 0.8);
  return near(s, DRAWBAR, { width: 0.3, twin: () => true });
}
function farDrawbar(): THREE.Group {
  const [s, m] = [new Sketch(), new Maker()];
  m.box(-1.15, 0.5, DRAWN[0], 1.15, 1.2, DRAWN[1] - 0.04, '#2b2d30');
  m.box(-0.1, 0.62, DRAWBAR.pin! - 0.05, 0.1, 0.8, DRAWN[0], '#2b2d30');
  farCurtainBody(s, m, DRAWN[0], DRAWN[1], DRAWBAR.height, 6.2);
  tailBoard(s, DRAWN[1] - 0.05, 0.8, true);
  return far(s, m, DRAWBAR, 1.25);
}

export const LORRY_SHAPES = {
  [TRACTOR.id]: () => ({ near: tractor(), far: farTractor() }),
  [RIGID.id]: () => ({ near: rigid(), far: farRigid() }),
  [DRAWBAR.id]: () => ({ near: drawbar(), far: farDrawbar() }),
};
