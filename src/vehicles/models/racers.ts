// Racing cars of Le Mans, made in code like the cars of cars-2005.ts: plain colours, no badge, no lettering.
// The short-tailed coupe wears the start number 23 in its red and white coat; its other coat has none.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import { CAR_PROFILES, STEERING } from '../car-profiles';
import { ALLOY, CHROME, GAP, alloyWheel, buildCar, bumper } from '../coachwork';
import { CarMetal } from '../paint';
import { curve, even, oval, rect, rounded, shell, strip, type Cut, type P2 } from '../shell';
import { MAT, Sketch, type V3 } from '../sketch';
import type { VehicleView } from '../view';
import { startNumber } from './start-number';
import { amber, both, colourOf, grow, lampSet, lens, mirror, one, wipers, type Colours } from './car-parts';

type Options = { colour?: number };
const metal = (color: number, roughness: number, metalness: number): THREE.MeshStandardMaterial => (roughness < 0.5 ? new CarMetal({ color, roughness, metalness }) : new THREE.MeshStandardMaterial({ color, roughness, metalness }));
/** Bare carbon: floor, wings, diffuser. */
const CARBON = metal(0x141518, 0.4, 0.2);
const RED = metal(0xb3121a, 0.18, 0);
/** What lies behind the glass of a lamp. */
const SMOKED = metal(0x3a3f43, 0.06, 0.4);
const GUNMETAL = metal(0x5a5e62, 0.3, 0.8);
const SUEDE = metal(0x1a1a1c, 0.9, 0);
const [WHITE, INK] = [metal(0xe9e8e2, 0.2, 0), metal(0x121315, 0.4, 0)];

export const RACER_COLOURS = {
  proto_silver: [[0xb4b8bb, true]],
  flat_twelve: [[0xc0141a, false], [0x86bcd8, false]],
  gt_sixties: [[0x86bcd8, false], [0x14264f, true]],
} as const satisfies Record<string, Colours>;

/** The colour of the stripes goes with that of the paint. */
const STRIPES = { flat_twelve: [0xe9e8e2, 0xe8641a], gt_sixties: [0xe8641a, 0xe9e9e6] } as const;
const turns = { flat_twelve: 0, gt_sixties: 0 };
function livery(id: keyof typeof STRIPES, wanted?: number): { paint: THREE.Material; stripe: THREE.Material; first: boolean } {
  const i = (wanted ?? turns[id]++) % 2;
  return { first: i === 0, paint: colourOf(id, RACER_COLOURS[id], i), stripe: metal(STRIPES[id][i]!, 0.16, 0) };
}
/** Two of them as low as these were leaned back in their seats: the figure tips about the floor below its hips. */
const LYING = 0.3;
const lyingDriver = (v: VehicleView): VehicleView => Object.assign(v, { rider: (person: THREE.Object3D) => void person.rotateX(LYING) });

/** Wheel on one central nut. */
function centreLock(o: Parameters<typeof alloyWheel>[0], nut: THREE.Material): THREE.Group {
  if (isOn('carRims')) return alloyWheel({ tread: 'slick', dish: 0.045, ...o, nut });
  const wheel = alloyWheel(o);
  const s = new Sketch();
  s.drum(nut, 0.036, 0.05, [o.side * (o.width * 0.35 + 0.005), 0, 0], 6).drum(ALLOY, 0.062, 0.012, [o.side * (o.width * 0.35 - 0.012), 0, 0], 24);
  wheel.add(s.build('nut'));
  return wheel;
}

/** A wing right across the car: `deep` from its nose at `z` to its trailing edge, hollow side up. */
const AERO: readonly P2[] = [[0, 0.03], [0.06, 0.08], [0.3, 0.1], [0.65, 0.17], [1, 0.32], [1, 0.29], [0.65, 0.08], [0.3, -0.03], [0.08, -0.03]];
const wing = (s: Sketch, mat: THREE.Material, z: number, y: number, deep: number, width: number): void => void s.slab(mat, AERO.map(([u, v]) => [z + u * deep, y + v * deep] as const), width);

/** A long smooth hump on the deck: over z half its width and its top; `foot` = where its sides end. */
function hump(s: Sketch, mat: THREE.Material, o: { x?: number; z: P2; half: readonly P2[]; top: readonly P2[]; foot: number; lean?: number; cuts?: Cut[]; round?: number }): void {
  const [half, top] = [curve(o.half), curve(o.top)];
  const round = o.round ?? 3;
  shell(s, {
    bend: (a, b, c) => {
      const z = o.z[0] + (o.z[1] - o.z[0]) * c;
      // across it is a superellipse, so that top and flank are one curve
      const w = Math.sign(a) * Math.abs(a) ** 0.8;
      const y = o.foot + (top(z) - o.foot) * b * (b === 1 ? (1 - Math.abs(w) ** round * 0.55) : 0.45);
      return [(o.x ?? 0) + w * half(z), y, z + (o.lean ?? 0) * (1 - b) * (1 - c)];
    },
    a: even(-1, 1, 18), b: [0, 0.5, 1], c: even(0, 1, 26), mat, cuts: o.cuts ?? [], crease: 50,
  });
}

// ------------------------------------------------------------------ the open prototype
export function protoSilverView(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.proto_silver;
  const paint = colourOf(p.id, RACER_COLOURS.proto_silver, o.colour);
  const lamps = lampSet();
  const [sx] = STEERING.proto_silver;
  const LAMP: P2[] = [[0.62, -1.97], [0.8, -1.95], [0.9, -1.84], [0.9, -1.66], [0.72, -1.7]];
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.34, rear: 2.08,
      half: [[-2.34, 0.88], [-2.1, 0.96], [-1.365, 1.0], [-0.7, 0.975], [0.4, 0.975], [1.365, 1.0], [1.85, 0.98], [2.08, 0.95]],
      sill: [[-2.34, 0.11], [-1.9, 0.08], [0, 0.08], [1.6, 0.1], [2.08, 0.2]],
      belt: [[-2.34, 0.33], [-2.15, 0.45], [-1.8, 0.64], [-1.365, 0.735], [-1.0, 0.72], [-0.6, 0.66], [0, 0.65], [0.6, 0.69], [1.365, 0.77], [1.8, 0.76], [2.08, 0.7]],
      crown: [[-2.34, 0], [-2.1, -0.07], [-1.365, -0.2], [-0.9, -0.12], [-0.6, -0.01], [0.5, 0], [0.9, -0.07], [1.365, -0.14], [2.08, -0.1]], crownPower: 6,
      section: [[0, 0.95], [0.12, 0.985], [0.5, 1], [0.8, 0.99], [0.94, 0.95], [1, 0.88]],
      nose: [[0.1, 0.09], [0.2, 0], [0.34, 0.12]], tail: [[0.2, 0.08], [0.5, 0], [0.75, 0.02]], bow: [0.2, 0.04],
      arch: { radius: 0.372, flare: 0.004, lip: paint },
      wings: { high: [[-2.34, 0], [-2.1, 0.09], [-1.65, 0.22], [-1.3, 0.24], [-1.0, 0.16], [-0.65, 0.02], [0.6, 0.02], [1.0, 0.12], [1.365, 0.18], [1.8, 0.14], [2.08, 0.06]], at: 0.74, wide: 0.26, valley: 0.46 },
    },
    cabin: {
      // only the low screen in front of the two of them is left, see the cuts
      screen: [[0, -0.66], [1, -0.42]], back: [[0, 0.56], [1, 0.54]], roof: [[-0.42, 0.9], [0.56, 0.9]], crown: 0.02,
      low: [[-0.66, 0.6], [0, 0.66], [0.56, 0.64]], high: [[-0.42, 0.5], [0.56, 0.52]], bulge: 0.01, bow: [0.22, 0.04],
    },
    bodyCuts: [
      // air under the nose, through the flanks behind the front wheels, and out over the diffuser
      one('front', rounded([[-0.56, 0.12], [0.56, 0.12], [0.5, 0.25], [-0.5, 0.25]], 0.04), GAP), ...both('front', rounded([[0.64, 0.14], [0.86, 0.15], [0.84, 0.25], [0.66, 0.25]], 0.03), GAP),
      one('side', rounded([[-0.93, 0.16], [-0.62, 0.2], [-0.5, 0.5], [-0.93, 0.6]], 0.05), GAP), ...[0.27, 0.36, 0.45].map((y) => one('side', strip([-0.93, y], [-0.56, y], 0.012), CARBON)),
      one('side', rounded([[0.28, 0.42], [0.78, 0.4], [0.78, 0.6], [0.44, 0.62]], 0.05), GAP),
      one('side', rect(-0.96, 0.05, 0.96, 0.15), CARBON),
      one('side', strip([-0.44, 0.17], [-0.4, 0.62]), GAP), one('side', strip([0.24, 0.17], [0.2, 0.62]), GAP),
      one('rear', rounded([[-0.86, 0.12], [0.86, 0.12], [0.86, 0.5], [-0.86, 0.5]], 0.04), GAP),
      ...both('rear', rect(0.56, 0.55, 0.86, 0.64, 0.02), GAP), ...both('rear', oval(0.645, 0.595, 0.036), lamps.tail), ...both('rear', oval(0.77, 0.595, 0.036), lamps.brake),
      // lamps in one cluster under glass, in the front of each wing
      ...both('top', rounded(LAMP, 0.05), GAP), ...both('top', rounded(grow(LAMP, -0.014), 0.04), SMOKED), ...both('top', oval(0.71, -1.86, 0.047), lamps.head), ...both('top', oval(0.83, -1.79, 0.047), lamps.head), ...both('top', oval(0.77, -1.745, 0.026), lens),
      // louvres on top of the front wheels: the air that the wheels churn has to get out
      ...[-1.42, -1.35, -1.28, -1.21].flatMap((z) => both('top', strip([0.6, z], [0.82, z], 0.03), GAP)),
      ...both('top', strip([0.38, -2.0], [0.46, -0.8], 0.008), GAP), one('top', strip([-0.6, 0.95], [0.6, 0.95], 0.008), GAP),
    ],
    cabinCuts: [
      one('front', rect(-0.98, 0.0, 0.98, 1.0, 0.02), MAT.glass, true),
      one('side', [[-0.5, 0.2], [2, 0.2], [2, 1.5], [-0.18, 1.5]], null), one('side', [[-2, 0], [2, 0], [2, 2], [-2, 2]], MAT.glass), one('top', rect(-1.1, -0.1, 1.1, 1.1), null, true), one('rear', rect(-1.1, -0.1, 1.1, 1.1), null, true),
    ],
    steering: STEERING.proto_silver, trim: { kind: 'race' }, seats: { mat: SUEDE, rear: null, high: 0.5 },
    wheel: (side, i) => centreLock({ r: 0.335, rim: 0.235, width: i > 1 ? 0.36 : 0.32, spokes: 6, arm: 0.034, pairs: true, mat: GUNMETAL, side }, side > 0 ? RED : metal(0x1c4fa0, 0.3, 0.5)),
    more: (s) => {
      // engine cover, falling to the tail, with the air box over the driver's head on it
      hump(s, paint, { z: [0.6, 2.02], half: [[0.6, 0.62], [1.1, 0.5], [1.6, 0.36], [2.02, 0.3]], top: [[0.6, 0.86], [0.9, 0.87], [1.5, 0.78], [2.02, 0.68]], foot: 0.5 });
      hump(s, paint, { x: sx, z: [0.6, 1.75], half: [[0.6, 0.2], [0.9, 0.18], [1.75, 0.05]], top: [[0.6, 0.98], [0.85, 0.99], [1.3, 0.88], [1.75, 0.74]], foot: 0.6, round: 4 });
      hump(s, RED, { x: sx, z: [0.7, 1.35], half: [[0.7, 0.13], [1.0, 0.11], [1.35, 0.03]], top: [[0.7, 1.12], [0.9, 1.11], [1.35, 0.88]], foot: 0.86, round: 4, lean: 0.06, cuts: [one('front', rect(-0.8, 0.2, 0.8, 0.9, 0.1), GAP, true)] });
      hoop(s, sx, 0.6, 1.1);
      hoop(s, -sx, 0.6, 0.99);
      // rim of the cockpit
      for (const x of [-1, 1]) s.pipe(SUEDE, [[x * 0.64, 0.665, -0.4], [x * 0.67, 0.67, 0], [x * 0.64, 0.7, 0.5]], 0.02, 6);
      s.pipe(CARBON, [[0, 0.3, 0.3], [0, 0.6, 0.28], [0, 0.7, 0.55]], 0.03, 6);
      // floor, splitter, diffuser
      bumper(s, CARBON, { reach: -2.36, dir: -1, half: 0.84, y: 0.088, high: 0.024, wrap: 0.3, bow: 0.2, round: 0.16 });
      for (const x of [-0.6, -0.3, 0, 0.3, 0.6]) s.box(CARBON, [0.014, 0.28, 0.42], [x, 0.26, 1.94]);
      s.box(CARBON, [1.72, 0.014, 0.5], [0, 0.17, 1.86], [-0.3, 0, 0]).box(MAT.engine, [0.5, 0.2, 0.3], [0, 0.38, 1.84], undefined, 0.05).box(lamps.brake, [0.05, 0.09, 0.02], [0, 0.42, 2.1], undefined, 0.006);
      for (const x of [-0.42, 0.42]) s.tube(ALLOY, [x, 0.46, 1.7], [x, 0.46, 2.1], 0.05, 16).tube(GAP, [x, 0.46, 2.0], [x, 0.46, 2.104], 0.043, 14);
      // the wing on its end plates
      wing(s, CARBON, 1.92, 0.93, 0.32, 1.84);
      wing(s, paint, 2.2, 1.035, 0.12, 1.84);
      for (const x of [-1, 1]) {
        s.slab(RED, rounded([[1.86, 0.74], [2.24, 0.72], [2.34, 0.84], [2.34, 1.11], [1.94, 1.07], [1.86, 1.0]], 0.04), 0.018, x * 0.93);
        s.slab(CARBON, [[1.8, 0.62], [2.06, 0.6], [2.18, 0.95], [1.98, 0.94]], 0.014, x * 0.26);
      }
      mirror(s, RED, 0.6, 0.93, -0.95, [0.16, 0.09, 0.1]);
      for (const x of [-1, 1]) s.tube(CARBON, [x * 0.7, 0.78, -0.95], [x * 0.7, 0.91, -0.93], 0.012, 6);
    },
  });
}

/** Roll hoop behind a head. */
function hoop(s: Sketch, x: number, z: number, top: number): void {
  const at: V3[] = [[x - 0.24, 0.7, z], [x - 0.22, top - 0.08, z - 0.02], [x - 0.13, top, z - 0.025], [x + 0.13, top, z - 0.025], [x + 0.22, top - 0.08, z - 0.02], [x + 0.24, 0.7, z]];
  s.pipe(CARBON, at, 0.024, 8);
}

// ------------------------------------------------------------------ the short-tailed coupe of 1970
/** Red coat: a white wave from the nose over each front wing that thins out along the flank, one along the sill that rises to the tail, and three numbers. */
const wave = (face: 'side' | 'top', low: readonly P2[], high: readonly P2[]): Cut[] => low.slice(1).flatMap((_, i) => {
  const quad: P2[] = [low[i]!, low[i + 1]!, high[i + 1]!, high[i]!];
  return face === 'top' ? both('top', quad, WHITE) : [one('side', quad, WHITE)];
});
const WHITE_WAVES = {
  body: [
    ...wave('top', [[0.3, -2.4], [0.34, -1.9], [0.37, -1.55], [0.42, -1.2], [0.52, -0.85]], [[0.47, -2.4], [0.485, -1.9], [0.5, -1.55], [0.6, -1.2], [0.7, -0.85]]), ...both('front', [[0.3, 0], [0.47, 0], [0.47, 0.6], [0.3, 0.6]], WHITE),
    ...wave('side', [[-0.86, 0.6], [-0.4, 0.56], [0.2, 0.545], [0.7, 0.57]], [[-0.86, 0.9], [-0.4, 0.655], [0.2, 0.6], [0.7, 0.585]]),
    ...wave('side', [[-0.8, 0.14], [0, 0.14], [0.8, 0.14]], [[-0.8, 0.17], [0, 0.205], [0.8, 0.29]]), ...wave('side', [[1.5, 0.46], [1.75, 0.5], [2.2, 0.56]], [[1.5, 0.53], [1.75, 0.6], [2.2, 0.7]]),
    ...startNumber('23', { face: 'top', at: [0, -1.52], along: [-1, 0], up: [0, 1], high: 0.27, disc: 0.235, white: WHITE, black: INK }),
    ...([1, -1] as const).flatMap((only) => startNumber('23', { face: 'side', at: [-0.03, 0.375], along: [-only, 0], up: [0, 1], high: 0.18, disc: 0.158, only, white: WHITE, black: INK })),
  ],
  cabin: [] as Cut[],
};
export function flatTwelveView(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.flat_twelve;
  const { paint, stripe, first } = livery('flat_twelve', o.colour);
  const lamps = lampSet();
  const LAMP: P2[] = [[0.52, -1.84], [0.68, -1.82], [0.765, -1.71], [0.765, -1.52], [0.62, -1.54]];
  const window: P2[] = [[-0.66, 0.735], [0.36, 0.735], [0.28, 0.93], [-0.2, 0.95]];
  return lyingDriver(buildCar({
    profile: p, paint, lamps, dash: 0.2,
    body: {
      front: -2.1, rear: 2.0,
      half: [[-2.1, 0.78], [-1.9, 0.87], [-1.15, 0.96], [-0.5, 0.94], [0.4, 0.95], [1.15, 0.99], [1.7, 0.98], [2.0, 0.95]],
      sill: [[-2.1, 0.12], [-1.7, 0.09], [0, 0.09], [1.5, 0.12], [2.0, 0.26]],
      belt: [[-2.1, 0.27], [-1.9, 0.39], [-1.55, 0.6], [-1.15, 0.72], [-0.75, 0.69], [-0.3, 0.66], [0.4, 0.69], [1.15, 0.765], [1.6, 0.78], [2.0, 0.82]],
      crown: [[-2.1, 0.01], [-1.85, -0.03], [-1.15, -0.13], [-0.8, -0.04], [-0.4, 0], [0.9, 0], [1.4, -0.1], [1.75, -0.08], [2.0, -0.02]], crownPower: 6,
      section: [[0, 0.93], [0.15, 0.975], [0.5, 1], [0.78, 0.985], [0.93, 0.93], [1, 0.85]],
      nose: [[0.11, 0.07], [0.18, 0], [0.28, 0.08]], tail: [[0.26, 0.06], [0.5, 0], [0.82, 0]], bow: [0.3, 0.05],
      arch: { radius: 0.36, flare: 0.012, lip: paint },
      wings: { high: [[-2.1, 0], [-1.9, 0.05], [-1.5, 0.16], [-1.15, 0.18], [-0.8, 0.09], [-0.4, 0.02], [0.6, 0.02], [1.15, 0.09], [2.0, 0.03]], at: 0.74, wide: 0.27, valley: 0.44 },
    },
    cabin: {
      // the bubble right behind the front wheels
      screen: [[0, -1.02], [0.5, -0.72], [1, -0.26]], back: [[0, 1.3], [0.5, 0.95], [1, 0.36]],
      roof: [[-0.26, 1.0], [0.05, 1.01], [0.36, 0.995]], crown: 0.035,
      low: [[-1.02, 0.6], [-0.3, 0.72], [0.4, 0.68], [1.3, 0.42]], high: [[-0.26, 0.44], [0.36, 0.42], [1.3, 0.34]], bulge: 0.045, bow: [0.36, 0.14],
    },
    bodyCuts: [
      ...(first ? WHITE_WAVES.body : [one('top', rect(-0.2, -2.5, 0.2, 2.5), stripe), one('front', rect(-0.2, 0, 0.2, 0.5), stripe), one('side', [[-0.6, 0.18], [0.72, 0.18], [0.72, 0.3], [-0.6, 0.3]], stripe)]),
      one('front', rounded([[-0.34, 0.14], [0.34, 0.14], [0.3, 0.215], [-0.3, 0.215]], 0.03), GAP), ...both('front', rounded([[0.46, 0.15], [0.7, 0.16], [0.68, 0.22], [0.48, 0.215]], 0.025), GAP),
      ...both('top', rounded(LAMP, 0.05), GAP), ...both('top', rounded(grow(LAMP, -0.013), 0.04), SMOKED), ...([[0.63, -1.74, 0.058], [0.7, -1.615, 0.052]] as const).flatMap(([u, v, r]) => [...both('top', oval(u, v, r), ALLOY), ...both('top', oval(u, v, r * 0.84), lamps.head)]),
      // out of the wheel houses, through the flank, into the engine
      ...[-1.2, -1.13, -1.06].flatMap((z) => both('top', strip([0.58, z], [0.8, z], 0.028), GAP)),
      one('side', rounded([[-0.74, 0.3], [-0.62, 0.3], [-0.6, 0.56], [-0.72, 0.56]], 0.03), GAP), one('side', rounded([[0.46, 0.36], [0.72, 0.36], [0.76, 0.58], [0.6, 0.58]], 0.04), GAP),
      one('side', rect(-0.76, 0.05, 0.78, 0.14), CARBON),
      one('side', strip([-0.5, 0.16], [-0.46, 0.7]), GAP), one('side', strip([0.38, 0.16], [0.42, 0.7]), GAP), one('top', strip([-0.7, -1.9], [0.7, -1.9], 0.008), GAP),
      // the tail is cut off and open
      one('rear', rounded([[-0.78, 0.28], [0.78, 0.28], [0.74, 0.6], [-0.74, 0.6]], 0.05), GAP), ...[0.36, 0.44, 0.52].map((y) => one('rear', strip([-0.72, y], [0.72, y], 0.008), MAT.dullSteel)),
      ...both('rear', rounded([[0.55, 0.625], [0.82, 0.625], [0.82, 0.755], [0.55, 0.755]], 0.05), GAP), ...both('rear', oval(0.62, 0.69, 0.05), CHROME), ...both('rear', oval(0.75, 0.69, 0.05), CHROME), ...both('rear', oval(0.62, 0.69, 0.046), lamps.tail), ...both('rear', oval(0.75, 0.69, 0.046), lamps.brake),
    ],
    cabinCuts: [
      ...(first ? WHITE_WAVES.cabin : [one('top', rect(-0.2, -2.5, 0.2, 2.5), stripe)]),
      one('front', rect(-0.96, 0.01, 0.96, 0.95, 0.05), GAP, true), one('front', rect(-0.935, 0.04, 0.935, 0.93, 0.05), MAT.glass, true),
      one('side', rounded(grow(window, 0.012), 0.05), GAP), one('side', rounded(window, 0.04), MAT.glass),
      // a clear pane over the engine, slit for the hot air; one sees the fan through it
      one('rear', rect(-0.8, 0.12, 0.8, 0.92, 0.05), GAP, true), one('rear', rect(-0.76, 0.15, 0.76, 0.89, 0.05), MAT.glass, true), ...[0.25, 0.36, 0.47, 0.58, 0.69, 0.8].map((v) => one('rear', rect(-0.72, v, 0.72, v + 0.025), GAP, true)),
    ],
    steering: STEERING.flat_twelve, trim: { kind: 'race' }, seats: { mat: SUEDE, rear: null, high: 0.5 },
    wheel: (side, i) => centreLock({ r: 0.32, rim: 0.2, width: i > 1 ? 0.38 : 0.28, spokes: 5, arm: 0.062, mat: GUNMETAL, side }, ALLOY),
    more: (s) => {
      // engine and its upright fan
      s.box(MAT.engine, [0.6, 0.2, 0.75], [0, 0.55, 0.9], undefined, 0.04).tube(MAT.white, [0, 0.64, 0.86], [0, 0.72, 0.86], 0.17, 28).tube(GAP, [0, 0.7, 0.86], [0, 0.722, 0.86], 0.15, 24).tube(ALLOY, [0, 0.7, 0.86], [0, 0.735, 0.86], 0.045, 16);
      for (let i = 0; i < 10; i++) s.box(MAT.white, [0.1, 0.006, 0.026], [Math.cos(i * 0.628) * 0.095, 0.722, 0.86 + Math.sin(i * 0.628) * 0.095], [0, -i * 0.628, 0.0]);
      // the two fins on the tail
      for (const x of [-1, 1]) s.slab(paint, rounded([[1.25, 0.76], [1.98, 0.76], [2.03, 1.0], [1.85, 0.99]], 0.04), 0.022, x * 0.8);
      s.slab(paint, [[1.72, 0.755], [2.04, 0.86], [2.04, 0.845], [1.72, 0.735]], 1.58);
      for (const x of [-0.5, -0.38, 0.38, 0.5]) s.tube(ALLOY, [x, 0.33, 1.6], [x, 0.33, 2.02], 0.036, 14).tube(GAP, [x, 0.33, 1.95], [x, 0.33, 2.024], 0.03, 12);
      s.box(MAT.engine, [0.34, 0.24, 0.34], [0, 0.42, 1.72], undefined, 0.05);
      bumper(s, CARBON, { reach: -2.11, dir: -1, half: 0.68, y: 0.105, high: 0.022, wrap: 0.16, bow: 0.3, round: 0.2 });
      mirror(s, paint, 0.6, 0.86, -0.72, [0.14, 0.09, 0.09]);
      wipers(s, 0.7, -1.02, 0.3, 0.16);
    },
  }));
}

// ------------------------------------------------------------------ the low coupe of the sixties
export function gtSixtiesView(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.gt_sixties;
  const { paint, stripe } = livery('gt_sixties', o.colour);
  const lamps = lampSet();
  const LAMP: P2[] = [[0.42, -1.75], [0.6, -1.73], [0.69, -1.64], [0.69, -1.46], [0.52, -1.48]];
  const window: P2[] = [[-0.52, 0.775], [0.4, 0.785], [0.34, 0.97], [-0.14, 0.99]];
  return lyingDriver(buildCar({
    profile: p, paint, lamps, dash: 0.14,
    body: {
      front: -2.02, rear: 2.06,
      half: [[-2.02, 0.68], [-1.8, 0.81], [-1.5, 0.87], [-1.2, 0.885], [-0.4, 0.855], [0.4, 0.865], [1.2, 0.9], [1.7, 0.875], [2.06, 0.8]],
      sill: [[-2.02, 0.16], [-1.6, 0.12], [0, 0.12], [1.5, 0.15], [2.06, 0.28]],
      belt: [[-2.02, 0.38], [-1.85, 0.52], [-1.55, 0.68], [-1.2, 0.755], [-0.8, 0.73], [0, 0.705], [0.6, 0.745], [1.2, 0.79], [1.7, 0.785], [2.06, 0.77]],
      crown: [[-2.02, 0.03], [-1.6, -0.05], [-1.2, -0.11], [-0.8, -0.01], [0, 0], [1.2, -0.02], [2.06, 0]], crownPower: 5,
      section: [[0, 0.88], [0.18, 0.95], [0.5, 1], [0.78, 0.98], [0.93, 0.92], [1, 0.84]],
      nose: [[0.14, 0.1], [0.27, 0], [0.38, 0.08]], tail: [[0.28, 0.14], [0.5, 0.02], [0.77, 0]], bow: [0.32, 0.08],
      arch: { radius: 0.362, flare: 0.022, lip: paint },
      wings: { high: [[-2.02, 0], [-1.7, 0.05], [-1.2, 0.12], [-0.8, 0.04], [0, 0.01], [0.8, 0.02], [1.2, 0.05], [2.06, 0]], at: 0.74, wide: 0.25, valley: 0.46 },
    },
    cabin: {
      screen: [[0, -0.98], [0.5, -0.62], [1, -0.2]], back: [[0, 1.62], [0.45, 1.12], [1, 0.36]],
      roof: [[-0.2, 1.035], [0.08, 1.045], [0.36, 1.03]], crown: 0.03,
      low: [[-0.98, 0.64], [-0.3, 0.73], [0.5, 0.71], [1.62, 0.56]], high: [[-0.2, 0.5], [0.36, 0.49], [1.62, 0.42]], bulge: 0.02, bow: [0.28, 0.08],
    },
    bodyCuts: [
      one('top', rect(-0.17, -2.6, 0.17, 2.6), stripe), one('front', rect(-0.17, 0, 0.17, 0.6), stripe),
      one('front', rounded([[-0.36, 0.2], [0.36, 0.2], [0.33, 0.33], [-0.33, 0.33]], 0.05), GAP), ...both('front', oval(0.53, 0.27, 0.05), GAP), ...both('front', oval(0.53, 0.27, 0.042), lens),
      // round lamps under a clear cover
      ...both('top', rounded(LAMP, 0.05), GAP), ...both('top', rounded(grow(LAMP, -0.012), 0.04), SMOKED), ...both('top', oval(0.55, -1.585, 0.074), ALLOY), ...both('top', oval(0.55, -1.585, 0.062), lamps.head), ...both('top', oval(0.645, -1.505, 0.03), amber),
      // the two outlets of the radiator between the wings
      ...both('top', rounded([[0.06, -1.52], [0.36, -1.5], [0.38, -1.24], [0.06, -1.24]], 0.05), GAP), ...[-1.45, -1.38, -1.31].flatMap((z) => both('top', strip([0.07, z], [0.37, z], 0.01), paint)),
      one('side', rounded([[0.52, 0.36], [0.76, 0.36], [0.8, 0.52], [0.62, 0.54]], 0.04), GAP), one('side', rounded([[-0.8, 0.34], [-0.7, 0.34], [-0.68, 0.5], [-0.78, 0.5]], 0.03), GAP),
      one('side', rect(-0.8, 0.08, 0.8, 0.165), GAP),
      one('side', strip([-0.56, 0.2], [-0.6, 0.76]), GAP), one('side', strip([0.44, 0.2], [0.48, 0.76]), GAP), one('side', strip([-0.56, 0.2], [0.44, 0.2]), GAP),
      ...both('top', strip([0.55, 0.9], [0.62, 1.95], 0.008), GAP),
      one('rear', rounded([[-0.62, 0.34], [0.62, 0.34], [0.62, 0.66], [-0.62, 0.66]], 0.04), GAP), ...[0.4, 0.46, 0.52, 0.58].map((y) => one('rear', strip([-0.6, y], [0.6, y], 0.008), MAT.dullSteel)),
      ...both('rear', oval(0.7, 0.56, 0.045), lamps.tail), ...both('rear', oval(0.7, 0.45, 0.04), lamps.brake), ...both('rear', oval(0.7, 0.655, 0.03), amber),
    ],
    cabinCuts: [
      one('top', rect(-0.17, -2.6, 0.17, 2.6), stripe),
      one('front', rect(-0.95, 0.01, 0.95, 0.96, 0.05), GAP, true), one('front', rect(-0.925, 0.04, 0.925, 0.94, 0.05), MAT.glass, true),
      one('side', rounded(grow(window, 0.013), 0.05), GAP), one('side', rounded(window, 0.04), MAT.glass), one('side', rounded([[0.62, 0.82], [0.92, 0.83], [0.72, 0.95], [0.6, 0.96]], 0.03), GAP),
      // the doors reach into the roof
      ...both('top', strip([0.24, -0.4], [0.24, 0.3], 0.01), GAP), ...both('top', strip([0.24, 0.3], [0.6, 0.3], 0.01), GAP),
      // the long rear screen under louvres
      one('rear', rect(-0.82, 0.08, 0.82, 0.93, 0.05), GAP, true), one('rear', rect(-0.78, 0.1, 0.78, 0.91, 0.05), MAT.glass, true), ...[0.14, 0.25, 0.36, 0.47, 0.58, 0.69].map((v) => one('rear', rect(-0.76, v, 0.76, v + 0.06), paint, true)),
    ],
    steering: STEERING.gt_sixties, trim: { kind: 'race' }, seats: { mat: metal(0x26262a, 0.85, 0), rear: null, high: 0.52 },
    wheel: (side, i) => centreLock({ r: 0.332, rim: 0.2, width: i > 1 ? 0.33 : 0.25, spokes: 6, arm: 0.055, side }, ALLOY),
    more: (s) => {
      s.slab(paint, [[1.78, 0.77], [2.08, 0.84], [2.08, 0.825], [1.78, 0.75]], 1.36);
      for (const x of [-0.09, 0.09]) s.tube(ALLOY, [x, 0.5, 1.6], [x, 0.5, 2.16], 0.045, 16).tube(GAP, [x, 0.5, 2.05], [x, 0.5, 2.164], 0.038, 14);
      s.box(MAT.engine, [0.4, 0.16, 0.3], [0, 0.4, 1.8], undefined, 0.05).box(MAT.engine, [0.56, 0.16, 0.7], [0, 0.68, 0.98], undefined, 0.04);
      for (const x of [-0.13, 0.13]) for (const z of [0.76, 0.9, 1.04, 1.18]) s.tube(ALLOY, [x, 0.72, z], [x, 0.81, z], 0.036, 12);
      mirror(s, paint, 0.7, 0.86, -0.62, [0.13, 0.08, 0.08]);
      wipers(s, 0.735, -1.0, 0.36, 0.14);
    },
  }));
}
