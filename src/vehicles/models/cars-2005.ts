// Ten cars of the years around 2005, made in code like those of cars.ts: no badge, no lettering, no maker's grille.
// Outline, lamps, wings and scoops say what kind of car each one is.
import * as THREE from 'three';
import { WOOD } from '../cabin';
import { CAR_PROFILES, STEERING } from '../car-profiles';
import { ALLOY, CHROME, GAP, alloyWheel, buildCar, bumper, onSkin } from '../coachwork';
import { roomLight } from '../room-light';
import { even, oval, rect, rounded, shell, strip, type Bend, type Cut, type Face, type P2 } from '../shell';
import { CarMetal } from '../paint';
import { MAT, type Sketch } from '../sketch';
import type { VehicleView } from '../view';
import { amber, both, colourOf, flushPlates, grow, housing, lampEye, lampSet, lens, mirror, one, pane, plates, redGlass, screens, wipers, type Colours } from './car-parts';

type Options = { colour?: number };
const metal = (color: number, roughness: number, metalness: number): THREE.MeshStandardMaterial => (roughness < 0.5 ? new CarMetal({ color, roughness, metalness }) : new THREE.MeshStandardMaterial({ color, roughness, metalness }));
const GOLD = metal(0xb08a3a, 0.35, 0.65);
const GUNMETAL = metal(0x4c5054, 0.35, 0.7);
export const GLOSS = metal(0x0a0b0d, 0.08, 0);
const WHITE = metal(0xeceded, 0.16, 0);
const SMOKED = metal(0x2b2f33, 0.05, 0.3);
export const seats = (color: number, rear: number | null, high = 0.62) => ({ mat: roomLight(new THREE.MeshStandardMaterial({ color, roughness: 0.85 }), 'weave'), rear, high });

/** Tail pipes ending at `z`; `twin` = the same again on the other side. */
export function pipes(s: Sketch, xs: readonly number[], y: number, z: number, r: number, twin = true): void {
  for (const x of twin ? xs.flatMap((v) => [-v, v]) : xs) s.tube(CHROME, [x, y, z - 0.45], [x, y, z], r, 16).tube(GAP, [x, y, z - 0.1], [x, y, z + 0.004], r * 0.82, 14);
}
/** Door handles standing on the metal. */
export function handles(s: Sketch, side: (z: number, y: number) => number, mat: THREE.Material, zs: readonly number[], y: number): void {
  for (const x of [-1, 1]) for (const z of zs) s.box(mat, [0.022, 0.03, 0.17], [x * (side(z, y) + 0.01), y, z], undefined, 0.01);
}
/** Honeycomb: dark cells in rows; `half` = half the width at that height. */
function honeycomb(y0: number, y1: number, half: (y: number) => number, r: number, mat: THREE.Material): Cut[] {
  const out: Cut[] = [];
  for (let row = 0, y = y0 + r; y < y1 - r * 0.6; row++, y += r * 1.62) {
    for (let x = row % 2 ? r * 0.95 : 0; x < half(y) - r; x += r * 1.9) for (const u of x ? [-x, x] : [0]) out.push(one('front', Array.from({ length: 6 }, (_, i) => [u + Math.sin((i * Math.PI) / 3) * r * 0.84, y + Math.cos((i * Math.PI) / 3) * r * 0.84] as const), mat));
  }
  return out;
}
/** Level bars across an opening. */
export const bars = (face: Face, ys: readonly number[], half: number, width: number, mat: THREE.Material): Cut[] => ys.map((y) => one(face, strip([-half, y], [half, y], width), mat));
/** Gaps round one door: from its front edge to its rear edge, top at `high`. */
export const door = (front: P2, rear: P2, low: number, high: number): Cut[] => [one('side', strip([front[0], low], [front[1], high]), GAP), one('side', strip([rear[0], low], [rear[1], high]), GAP), one('side', strip([front[0], low + 0.004], [rear[0], low + 0.004]), GAP)];
/** Gaps of the bonnet: [half width in front, behind], [z in front, behind]. */
export const bonnet = (x: P2, z: P2): Cut[] => [...both('top', strip([x[0], z[0]], [x[1], z[1]], 0.008), GAP), one('top', strip([-x[0], z[0]], [x[0], z[0]], 0.008), GAP)];
/** The wing's section, nose at 0: [z, y] in shares of its depth. */
const AERO: readonly P2[] = [[0, 0.02], [0.1, 0.12], [0.45, 0.19], [1, 0.27], [1, 0.22], [0.45, 0.01], [0.12, -0.05]];
const wing = (s: Sketch, mat: THREE.Material, z: number, y: number, deep: number, width: number, bevel = 0): void => void s.slab(mat, AERO.map(([u, v]) => [z + u * deep, y + v * deep] as const), width, 0, bevel);

/** A lip on the edge of the boot lid, following its curve: `across` = share of the width, `deep` = share of the length. */
function lip(s: Sketch, mat: THREE.Material, body: Bend, across: number, deep: number, high: number): void {
  shell(s, {
    bend: (a, b, c) => {
      const [x, y, z] = body(a * across, 1, 1 - deep * (1 - c));
      const up = high * c * c * (1 - 0.35 * a ** 6);
      return [x, y - 0.02 + b * (0.022 + up), z + b * up * 0.45];
    },
    a: even(-1, 1, 20), b: [0, 1], c: even(0, 1, 6), mat, cuts: [], crease: 40,
  });
}
/** Raised metal on the bonnet that runs out softly at its edges; `from`, `to` = shares of the car's length. */
function dome(s: Sketch, mat: THREE.Material, body: Bend, o: { across: number; from: number; to: number; high: number }): void {
  const soft = (t: number): number => Math.min(1, Math.max(0, t)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, t)));
  shell(s, {
    bend: (a, b, c) => {
      const [x, y, z] = body(a * o.across * (0.72 + 0.28 * c), 1, o.from + (o.to - o.from) * c);
      return [x, y + (b ? 0.0015 + o.high * soft((1 - Math.abs(a)) / 0.38) * soft(c / 0.35) * soft((1 - c) / 0.2) : -0.01), z];
    },
    a: even(-1, 1, 24), b: [0, 1], c: even(0, 1, 20), mat, cuts: [], crease: 60,
  });
}

/** Colours of the time, [colour, metallic]; every new car of a kind takes the next one. */
export const COLOURS_2005 = {
  mini_retro: [[0xa8141a, false], [0x1d4a86, true], [0x1c3a2a, true]],
  hatch_turbo: [[0xe8e8e4, false], [0xb3141b, false], [0x17181b, true], [0x8d949a, true]],
  hatch_2000: [[0xa4a9ad, true], [0x0f1012, true], [0x14234a, true], [0xa0121a, false]],
  roadster: [[0x1d4633, true], [0xb5161b, false], [0x9fb0bd, true]],
  rally_awd: [[0x1a3f9c, true], [0xe9eaea, false], [0x8e9499, true]],
  coupe_v6: [[0xb9521a, true], [0xa4a9ad, true], [0x15203f, true]],
  muscle_v8: [[0x8f1016, true], [0x142a5e, true], [0x101113, true]],
  coupe_six: [[0x3f6ea8, true], [0xd9b41c, false], [0x9aa0a5, true]],
  coupe_biturbo: [[0xb11016, false], [0x141518, true], [0xe6e7e6, false]],
  saloon_v8: [[0x9a9fa3, true], [0x101114, true], [0x18243c, true]],
  wedge_v10: [[0xe87a08, true], [0xf0c40a, false], [0x1a1b1e, true]],
} as const satisfies Record<string, Colours>;

// ------------------------------------------------------------------ small, upright, white roof
export function miniRetroView(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.mini_retro;
  const paint = colourOf(p.id, COLOURS_2005.mini_retro, o.colour);
  const lamps = lampSet();
  const tail: P2[] = rounded([[0.56, 0.66], [0.72, 0.66], [0.71, 0.92], [0.57, 0.92]], 0.05);
  const arch = (z: number, r: number, mat: THREE.Material): Cut => one('side', oval(z, 0.305, r, r, 40), mat);
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -1.86, rear: 1.79,
      half: [[-1.86, 0.7], [-1.72, 0.775], [-1.5, 0.82], [-1.23, 0.838], [0, 0.835], [1.23, 0.85], [1.55, 0.83], [1.79, 0.765]],
      sill: [[-1.86, 0.25], [-1.5, 0.2], [0, 0.19], [1.5, 0.21], [1.79, 0.28]],
      belt: [[-1.86, 0.77], [-1.76, 0.835], [-1.55, 0.88], [-1.2, 0.915], [-0.8, 0.94], [0, 0.955], [1.79, 0.985]],
      crown: [[-1.86, 0.03], [-1.4, 0.055], [-0.8, 0.045], [1.79, 0.02]], crownPower: 3,
      section: [[0, 0.94], [0.2, 0.985], [0.45, 1], [0.7, 0.985], [0.9, 0.95], [1, 0.9]],
      nose: [[0.25, 0.05], [0.4, 0], [0.6, 0.01], [0.82, 0.06]], tail: [[0.3, 0.05], [0.42, 0], [0.7, 0.02], [1, 0.07]], bow: [0.2, 0.12],
      arch: { radius: 0.345, flare: 0.03, lip: MAT.black },
    },
    cabin: {
      screen: [[0, -0.84], [1, -0.4]], back: [[0, 1.7], [1, 1.46]],
      roof: [[-0.4, 1.345], [0.4, 1.375], [1.46, 1.335]], crown: 0.03,
      low: [[-0.84, 0.735], [0, 0.755], [1.7, 0.72]], high: [[-0.4, 0.615], [0.5, 0.635], [1.46, 0.61]], bulge: 0.015, bow: [0.14, 0.1],
    },
    bodyCuts: [
      one('front', rounded([[-0.34, 0.565], [0.34, 0.565], [0.4, 0.7], [-0.4, 0.7]], 0.05), CHROME), one('front', rounded([[-0.32, 0.58], [0.32, 0.58], [0.375, 0.685], [-0.375, 0.685]], 0.04), GAP),
      ...bars('front', [0.615, 0.65], 0.33, 0.012, CHROME),
      one('front', rounded([[-0.46, 0.3], [0.46, 0.3], [0.42, 0.42], [-0.42, 0.42]], 0.04), GAP), ...bars('front', [0.34, 0.38], 0.4, 0.01, MAT.dullSteel),
      ...both('front', oval(0.565, 0.375, 0.05), CHROME), ...both('front', oval(0.565, 0.375, 0.042), lens),
      one('rear', strip([-0.7, 0.62], [0.7, 0.62], 0.008), GAP), one('rear', rect(-0.3, 0.68, 0.3, 0.84, 0.02), GAP), one('rear', rect(-0.42, 0.24, 0.42, 0.37, 0.04), GAP),
      ...both('rear', grow(tail, 0.014), CHROME), ...both('rear', tail, redGlass), ...both('rear', oval(0.64, 0.79, 0.066), lamps.tail), ...both('rear', oval(0.64, 0.79, 0.038), amber), ...both('rear', rect(0.585, 0.855, 0.695, 0.905, 0.015), lamps.brake), ...both('rear', rect(0.59, 0.675, 0.69, 0.71, 0.012), lens),
      // black below and round the wheels
      one('side', rect(-1.0, 0.1, 1.0, 0.285), MAT.black), arch(-1.2335, 0.395, MAT.black), arch(1.2335, 0.395, MAT.black),
      one('side', rounded([[-0.86, 0.62], [-0.74, 0.66], [-0.74, 0.72], [-0.86, 0.72]], 0.015), GAP), one('side', rect(-0.85, 0.66, -0.76, 0.705, 0.012), amber),
      ...door([-0.66, -0.68], [0.42, 0.44], 0.29, 0.97),
      // the hollow behind the handle, the round filler flap on the right
      one('side', oval(0.3, 0.83, 0.095, 0.03, 12), GAP), { ...one('side', oval(1.36, 0.83, 0.07, 0.07, 16), GAP), only: 1 as const }, { ...one('side', oval(1.36, 0.83, 0.062, 0.062, 16), paint), only: 1 as const },
      ...bonnet([0.5, 0.66], [-1.7, -0.8]), ...both('top', rect(0.16, -1.9, 0.34, -0.6), WHITE),
    ],
    cabinCuts: [
      one('side', rect(-0.1, -0.1, 1.1, 1.1), GLOSS, true), one('front', rect(-1.1, -0.1, 1.1, 1.1), GLOSS, true), one('rear', rect(-1.1, -0.1, 1.1, 1.1), GLOSS, true),
      one('front', rect(-0.93, 0.05, 0.93, 0.9, 0.05), MAT.glass, true), one('rear', rect(-0.86, 0.12, 0.86, 0.84, 0.08), MAT.glass, true),
      ...pane([[-0.6, 0.985], [0.4, 0.985], [0.4, 1.28], [-0.33, 1.28]], 0.03, []), ...pane([[0.47, 0.985], [1.42, 1.0], [1.32, 1.28], [0.47, 1.285]], 0.05, []),
      // the bright line under the windows
      one('side', strip([-0.66, 0.966], [1.6, 0.98], 0.012), CHROME),
      ...(['side', 'front', 'rear'] as const).map((f) => one(f, rect(-1.1, 0.915, 1.1, 1.1), WHITE, true)), one('top', rect(-1.1, -0.1, 1.1, 1.1), WHITE, true),
    ],
    steering: STEERING.mini_retro, trim: { board: 'small', wheel: 'sport', accent: paint }, seats: seats(0x2a2c30, 0.95),
    wheel: (side) => alloyWheel({ r: 0.305, rim: 0.215, width: 0.2, spokes: 8, arm: 0.036, mat: WHITE, side }),
    more: (s, { side }) => {
      for (const x of [-1, 1]) {
        // big round lamps standing in the corners of the bonnet
        s.add(CHROME, new THREE.TorusGeometry(0.112, 0.012, 8, 30), [x * 0.565, 0.7, -1.712], [0.12, x * -0.42, 0]).ball(lens, [0.108, 0.108, 0.035], [x * 0.565, 0.7, -1.705], [0.12, x * -0.42, 0], 22).ball(lamps.head, [0.066, 0.066, 0.034], [x * 0.569, 0.702, -1.715], [0.12, x * -0.42, 0], 18);
      }
      s.box(paint, [0.4, 0.05, 0.3], [0, 0.955, -1.2], [0.07, 0, 0], 0.024).box(GAP, [0.33, 0.026, 0.02], [0, 0.953, -1.348], [0.07, 0, 0]);
      s.box(WHITE, [1.12, 0.03, 0.2], [0, 1.35, 1.5], [0.1, 0, 0], 0.013);
      handles(s, side, CHROME, [0.3], 0.83);
      pipes(s, [0.055], 0.29, 1.79, 0.036);
      bumper(s, CHROME, { reach: -1.878, dir: -1, half: 0.735, y: 0.49, high: 0.022, wrap: 0.2, bow: 0.2 });
      mirror(s, WHITE, 0.74, 1.005, -0.5, [0.16, 0.12, 0.1]);
      plates(s, [0, 0.49, -1.905], [0, 0.76, 1.785]);
      wipers(s, 0.985, -0.88, 0.45, 0.04);
    },
  });
}

// ------------------------------------------------------------------ the compact one with the honeycomb
export function hatchTurboView(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.hatch_turbo;
  const paint = colourOf(p.id, COLOURS_2005.hatch_turbo, o.colour);
  const lamps = lampSet();
  const grille: P2[] = [[-0.35, 0.29], [0.35, 0.29], [0.5, 0.735], [-0.5, 0.735]];
  const lamp: P2[] = rounded([[0.52, 0.575], [0.74, 0.555], [1, 0.61], [1, 0.755], [0.56, 0.735]], 0.03);
  const lampSide: P2[] = rounded([[-2.4, 0.6], [-1.95, 0.64], [-1.68, 0.82], [-2.0, 0.79], [-2.4, 0.74]], 0.02);
  const tail: P2[] = rounded([[0.5, 0.8], [1, 0.76], [1, 0.985], [0.53, 0.985]], 0.06);
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.16, rear: 2.05,
      half: [[-2.16, 0.74], [-2.0, 0.81], [-1.7, 0.86], [-1.29, 0.878], [0, 0.872], [1.29, 0.885], [1.75, 0.872], [2.05, 0.835]],
      sill: [[-2.16, 0.22], [-1.7, 0.19], [0, 0.19], [1.6, 0.21], [2.05, 0.28]],
      belt: [[-2.16, 0.75], [-2.02, 0.81], [-1.65, 0.885], [-1.2, 0.935], [-0.9, 0.955], [0, 0.965], [1.3, 0.99], [2.05, 0.995]],
      crown: [[-2.16, 0.015], [-1.6, 0.04], [-0.9, 0.045], [2.05, 0.02]], crownPower: 4,
      section: [[0, 0.935], [0.18, 0.975], [0.45, 1], [0.68, 0.995], [0.88, 0.965], [1, 0.915]],
      nose: [[0.22, 0.06], [0.36, 0], [0.55, 0.01], [0.78, 0.06]], tail: [[0.3, 0.05], [0.45, 0], [0.7, 0], [1.02, 0.035]], bow: [0.2, 0.1],
      arch: { radius: 0.355, flare: 0.022, lip: paint },
    },
    cabin: {
      screen: [[0, -1.02], [0.5, -0.7], [1, -0.33]], back: [[0, 1.98], [0.5, 1.86], [1, 1.56]],
      roof: [[-0.33, 1.405], [0.3, 1.44], [1.0, 1.425], [1.56, 1.385]], crown: 0.035,
      low: [[-1.02, 0.76], [-0.3, 0.8], [1.2, 0.8], [1.98, 0.755]], high: [[-0.33, 0.6], [0.4, 0.635], [1.56, 0.6]], bulge: 0.02, bow: [0.16, 0.1],
    },
    bodyCuts: [
      // one dark band from the bonnet down to the lip, a red line round its upper part
      one('front', rounded(grow(grille, 0.022), 0.04), GLOSS), one('front', rounded(grille, 0.03), MAT.frame), ...honeycomb(0.3, 0.74, (y) => 0.35 + (y - 0.29) * 0.357, 0.03, GLOSS),
      ...both('front', strip([0.434, 0.53], [0.506, 0.734], 0.016), MAT.red), one('front', strip([-0.506, 0.731], [0.506, 0.731], 0.016), MAT.red), one('front', strip([-0.434, 0.535], [0.434, 0.535], 0.016), MAT.red),
      ...both('front', rounded([[0.47, 0.28], [0.78, 0.31], [0.76, 0.43], [0.52, 0.43]], 0.03), GLOSS), ...both('front', oval(0.63, 0.355, 0.045), lens),
      ...both('front', grow(lamp, 0.008), GAP), ...both('front', lamp, housing), ...both('front', oval(0.625, 0.65, 0.056), lamps.head), ...both('front', oval(0.745, 0.66, 0.058), lamps.head),
      one('side', lampSide, housing), one('side', rounded([[-2.0, 0.67], [-1.92, 0.675], [-1.81, 0.75], [-1.94, 0.75]], 0.01), amber),
      ...both('rear', grow(tail, 0.012), GAP), ...both('rear', tail, SMOKED), ...both('rear', oval(0.6, 0.87, 0.075), lamps.tail), ...both('rear', oval(0.6, 0.87, 0.035), lens), ...both('rear', oval(0.735, 0.865, 0.06), lamps.brake),
      one('side', rounded([[1.72, 0.79], [2.3, 0.75], [2.3, 0.975], [1.8, 0.955]], 0.05), GAP), one('side', rounded([[1.735, 0.8], [2.3, 0.76], [2.3, 0.965], [1.81, 0.945]], 0.045), lamps.tail),
      one('rear', rect(-0.29, 0.66, 0.29, 0.79, 0.02), GAP), one('rear', strip([-0.8, 0.62], [0.8, 0.62], 0.01), GAP), one('rear', rounded([[-0.62, 0.2], [0.62, 0.2], [0.56, 0.36], [-0.56, 0.36]], 0.03), GLOSS),
      one('side', rect(-0.95, 0.15, 0.95, 0.245), GLOSS), one('side', strip([-0.84, 0.56], [0.9, 0.58], 0.012), GAP),
      ...door([-0.8, -0.85], [0.16, 0.18], 0.27, 0.98), ...door([0.16, 0.18], [0.88, 1.06], 0.27, 0.6), one('side', strip([0.88, 0.6], [1.06, 1.0]), GAP),
      ...bonnet([0.56, 0.7], [-2.05, -0.92]), ...both('top', strip([0.3, -2.02], [0.44, -0.95], 0.006), GAP),
    ],
    cabinCuts: [
      ...screens(GLOSS, 0.93, 0.88),
      one('side', rect(0.05, 0.98, 0.3, 1.375), GLOSS),
      ...pane([[-0.79, 0.995], [0.13, 1.0], [0.13, 1.355], [-0.33, 1.345]], 0.03, [[GLOSS, 0.024]]),
      ...pane([[0.22, 1.0], [0.92, 1.01], [1.06, 1.06], [0.98, 1.34], [0.22, 1.36]], 0.04, [[GLOSS, 0.024]]),
    ],
    steering: STEERING.hatch_turbo, trim: { board: 'small' }, seats: seats(0x3a3b3f, 1.1),
    wheel: (side) => alloyWheel({ r: 0.317, rim: 0.235, width: 0.225, spokes: 5, arm: 0.085, calliper: MAT.red, side }),
    more: (s, { side }) => {
      s.box(paint, [1.12, 0.035, 0.22], [0, 1.408, 1.6], [0.13, 0, 0], 0.016).box(lamps.brake, [0.3, 0.014, 0.01], [0, 1.393, 1.71]);
      handles(s, side, paint, [0.05, 0.96], 0.85);
      pipes(s, [-0.5, -0.42], 0.27, 1.99, 0.036, false);
      bumper(s, GLOSS, { reach: -2.165, dir: -1, half: 0.765, y: 0.215, high: 0.035, wrap: 0.35, bow: 0.2, round: 0.2 });
      mirror(s, paint, 0.79, 1.02, -0.68, [0.17, 0.13, 0.1]);
      plates(s, [0, 0.475, -2.172], [0, 0.725, 2.05]);
      wipers(s, 0.995, -1.05, 0.5, 0.04);
    },
  });
}

// ------------------------------------------------------------------ the open two-seater
export function roadsterView(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.roadster;
  const paint = colourOf(p.id, COLOURS_2005.roadster, o.colour);
  const lamps = lampSet();
  const cloth = metal(0x1b1b1d, 0.98, 0);
  const tail: P2[] = rounded([[0.36, 0.56], [0.95, 0.53], [0.95, 0.67], [0.4, 0.68]], 0.06);
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -1.95, rear: 2.02,
      half: [[-1.95, 0.58], [-1.82, 0.7], [-1.55, 0.79], [-1.13, 0.83], [-0.3, 0.8], [0.5, 0.808], [1.13, 0.84], [1.6, 0.795], [2.02, 0.64]],
      sill: [[-1.95, 0.22], [-1.5, 0.17], [0, 0.17], [1.6, 0.2], [2.02, 0.3]],
      belt: [[-1.95, 0.5], [-1.82, 0.6], [-1.55, 0.705], [-1.13, 0.765], [-0.65, 0.785], [0.2, 0.78], [0.7, 0.795], [1.13, 0.825], [1.6, 0.8], [2.02, 0.71]],
      crown: [[-1.95, 0.03], [-1.5, 0.03], [-0.7, 0.05], [1.0, 0.03], [2.02, 0.05]], crownPower: 3,
      section: [[0, 0.91], [0.16, 0.955], [0.42, 0.985], [0.62, 1], [0.82, 0.97], [0.94, 0.9], [1, 0.83]],
      nose: [[0.2, 0.05], [0.33, 0], [0.45, 0.02], [0.55, 0.09]], tail: [[0.28, 0.12], [0.45, 0.01], [0.55, 0], [0.75, 0.09]], bow: [0.28, 0.24],
      arch: { radius: 0.33, flare: 0.02, lip: paint },
    },
    cabin: {
      // only the windscreen of it is left, see the cuts
      screen: [[0, -0.7], [1, -0.2]], back: [[0, 1.0], [1, 0.98]], roof: [[-0.2, 1.15], [1, 1.15]], crown: 0.03,
      low: [[-0.7, 0.655], [0, 0.67], [1.0, 0.64]], high: [[-0.2, 0.565], [1, 0.55]], bulge: 0.01, bow: [0.17, 0.05],
    },
    bodyCuts: [
      one('front', rounded([[-0.36, 0.27], [0.36, 0.27], [0.44, 0.35], [0.3, 0.42], [-0.3, 0.42], [-0.44, 0.35]], 0.05), GAP),
      ...both('front', oval(0.485, 0.29, 0.034), lens), one('front', rect(-0.26, 0.43, 0.26, 0.525), MAT.plate),
      ...both('rear', grow(tail, 0.01), GAP), ...both('rear', tail, redGlass), ...both('rear', oval(0.52, 0.615, 0.05), lamps.tail), ...both('rear', oval(0.52, 0.615, 0.032), lamps.brake), ...both('rear', rect(0.6, 0.57, 0.95, 0.65, 0.02), amber),
      one('side', grow(rounded([[1.72, 0.57], [2.2, 0.53], [2.2, 0.67], [1.78, 0.67]], 0.04), 0.009), GAP), one('side', rounded([[1.72, 0.57], [2.2, 0.53], [2.2, 0.67], [1.78, 0.67]], 0.04), redGlass),
      one('rear', rect(-0.29, 0.5, 0.29, 0.63, 0.02), GAP), one('rear', rect(-0.26, 0.51, 0.26, 0.62), MAT.plate), one('rear', strip([-0.6, 0.44], [0.6, 0.44], 0.008), GAP),
      one('side', rect(-1.0, 0.55, -0.93, 0.58, 0.01), amber),
      ...door([-0.5, -0.52], [0.52, 0.56], 0.24, 0.8),
      // the hollow behind the handle, the filler flap on the left
      one('side', oval(0.4, 0.68, 0.095, 0.028, 12), GAP), { ...one('side', oval(1.34, 0.735, 0.062, 0.05, 16), GAP), only: -1 as const }, { ...one('side', oval(1.34, 0.735, 0.055, 0.043, 16), paint), only: -1 as const },
      ...bonnet([0.45, 0.62], [-1.58, -0.7]), ...both('top', strip([0.56, 1.25], [0.5, 1.88], 0.008), GAP), one('top', strip([-0.56, 1.25], [0.56, 1.25], 0.008), GAP),
    ],
    cabinCuts: [
      one('front', rect(-0.94, 0.0, 0.94, 0.9, 0.04), MAT.glass, true),
      one('side', [[-0.875, 0.45], [2, 0.45], [2, 1.5], [0.36, 1.5]], null), one('top', rect(-1.1, 0.055, 1.1, 1.1), null, true), one('rear', rect(-1.1, -0.1, 1.1, 1.1), null, true),
    ],
    steering: STEERING.roadster, trim: { board: 'sport', wheel: 'sport' }, seats: seats(0x6d4a2c, null, 0.58),
    wheel: (side) => alloyWheel({ r: 0.295, rim: 0.205, width: 0.195, spokes: 5, arm: 0.06, side }),
    more: (s, { side, body }) => {
      for (const x of [-1, 1]) {
        onSkin(s, lens, body, x * 0.74, 0.082, [0.105, 0.17, 0.05]);
        onSkin(s, lamps.head, body, x * 0.74, 0.088, [0.06, 0.07, 0.052], 0.006);
        onSkin(s, amber, body, x * 0.78, 0.053, [0.07, 0.04, 0.045], 0.014);
        // hoops behind the seats
        s.pipe(CHROME, [[x * 0.2, 0.72, 0.74], [x * 0.2, 0.96, 0.72], [x * 0.25, 1.03, 0.715], [x * 0.43, 1.03, 0.715], [x * 0.48, 0.96, 0.72], [x * 0.48, 0.72, 0.74]], 0.019, 8);
      }
      // the folded top
      s.box(cloth, [1.16, 0.11, 0.3], [0, 0.835, 1.0], [0.05, 0, 0], 0.05).box(cloth, [1.06, 0.07, 0.24], [0, 0.89, 0.98], [0.05, 0, 0], 0.034);
      handles(s, side, paint, [0.4], 0.68);
      pipes(s, [0.42], 0.27, 1.82, 0.04, false);
      mirror(s, paint, 0.655, 0.845, -0.32, [0.15, 0.1, 0.09]);
      wipers(s, 0.835, -0.76, 0.42, 0.04);
      flushPlates(s);
    },
  });
}

// ------------------------------------------------------------------ the rally saloon
export function rallyAwdView(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.rally_awd;
  const paint = colourOf(p.id, COLOURS_2005.rally_awd, o.colour);
  const lamps = lampSet();
  const lamp: P2[] = [[0.4, 0.61], [0.66, 0.575], [1, 0.62], [1, 0.755], [0.42, 0.7]];
  const lampSide: P2[] = [[-2.5, 0.615], [-2.0, 0.655], [-1.73, 0.825], [-2.0, 0.79], [-2.5, 0.745]];
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.24, rear: 2.25,
      half: [[-2.24, 0.77], [-2.1, 0.82], [-1.85, 0.858], [-1.31, 0.88], [-0.6, 0.85], [0.6, 0.85], [1.31, 0.88], [1.8, 0.86], [2.25, 0.8]],
      sill: [[-2.24, 0.18], [-1.7, 0.17], [0, 0.19], [1.7, 0.2], [2.25, 0.28]],
      belt: [[-2.24, 0.745], [-2.05, 0.8], [-1.6, 0.865], [-1.0, 0.925], [0, 0.945], [1.3, 0.975], [2.25, 0.985]],
      crown: [[-2.24, 0.015], [-1.4, 0.045], [-0.9, 0.045], [2.25, 0.02]], crownPower: 4,
      section: [[0, 0.94], [0.2, 0.98], [0.5, 1], [0.7, 0.995], [0.88, 0.97], [1, 0.92]],
      nose: [[0.18, 0.02], [0.35, 0], [0.56, 0.03], [0.76, 0.1]], tail: [[0.3, 0.05], [0.5, 0], [0.8, 0.01], [1, 0.05]], bow: [0.15, 0.09],
      arch: { radius: 0.365, flare: 0.045, lip: paint },
    },
    cabin: {
      screen: [[0, -0.93], [0.5, -0.6], [1, -0.23]], back: [[0, 1.62], [0.5, 1.38], [1, 1.05]],
      roof: [[-0.23, 1.375], [0.4, 1.41], [1.05, 1.37]], crown: 0.035,
      low: [[-0.93, 0.75], [0, 0.785], [1.62, 0.74]], high: [[-0.23, 0.575], [0.4, 0.6], [1.05, 0.575]], bulge: 0.012, bow: [0.13, 0.1],
    },
    bodyCuts: [
      // upper mouth between the lamps, below it the big one with the intercooler behind
      one('front', rounded([[-0.34, 0.585], [0.34, 0.585], [0.38, 0.7], [-0.38, 0.7]], 0.02), GAP), ...bars('front', [0.625, 0.66], 0.35, 0.01, MAT.frame),
      one('front', rounded([[-0.5, 0.24], [0.5, 0.24], [0.44, 0.47], [-0.44, 0.47]], 0.03), GAP), one('front', rect(-0.39, 0.275, 0.39, 0.435), MAT.dullSteel), ...bars('front', [0.3, 0.33, 0.36, 0.39, 0.42], 0.39, 0.011, GAP),
      ...both('front', rounded([[0.55, 0.25], [0.78, 0.27], [0.77, 0.46], [0.53, 0.46]], 0.03), GAP), ...both('front', oval(0.65, 0.355, 0.075), CHROME), ...both('front', oval(0.65, 0.355, 0.066), lens),
      ...both('front', grow(lamp, 0.008), GAP), ...both('front', lamp, SMOKED), ...both('front', oval(0.67, 0.657, 0.054), lamps.head), ...both('front', oval(0.52, 0.65, 0.046), lamps.head),
      one('side', lampSide, SMOKED), one('side', [[-2.02, 0.69], [-1.93, 0.71], [-1.83, 0.775], [-1.96, 0.77]], amber),
      ...both('rear', [[0.42, 0.74], [1, 0.68], [1, 0.93], [0.5, 0.93]], lamps.tail), ...both('rear', oval(0.6, 0.835, 0.056), lamps.brake), ...both('rear', oval(0.725, 0.83, 0.05), amber),
      one('side', [[1.95, 0.76], [2.5, 0.68], [2.5, 0.93], [2.0, 0.93]], lamps.tail),
      one('rear', rect(-0.3, 0.7, 0.3, 0.84, 0.02), GAP), one('rear', strip([-0.8, 0.6], [0.8, 0.6], 0.01), GAP), one('rear', rounded([[-0.6, 0.2], [0.6, 0.2], [0.52, 0.36], [-0.52, 0.36]], 0.03), GAP),
      one('side', rect(-0.9, 0.12, 0.9, 0.235), GAP), one('side', rounded([[-0.93, 0.52], [-0.83, 0.52], [-0.8, 0.64], [-0.9, 0.64]], 0.01), GAP),
      ...door([-0.72, -0.76], [0.24, 0.26], 0.26, 0.96), ...door([0.24, 0.26], [0.88, 1.08], 0.26, 0.62), one('side', strip([0.88, 0.62], [1.08, 0.98]), GAP),
      ...bonnet([0.62, 0.68], [-2.12, -0.9]), ...both('top', rounded([[0.36, -1.72], [0.56, -1.7], [0.56, -1.56], [0.36, -1.58]], 0.02), GAP), one('top', strip([-0.68, 1.68], [0.68, 1.68], 0.008), GAP), ...both('top', strip([0.68, 1.68], [0.68, 2.2], 0.008), GAP),
    ],
    cabinCuts: [
      ...screens(MAT.black, 0.93, 0.9),
      ...pane([[-0.69, 0.985], [0.2, 0.985], [0.2, 1.335], [-0.21, 1.325]], 0.03, [[MAT.black, 0.024]]),
      ...pane([[0.3, 0.985], [1.0, 0.995], [1.18, 1.05], [0.98, 1.31], [0.3, 1.34]], 0.03, [[MAT.black, 0.024]]),
    ],
    steering: STEERING.rally_awd, trim: { wheel: 'sport', accent: MAT.frame }, seats: seats(0x1d3f8c, 1.1),
    wheel: (side) => alloyWheel({ r: 0.322, rim: 0.24, width: 0.235, spokes: 6, arm: 0.03, pairs: true, mat: GOLD, calliper: MAT.red, side }),
    more: (s, { side }) => {
      // the scoop: open in front, falling to the windscreen
      s.slab(paint, [[-1.6, 0.93], [-1.615, 1.03], [-1.56, 1.05], [-1.3, 1.04], [-1.02, 0.985], [-1.02, 0.93]], 0.56, 0, 0.02).box(GAP, [0.47, 0.058, 0.03], [0, 0.99, -1.612]);
      // the wing stands on its end plates
      wing(s, paint, 1.92, 1.33, 0.32, 1.48);
      for (const x of [-1, 1]) {
        s.slab(paint, [[1.93, 0.96], [1.92, 1.33], [1.94, 1.38], [2.26, 1.44], [2.25, 1.33], [2.12, 1.24], [2.1, 0.96]], 0.04, x * 0.73, 0.01);
        for (const z of [1.72, -0.9]) s.box(GAP, [0.24, 0.2, 0.012], [x * 0.75, 0.16, z]);
      }
      handles(s, side, paint, [0.12, 0.92], 0.84);
      pipes(s, [0.52], 0.28, 2.2, 0.056, false);
      bumper(s, GAP, { reach: -2.255, dir: -1, half: 0.81, y: 0.175, high: 0.035, wrap: 0.4, bow: 0.15, round: 0.18 });
      mirror(s, paint, 0.775, 0.995, -0.6, [0.17, 0.12, 0.1]);
      plates(s, [0, 0.525, -2.255], [0, 0.77, 2.262]);
      wipers(s, 0.97, -0.97, 0.5, 0.04);
    },
  });
}

// ------------------------------------------------------------------ the long-nosed coupé with the falling roof
export function coupeV6View(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.coupe_v6;
  const paint = colourOf(p.id, COLOURS_2005.coupe_v6, o.colour);
  const lamps = lampSet();
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.13, rear: 2.18,
      half: [[-2.13, 0.68], [-1.98, 0.79], [-1.72, 0.86], [-1.325, 0.895], [-0.5, 0.862], [0.5, 0.868], [1.325, 0.912], [1.8, 0.88], [2.18, 0.78]],
      sill: [[-2.13, 0.18], [-1.6, 0.16], [0, 0.17], [1.6, 0.19], [2.18, 0.28]],
      belt: [[-2.13, 0.63], [-1.98, 0.71], [-1.7, 0.79], [-1.325, 0.84], [-0.8, 0.87], [0, 0.885], [0.8, 0.92], [1.4, 0.95], [2.18, 0.9]],
      crown: [[-2.13, 0.01], [-1.4, 0.03], [-0.8, 0.04], [1.4, 0.02], [2.18, 0.03]], crownPower: 4,
      section: [[0, 0.93], [0.18, 0.97], [0.45, 0.995], [0.65, 1], [0.85, 0.965], [0.95, 0.92], [1, 0.87]],
      nose: [[0.17, 0.05], [0.32, 0], [0.5, 0.02], [0.66, 0.08]], tail: [[0.28, 0.13], [0.45, 0.03], [0.65, 0], [0.92, 0.03]], bow: [0.24, 0.2],
      arch: { radius: 0.375, flare: 0.026, lip: paint },
    },
    cabin: {
      screen: [[0, -0.76], [0.5, -0.38], [1, 0.05]], back: [[0, 1.98], [0.35, 1.66], [0.7, 1.2], [1, 0.62]],
      roof: [[0.03, 1.245], [0.3, 1.275], [0.62, 1.26]], crown: 0.04,
      low: [[-0.76, 0.72], [-0.2, 0.765], [0.7, 0.76], [1.4, 0.68], [1.98, 0.55]], high: [[0, 0.525], [0.35, 0.545], [0.7, 0.52], [1.3, 0.47], [1.98, 0.42]], bulge: 0.03, bow: [0.18, 0.18],
    },
    bodyCuts: [
      // one plain wide mouth
      one('front', rounded([[-0.47, 0.25], [0.47, 0.25], [0.4, 0.56], [-0.4, 0.56]], 0.06), GAP), ...bars('front', [0.31, 0.37, 0.43, 0.49], 0.415, 0.009, MAT.frame), one('front', rect(-0.455, 0.37, 0.455, 0.485), paint), one('front', rect(-0.26, 0.373, 0.26, 0.482), MAT.plate),
      // tall lamps running up the wings
      ...both('front', [[0.5, 0.45], [1, 0.53], [1, 0.8], [0.51, 0.8]], lens), ...both('front', oval(0.585, 0.54, 0.052), lamps.head),
      ...both('top', [[0.51, -2.3], [1, -2.3], [1, -1.42], [0.76, -1.42], [0.52, -1.86]], lens), one('side', [[-2.3, 0.44], [-1.8, 0.485], [-1.5, 0.74], [-1.42, 1], [-2.3, 1]], lens),
      one('side', [[-1.74, 0.58], [-1.68, 0.61], [-1.54, 0.74], [-1.62, 0.74]], amber), ...both('top', oval(0.625, -1.74, 0.042), lamps.head),
      ...both('rear', rounded([[0.54, 0.6], [1, 0.52], [1, 0.86], [0.6, 0.85]], 0.04), lamps.tail), ...both('rear', rounded([[0.6, 0.74], [1, 0.73], [1, 0.83], [0.62, 0.825]], 0.02), lamps.brake), ...both('rear', rect(0.58, 0.665, 1, 0.715), lens),
      one('side', [[1.93, 0.6], [2.4, 0.52], [2.4, 0.86], [1.87, 0.86]], lamps.tail),
      one('rear', rounded([[-0.4, 0.55], [0.4, 0.55], [0.44, 0.7], [-0.44, 0.7]], 0.03), GAP), one('rear', rounded([[-0.7, 0.2], [0.7, 0.2], [0.6, 0.35], [-0.6, 0.35]], 0.03), GAP),
      ...door([-0.58, -0.62], [0.56, 0.66], 0.24, 0.93), ...bonnet([0.46, 0.64], [-1.98, -0.74]),
      // upright door handle at the rear edge
      one('side', rounded([[0.47, 0.72], [0.525, 0.72], [0.55, 0.87], [0.495, 0.87]], 0.012), ALLOY), one('side', rounded([[0.485, 0.74], [0.51, 0.74], [0.532, 0.85], [0.508, 0.85]], 0.008), GAP),
      one('top', strip([-0.55, 1.62], [0.55, 1.62], 0.008), GAP),
    ],
    cabinCuts: [
      one('front', rect(-0.93, 0.02, 0.93, 0.96, 0.06), GLOSS, true), one('front', rect(-0.9, 0.05, 0.9, 0.94, 0.06), MAT.glass, true),
      one('rear', rounded([[-0.84, 0.2], [0.84, 0.2], [0.84, 0.93], [-0.84, 0.93]], 0.1), GLOSS, true), one('rear', rounded([[-0.78, 0.23], [0.78, 0.23], [0.78, 0.905], [-0.78, 0.905]], 0.1), MAT.glass, true),
      ...pane([[-0.5, 0.925], [0.6, 0.955], [0.68, 1.18], [0.4, 1.215], [0.1, 1.2]], 0.05, [[GLOSS, 0.018]]),
      ...pane([[0.74, 0.96], [1.18, 0.985], [0.82, 1.14]], 0.03, [[GLOSS, 0.016]]),
    ],
    steering: STEERING.coupe_v6, trim: { board: 'sport', wheel: 'sport' }, seats: seats(0x8a4a22, null),
    wheel: (side, i) => alloyWheel({ r: 0.33, rim: 0.25, width: i > 1 ? 0.26 : 0.235, spokes: 6, arm: 0.05, side }),
    more: (s, { body }) => {
      pipes(s, [0.52], 0.28, 2.0, 0.055);
      bumper(s, GLOSS, { reach: -2.125, dir: -1, half: 0.73, y: 0.17, high: 0.035, wrap: 0.4, bow: 0.24, round: 0.25 });
      lip(s, paint, body, 0.94, 0.05, 0.035);
      mirror(s, paint, 0.745, 0.94, -0.38, [0.18, 0.12, 0.11]);
      s.box(MAT.plate, [0.52, 0.11, 0.012], [0, 0.62, 2.178]);
      wipers(s, 0.915, -0.8, 0.52, 0.05);
      flushPlates(s);
    },
  });
}

// ------------------------------------------------------------------ the American
export function muscleV8View(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.muscle_v8;
  const paint = colourOf(p.id, COLOURS_2005.muscle_v8, o.colour);
  const lamps = lampSet();
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.33, rear: 2.43,
      half: [[-2.33, 0.84], [-2.15, 0.885], [-1.36, 0.918], [0, 0.905], [1.36, 0.928], [2.0, 0.915], [2.43, 0.87]],
      sill: [[-2.33, 0.24], [-1.8, 0.21], [0, 0.2], [1.8, 0.23], [2.43, 0.32]],
      // the hip rises behind the door
      belt: [[-2.33, 0.85], [-2.0, 0.89], [-1.0, 0.94], [0, 0.955], [0.6, 0.97], [1.1, 1.03], [1.6, 1.05], [2.43, 1.04]],
      crown: [[-2.33, 0.015], [-1.5, 0.05], [-0.8, 0.05], [1.4, 0.015], [2.43, 0.015]], crownPower: 4,
      section: [[0, 0.93], [0.2, 0.965], [0.45, 0.985], [0.7, 1], [0.86, 0.985], [1, 0.93]],
      nose: [[0.24, 0.17], [0.42, 0.1], [0.58, 0.075], [0.86, 0]], tail: [[0.32, 0.12], [0.55, 0.05], [0.8, 0.02], [1.04, 0]], bow: [0.07, 0.05],
      arch: { radius: 0.39, flare: 0.022, lip: paint },
    },
    cabin: {
      screen: [[0, -0.7], [1, 0.0]], back: [[0, 1.72], [0.5, 1.28], [1, 0.76]],
      roof: [[0, 1.325], [0.35, 1.35], [0.76, 1.33]], crown: 0.035,
      low: [[-0.7, 0.76], [0, 0.8], [1.0, 0.79], [1.72, 0.72]], high: [[0, 0.575], [0.35, 0.59], [0.76, 0.57]], bulge: 0.012, bow: [0.12, 0.1],
    },
    bodyCuts: [
      // everything in one wide dark opening: two round lamps outside, two smaller inside
      one('front', rounded([[-0.77, 0.565], [0.77, 0.565], [0.795, 0.81], [-0.795, 0.81]], 0.05), GLOSS), ...bars('front', [0.605, 0.64, 0.675, 0.71, 0.745, 0.78], 0.72, 0.008, MAT.frame),
      one('front', rounded([[-0.62, 0.3], [0.62, 0.3], [0.56, 0.41], [-0.56, 0.41]], 0.03), GAP), ...both('front', rect(0.68, 0.45, 0.86, 0.505, 0.015), amber),
      // three upright lamps on each side
      one('rear', rounded([[-0.8, 0.69], [0.8, 0.69], [0.82, 0.955], [-0.82, 0.955]], 0.03), GLOSS),
      ...[0.45, 0.575, 0.7].flatMap((x) => [...both('rear', rect(x - 0.052, 0.71, x + 0.052, 0.935, 0.018), CHROME), ...both('rear', rect(x - 0.044, 0.718, x + 0.044, 0.927, 0.014), x < 0.6 ? lamps.brake : lamps.tail)]),
      one('rear', rect(-0.6, 0.25, 0.6, 0.38, 0.03), GAP),
      // scoop behind the door
      one('side', [[0.86, 0.62], [1.0, 0.7], [1.03, 0.86], [0.92, 0.86]], GAP), one('side', strip([-0.92, 0.36], [0.9, 0.4], 0.03), GAP), one('side', strip([-0.88, 0.8], [0.9, 0.83], 0.007), GAP),
      ...door([-0.66, -0.7], [0.68, 0.7], 0.27, 0.97), ...bonnet([0.72, 0.72], [-2.26, -0.72]), one('top', strip([-0.72, 1.8], [0.72, 1.8], 0.008), GAP),
      ...both('top', rect(0.07, -2.6, 0.3, 3), WHITE), ...both('front', rect(0.07, 0.81, 0.3, 1), WHITE),
    ],
    cabinCuts: [
      ...both('top', rect(0.12, -0.1, 0.52, 1.1), WHITE, true), ...both('rear', rect(0.12, -0.1, 0.43, 1.1), WHITE, true),
      ...screens(MAT.black, 0.94, 0.84),
      ...pane([[-0.5, 0.99], [0.68, 1.0], [0.62, 1.285], [0.02, 1.28]], 0.03, [[MAT.black, 0.022]]),
      ...pane([[0.8, 1.05], [1.12, 1.075], [0.86, 1.23], [0.76, 1.24]], 0.02, [[MAT.black, 0.018]]),
    ],
    steering: STEERING.muscle_v8, trim: { board: 'sport', wheel: 'sport' }, seats: seats(0x1c1d20, 1.12),
    wheel: (side) => alloyWheel({ r: 0.345, rim: 0.24, width: 0.25, spokes: 5, arm: 0.075, mat: CHROME, side }),
    more: (s, { side, body }) => {
      for (const x of [-1, 1]) {
        for (const [d, r] of [[0.655, 0.098], [0.42, 0.068]] as const) s.add(CHROME, new THREE.TorusGeometry(r, 0.009, 6, 28), [x * d, 0.69, -2.287 + d * d * 0.09]).ball(lamps.head, [r - 0.004, r - 0.004, 0.03], [x * d, 0.69, -2.274 + d * d * 0.09], undefined, 20);
      }
      bumper(s, paint, { reach: -2.3, dir: -1, half: 0.87, y: 0.495, high: 0.12, wrap: 0.3, bow: 0.06, round: 0.1 });
      bumper(s, paint, { reach: 2.41, dir: 1, half: 0.89, y: 0.55, high: 0.17, wrap: 0.35, bow: 0.05, round: 0.1 });
      lip(s, paint, body, 0.97, 0.07, 0.055);
      handles(s, side, paint, [0.5], 0.87);
      pipes(s, [0.52, 0.62], 0.29, 2.34, 0.042);
      mirror(s, paint, 0.82, 1.01, -0.36, [0.19, 0.12, 0.1]);
      plates(s, [0, 0.49, -2.342], [0, 0.55, 2.455]);
      wipers(s, 0.985, -0.75, 0.52, 0.05);
    },
  });
}

// ------------------------------------------------------------------ the straight six from Munich
export function coupeSixView(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.coupe_six;
  const paint = colourOf(p.id, COLOURS_2005.coupe_six, o.colour);
  const lamps = lampSet();
  const lamp: P2[] = rounded([[0.38, 0.59], [0.52, 0.565], [0.66, 0.585], [0.8, 0.565], [1, 0.59], [1, 0.71], [0.4, 0.7]], 0.025);
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.15, rear: 2.34,
      half: [[-2.15, 0.76], [-2.0, 0.825], [-1.75, 0.865], [-1.365, 0.885], [-0.6, 0.845], [0.5, 0.848], [1.365, 0.89], [1.9, 0.86], [2.34, 0.78]],
      sill: [[-2.15, 0.19], [-1.6, 0.18], [0, 0.19], [1.6, 0.2], [2.34, 0.28]],
      belt: [[-2.15, 0.715], [-1.98, 0.77], [-1.5, 0.84], [-0.9, 0.895], [0, 0.92], [1.3, 0.95], [2.34, 0.93]],
      crown: [[-2.15, 0.015], [-1.4, 0.04], [-0.9, 0.045], [1.4, 0.02], [2.34, 0.02]], crownPower: 4,
      section: [[0, 0.93], [0.18, 0.97], [0.45, 0.995], [0.68, 1], [0.86, 0.975], [1, 0.915]],
      nose: [[0.18, 0.05], [0.33, 0], [0.55, 0.02], [0.73, 0.06]], tail: [[0.28, 0.08], [0.45, 0.01], [0.7, 0], [0.94, 0.03]], bow: [0.2, 0.13],
      arch: { radius: 0.37, flare: 0.05, lip: paint },
    },
    cabin: {
      screen: [[0, -0.85], [0.5, -0.5], [1, -0.1]], back: [[0, 1.62], [0.5, 1.3], [1, 0.9]],
      roof: [[-0.1, 1.295], [0.35, 1.325], [0.9, 1.29]], crown: 0.035,
      low: [[-0.85, 0.74], [0, 0.775], [1.0, 0.765], [1.62, 0.7]], high: [[-0.1, 0.555], [0.35, 0.575], [0.9, 0.55]], bulge: 0.016, bow: [0.15, 0.13],
    },
    bodyCuts: [
      one('front', rounded([[-0.29, 0.585], [0.29, 0.585], [0.31, 0.695], [-0.31, 0.695]], 0.025), ALLOY), one('front', rounded([[-0.277, 0.597], [0.277, 0.597], [0.297, 0.683], [-0.297, 0.683]], 0.02), GAP),
      ...even(-0.24, 0.24, 8).map((x) => one('front', strip([x, 0.597], [x, 0.683], 0.009), ALLOY)),
      one('front', rounded([[-0.4, 0.24], [0.4, 0.24], [0.44, 0.44], [-0.44, 0.44]], 0.05), GAP), ...bars('front', [0.28, 0.32, 0.36, 0.4], 0.39, 0.009, MAT.frame),
      ...both('front', rounded([[0.5, 0.26], [0.78, 0.3], [0.77, 0.45], [0.52, 0.44]], 0.04), GAP), ...both('front', oval(0.62, 0.365, 0.05), lens),
      // twin round lamps under a glass with a wavy lower edge
      ...both('front', grow(lamp, 0.008), GAP), ...both('front', lamp, housing), ...both('front', oval(0.49, 0.637, 0.05), lamps.head), ...both('front', oval(0.65, 0.645, 0.055), lamps.head),
      one('side', rounded([[-2.4, 0.585], [-1.95, 0.625], [-1.75, 0.745], [-2.4, 0.71]], 0.02), amber),
      ...both('rear', rounded([[0.42, 0.7], [1, 0.68], [1, 0.87], [0.45, 0.875]], 0.03), lamps.tail), ...both('rear', rect(0.45, 0.715, 0.6, 0.76, 0.012), lens), ...both('rear', rect(0.61, 0.8, 1, 0.862, 0.012), amber), ...both('rear', rect(0.61, 0.71, 1, 0.75, 0.012), lamps.brake),
      one('side', rounded([[1.94, 0.71], [2.6, 0.68], [2.6, 0.87], [1.98, 0.865]], 0.03), lamps.tail),
      one('rear', rect(-0.29, 0.69, 0.29, 0.82, 0.02), GAP), one('rear', strip([-0.8, 0.62], [0.8, 0.62], 0.01), GAP), one('rear', rounded([[-0.6, 0.18], [0.6, 0.18], [0.5, 0.38], [-0.5, 0.38]], 0.04), GAP),
      // the gill behind the front wheel
      one('side', rounded([[-0.93, 0.57], [-0.76, 0.58], [-0.79, 0.67], [-0.92, 0.66]], 0.012), GAP), one('side', strip([-0.915, 0.618], [-0.775, 0.625], 0.013), CHROME),
      one('side', strip([-0.7, 0.5], [0.95, 0.52], 0.03), GAP),
      ...door([-0.66, -0.7], [0.6, 0.64], 0.25, 0.95), ...bonnet([0.56, 0.68], [-2.03, -0.82]), one('top', strip([-0.66, 1.7], [0.66, 1.7], 0.008), GAP), ...both('top', strip([0.66, 1.7], [0.64, 2.28], 0.008), GAP),
    ],
    cabinCuts: [
      ...screens(GLOSS, 0.93, 0.88),
      ...pane([[-0.58, 0.955], [0.57, 0.97], [0.57, 1.25], [-0.05, 1.25]], 0.03, [[GLOSS, 0.022]]),
      ...pane([[0.65, 0.97], [1.05, 0.985], [1.18, 1.03], [0.93, 1.21], [0.65, 1.25]], 0.03, [[GLOSS, 0.022]]),
    ],
    steering: STEERING.coupe_six, trim: { board: 'sport' }, seats: seats(0x2a2b2f, 1.05),
    wheel: (side, i) => alloyWheel({ r: 0.327, rim: 0.25, width: i > 1 ? 0.265 : 0.235, spokes: 7, arm: 0.024, pairs: true, side }),
    more: (s, { side, body }) => {
      dome(s, paint, body, { across: 0.46, from: 0.035, to: 0.28, high: 0.034 }); // over the engine
      lip(s, paint, body, 0.9, 0.04, 0.03);
      handles(s, side, paint, [0.45], 0.83);
      pipes(s, [0.3, 0.41], 0.27, 2.28, 0.043);
      bumper(s, GLOSS, { reach: -2.155, dir: -1, half: 0.785, y: 0.185, high: 0.03, wrap: 0.35, bow: 0.2, round: 0.2 });
      mirror(s, paint, 0.765, 0.97, -0.48, [0.18, 0.115, 0.1]);
      plates(s, [0, 0.51, -2.16], [0, 0.755, 2.35]);
      wipers(s, 0.945, -0.89, 0.5, 0.05);
    },
  });
}

// ------------------------------------------------------------------ the twin turbo with the hoop
export function coupeBiturboView(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.coupe_biturbo;
  const paint = colourOf(p.id, COLOURS_2005.coupe_biturbo, o.colour);
  const lamps = lampSet();
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.24, rear: 2.27,
      half: [[-2.24, 0.62], [-2.08, 0.76], [-1.8, 0.85], [-1.275, 0.89], [-0.4, 0.855], [0.4, 0.862], [1.275, 0.91], [1.8, 0.875], [2.27, 0.74]],
      sill: [[-2.24, 0.17], [-1.7, 0.15], [0, 0.17], [1.6, 0.19], [2.27, 0.28]],
      belt: [[-2.24, 0.55], [-2.08, 0.635], [-1.75, 0.73], [-1.275, 0.8], [-0.8, 0.825], [0, 0.85], [0.7, 0.895], [1.3, 0.935], [1.8, 0.93], [2.27, 0.86]],
      crown: [[-2.24, 0.02], [-1.6, 0.015], [-0.8, 0.045], [1.4, 0.02], [2.27, 0.04]], crownPower: 4,
      section: [[0, 0.92], [0.16, 0.96], [0.42, 0.985], [0.64, 1], [0.84, 0.965], [0.95, 0.9], [1, 0.84]],
      nose: [[0.16, 0.04], [0.3, 0], [0.42, 0.02], [0.58, 0.1]], tail: [[0.28, 0.14], [0.45, 0.02], [0.62, 0], [0.88, 0.07]], bow: [0.27, 0.23],
      arch: { radius: 0.37, flare: 0.024, lip: paint },
    },
    cabin: {
      screen: [[0, -0.78], [0.5, -0.4], [1, 0.02]], back: [[0, 1.92], [0.4, 1.5], [0.7, 1.12], [1, 0.62]],
      roof: [[0.02, 1.195], [0.3, 1.225], [0.62, 1.205]], crown: 0.04,
      low: [[-0.78, 0.7], [-0.2, 0.75], [0.7, 0.745], [1.92, 0.58]], high: [[0, 0.52], [0.35, 0.54], [0.8, 0.51], [1.92, 0.45]], bulge: 0.03, bow: [0.2, 0.18],
    },
    bodyCuts: [
      one('front', rounded([[-0.42, 0.22], [0.42, 0.22], [0.46, 0.41], [-0.46, 0.41]], 0.07), GAP), ...bars('front', [0.27, 0.315, 0.36], 0.41, 0.009, MAT.frame), ...both('front', rounded([[0.52, 0.25], [0.74, 0.28], [0.74, 0.4], [0.53, 0.4]], 0.04), GAP), ...both('front', oval(0.61, 0.33, 0.04), amber),
      // long glasses on the wings with three round lamps each
      ...both('top', rounded([[0.33, -1.92], [0.43, -1.99], [0.57, -1.86], [0.67, -1.72], [0.66, -1.58], [0.54, -1.56], [0.4, -1.74]], 0.05), SMOKED),
      // four round lamps on each side of the tail
      ...both('rear', rounded([[0.3, 0.63], [1, 0.6], [1, 0.79], [0.32, 0.79]], 0.05), SMOKED), one('side', rounded([[1.9, 0.62], [2.5, 0.6], [2.5, 0.79], [1.95, 0.79]], 0.04), SMOKED),
      ...([[0.385, 0.71, 0.052], [0.5, 0.71, 0.056], [0.622, 0.71, 0.06]] as const).flatMap(([x, y, r], i) => [...both('rear', oval(x, y, r), CHROME), ...both('rear', oval(x, y, r - 0.006), i ? lamps.tail : amber), ...both('rear', oval(x, y, r * 0.5), i ? lamps.brake : lens)]),
      one('side', oval(2.03, 0.705, 0.052), lamps.tail),
      one('rear', rect(-0.27, 0.45, 0.27, 0.58, 0.01), GAP), one('rear', rect(-0.26, 0.46, 0.26, 0.57), MAT.plate), one('front', rect(-0.26, 0.43, 0.26, 0.525), MAT.plate), one('rear', rounded([[-0.55, 0.2], [0.55, 0.2], [0.48, 0.32], [-0.48, 0.32]], 0.03), GAP),
      one('side', rounded([[0.76, 0.5], [0.9, 0.52], [0.95, 0.66], [0.84, 0.66]], 0.02), GAP),
      ...door([-0.6, -0.64], [0.6, 0.68], 0.23, 0.9), ...bonnet([0.42, 0.62], [-1.84, -0.76]), one('top', strip([-0.55, 1.66], [0.55, 1.66], 0.008), GAP),
    ],
    cabinCuts: [
      one('front', rect(-0.93, 0.02, 0.93, 0.96, 0.06), GLOSS, true), one('front', rect(-0.9, 0.05, 0.9, 0.94, 0.06), MAT.glass, true),
      one('rear', rounded([[-0.86, 0.16], [0.86, 0.16], [0.84, 0.94], [-0.84, 0.94]], 0.1), GLOSS, true), one('rear', rounded([[-0.8, 0.19], [0.8, 0.19], [0.78, 0.915], [-0.78, 0.915]], 0.1), MAT.glass, true),
      ...pane([[-0.52, 0.89], [0.62, 0.925], [0.66, 1.14], [0.4, 1.17], [0.1, 1.155]], 0.05, [[GLOSS, 0.018]]),
      ...pane([[0.73, 0.93], [1.36, 0.96], [0.98, 1.08], [0.76, 1.13]], 0.05, [[GLOSS, 0.016]]),
    ],
    steering: STEERING.coupe_biturbo, trim: { board: 'sport', wheel: 'sport', accent: MAT.frame }, seats: seats(0x232427, null),
    wheel: (side, i) => alloyWheel({ r: 0.325, rim: 0.245, width: i > 1 ? 0.265 : 0.235, spokes: 5, arm: 0.07, mat: GUNMETAL, calliper: MAT.red, side }),
    more: (s, { side, body }) => {
      for (const x of [-1, 1]) {
        onSkin(s, lamps.head, body, x * 0.78, 0.098, [0.062, 0.07, 0.03], 0.004);
        onSkin(s, lamps.head, body, x * 0.7, 0.07, [0.056, 0.06, 0.028], 0.004);
        onSkin(s, amber, body, x * 0.62, 0.046, [0.045, 0.045, 0.026], 0.002);
      }
      hoop(s, paint, { half: 0.765, base: 0.87, top: 1.27, z: 1.83, lean: 0.17, deep: 0.27, thick: 0.06 });
      handles(s, side, paint, [0.48], 0.76);
      pipes(s, [0.5], 0.28, 2.06, 0.062, false);
      bumper(s, GLOSS, { reach: -2.235, dir: -1, half: 0.71, y: 0.165, high: 0.035, wrap: 0.45, bow: 0.27, round: 0.28 });
      mirror(s, paint, 0.715, 0.895, -0.38, [0.18, 0.115, 0.11]);
      wipers(s, 0.88, -0.82, 0.5, 0.05);
      flushPlates(s);
    },
  });
}
/** A wing in one arc from flank to flank. */
function hoop(s: Sketch, mat: THREE.Material, o: { half: number; base: number; top: number; z: number; lean: number; deep: number; thick: number }): void {
  const root = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.42;
  shell(s, {
    bend: (a, b, c) => {
      const t = (a * Math.PI) / 2;
      const up = root(Math.cos(t));
      const k = (1 - b) * o.thick * (0.35 + 1.3 * c * (1 - c) * 2);
      return [root(Math.sin(t)) * (o.half - k), o.base + (o.top - o.base) * up - k * up, o.z + o.lean * up + c * o.deep * (0.75 + 0.25 * up)];
    },
    a: even(-1, 1, 56), b: [0, 1], c: even(0, 1, 6), mat, cuts: [], crease: 50,
  });
}

// ------------------------------------------------------------------ the big V8 saloon
export function saloonV8View(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.saloon_v8;
  const paint = colourOf(p.id, COLOURS_2005.saloon_v8, o.colour);
  const lamps = lampSet();
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.27, rear: 2.58,
      half: [[-2.27, 0.74], [-2.1, 0.83], [-1.85, 0.885], [-1.43, 0.91], [0, 0.9], [1.43, 0.912], [2.1, 0.88], [2.58, 0.78]],
      sill: [[-2.27, 0.21], [-1.7, 0.2], [0, 0.21], [1.8, 0.22], [2.58, 0.31]],
      belt: [[-2.27, 0.775], [-2.1, 0.83], [-1.6, 0.89], [-1.0, 0.945], [0, 0.97], [1.3, 0.99], [2.1, 0.975], [2.58, 0.925]],
      crown: [[-2.27, 0.02], [-1.6, 0.045], [-0.9, 0.05], [1.8, 0.02], [2.58, 0.03]], crownPower: 3.4,
      section: [[0, 0.93], [0.18, 0.97], [0.45, 0.995], [0.66, 1], [0.86, 0.97], [1, 0.9]],
      nose: [[0.2, 0.06], [0.36, 0], [0.55, 0.02], [0.78, 0.1]], tail: [[0.3, 0.09], [0.48, 0.01], [0.7, 0], [0.92, 0.05]], bow: [0.22, 0.17],
      arch: { radius: 0.38, flare: 0.028, lip: paint },
    },
    cabin: {
      screen: [[0, -0.96], [0.5, -0.6], [1, -0.17]], back: [[0, 1.98], [0.5, 1.63], [1, 1.16]],
      roof: [[-0.17, 1.375], [0.45, 1.415], [1.16, 1.37]], crown: 0.04,
      low: [[-0.96, 0.77], [0, 0.81], [1.2, 0.8], [1.98, 0.72]], high: [[-0.17, 0.585], [0.45, 0.61], [1.16, 0.58]], bulge: 0.022, bow: [0.15, 0.15],
    },
    bodyCuts: [
      one('front', rounded([[-0.2, 0.55], [0.2, 0.55], [0.275, 0.75], [-0.275, 0.75]], 0.04), CHROME), one('front', rounded([[-0.187, 0.565], [0.187, 0.565], [0.255, 0.735], [-0.255, 0.735]], 0.03), GAP), ...bars('front', [0.6, 0.643, 0.686], 0.2, 0.013, CHROME),
      // four oval lamps, the outer pair larger
      ...([[0.585, 0.655, 0.118, 0.092], [0.375, 0.655, 0.08, 0.07]] as const).flatMap(([x, y, w, h]) => [...both('front', oval(x, y, w + 0.008, h + 0.008), GAP), ...both('front', oval(x, y, w, h), CHROME), ...both('front', oval(x, y, w - 0.011, h - 0.011), lens), ...both('front', oval(x, y, w * 0.5, h * 0.55), lamps.head)]),
      one('front', rounded([[-0.42, 0.26], [0.42, 0.26], [0.36, 0.42], [-0.36, 0.42]], 0.04), GAP), ...both('front', rounded([[0.5, 0.27], [0.8, 0.31], [0.78, 0.44], [0.47, 0.42]], 0.04), GAP), ...bars('front', [0.3, 0.34, 0.38], 0.37, 0.009, MAT.frame), ...both('front', oval(0.64, 0.36, 0.045), lens),
      ...both('rear', rounded([[0.45, 0.7], [1, 0.62], [1, 0.87], [0.56, 0.875]], 0.05), lamps.tail), ...both('rear', rounded([[0.5, 0.735], [1, 0.7], [1, 0.745], [0.53, 0.775]], 0.01), lens), ...both('rear', rect(0.6, 0.81, 1, 0.855, 0.012), lamps.brake),
      one('side', rounded([[2.12, 0.71], [2.8, 0.62], [2.8, 0.87], [2.2, 0.875]], 0.04), lamps.tail),
      one('rear', rect(-0.29, 0.66, 0.29, 0.79, 0.02), GAP), one('rear', strip([-0.43, 0.835], [0.43, 0.835], 0.022), CHROME), one('rear', strip([-0.78, 0.58], [0.78, 0.58], 0.01), GAP), one('rear', rounded([[-0.68, 0.2], [0.68, 0.2], [0.6, 0.35], [-0.6, 0.35]], 0.03), GAP),
      one('side', strip([-0.98, 0.52], [0.98, 0.53], 0.022), CHROME),
      ...door([-0.84, -0.88], [0.24, 0.26], 0.28, 0.99), ...door([0.24, 0.26], [0.98, 1.24], 0.28, 0.64), one('side', strip([0.98, 0.64], [1.24, 1.0]), GAP),
      ...bonnet([0.5, 0.72], [-2.14, -0.94]), one('top', strip([-0.7, 2.02], [0.7, 2.02], 0.008), GAP), ...both('top', strip([0.7, 2.02], [0.64, 2.5], 0.008), GAP),
    ],
    cabinCuts: [
      ...screens(GLOSS, 0.94, 0.89),
      ...pane([[-0.68, 1.015], [0.21, 1.02], [0.21, 1.34], [-0.15, 1.33]], 0.03, [[CHROME, 0.026], [GLOSS, 0.016]]),
      ...pane([[0.31, 1.02], [1.12, 1.03], [1.1, 1.31], [0.31, 1.345]], 0.03, [[CHROME, 0.026], [GLOSS, 0.016]]),
      ...pane([[1.19, 1.03], [1.45, 1.05], [1.17, 1.28]], 0.02, [[CHROME, 0.024], [GLOSS, 0.014]]),
    ],
    steering: STEERING.saloon_v8, trim: { automatic: true, accent: WOOD }, seats: seats(0x8a8174, 1.2, 0.64),
    wheel: (side, i) => alloyWheel({ r: 0.338, rim: 0.25, width: i > 1 ? 0.265 : 0.245, spokes: 5, arm: 0.036, pairs: true, side }),
    more: (s, { side, body }) => {
      handles(s, side, CHROME, [0.1, 1.04], 0.86);
      pipes(s, [0.46, 0.56], 0.28, 2.46, 0.045);
      lip(s, paint, body, 0.85, 0.035, 0.025);
      mirror(s, paint, 0.805, 1.02, -0.6, [0.19, 0.125, 0.1]);
      plates(s, [0, 0.475, -2.285], [0, 0.725, 2.59]);
      wipers(s, 1.0, -1.0, 0.52, 0.05);
    },
  });
}
// ------------------------------------------------------------------ the wedge
export function wedgeV10View(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.wedge_v10;
  const paint = colourOf(p.id, COLOURS_2005.wedge_v10, o.colour);
  const lamps = lampSet();
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.2, rear: 2.1,
      half: [[-2.2, 0.8], [-2.0, 0.875], [-1.28, 0.935], [-0.5, 0.9], [0.3, 0.905], [1.28, 0.952], [1.8, 0.935], [2.1, 0.89]],
      sill: [[-2.2, 0.13], [-1.6, 0.12], [0, 0.13], [1.6, 0.15], [2.1, 0.24]],
      belt: [[-2.2, 0.42], [-1.95, 0.52], [-1.6, 0.67], [-1.28, 0.76], [-0.9, 0.768], [0, 0.785], [0.7, 0.845], [1.28, 0.87], [2.1, 0.86]],
      crown: [[-2.2, 0], [-1.75, -0.03], [-1.28, -0.012], [-0.9, -0.005], [0.8, 0.01], [2.1, 0.03]], crownPower: 6,
      section: [[0, 0.93], [0.25, 0.965], [0.45, 1], [0.7, 0.98], [0.9, 0.93], [1, 0.87]],
      nose: [[0.13, 0.03], [0.24, 0], [0.42, 0.08]], tail: [[0.24, 0.14], [0.45, 0.03], [0.7, 0], [0.88, 0.02]], bow: [0.18, 0.08],
      arch: { radius: 0.372, flare: 0.022, lip: paint },
    },
    cabin: {
      screen: [[0, -1.1], [0.5, -0.62], [1, -0.08]], back: [[0, 1.72], [0.4, 1.32], [0.75, 0.86], [1, 0.42]],
      roof: [[-0.08, 1.1], [0.15, 1.12], [0.42, 1.105]], crown: 0.035,
      low: [[-1.1, 0.7], [-0.4, 0.775], [0.5, 0.75], [1.72, 0.6]], high: [[-0.1, 0.53], [0.4, 0.52], [1.72, 0.44]], bulge: 0.012, bow: [0.22, 0.1],
    },
    bodyCuts: [
      // two big openings in the corners, nothing between
      ...both('front', [[0.2, 0.17], [0.74, 0.19], [0.8, 0.35], [0.36, 0.33]], GAP), ...both('front', strip([0.28, 0.25], [0.78, 0.27], 0.012), MAT.frame), one('front', strip([-0.8, 0.155], [0.8, 0.155], 0.02), GLOSS),
      // upright lamps with corners, far out on the wings
      ...both('top', [[0.55, -2.02], [0.76, -1.93], [0.8, -1.52], [0.72, -1.46], [0.6, -1.7]], GLOSS), ...both('top', [[0.572, -1.985], [0.742, -1.91], [0.782, -1.54], [0.725, -1.5], [0.617, -1.71]], lens),
      ...both('top', oval(0.665, -1.83, 0.056), lamps.head), ...both('top', oval(0.72, -1.67, 0.046), lamps.head),
      // the tail: a dark band with flat lamps in it, an open grille below
      one('rear', [[-0.86, 0.62], [0.86, 0.62], [0.84, 0.8], [-0.84, 0.8]], GLOSS), ...bars('rear', [0.645, 0.67, 0.695, 0.72, 0.745, 0.77], 0.42, 0.007, MAT.frame),
      ...both('rear', [[0.45, 0.665], [0.83, 0.655], [0.82, 0.765], [0.5, 0.765]], lamps.tail), ...both('rear', rect(0.53, 0.69, 0.65, 0.745), lamps.brake), ...both('rear', rect(0.68, 0.69, 0.78, 0.745), amber),
      one('rear', [[-0.7, 0.17], [0.7, 0.17], [0.76, 0.37], [-0.76, 0.37]], GAP), one('rear', rect(-0.28, 0.44, 0.28, 0.57, 0.01), GAP),
      // air for the engine: low before the rear wheel and on the shoulder
      one('side', [[0.6, 0.3], [0.84, 0.42], [0.88, 0.66], [0.7, 0.6]], GAP), one('side', [[0.72, 0.72], [1.15, 0.79], [1.1, 0.825], [0.8, 0.8]], GAP), one('side', rect(-0.88, 0.08, 0.88, 0.175), GLOSS),
      ...door([-0.66, -0.62], [0.5, 0.62], 0.2, 0.86), ...both('top', strip([0.3, -2.0], [0.66, -1.12], 0.008), GAP), one('top', strip([-0.3, -2.0], [0.3, -2.0], 0.008), GAP), one('side', strip([-0.6, 0.45], [0.6, 0.56], 0.008), GAP),
      one('top', strip([-0.5, 1.82], [0.5, 1.82], 0.008), GAP),
    ],
    cabinCuts: [
      one('front', rect(-0.94, 0.01, 0.94, 0.965, 0.05), GLOSS, true), one('front', rect(-0.91, 0.04, 0.91, 0.945, 0.05), MAT.glass, true),
      one('rear', [[-0.8, 0.08], [0.8, 0.08], [0.82, 0.93], [-0.82, 0.93]], GLOSS, true), one('rear', rect(-0.74, 0.66, 0.74, 0.9, 0.05), MAT.glass, true),
      // louvres over the engine
      ...[0.14, 0.23, 0.32, 0.41, 0.5, 0.59].map((v) => one('rear', rect(-0.74, v, 0.74, v + 0.05), paint, true)),
      ...pane([[-0.72, 0.79], [0.5, 0.845], [0.42, 1.04], [0.0, 1.055]], 0.03, [[GLOSS, 0.018]]), ...pane([[0.58, 0.86], [0.98, 0.885], [0.56, 1.01], [0.51, 1.015]], 0.02, [[GLOSS, 0.014]]),
    ],
    steering: STEERING.wedge_v10, trim: { board: 'sport', wheel: 'sport', accent: MAT.frame }, seats: seats(0x1a1a1c, null, 0.62),
    wheel: (side, i) => alloyWheel({ r: 0.335, rim: 0.26, width: i > 1 ? 0.3 : 0.245, spokes: 5, arm: 0.04, pairs: true, mat: GUNMETAL, calliper: MAT.lampAmber, side }),
    more: (s, { body }) => {
      pipes(s, [0.4, 0.52], 0.29, 2.03, 0.05);
      for (const x of [-0.24, -0.08, 0.08, 0.24]) s.box(GLOSS, [0.015, 0.14, 0.3], [x, 0.23, 1.84]);
      lip(s, paint, body, 0.96, 0.05, 0.03);
      bumper(s, GLOSS, { reach: -2.205, dir: -1, half: 0.83, y: 0.115, high: 0.03, wrap: 0.35, bow: 0.18, round: 0.14 });
      mirror(s, paint, 0.775, 0.83, -0.56, [0.2, 0.1, 0.1]);
      plates(s, [0, 0.24, -2.215], [0, 0.505, 2.1]);
      wipers(s, 0.775, -1.12, 0.5, 0.09);
    },
  });
}

// ------------------------------------------------------------------ the three-door compact of the year 2000
export function hatch2000View(o: Options = {}): VehicleView {
  const p = CAR_PROFILES.hatch_2000;
  const paint = colourOf(p.id, COLOURS_2005.hatch_2000, o.colour);
  const lamps = lampSet();
  const slats = metal(0x34373a, 0.4, 0.3);
  const plastic = metal(0x1a1b1d, 0.78, 0);
  const grille: P2[] = [[-0.315, 0.588], [0.315, 0.588], [0.34, 0.697], [-0.34, 0.697]];
  const lamp: P2[] = rounded([[0.355, 0.592], [0.5, 0.572], [1, 0.575], [1, 0.712], [0.405, 0.7]], 0.028);
  const lampSide: P2[] = rounded([[-2.4, 0.575], [-1.97, 0.598], [-1.89, 0.715], [-2.4, 0.712]], 0.03);
  const tail: P2[] = rounded([[0.455, 0.7], [1, 0.69], [1, 0.935], [0.525, 0.945]], 0.03);
  const tailSide: P2[] = rounded([[1.8, 0.705], [2.3, 0.69], [2.3, 0.935], [1.88, 0.95], [1.83, 0.9]], 0.03);
  const flap = oval(1.42, 0.8, 0.082, 0.078);
  return buildCar({
    profile: p, paint, lamps,
    body: {
      front: -2.13, rear: 2.02,
      half: [[-2.13, 0.72], [-1.98, 0.785], [-1.65, 0.835], [-1.257, 0.85], [0, 0.848], [1.257, 0.855], [1.7, 0.84], [2.02, 0.79]],
      sill: [[-2.13, 0.23], [-1.7, 0.19], [0, 0.185], [1.6, 0.21], [2.02, 0.29]],
      belt: [[-2.13, 0.752], [-2.05, 0.812], [-1.65, 0.877], [-1.2, 0.912], [-0.9, 0.93], [0, 0.94], [1.3, 0.965], [2.02, 0.965]],
      crown: [[-2.13, 0.02], [-1.6, 0.045], [-0.9, 0.05], [2.02, 0.02]], crownPower: 3.4,
      section: [[0, 0.925], [0.16, 0.97], [0.4, 1], [0.64, 0.998], [0.86, 0.968], [1, 0.912]],
      nose: [[0.23, 0.05], [0.34, 0.004], [0.5, 0], [0.545, 0.004], [0.575, 0.024], [0.7, 0.042], [0.78, 0.07]], tail: [[0.29, 0.05], [0.4, 0.002], [0.6, 0], [0.655, 0.006], [0.69, 0.035], [0.99, 0.06]], bow: [0.17, 0.13],
      arch: { radius: 0.343, flare: 0.026, lip: paint },
      edge: { at: 0.89, deep: [[-1.95, 0], [-1.5, 0.01], [0, 0.014], [1.5, 0.012], [1.9, 0]] },
    },
    cabin: {
      screen: [[0, -0.98], [0.5, -0.67], [0.85, -0.42], [1, -0.27]], back: [[0, 1.965], [0.5, 1.845], [0.9, 1.7], [1, 1.66]],
      roof: [[-0.27, 1.328], [-0.05, 1.372], [0.3, 1.392], [0.9, 1.384], [1.3, 1.366], [1.66, 1.336]], crown: 0.036,
      low: [[-0.98, 0.735], [-0.3, 0.775], [1.2, 0.775], [1.95, 0.72]], high: [[-0.27, 0.59], [0.4, 0.63], [1.3, 0.61], [1.66, 0.585]], bulge: 0.024, bow: [0.17, 0.13],
    },
    bodyCuts: [
      // a low flat grille in a thin bright frame, between the lamps
      one('front', rounded(grow(grille, 0.016), 0.03), CHROME), one('front', rounded(grow(grille, 0.004), 0.028), GAP), ...bars('front', [0.606, 0.629, 0.652, 0.675], 0.31, 0.01, slats),
      ...both('front', grow(lamp, 0.007), GAP), ...both('front', lamp, housing),
      ...lampEye(0.478, 0.636, 0.05, lamps.head), ...lampEye(0.605, 0.638, 0.056, lamps.head),
      one('side', grow(lampSide, 0.007), GAP), one('side', lampSide, housing), one('side', rounded([[-2.0, 0.612], [-1.965, 0.618], [-1.915, 0.7], [-1.96, 0.7]], 0.01), amber),
      // painted bumper, below it one band of black plastic with the long air intake and a small fog lamp at each end
      ...both('front', strip([0.33, 0.55], [1, 0.553], 0.007), GAP), one('side', strip([-2.3, 0.553], [-1.56, 0.56], 0.007), GAP),
      one('front', rect(-1, 0, 1, 0.362), plastic), one('side', rect(-2.4, 0, -1.6, 0.362), plastic),
      one('front', rounded([[-0.54, 0.25], [0.54, 0.25], [0.56, 0.346], [-0.56, 0.346]], 0.02), GAP), ...bars('front', [0.274, 0.298, 0.322], 0.53, 0.007, slats),
      ...both('front', oval(0.62, 0.302, 0.042), CHROME), ...both('front', oval(0.62, 0.302, 0.035), lens),
      // tail lamps at the corners: red, in the lower half a white band towards the middle
      ...both('rear', grow(tail, 0.007), GAP), ...both('rear', tail, redGlass), ...both('rear', rounded([[0.53, 0.855], [1, 0.853], [1, 0.915], [0.56, 0.922]], 0.015), lamps.tail), ...both('rear', rounded([[0.476, 0.762], [0.73, 0.758], [0.73, 0.835], [0.492, 0.838]], 0.012), lens), ...both('rear', rect(0.47, 0.71, 1, 0.752, 0.01), lamps.brake),
      one('side', grow(tailSide, 0.007), GAP), one('side', tailSide, redGlass), one('side', rect(1.9, 0.855, 2.3, 0.915, 0.012), lamps.tail),
      // tailgate with the hollow of the plate, painted bumper with the black band below
      one('rear', strip([-0.33, 0.7], [0.33, 0.7], 0.007), GAP), one('rear', strip([-0.33, 0.862], [0.33, 0.862], 0.007), GAP), ...both('rear', strip([0.33, 0.7], [0.33, 0.862], 0.007), GAP), one('rear', rect(-0.3, 0.845, 0.3, 0.858), GAP),
      one('rear', strip([-1, 0.672], [1, 0.672], 0.009), GAP), one('side', strip([1.62, 0.672], [2.3, 0.672], 0.007), GAP),
      one('rear', rect(-1, 0, 1, 0.375), plastic), one('side', rect(1.6, 0, 2.3, 0.375), plastic),
      // one long door, black sill, the filler flap on the right
      ...door([-0.75, -0.8], [0.6, 0.62], 0.255, 0.96), one('side', rect(-0.93, 0.15, 0.93, 0.238), plastic), one('side', rounded([[-0.97, 0.725], [-0.89, 0.725], [-0.89, 0.755], [-0.97, 0.755]], 0.01), lens),
      one('side', oval(0.46, 0.797, 0.078, 0.028), GAP), { ...one('side', flap, GAP), only: 1 }, { ...one('side', grow(flap, -0.005), paint), only: 1 },
      // the bonnet reaches down to grille and lamps
      ...both('top', strip([0.6, -2.3], [0.7, -0.9], 0.008), GAP), one('front', strip([-1, 0.722], [1, 0.722], 0.007), GAP),
    ],
    cabinCuts: [
      ...screens(GLOSS, 0.94, 0.94), one('side', rect(0.5, 0.95, 0.63, 1.32), GLOSS),
      ...pane([[-0.76, 0.965], [0.52, 0.985], [0.5, 1.31], [0.0, 1.305], [-0.3, 1.26]], 0.035, [[MAT.black, 0.027]]),
      // the small window behind the door, then a broad slanting pillar
      ...pane([[0.625, 0.988], [1.47, 1.008], [1.36, 1.285], [0.85, 1.315], [0.6, 1.315]], 0.04, [[MAT.black, 0.027]]),
      ...both('top', strip([0.535, -0.2], [0.53, 1.4], 0.012), GAP),
    ],
    steering: STEERING.hatch_2000, trim: { board: 'small' }, seats: seats(0x2d2f33, 1.05),
    wheel: (side) => alloyWheel({ r: 0.317, rim: 0.214, width: 0.22, spokes: 6, arm: 0.075, side }),
    more: (s, { side }) => {
      handles(s, side, paint, [0.46], 0.8);
      pipes(s, [-0.48], 0.235, 1.93, 0.024, false);
      // painted guard strips on wing, door and flank
      for (const x of [-1, 1]) for (const [a, b] of [[-0.725, 0.575], [0.635, 0.86]] as const) s.pipe(paint, even(a, b, 6).map((z) => [x * (side(z, 0.52) - 0.004), 0.52, z] as const), 0.018, 8);
      s.box(lamps.brake, [0.26, 0.016, 0.012], [0, 1.312, 1.655]);
      // wiper of the rear window, aerial
      s.tube(MAT.black, [0, 1.035, 1.96], [-0.3, 1.1, 1.925], 0.007, 6).drum(MAT.black, 0.02, 0.02, [0, 1.03, 1.96], 12).tube(MAT.black, [0, 1.39, 1.25], [0, 1.53, 1.4], 0.004, 5);
      mirror(s, paint, 0.765, 0.985, -0.63, [0.16, 0.115, 0.1]);
      plates(s, [0, 0.43, -2.142], [0, 0.775, 2.01]);
      wipers(s, 0.965, -1.0, 0.5, 0.04);
    },
  });
}
