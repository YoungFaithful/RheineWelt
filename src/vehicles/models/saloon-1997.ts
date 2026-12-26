// The big calm saloon of the middle nineties: long boot, smooth flanks with one guard strip, a bright line round the side
// windows, wide tail lamps with a dark inner half, five broad arms in the wheels. Made in code, no badge, no lettering.
import * as THREE from 'three';
import { WOOD } from '../cabin';
import { CAR_PROFILES, STEERING } from '../car-profiles';
import { CHROME, GAP, alloyWheel, buildCar } from '../coachwork';
import { CarLens, CarMetal } from '../paint';
import { even, oval, rect, rounded, strip, type P2 } from '../shell';
import { MAT } from '../sketch';
import type { VehicleView } from '../view';
import { amber, both, colourOf, grow, housing, lampEye, lampSet, lens, mirror, one, pane, plates, redGlass, screens, wipers, type Colours } from './car-parts';
import { GLOSS, bars, bonnet, door, handles, pipes, seats } from './cars-2005';

/** Colours of the time; the silver one first. */
export const COLOURS_1997: Colours = [[0xa9aeb1, true], [0x10151f, true], [0x123329, true], [0x4a0f18, true], [0xdedfda, false]];
/** Glass of the inner half of the tail lamps: smoked, a little red. */
const SMOKED_RED = new CarLens({ color: 0x25090a, roughness: 0.05, metalness: 0.25 });
const SLATS = new CarMetal({ color: 0x2b2e31, roughness: 0.4, metalness: 0.3 });
const plastic = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.8 });

export function saloon1997View(o: { colour?: number } = {}): VehicleView {
  const p = CAR_PROFILES.saloon_1997;
  const paint = colourOf(p.id, COLOURS_1997, o.colour);
  const lamps = lampSet();
  const grille: P2[] = [[-0.33, 0.6], [0.33, 0.6], [0.36, 0.715], [-0.36, 0.715]];
  const lamp: P2[] = rounded([[0.385, 0.6], [1, 0.59], [1, 0.725], [0.415, 0.72]], 0.02);
  const lampSide: P2[] = rounded([[-2.6, 0.59], [-2.1, 0.607], [-2.06, 0.715], [-2.6, 0.72]], 0.02);
  const tail: P2[] = rounded([[0.4, 0.705], [1, 0.7], [1, 0.9], [0.405, 0.905]], 0.022);
  const tailSide: P2[] = rounded([[2.16, 0.715], [2.8, 0.7], [2.8, 0.9], [2.13, 0.905]], 0.03);
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.27, rear: 2.53,
      half: [[-2.27, 0.745], [-2.1, 0.81], [-1.8, 0.86], [-1.345, 0.882], [0, 0.885], [1.345, 0.884], [1.9, 0.865], [2.3, 0.835], [2.53, 0.775]],
      sill: [[-2.27, 0.24], [-1.8, 0.2], [0, 0.19], [1.8, 0.23], [2.53, 0.33]],
      belt: [[-2.27, 0.755], [-2.15, 0.8], [-1.7, 0.862], [-1.2, 0.905], [-0.85, 0.925], [0, 0.94], [1.3, 0.962], [2.0, 0.968], [2.53, 0.94]],
      crown: [[-2.27, 0.018], [-1.6, 0.045], [-0.85, 0.05], [1.9, 0.02], [2.3, 0.032], [2.53, 0.022]], crownPower: 3.6,
      section: [[0, 0.925], [0.16, 0.972], [0.42, 1], [0.64, 0.998], [0.86, 0.968], [1, 0.905]],
      nose: [[0.24, 0.06], [0.34, 0.006], [0.52, 0], [0.555, 0.006], [0.585, 0.03], [0.7, 0.05], [0.79, 0.09]], tail: [[0.33, 0.06], [0.43, 0.004], [0.62, 0], [0.655, 0.008], [0.69, 0.045], [0.9, 0.06], [0.97, 0.075]], bow: [0.2, 0.15],
      arch: { radius: 0.348, flare: 0.02, lip: paint },
      edge: { at: 0.88, deep: [[-2.0, 0], [-1.5, 0.008], [0, 0.012], [1.7, 0.01], [2.2, 0]] },
    },
    cabin: {
      screen: [[0, -0.9], [0.5, -0.57], [1, -0.17]], back: [[0, 1.93], [0.35, 1.7], [0.7, 1.43], [1, 1.16]],
      roof: [[-0.17, 1.345], [0.15, 1.385], [0.55, 1.396], [0.9, 1.382], [1.16, 1.35]], crown: 0.036,
      low: [[-0.9, 0.765], [0, 0.805], [1.2, 0.8], [1.93, 0.74]], high: [[-0.17, 0.585], [0.45, 0.615], [1.16, 0.59]], bulge: 0.022, bow: [0.16, 0.14],
    },
    bodyCuts: [
      one('front', rounded(grow(grille, 0.017), 0.025), CHROME), one('front', rounded(grow(grille, 0.004), 0.02), GAP), ...bars('front', [0.622, 0.646, 0.67, 0.694], 0.33, 0.01, SLATS),
      ...both('front', grow(lamp, 0.007), GAP), ...both('front', lamp, housing), ...lampEye(0.63, 0.658, 0.054, lamps.head), ...lampEye(0.49, 0.66, 0.046, lamps.head),
      ...both('front', rounded([[0.725, 0.606], [1, 0.603], [1, 0.712], [0.735, 0.711]], 0.012), amber), one('side', grow(lampSide, 0.007), GAP), one('side', lampSide, amber),
      // painted bumpers with a guard strip, the lower edge black with a wide intake and fog lamps
      ...both('front', strip([0.34, 0.563], [1, 0.565], 0.007), GAP), one('side', strip([-2.6, 0.565], [-1.67, 0.572], 0.007), GAP),
      one('front', rect(-1, 0, 1, 0.36), plastic), one('side', rect(-2.6, 0, -1.68, 0.36), plastic),
      one('front', rounded([[-0.45, 0.255], [0.45, 0.255], [0.47, 0.345], [-0.47, 0.345]], 0.02), GAP), ...bars('front', [0.28, 0.305, 0.33], 0.44, 0.007, SLATS), ...both('front', rounded([[0.53, 0.27], [0.7, 0.28], [0.7, 0.345], [0.54, 0.345]], 0.015), lens),
      // tail lamps right round the corner: outside clear red, the part on the boot lid smoked
      ...both('rear', grow(tail, 0.007), GAP), ...both('rear', tail, redGlass), ...both('rear', rect(0.415, 0.716, 0.555, 0.893, 0.012), SMOKED_RED), ...both('rear', strip([0.566, 0.7], [0.566, 0.91], 0.008), GAP),
      ...both('rear', rect(0.59, 0.815, 1, 0.885, 0.014), lamps.tail), ...both('rear', rect(0.59, 0.722, 1, 0.79, 0.014), lamps.brake),
      one('side', grow(tailSide, 0.007), GAP), one('side', tailSide, redGlass), one('side', rect(2.19, 0.815, 2.8, 0.885, 0.014), lamps.tail),
      // boot lid with the hollow of the plate between the lamps
      one('rear', rounded([[-0.33, 0.7], [0.33, 0.7], [0.33, 0.862], [-0.33, 0.862]], 0.012), GAP), one('rear', rounded([[-0.322, 0.708], [0.322, 0.708], [0.322, 0.854], [-0.322, 0.854]], 0.01), paint), one('rear', rect(-0.29, 0.842, 0.29, 0.853), GAP),
      one('rear', strip([-1, 0.672], [1, 0.672], 0.01), GAP), one('side', strip([1.7, 0.672], [2.8, 0.672], 0.007), GAP),
      one('rear', rect(-1, 0, 1, 0.4), plastic), one('side', rect(1.68, 0, 2.8, 0.4), plastic),
      ...door([-0.77, -0.82], [0.27, 0.3], 0.265, 0.95), ...door([0.27, 0.3], [0.965, 1.18], 0.265, 0.62), one('side', strip([0.965, 0.62], [1.18, 0.965]), GAP),
      one('side', rect(-1.01, 0.15, 1.01, 0.25), plastic), one('side', rounded([[-1.0, 0.725], [-0.93, 0.725], [-0.93, 0.752], [-1.0, 0.752]], 0.01), amber),
      { ...one('side', oval(1.68, 0.83, 0.085, 0.075), GAP), only: 1 }, { ...one('side', oval(1.68, 0.83, 0.079, 0.069), paint), only: 1 },
      ...bonnet([0.52, 0.72], [-2.16, -0.88]), one('front', strip([-1, 0.732], [1, 0.732], 0.007), GAP),
      one('top', strip([-0.72, 1.98], [0.72, 1.98], 0.008), GAP), ...both('top', strip([0.72, 1.98], [0.69, 2.6], 0.008), GAP),
    ],
    cabinCuts: [
      ...screens(GLOSS, 0.94, 0.91),
      // three side windows under one bright line, the posts between them black
      one('side', rounded([[-0.68, 0.945], [1.6, 0.985], [1.17, 1.318], [0.5, 1.352], [-0.14, 1.32], [-0.4, 1.19]], 0.035), CHROME),
      one('side', rounded([[-0.655, 0.962], [1.55, 0.998], [1.155, 1.302], [0.5, 1.337], [-0.13, 1.304], [-0.39, 1.178]], 0.03), GLOSS),
      ...pane([[-0.61, 0.974], [0.235, 0.985], [0.235, 1.314], [-0.12, 1.292], [-0.38, 1.166]], 0.02, []),
      ...pane([[0.32, 0.986], [1.06, 0.997], [1.06, 1.296], [0.5, 1.322], [0.32, 1.316]], 0.02, []),
      ...pane([[1.115, 0.999], [1.49, 1.008], [1.13, 1.288]], 0.015, []),
      ...both('top', strip([0.54, -0.1], [0.545, 1.05], 0.012), GAP),
    ],
    steering: STEERING.saloon_1997, trim: { accent: WOOD }, seats: seats(0x3a3c40, 1.1),
    wheel: (side) => alloyWheel({ r: 0.318, rim: 0.212, width: 0.215, spokes: 5, arm: 0.098, side }),
    more: (s, { side }) => {
      handles(s, side, paint, [0.14, 0.98], 0.8);
      pipes(s, [-0.52, -0.45], 0.29, 2.44, 0.024, false);
      for (const x of [-1, 1]) for (const [a, b] of [[-0.75, 0.255], [0.285, 0.935]] as const) s.pipe(paint, even(a, b, 6).map((z) => [x * (side(z, 0.525) - 0.003), 0.525, z] as const), 0.02, 8);
      s.tube(MAT.black, [0, 1.395, 1.0], [0, 1.52, 1.14], 0.004, 5);
      mirror(s, paint, 0.79, 0.98, -0.58, [0.18, 0.115, 0.1]);
      plates(s, [0, 0.45, -2.285], [0, 0.782, 2.49]);
      wipers(s, 0.962, -0.92, 0.48, 0.05);
    },
  });
}
