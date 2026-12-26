// The Rettungswagen: a box body on the chassis of a big van, white with a red band. Plain words, no emblem of anybody.
import * as THREE from 'three';
import { lightBar } from '../../game/blaulicht/view';
import { ALLOY, GAP, buildCar, cappedWheel, lacquer } from '../coachwork';
import { RETTUNGSWAGEN } from '../profiles';
import { even, oval, rect, rounded, shell, strip, type Bend, type Cut, type P2 } from '../shell';
import { MAT, Sketch, type V3 } from '../sketch';
import type { VehicleView } from '../view';
import { amber, both, grow, housing, lampEye, lampSet, lens, mirror, one, pane, plates, screens, wipers } from './car-parts';

// `livery`: no paint shop colours over it
const livery = (color: number): THREE.MeshStandardMaterial => Object.assign(lacquer(color, false), { name: 'livery' });
const WHITE = livery(0xeeece2);
const RED = livery(0xc8140f);
/** One sees light through it, no shapes. */
const FROSTED = new THREE.MeshStandardMaterial({ color: 0xb9c3c4, roughness: 0.55 });

/** The box: half its width, floor, roof, front and rear. */
const BOX = { half: 1.08, low: 0.5, high: 2.82, z0: -1, z1: 3.15 };
const BAND: P2 = [1.02, 1.42];
/** Metres from the eye from which on the plain shape is drawn. */
const FAR = 90;

const words = new Map<string, THREE.Material>();
/** Text on nothing, `wide` times as long as high; in a test without a page it stays blank. */
function word(text: string, colour: string, wide: number): THREE.Material {
  const key = `${text} ${colour}`;
  const known = words.get(key);
  if (known) return known;
  const m = new THREE.MeshStandardMaterial({ name: 'words', color: 0xffffff, roughness: 0.5, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  if (typeof document === 'undefined') m.opacity = 0;
  else {
    const c = document.createElement('canvas');
    c.height = 128;
    c.width = Math.round(128 * wide);
    const g = c.getContext('2d')!;
    g.font = '700 104px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = colour;
    g.fillText(text, c.width / 2, 68, c.width * 0.98);
    m.map = new THREE.CanvasTexture(c);
    m.map.colorSpace = THREE.SRGBColorSpace;
    m.map.anisotropy = 8;
  }
  words.set(key, m);
  return m;
}

const boxBend: Bend = (a, b, c) => {
  const top = Math.max(0, (b - 0.93) / 0.07);
  const corner = Math.abs(a) ** 10 * 0.05;
  const z = BOX.z0 + (BOX.z1 - BOX.z0) * c;
  return [a * (BOX.half - 0.05 * top * top), BOX.low + (BOX.high - BOX.low) * b + (b === 1 ? 0.03 * (1 - a * a) : 0), z + corner * (c < 0.5 ? 1 - Math.min(1, c * 12) : -(1 - Math.min(1, (1 - c) * 12)))];
};

function box(s: Sketch, lamps: ReturnType<typeof lampSet>): void {
  const r = RETTUNGSWAGEN.wheels[2]!.z;
  const frame = (z0: number, y0: number, z1: number, y1: number): P2[][] => [strip([z0, y0], [z0, y1], 0.012), strip([z1, y0], [z1, y1], 0.012), strip([z0, y1], [z1, y1], 0.012), strip([z0, y0], [z1, y0], 0.012)];
  const right = (c: Cut): Cut => ({ ...c, only: 1 });
  const left = (c: Cut): Cut => ({ ...c, only: -1 });
  const pan = (shape: P2[]): [P2[], THREE.Material][] => [[rounded(grow(shape, 0.03), 0.07), MAT.black], [rounded(shape, 0.05), FROSTED]];
  const lampBox = rect(0.9, 0.62, 1.04, 0.98, 0.02);
  const cuts: Cut[] = [
    one('side', rect(-1.2, BAND[0], 3.3, BAND[1]), RED), one('rear', rect(-1.2, BAND[0], 1.2, BAND[1]), RED),
    one('side', rect(-1.2, 0.4, 3.3, 0.6), MAT.black),
    // the door on the side of the pavement, a window opposite
    ...frame(-0.78, 0.64, 0.42, 2.5).map((f) => right(one('side', f, GAP))),
    ...pan(rect(-0.6, 1.72, 0.24, 2.3)).flatMap(([f, m]) => [right(one('side', f, m)), left(one('side', f, m))]),
    // a locker low on the left
    ...frame(-0.7, 0.66, 0.4, 1.0).map((f) => left(one('side', f, GAP))),
    ...frame(-0.86, 0.62, 0.86, 2.6).map((f) => one('rear', f, GAP)), one('rear', strip([0, 0.62], [0, 2.6], 0.014), GAP),
    ...pan(rect(0.12, 1.72, 0.74, 2.34)).flatMap(([f, m]) => both('rear', f, m)),
    ...both('rear', grow(lampBox, 0.012), GAP), ...both('rear', rect(0.9, 0.86, 1.04, 0.98, 0.015), lamps.tail), ...both('rear', rect(0.9, 0.74, 1.04, 0.85, 0.01), lamps.brake), ...both('rear', rect(0.9, 0.62, 1.04, 0.73, 0.01), amber),
    one('side', oval(r, RETTUNGSWAGEN.wheelRadius, 0.43, 0.43, 36), null),
  ];
  shell(s, { bend: boxBend, a: [-1, -0.97, -0.92, -0.8, -0.4, 0, 0.4, 0.8, 0.92, 0.97, 1], b: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 0.94, 0.965, 0.985, 1], c: [0, 0.01, 0.025, 0.045, 0.085, ...even(0.15, 0.85, 8), 0.915, 0.955, 0.975, 0.99, 1], mat: WHITE, cuts, crease: 40 });
  s.box(MAT.frame, [2.02, 0.04, BOX.z1 - BOX.z0 - 0.1], [0, BOX.low + 0.06, (BOX.z0 + BOX.z1) / 2])
    .box(MAT.black, [2.0, 0.14, 0.24], [0, 0.47, BOX.z1 + 0.05], undefined, 0.03).box(MAT.dullSteel, [1.5, 0.012, 0.2], [0, 0.546, BOX.z1 + 0.05]);
  // handles, hinges, lamps round the edge of the roof
  s.box(MAT.black, [0.03, 0.05, 0.2], [BOX.half + 0.012, 1.22, 0.28], undefined, 0.012).box(MAT.black, [0.05, 0.2, 0.03], [0.09, 1.55, BOX.z1 + 0.012], undefined, 0.012);
  for (const x of [-1, 1]) {
    for (const y of [0.8, 1.6, 2.45]) s.box(MAT.dullSteel, [0.05, 0.09, 0.03], [x * 0.88, y, BOX.z1 - 0.005], undefined, 0.01);
    for (const z of [-0.3, 1.1, 2.6]) s.box(MAT.white, [0.02, 0.07, 0.16], [x * (BOX.half - 0.005), 2.62, z], undefined, 0.01);
    // left it runs from back to front: it is read from outside
    const [side, turn] = [x * (BOX.half + 0.003), [0, (-x * Math.PI) / 2, 0] as V3];
    s.print(word('Rettungsdienst', '#ffffff', 7), 1.9, 0.27, [side, (BAND[0] + BAND[1]) / 2, 1.62], turn).print(word('112', '#c8140f', 2), 0.92, 0.46, [side, 1.98, 1.75], turn);
  }
  s.print(word('Rettungsdienst', '#c8140f', 7), 1.5, 0.21, [0, 2.6, BOX.z0 - 0.004]).print(word('Rettungsdienst', '#ffffff', 7), 1.6, 0.23, [0, (BAND[0] + BAND[1]) / 2, BOX.z1 + 0.006], [0, Math.PI, 0]);
}

/** From far off: the outline, the band, the windows. */
function plain(): THREE.Group {
  const s = new Sketch();
  const [w, l, z] = [BOX.half * 2, BOX.z1 - BOX.z0, (BOX.z0 + BOX.z1) / 2];
  s.box(WHITE, [w, BOX.high - 0.5, l], [0, (BOX.high + 0.5) / 2, z]).box(RED, [w + 0.02, BAND[1] - BAND[0], l + 0.02], [0, (BAND[0] + BAND[1]) / 2, z])
    .slab(WHITE, [[-3.13, 0.45], [-3.13, 0.95], [-2.9, 1.12], [-2.3, 1.3], [-1.6, 2.28], [-0.95, 2.3], [-0.95, 0.45]], 1.88)
    .slab(MAT.darkGlass, [[-2.27, 1.38], [-1.66, 2.2], [-1.15, 2.2], [-1.15, 1.38]], 1.9)
    .box(MAT.darkGlass, [1.6, 1.05, 0.02], [0, 1.77, -1.98], [-0.62, 0, 0])
    .box(FROSTED, [w + 0.03, 0.58, 0.84], [0, 2.01, -0.18]).box(FROSTED, [1.5, 0.6, 0.02], [0, 2.03, BOX.z1 + 0.01]);
  return s.build('plain');
}

export function ambulanceView(): VehicleView {
  const p = RETTUNGSWAGEN;
  const lamps = lampSet();
  const lamp: P2[] = rounded([[0.6, 0.74], [0.88, 0.76], [1.0, 0.84], [1.0, 1.0], [0.66, 0.98], [0.6, 0.92]], 0.04);
  const lampSide: P2[] = rounded([[-3.3, 0.77], [-2.95, 0.84], [-2.84, 0.98], [-3.3, 0.98]], 0.02);
  const view = buildCar({
    profile: p, paint: WHITE, lamps,
    body: {
      front: -3.13, rear: 3.05,
      half: [[-3.13, 0.86], [-2.95, 0.94], [-2.7, 0.965], [-1, 0.965], [3.05, 0.93]],
      sill: [[-3.13, 0.4], [-2.6, 0.38], [-1.2, 0.42], [-0.9, 0.56], [3.05, 0.56]],
      belt: [[-3.13, 1.0], [-3.0, 1.09], [-2.75, 1.19], [-2.4, 1.28], [-1.9, 1.31], [3.05, 1.32]],
      crown: [[-3.13, 0.01], [-2.4, 0.05], [-1.8, 0.03], [3.05, 0]],
      section: [[0, 0.96], [0.15, 0.985], [0.5, 1], [0.8, 0.985], [1, 0.945]],
      nose: [[0.38, 0.05], [0.5, 0], [0.7, 0], [0.9, 0.05], [1.1, 0.12]], tail: [[0.4, 0], [1.3, 0]], bow: [0.17, 0],
      arch: { radius: 0.425, flare: 0.012, lip: MAT.black },
    },
    cabin: {
      screen: [[0, -2.42], [0.5, -2.02], [1, -1.62]], back: [[0, -0.9], [1, -0.9]],
      roof: [[-1.62, 2.24], [-1.3, 2.3], [-0.9, 2.31]], crown: 0.05,
      low: [[-2.4, 0.86], [-2, 0.915], [-0.9, 0.925]], high: [[-1.62, 0.77], [-0.9, 0.82]], bulge: 0.015, bow: [0.16, 0],
    },
    bodyCuts: [
      // grille of three plain bars, the wide opening in the dark bumper
      one('front', rect(-1.1, 0.3, 1.1, 0.66), MAT.black), one('side', rect(-3.3, 0.3, -2.72, 0.66), MAT.black), one('side', rect(-1.88, 0.3, -0.95, 0.52), MAT.black),
      one('front', rounded([[-0.5, 0.75], [0.5, 0.75], [0.54, 0.98], [-0.54, 0.98]], 0.03), GAP), ...[0.81, 0.865, 0.92].map((y) => one('front', strip([-0.5, y], [0.5, y], 0.016), MAT.dullSteel)),
      one('front', rect(-0.42, 0.42, 0.42, 0.5, 0.02), GAP), ...both('front', oval(0.68, 0.5, 0.05), housing), ...both('front', oval(0.68, 0.5, 0.036), lens),
      ...both('front', grow(lamp, 0.01), GAP), ...both('front', lamp, housing), ...lampEye(0.73, 0.86, 0.066, lamps.head), ...both('front', oval(0.885, 0.88, 0.035), amber),
      one('side', grow(lampSide, 0.008), GAP), one('side', lampSide, housing),
      one('front', strip([-0.95, 1.01], [0.95, 1.01], 0.01), GAP),
      one('side', rect(-3.3, BAND[0], -0.9, 1.2), RED),
      ...[strip([-1.86, 0.52], [-1.94, 1.32], 0.012), strip([-1.02, 0.52], [-1.02, 1.32], 0.012), strip([-1.86, 0.52], [-1.02, 0.52], 0.012)].map((f) => one('side', f, GAP)),
      one('side', oval(-1.14, 1.12, 0.075, 0.028, 12), GAP),
    ],
    cabinCuts: [...screens(MAT.black, 0.93, 0).slice(0, 2), ...pane([[-2.08, 1.39], [-1.1, 1.39], [-1.1, 2.12], [-1.52, 2.12]], 0.05, [[MAT.black, 0.02]]), one('side', strip([-1.02, 1.3], [-1.02, 2.25], 0.012), GAP)],
    steering: [-0.42, 1.44, -1.78], trim: { board: 'van' }, seats: { mat: MAT.seat, rear: null, high: 0.66 },
    wheel: (side) => cappedWheel({ r: p.wheelRadius, rim: 0.215, width: 0.225, plate: MAT.dullSteel, ring: ALLOY, holes: 10, side }),
    more: (s, { side }) => {
      box(s, lamps);
      for (const x of [-1, 1]) s.box(MAT.black, [0.025, 0.03, 0.17], [x * (side(-1.14, 1.12) + 0.02), 1.13, -1.14], undefined, 0.01);
      mirror(s, MAT.black, 0.89, 1.6, -2.0, [0.17, 0.27, 0.08]);
      plates(s, [0, 0.58, -3.16], [0, 0.72, BOX.z1 + 0.012]);
      wipers(s, 1.36, -2.42, 0.62, 0.05);
    },
  });
  const near = new THREE.Group();
  near.add(...view.body.children);
  const lod = new THREE.LOD();
  lod.addLevel(near, 0).addLevel(plain(), FAR);
  view.body.add(lod);
  view.leanHeight = 0.6;
  let bars: ReturnType<typeof lightBar>[] | null = null;
  let time = 0;
  view.animate = (car, dt) => {
    if (!bars) {
      // blue: a bar on the front edge of the box, two single lamps at the back
      const [bar, back] = (bars = [lightBar(1.5), lightBar(2.3)]) as [ReturnType<typeof lightBar>, ReturnType<typeof lightBar>];
      bar.group.position.set(0, BOX.high + 0.02, BOX.z0 + 0.25);
      back.group.position.set(0, BOX.high - 0.02, BOX.z1 - 0.2);
      back.group.children[0]!.visible = false; // no foot between them
      view.body.add(bar.group, back.group);
    }
    time += dt;
    bars.forEach((b, i) => b.blink(car.beacon, time + i * 0.12));
  };
  return view;
}
