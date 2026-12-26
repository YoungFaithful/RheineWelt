// The four cars made in code. No badge, no lettering, no maker's grille: what one knows them by is their outline,
// the shape of the lamps and the proportions.
import * as THREE from 'three';
import { WOOD, TAN } from '../cabin';
import { CAR_PROFILES, STEERING } from '../car-profiles';
import { CHROME, GAP, alloyWheel, buildCar, bumper, cappedWheel, onSkin } from '../coachwork';
import { roomLight } from '../room-light';
import { roofTentOf, tentViews } from '../roof-tent';
import { oval, rect, rounded, strip, type Cut, type P2 } from '../shell';
import { MAT } from '../sketch';
import type { VehicleView } from '../view';
import { amber, both, colourOf, darkHousing, flushPlates, grow, lampEye, lampSet, lens, mirror, one, pane, plates, redGlass, screens, wipers, type Colours } from './car-parts';

/** Colours of the time, [colour, metallic]; every new car of a kind takes the next one. */
export const COLOURS = {
  suv_turbo: [[0x08090b, true], [0x9a9fa3, true], [0x14233f, true]],
  gt_track: [[0xf0b800, false], [0xe9eae6, false]],
  saloon_80s: [[0xa81a1c, false], [0xe6e6df, false], [0x3f6b52, true], [0x8f979c, true]],
  saloon_diesel: [[0xe2d8b8, false], [0xb9a888, false], [0x1f3b2c, false]],
} as const satisfies Record<string, Colours>;

// ------------------------------------------------------------------ the big fast off-roader
/** Cuts moved up. */
const lifted = (by: number, cuts: readonly Cut[]): Cut[] => cuts.map((c) => ({ ...c, shape: c.shape.map(([u, v]) => [u, v + by] as const) }));

export function suvTurboView(o: { colour?: number } = {}): VehicleView {
  const p = CAR_PROFILES.suv_turbo;
  const paint = colourOf('suv_turbo', COLOURS.suv_turbo, o.colour ?? 0); // black unless one asks for another (owner, 2026-12-23)
  const lamps = lampSet();
  // the lamps lie in the slope of the wings: low and rounded in front, running out to the back
  const lamp: P2[] = rounded([[0.45, 0.8], [0.58, 0.745], [0.8, 0.76], [1.05, 0.83], [1.05, 1.1], [0.5, 1.1], [0.46, 0.9]], 0.06);
  const lampTop: P2[] = [[0.47, -2.5], [1.05, -2.5], [1.05, -1.84], [0.8, -1.8], [0.7, -1.86], [0.56, -2.02], [0.48, -2.16]];
  const lampSide: P2[] = rounded([[-2.5, 0.79], [-2.13, 0.85], [-1.93, 0.96], [-1.8, 1.09], [-2.5, 1.09]], 0.03);
  const tailLamp: P2[] = rounded([[0.55, 0.95], [0.99, 0.94], [0.99, 1.19], [0.58, 1.19]], 0.045);
  const tents = tentViews();
  const view = buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.29, rear: 2.32,
      half: [[-2.29, 0.78], [-2.13, 0.89], [-1.9, 0.935], [-1.43, 0.95], [-0.6, 0.93], [0.7, 0.93], [1.43, 0.965], [1.95, 0.94], [2.18, 0.9], [2.32, 0.83]],
      sill: [[-2.29, 0.46], [-1.95, 0.4], [-0.9, 0.36], [0.9, 0.36], [1.9, 0.42], [2.32, 0.52]],
      belt: [[-2.29, 0.955], [-2.14, 1.03], [-1.8, 1.125], [-1.3, 1.195], [-0.95, 1.225], [0, 1.235], [1.2, 1.285], [2.0, 1.325], [2.32, 1.315]],
      crown: [[-2.29, 0.0], [-1.9, -0.012], [-1.4, 0.004], [-0.9, 0.04], [2.32, 0.02]], crownPower: 4,
      wings: { high: [[-2.29, 0], [-2.05, 0.02], [-1.6, 0.034], [-1.15, 0.026], [-0.85, 0], [2.32, 0]], at: 0.72, wide: 0.24, valley: 0.6 },
      edge: { at: 0.85, deep: [[-2.15, 0], [-1.75, 0.018], [0, 0.026], [1.8, 0.022], [2.2, 0.004]] },
      section: [[0, 0.94], [0.12, 0.97], [0.45, 1], [0.68, 0.99], [0.9, 0.955], [1, 0.915]],
      nose: [[0.46, 0.07], [0.56, 0.005], [0.72, 0.0], [0.82, 0.03], [0.98, 0.14]], tail: [[0.52, 0.09], [0.64, 0], [0.84, 0.01], [0.92, 0.05], [1.32, 0.12]], bow: [0.16, 0.1],
      arch: { radius: 0.435, flare: 0.05, lip: paint },
    },
    cabin: {
      screen: [[0, -0.98], [0.5, -0.66], [1, -0.3]], back: [[0, 2.2], [0.5, 1.98], [1, 1.66]],
      roof: [[-0.3, 1.67], [0.2, 1.73], [0.9, 1.735], [1.66, 1.69]], crown: 0.045,
      low: [[-1.1, 0.8], [-0.5, 0.86], [1.4, 0.87], [2.2, 0.81]], high: [[-0.3, 0.66], [0.4, 0.71], [1.2, 0.705], [1.66, 0.67]], bulge: 0.025, bow: [0.16, 0.12],
    },
    bodyCuts: [
      ...lifted(0.07, [
        // three wide openings close under the lamps, smooth painted metal below them
        one('front', rounded([[-0.43, 0.56], [0.43, 0.56], [0.5, 0.735], [-0.5, 0.735]], 0.045), GAP),
        ...both('front', rounded([[0.53, 0.57], [0.86, 0.6], [0.9, 0.735], [0.57, 0.735]], 0.04), GAP),
        ...[0.61, 0.695].flatMap((y) => [one('front', strip([-0.43, y], [0.43, y], 0.006), MAT.black), ...both('front', strip([0.58, y], [0.87, y], 0.006), MAT.black)]),
        one('front', strip([-0.46, 0.652], [0.46, 0.652], 0.018), paint), ...both('front', strip([0.55, 0.652], [0.89, 0.66], 0.018), paint),
        one('front', rounded([[-0.47, 0.365], [0.47, 0.365], [0.5, 0.485], [-0.5, 0.485]], 0.03), GAP),
        ...both('front', rounded([[0.56, 0.385], [0.84, 0.41], [0.86, 0.5], [0.57, 0.485]], 0.03), GAP),
        ...both('front', oval(0.7, 0.443, 0.038), CHROME), ...both('front', oval(0.7, 0.443, 0.032), lens),
        ...both('front', grow(lamp, 0.01), GAP), ...both('front', lamp, darkHousing), ...lampEye(0.605, 0.838, 0.047, lamps.head),
        ...both('front', oval(0.715, 0.812, 0.024), amber),
        one('side', grow(lampSide, 0.008), GAP), one('side', lampSide, darkHousing),
        // dark red glass, behind it two lit fields and a clear strip; the tailgate takes the inner end with it
        ...both('rear', grow(tailLamp, 0.01), GAP), ...both('rear', tailLamp, redGlass), ...both('rear', rect(0.62, 1.11, 1, 1.17, 0.02), lamps.tail), ...both('rear', rect(0.75, 0.965, 1, 1.035, 0.015), lamps.brake),
        ...both('rear', rect(0.6, 1.055, 1, 1.09, 0.008), lens), ...both('rear', rect(0.61, 0.97, 0.71, 1.03, 0.012), amber), ...both('rear', strip([0.73, 0.79], [0.7, 1.29], 0.014), GAP),
        one('side', grow(rounded([[1.95, 0.99], [2.5, 0.94], [2.5, 1.19], [1.93, 1.19]], 0.04), 0.01), GAP), one('side', rounded([[1.95, 0.99], [2.5, 0.94], [2.5, 1.19], [1.93, 1.19]], 0.04), redGlass), one('side', rect(1.99, 1.11, 2.5, 1.17, 0.015), lamps.tail), one('side', rect(1.99, 1.055, 2.5, 1.09, 0.008), lens),
        one('rear', strip([-0.98, 0.79], [0.98, 0.79], 0.01), GAP), one('rear', rect(-0.3, 0.83, 0.3, 0.99, 0.03), GAP),
      ]),
      // painted almost to the bottom, a narrow dark edge and a bright line along the doors
      one('front', rect(-1, 0.4, 1, 0.45), MAT.black), one('rear', rect(-1, 0.4, 1, 0.6), MAT.black), one('side', rect(-0.99, 0.3, 1.0, 0.42), MAT.black),
      one('side', strip([-0.84, 0.475], [0.86, 0.475], 0.02), CHROME),
      one('side', strip([-0.86, 0.5], [-0.95, 1.24]), GAP), one('side', strip([0.08, 0.5], [0.1, 1.25]), GAP), one('side', strip([-0.86, 0.5], [0.88, 0.5]), GAP),
      // hollows behind the handles, the filler flap on the right
      ...[-0.1, 0.9].map((z) => one('side', oval(z, 1.02, 0.085, 0.032, 12), GAP)), { ...one('side', oval(1.7, 1.0, 0.095, 0.095, 16), GAP), only: 1 as const }, { ...one('side', oval(1.7, 1.0, 0.085, 0.085, 16), paint), only: 1 as const }, one('side', strip([0.95, 0.94], [1.1, 1.29]), GAP), one('side', strip([0.9, 0.75], [0.95, 0.94]), GAP),
      ...both('top', grow(lampTop, 0.01), GAP), ...both('top', lampTop, darkHousing),
      ...([[CHROME, 1], [GAP, 0.91], [CHROME, 0.82], [lamps.head, 0.6]] as const).flatMap(([m, k]) => both('top', oval(0.74, -1.955, 0.055 * k, 0.07 * k), m)),
      ...both('top', strip([0.56, -2.02], [0.77, -1.08], 0.01), GAP), one('front', strip([-0.45, 0.905], [0.45, 0.905], 0.009), GAP),
    ],
    cabinCuts: [
      ...screens(MAT.black, 0.93, 0.9),
      ...pane([[-0.78, 1.27], [0.05, 1.275], [0.05, 1.655], [-0.31, 1.64]], 0.05, [[CHROME, 0.034], [MAT.black, 0.026]]),
      ...pane([[0.13, 1.275], [0.95, 1.315], [0.95, 1.66], [0.13, 1.66]], 0.05, [[CHROME, 0.034], [MAT.black, 0.026]]),
      ...pane([[1.06, 1.33], [1.62, 1.375], [1.42, 1.61], [1.06, 1.645]], 0.07, [[CHROME, 0.034], [MAT.black, 0.026]]),
    ],
    steering: STEERING.suv_turbo, trim: { automatic: true, lower: TAN }, seats: { mat: roomLight(new THREE.MeshStandardMaterial({ color: 0x8b7658, roughness: 0.7 }), 'leather'), rear: 1.15, high: 0.64 },
    wheel: (side) => alloyWheel({ r: p.wheelRadius, rim: 0.262, width: 0.295, spokes: 5, arm: 0.055, side }),
    more: (s, { side }) => {
      for (const x of [-1, 1]) {
        // roof rails the tent stands on
        s.pipe(MAT.dullSteel, [[x * 0.645, 1.69, -0.16], [x * 0.655, 1.775, -0.04], [x * 0.67, 1.8, 0.6], [x * 0.655, 1.785, 1.3], [x * 0.645, 1.7, 1.44]], 0.018, 8);
        for (const z of [-0.1, 0.9]) s.box(paint, [0.025, 0.03, 0.2], [x * (side(z, 1.025) + 0.022), 1.025, z], undefined, 0.012);
        for (const d of [0.44, 0.54]) s.tube(CHROME, [x * d, 0.55, 2.05], [x * d, 0.55, 2.33], 0.038, 14).tube(GAP, [x * d, 0.55, 2.2], [x * d, 0.55, 2.335], 0.03, 12);
      }
      mirror(s, paint, 0.87, 1.32, -0.68, [0.2, 0.17, 0.11]);
      plates(s, [0, 0.695, -2.325], [0, 0.98, 2.275]);
      wipers(s, 1.265, -1.04, 0.5, 0.04);
    },
  });
  view.body.add(tents.closed, tents.open);
  view.animate = (car) => {
    const state = roofTentOf(car);
    tents.closed.visible = state === 'closed';
    tents.open.visible = state === 'open';
  };
  return view;
}

// ------------------------------------------------------------------ the rear-engined track car
export function gtTrackView(o: { colour?: number } = {}): VehicleView {
  const p = CAR_PROFILES.gt_track;
  const paint = colourOf('gt_track', COLOURS.gt_track, o.colour);
  const lamps = lampSet();
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.13, rear: 2.27,
      half: [[-2.13, 0.6], [-2.0, 0.74], [-1.8, 0.825], [-1.18, 0.868], [-0.4, 0.85], [0.4, 0.855], [0.95, 0.885], [1.3, 0.89], [1.75, 0.86], [2.05, 0.79], [2.27, 0.68]],
      sill: [[-2.13, 0.16], [-1.6, 0.15], [0, 0.17], [1.6, 0.18], [2.27, 0.27]],
      // the wings stand higher than the lid between them
      belt: [[-2.13, 0.5], [-1.98, 0.6], [-1.75, 0.705], [-1.4, 0.775], [-1.0, 0.815], [-0.5, 0.83], [0.4, 0.84], [1.1, 0.875], [1.5, 0.87], [1.9, 0.83], [2.27, 0.755]],
      crown: [[-2.13, 0.03], [-1.85, 0], [-1.4, -0.03], [-0.9, 0.02], [0, 0.04], [1.1, 0.05], [1.7, 0.09], [2.27, 0.05]], crownPower: 4,
      section: [[0, 0.93], [0.15, 0.965], [0.42, 0.985], [0.62, 1], [0.8, 0.975], [0.93, 0.905], [1, 0.83]],
      nose: [[0.15, 0.03], [0.3, 0], [0.42, 0.03], [0.55, 0.12]], tail: [[0.26, 0.16], [0.42, 0.02], [0.55, 0], [0.66, 0.04], [0.76, 0.12]], bow: [0.3, 0.26],
      arch: { radius: 0.365, flare: 0.022, lip: paint },
    },
    cabin: {
      screen: [[0, -0.86], [0.5, -0.46], [1, -0.02]], back: [[0, 1.78], [0.3, 1.5], [0.65, 1.08], [1, 0.5]],
      roof: [[-0.02, 1.195], [0.25, 1.235], [0.5, 1.215]], crown: 0.05,
      low: [[-0.86, 0.68], [-0.3, 0.735], [0.5, 0.745], [1.2, 0.68], [1.78, 0.5]], high: [[-0.1, 0.5], [0.25, 0.525], [0.6, 0.5], [1.2, 0.47], [1.78, 0.42]], bulge: 0.045, bow: [0.22, 0.2],
    },
    bodyCuts: [
      one('front', rounded([[-0.4, 0.215], [0.4, 0.215], [0.44, 0.33], [-0.44, 0.33]], 0.03), GAP),
      one('front', rect(-0.268, 0.352, 0.268, 0.468, 0.01), GAP), one('front', rect(-0.26, 0.36, 0.26, 0.46), MAT.plate), // in the curve of the nose, flush
      ...both('front', rounded([[0.47, 0.22], [0.72, 0.25], [0.74, 0.345], [0.5, 0.33]], 0.03), GAP),
      ...both('rear', rounded([[0.34, 0.585], [0.95, 0.555], [0.95, 0.745], [0.42, 0.72]], 0.03), lamps.tail), ...both('rear', rect(0.47, 0.675, 0.66, 0.725, 0.015), lamps.brake), ...both('rear', rect(0.7, 0.62, 0.95, 0.73, 0.01), amber),
      one('side', rounded([[1.88, 0.64], [2.35, 0.555], [2.35, 0.75], [1.93, 0.745]], 0.03), lamps.tail),
      one('rear', rect(-0.26, 0.5, 0.26, 0.62, 0.02), GAP), one('rear', rect(-0.6, 0.2, 0.6, 0.31, 0.03), GAP),
      ...both('rear', rounded([[0.55, 0.34], [0.72, 0.34], [0.72, 0.42], [0.55, 0.4]], 0.02), GAP),
      one('side', strip([-0.66, 0.24], [-0.74, 0.86]), GAP), one('side', strip([0.44, 0.26], [0.62, 0.62]), GAP), one('side', strip([0.62, 0.62], [0.6, 0.88]), GAP), one('side', strip([-0.66, 0.25], [0.44, 0.26]), GAP),
      ...both('top', strip([0.46, -1.62], [0.58, -0.95], 0.008), GAP), one('top', strip([-0.46, -1.62], [0.46, -1.62], 0.008), GAP),
      ...both('top', strip([0.52, 1.55], [0.5, 2.15], 0.008), GAP),
    ],
    cabinCuts: [
      one('front', rect(-0.93, 0.02, 0.93, 0.96, 0.06), MAT.black, true), one('front', rect(-0.9, 0.05, 0.9, 0.94, 0.06), MAT.glass, true),
      one('rear', rounded([[-0.8, 0.36], [0.8, 0.36], [0.82, 0.93], [-0.82, 0.93]], 0.1), MAT.black, true), one('rear', rounded([[-0.75, 0.39], [0.75, 0.39], [0.77, 0.905], [-0.77, 0.905]], 0.1), MAT.glass, true),
      one('rear', rect(-0.6, 0.12, 0.6, 0.27, 0.02), GAP, true),
      ...pane([[-0.62, 0.875], [0.5, 0.885], [0.5, 1.155], [0.12, 1.165], [-0.1, 1.135]], 0.05, [[MAT.black, 0.018]]),
      ...pane([[0.56, 0.89], [1.13, 0.925], [0.86, 1.08], [0.56, 1.145]], 0.05, [[MAT.black, 0.018]]),
    ],
    steering: STEERING.gt_track, trim: { board: 'sport', wheel: 'sport', accent: MAT.frame }, seats: { mat: roomLight(new THREE.MeshStandardMaterial({ color: 0x3a3b3f, roughness: 0.85 }), 'weave'), rear: null, high: 0.63 },
    wheel: (side, i) => alloyWheel({ r: 0.325, rim: 0.24, width: i > 1 ? 0.3 : 0.24, spokes: 10, arm: 0.028, calliper: MAT.red, side }),
    more: (s, { side, body }) => {
      for (const x of [-1, 1]) {
        // round lamps lying in the wings, the amber part below, all under one glass
        onSkin(s, lens, body, x * 0.79, 0.085, [0.118, 0.185, 0.055]);
        onSkin(s, lamps.head, body, x * 0.78, 0.094, [0.07, 0.08, 0.057], 0.008);
        onSkin(s, amber, body, x * 0.8, 0.055, [0.085, 0.05, 0.05], 0.02);
        s.box(paint, [0.02, 0.03, 0.17], [x * (side(0.36, 0.72) + 0.012), 0.72, 0.36], undefined, 0.01)
          // the wing's posts and end plates
          .box(MAT.black, [0.035, 0.27, 0.2], [x * 0.46, 0.97, 1.96], [0.25, 0, 0], 0.012).box(MAT.black, [0.018, 0.1, 0.3], [x * 0.68, 1.115, 2.05], undefined, 0.006)
          .box(MAT.black, [0.03, 0.05, 1.45], [x * 0.79, 0.185, 0], undefined, 0.014)
          .tube(CHROME, [x * 0.065, 0.29, 2.1], [x * 0.065, 0.29, 2.27], 0.045, 14).tube(GAP, [x * 0.065, 0.29, 2.15], [x * 0.065, 0.29, 2.274], 0.037, 12);
      }
      s.slab(MAT.black, [[1.9, 1.09], [1.95, 1.115], [2.08, 1.125], [2.2, 1.15], [2.2, 1.135], [2.08, 1.1], [1.95, 1.085]], 1.35);
      s.slab(paint, [[1.62, 0.885], [1.9, 0.89], [2.1, 0.9], [2.22, 0.925], [2.225, 0.905], [2.12, 0.78], [1.62, 0.78]], 1.06, 0, 0.02); // the raised lid the wing stands on
      bumper(s, MAT.black, { reach: -2.12, dir: -1, half: 0.79, y: 0.165, high: 0.04, wrap: 0.42, bow: 0.16, round: 0.3 }); // front lip
      mirror(s, paint, 0.75, 0.93, -0.52, [0.17, 0.11, 0.11]);
      s.box(MAT.plate, [0.52, 0.11, 0.012], [0, 0.56, 2.275]);
      wipers(s, 0.87, -0.89, 0.5, 0.04);
      flushPlates(s);
    },
  });
}

// ------------------------------------------------------------------ the boxy saloon from Munich
export function saloon80sView(o: { colour?: number } = {}): VehicleView {
  const p = CAR_PROFILES.saloon_80s;
  const paint = colourOf('saloon_80s', COLOURS.saloon_80s, o.colour);
  const lamps = lampSet();
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -1.98, rear: 2.24,
      half: [[-1.98, 0.775], [-1.85, 0.8], [-1.3, 0.82], [0, 0.825], [1.3, 0.82], [2.0, 0.8], [2.24, 0.775]],
      sill: [[-1.98, 0.3], [-1.6, 0.23], [0, 0.22], [1.6, 0.24], [2.24, 0.34]],
      belt: [[-1.98, 0.785], [-1.6, 0.825], [-0.8, 0.88], [0, 0.89], [1.4, 0.895], [2.24, 0.885]],
      crown: [[-1.98, 0.012], [-1.2, 0.035], [2.24, 0.02]], crownPower: 4,
      section: [[0, 0.93], [0.2, 0.97], [0.55, 1], [0.72, 0.995], [0.76, 0.975], [0.95, 0.955], [1, 0.935]],
      // the nose leans forward at the top
      nose: [[0.3, 0.1], [0.5, 0.065], [0.785, 0]], tail: [[0.34, 0.08], [0.55, 0.01], [0.8, 0], [0.89, 0.03]], bow: [0.05, 0.03],
      arch: { radius: 0.355, flare: 0.012, lip: MAT.black },
    },
    cabin: {
      screen: [[0, -0.8], [1, -0.16]], back: [[0, 1.42], [1, 0.95]],
      roof: [[-0.16, 1.32], [0.4, 1.35], [0.95, 1.325]], crown: 0.03,
      low: [[-0.8, 0.72], [0, 0.755], [1.42, 0.73]], high: [[-0.2, 0.565], [0.4, 0.585], [1, 0.57]], bulge: 0.008, bow: [0.07, 0.05],
    },
    bodyCuts: [
      one('front', rect(-0.76, 0.575, 0.76, 0.755, 0.02), GAP),
      ...both('rear', rect(0.352, 0.592, 0.79, 0.783, 0.018), GAP), ...both('rear', rect(0.36, 0.6, 0.78, 0.775, 0.015), redGlass), ...both('rear', rect(0.375, 0.695, 0.585, 0.762, 0.01), lamps.tail), ...both('rear', rect(0.6, 0.695, 0.765, 0.762, 0.01), amber), ...both('rear', rect(0.375, 0.61, 0.58, 0.68, 0.01), lens), ...both('rear', rect(0.6, 0.61, 0.765, 0.68, 0.01), lamps.brake),
      one('rear', rect(-0.3, 0.6, 0.3, 0.765, 0.01), GAP), one('rear', strip([-0.77, 0.795], [0.77, 0.795], 0.01), GAP),
      // hollows behind the handles, the filler flap on the right
      ...[0.08, 0.86].map((z) => one('side', oval(z, 0.77, 0.09, 0.028, 8), GAP)), { ...one('side', rect(1.5, 0.69, 1.66, 0.84, 0.025), GAP), only: 1 as const }, { ...one('side', rect(1.507, 0.697, 1.653, 0.833, 0.02), paint), only: 1 as const },
      one('side', rect(-0.85, 0.485, 0.86, 0.53), MAT.black), one('side', rect(-1.68, 0.485, -1.63, 0.53), MAT.black), one('side', rect(1.69, 0.485, 1.95, 0.53), MAT.black),
      one('side', rounded([[-1.8, 0.6], [-1.68, 0.6], [-1.68, 0.64], [-1.8, 0.64]], 0.01), amber),
      one('side', strip([-0.72, 0.27], [-0.76, 0.9]), GAP), one('side', strip([0.24, 0.27], [0.26, 0.9]), GAP), one('side', strip([0.96, 0.62], [1.1, 0.9]), GAP), one('side', strip([-0.72, 0.28], [0.9, 0.28]), GAP),
      ...both('top', strip([0.7, -1.94], [0.7, -0.85], 0.008), GAP), ...both('top', strip([0.66, 1.42], [0.68, 2.2], 0.008), GAP), one('top', strip([-0.7, -0.86], [0.7, -0.86], 0.03), GAP),
      ...both('top', strip([0.26, -1.95], [0.36, -0.9], 0.005), GAP),
    ],
    cabinCuts: [
      ...screens(MAT.black, 0.94, 0.9),
      ...pane([[-0.64, 0.925], [0.2, 0.925], [0.2, 1.285], [-0.11, 1.275]], 0.02, [[CHROME, 0.034], [MAT.black, 0.026]]),
      // the rear one with its kink at the foot
      ...pane([[0.29, 0.925], [0.93, 0.925], [1.07, 0.985], [0.86, 1.285], [0.29, 1.29]], 0.02, [[CHROME, 0.034], [MAT.black, 0.026]]),
    ],
    steering: STEERING.saloon_80s, trim: { wheel: 'thin', accent: MAT.frame }, seats: { mat: roomLight(new THREE.MeshStandardMaterial({ color: 0x44464b, roughness: 0.95 }), 'weave'), rear: 0.92, high: 0.62 },
    wheel: (side) => alloyWheel({ r: 0.305, rim: 0.205, width: 0.2, spokes: 14, arm: 0.024, side }),
    more: (s, { side }) => {
      for (const x of [-1, 1]) {
        for (const [d, r] of [[0.635, 0.079], [0.45, 0.07]] as const) {
          s.add(CHROME, new THREE.TorusGeometry(r, 0.008, 4, 18), [x * d, 0.665, -1.985]).ball(lens, [r - 0.003, r - 0.003, 0.026], [x * d, 0.665, -1.972], undefined, 10).ball(lamps.head, [r * 0.55, r * 0.55, 0.026], [x * d, 0.665, -1.986], undefined, 8);
        }
        for (const z of [0.08, 0.86]) s.box(MAT.black, [0.02, 0.028, 0.15], [x * (side(z, 0.77) + 0.01), 0.77, z], undefined, 0.008);
      }
      for (const y of [0.6, 0.635, 0.67, 0.705, 0.735]) for (const x of [-1, 1]) s.box(MAT.black, [0.21, 0.01, 0.02], [x * 0.24, y, -1.958]);
      // a plain upright grille
      s.box(CHROME, [0.24, 0.185, 0.03], [0, 0.665, -1.965], [-0.1, 0, 0], 0.02).box(GAP, [0.205, 0.15, 0.034], [0, 0.665, -1.967], [-0.1, 0, 0], 0.012);
      for (const x of [-0.075, -0.045, -0.015, 0.015, 0.045, 0.075]) s.box(MAT.dullSteel, [0.007, 0.15, 0.036], [x, 0.665, -1.968], [-0.1, 0, 0]);
      bumper(s, paint, { reach: -2.03, dir: -1, half: 0.825, y: 0.49, high: 0.13, wrap: 0.42, bow: 0.05 });
      bumper(s, MAT.black, { reach: -2.045, dir: -1, half: 0.832, y: 0.505, high: 0.05, wrap: 0.42, bow: 0.05 });
      bumper(s, MAT.black, { reach: -2.0, dir: -1, half: 0.78, y: 0.34, high: 0.17, wrap: 0.3, bow: 0.05 });
      bumper(s, paint, { reach: 2.25, dir: 1, half: 0.825, y: 0.49, high: 0.13, wrap: 0.5, bow: 0.04 });
      bumper(s, MAT.black, { reach: 2.265, dir: 1, half: 0.832, y: 0.505, high: 0.05, wrap: 0.5, bow: 0.04 });
      for (const x of [-1, 1]) s.box(amber, [0.18, 0.045, 0.02], [x * 0.52, 0.4, -2.03]);
      s.tube(MAT.steel, [-0.5, 0.28, 2.0], [-0.5, 0.28, 2.27], 0.024, 10).tube(MAT.steel, [-0.43, 0.28, 2.0], [-0.43, 0.28, 2.27], 0.024, 10);
      mirror(s, MAT.black, 0.76, 0.97, -0.55, [0.16, 0.1, 0.09]);
      plates(s, [0, 0.49, -2.09], [0, 0.67, 2.25]);
      wipers(s, 0.915, -0.82, 0.48, 0.05);
    },
  });
}

// ------------------------------------------------------------------ the diesel saloon from Stuttgart
export function saloonDieselView(o: { colour?: number } = {}): VehicleView {
  const p = CAR_PROFILES.saloon_diesel;
  const paint = colourOf('saloon_diesel', COLOURS.saloon_diesel, o.colour);
  const lamps = lampSet();
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.12, rear: 2.46,
      half: [[-2.12, 0.81], [-1.95, 0.855], [-1.4, 0.88], [0, 0.893], [1.4, 0.885], [2.1, 0.855], [2.46, 0.79]],
      sill: [[-2.12, 0.34], [-1.7, 0.26], [0, 0.24], [1.7, 0.27], [2.46, 0.38]],
      belt: [[-2.12, 0.82], [-1.7, 0.865], [-0.85, 0.92], [0, 0.93], [1.5, 0.93], [2.1, 0.895], [2.46, 0.845]],
      crown: [[-2.12, 0.04], [-1.3, 0.055], [1.5, 0.03], [2.46, 0.03]], crownPower: 2.6,
      section: [[0, 0.92], [0.2, 0.965], [0.5, 0.995], [0.7, 1], [0.86, 0.98], [0.95, 0.945], [1, 0.9]],
      nose: [[0.34, 0.06], [0.55, 0], [0.82, 0.045]], tail: [[0.38, 0.07], [0.55, 0], [0.7, 0.0], [0.86, 0.07]], bow: [0.06, 0.1],
      arch: { radius: 0.37, flare: 0.016, lip: paint },
    },
    cabin: {
      screen: [[0, -0.86], [1, -0.18]], back: [[0, 1.68], [0.5, 1.4], [1, 1.08]],
      roof: [[-0.18, 1.365], [0.4, 1.4], [1.08, 1.365]], crown: 0.04,
      low: [[-0.9, 0.77], [0, 0.8], [1.68, 0.75]], high: [[-0.2, 0.6], [0.4, 0.625], [1.1, 0.6]], bulge: 0.018, bow: [0.1, 0.12],
    },
    bodyCuts: [
      // wide flat glasses with the round lamps behind them, amber at the corners
      ...both('front', rect(0.3, 0.575, 0.86, 0.785, 0.03), CHROME), ...both('front', rect(0.315, 0.59, 0.72, 0.77, 0.025), lens), ...both('front', rect(0.735, 0.59, 0.86, 0.77, 0.02), amber),
      ...both('front', oval(0.6, 0.68, 0.082), lamps.head), ...both('front', oval(0.415, 0.68, 0.068), lamps.head),
      one('side', rect(-2.2, 0.59, -1.93, 0.77, 0.02), amber),
      ...both('rear', rect(0.4, 0.6, 0.9, 0.79, 0.02), lamps.tail), ...both('rear', rect(0.74, 0.6, 0.9, 0.79, 0.01), amber), ...both('rear', rect(0.41, 0.61, 0.53, 0.78, 0.01), lens), ...both('rear', rect(0.55, 0.61, 0.72, 0.68, 0.01), lamps.brake),
      ...[0.635, 0.672, 0.71, 0.748].flatMap((y) => both('rear', strip([0.4, y], [0.88, y], 0.007), GAP)),
      one('side', rect(2.17, 0.6, 2.5, 0.79, 0.02), amber),
      one('side', rect(-0.93, 0.5, 0.96, 0.55), MAT.black), one('side', rect(-0.93, 0.55, 0.96, 0.558), CHROME), one('side', rect(1.83, 0.5, 2.2, 0.55), MAT.black), one('side', rect(1.83, 0.55, 2.2, 0.558), CHROME),
      one('side', strip([-0.78, 0.3], [-0.82, 0.94]), GAP), one('side', strip([0.26, 0.3], [0.28, 0.94]), GAP), one('side', strip([1.05, 0.66], [1.24, 0.94]), GAP), one('side', strip([-0.78, 0.31], [0.98, 0.31]), GAP),
      ...both('top', strip([0.7, -2.0], [0.72, -0.92], 0.008), GAP), ...both('top', strip([0.68, 1.75], [0.64, 2.3], 0.008), GAP),
      ...both('top', strip([0.2, -2.02], [0.3, -0.95], 0.006), GAP), one('top', rect(-0.5, -1.02, 0.5, -0.95, 0.01), GAP),
    ],
    cabinCuts: [
      ...screens(CHROME, 0.94, 0.9),
      ...pane([[-0.68, 0.965], [0.21, 0.965], [0.21, 1.325], [-0.11, 1.315]], 0.03, [[CHROME, 0.028], [GAP, 0.016]]),
      ...pane([[0.31, 0.965], [1.06, 0.965], [1.02, 1.315], [0.31, 1.33]], 0.03, [[CHROME, 0.028], [GAP, 0.016]]),
      ...pane([[1.13, 0.97], [1.3, 0.985], [1.1, 1.24]], 0.02, [[CHROME, 0.026], [GAP, 0.014]]),
    ],
    steering: STEERING.saloon_diesel, trim: { wheel: 'thin', accent: WOOD }, seats: { mat: roomLight(new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.8 }), 'leather'), rear: 1.15, high: 0.64 },
    wheel: (side) => cappedWheel({ r: 0.317, rim: 0.2, width: 0.19, plate: paint, ring: CHROME, holes: 12, side }),
    more: (s, { side }) => {
      // upright grille with a chrome frame, standing a little proud
      s.box(CHROME, [0.5, 0.37, 0.12], [0, 0.71, -2.1], [-0.05, 0, 0], 0.03).box(GAP, [0.44, 0.3, 0.13], [0, 0.7, -2.106], [-0.05, 0, 0], 0.01);
      for (let i = 0; i < 7; i++) s.box(CHROME, [0.44, 0.008, 0.02], [0, 0.575 + i * 0.042, -2.166 - (0.575 + i * 0.042 - 0.7) * 0.05]);
      s.box(CHROME, [0.012, 0.3, 0.142], [0, 0.7, -2.107], [-0.05, 0, 0]);
      for (const x of [-1, 1]) for (const z of [0.1, 0.98]) s.box(CHROME, [0.024, 0.026, 0.16], [x * (side(z, 0.8) + 0.012), 0.8, z], undefined, 0.01);
      bumper(s, CHROME, { reach: -2.2, dir: -1, half: 0.895, y: 0.465, high: 0.14, wrap: 0.42, bow: 0.06 });
      bumper(s, MAT.black, { reach: -2.22, dir: -1, half: 0.905, y: 0.465, high: 0.05, wrap: 0.42, bow: 0.06 });
      bumper(s, CHROME, { reach: 2.55, dir: 1, half: 0.895, y: 0.475, high: 0.14, wrap: 0.66, bow: 0.09 });
      bumper(s, MAT.black, { reach: 2.57, dir: 1, half: 0.905, y: 0.475, high: 0.05, wrap: 0.66, bow: 0.09 });
      s.tube(MAT.steel, [-0.52, 0.29, 2.2], [-0.52, 0.29, 2.52], 0.026, 10);
      s.tube(CHROME, [0.75, 0.92, -1.05], [0.79, 1.65, -0.98], 0.004, 5);
      mirror(s, CHROME, 0.8, 1.0, -0.6, [0.16, 0.1, 0.07]);
      plates(s, [0, 0.395, -2.24], [0, 0.69, 2.475]);
      wipers(s, 0.96, -0.9, 0.5, 0.05);
    },
  });
}
