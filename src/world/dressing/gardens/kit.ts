// The things that stand in gardens: how much room they take and what a car does to them. Their looks: look.ts. Pure.
import type { ObjectCollision } from '../../../core/types';
import type { Placed } from '../catalogue';

export interface GardenThing {
  /** Width, height, depth in metres; the front looks along −z as with all models. */
  size: [number, number, number];
  /** `fast` stands fast, `light` falls over, `none` is not in anybody's way. */
  body: 'fast' | 'light' | 'none';
  mass: number;
  /** Metres up to which the full and the simple model are drawn; none simple = 0. */
  near: number;
  far: number;
  /** The solid part, where it is less than the size: a pole. */
  core?: [number, number, number];
  /** Put away in the cold months. */
  summer?: true;
}

const T = (size: [number, number, number], body: GardenThing['body'], mass: number, near: number, far: number, more: Partial<GardenThing> = {}): GardenThing => ({ size, body, mass, near, far, ...more });

export const GARDEN = {
  // ---- terrace
  'garden-set-white': T([2.1, 0.86, 2.1], 'light', 22, 26, 80),
  'garden-set-wood': T([1.9, 0.86, 1.9], 'light', 45, 26, 80),
  'garden-set-cover': T([1.5, 0.95, 1.2], 'light', 40, 30, 80),
  'garden-parasol': T([0.5, 2.3, 0.5], 'light', 20, 26, 70),
  'garden-grill': T([0.6, 1, 0.6], 'light', 12, 24, 60),
  'garden-planter': T([0.6, 0.75, 0.6], 'light', 60, 26, 60),
  'garden-bench': T([1.5, 0.85, 0.6], 'light', 30, 26, 70),
  'garden-screen': T([1.8, 1.8, 0.09], 'light', 25, 40, 150),
  // ---- at the wall
  'garden-barrel': T([0.62, 0.95, 0.62], 'light', 90, 28, 80),
  'garden-dish': T([0.8, 0.8, 0.6], 'none', 0, 45, 120),
  'garden-hutch': T([1.2, 1.05, 0.62], 'light', 35, 26, 70),
  'garden-wood': T([1.8, 1.25, 0.5], 'light', 400, 28, 90),
  // ---- on the lawn
  'garden-dryer': T([2.5, 1.9, 2.5], 'light', 12, 30, 80, { core: [0.1, 1.9, 0.1] }),
  'garden-dryer-full': T([2.5, 1.9, 2.5], 'light', 14, 30, 80, { core: [0.1, 1.9, 0.1] }),
  'garden-poles': T([4.6, 1.95, 1.2], 'none', 0, 34, 90),
  'garden-beater': T([2.2, 1.9, 0.12], 'fast', 80, 30, 90),
  'garden-sandbox': T([1.6, 0.26, 1.6], 'none', 0, 28, 70),
  'garden-swing': T([2.7, 2.1, 1.7], 'light', 40, 34, 110),
  'garden-pool': T([2, 0.38, 2], 'none', 0, 28, 80, { summer: true }),
  'garden-barrow': T([0.65, 0.62, 1.35], 'light', 14, 24, 60),
  'garden-birds': T([0.4, 1.65, 0.4], 'light', 6, 24, 60),
  'garden-gnome': T([0.26, 0.58, 0.26], 'light', 5, 24, 45),
  'garden-steps': T([0.6, 0.03, 3], 'none', 0, 26, 55),
  // ---- at the back
  'garden-compost': T([1.15, 0.85, 1.05], 'light', 80, 26, 70),
  'garden-composter': T([0.8, 0.95, 0.8], 'light', 60, 26, 70),
  'garden-shed': T([2.2, 2.25, 1.9], 'fast', 600, 45, 150),
  'garden-shed-flat': T([1.9, 2, 1.45], 'fast', 400, 45, 150),
  // ---- allotments
  'garden-glass': T([2.4, 2, 1.9], 'light', 90, 40, 120),
  'garden-flag': T([0.4, 6.4, 0.4], 'light', 25, 60, 150, { core: [0.09, 6, 0.09] }),
  'garden-beans': T([2.6, 1.95, 0.8], 'light', 12, 28, 80),
} satisfies Record<string, GardenThing>;
export type GardenModel = keyof typeof GARDEN;

/** One solid body per thing that is in a car's way. */
export function gardenBodies(things: readonly Placed[]): ObjectCollision[] {
  return things.flatMap((o): ObjectCollision[] => {
    const m: GardenThing = GARDEN[o.model as GardenModel];
    if (m.body === 'none') return [];
    const [w, h, d] = (m.core ?? m.size).map((v) => v / 2) as [number, number, number];
    return [{ id: o.id, model: o.model, x: o.x, y: o.y, z: o.z, rotation: o.rotation, shape: { kind: 'box', half: [w, h, d], centre: [0, h, 0] }, knock: m.body === 'fast' ? 'solid' : 'loose', mass: m.mass, ...(m.body === 'light' ? { light: true as const } : {}) }];
  });
}
