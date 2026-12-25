// The vehicles that drive about: sizes from the vehicle pack's manifest, colours and shares as on
// German roads around 2005 (docs of the pack; the taxi is ivory, the van white). The lorry
// is not in the pack: it is the player's own, made in code (shapes.ts).
import { STREET_COLOURS } from '../vehicles/palette';
import type { Kind } from './sim';

const PAINT = STREET_COLOURS.map((c) => c.hex);

const car = (id: string, share: number, length: number, width: number, height: number, front: number, rear: number, back: number, colours: readonly string[] | null = PAINT, pull = 1.8): Kind => ({ id, share, length, width, height, front, rear, back, pull, colours });

export const KINDS: readonly Kind[] = [
  car('car_hatch_a', 0.17, 4.06, 1.81, 1.52, 1.275, 1.27, -0.105),
  car('car_hatch_b', 0.17, 4.31, 1.84, 1.5, 1.298, 1.298, -0.042),
  car('car_small_b', 0.13, 3.67, 1.63, 1.41, 1.151, 1.151, -0.069),
  car('car_estate_a', 0.13, 4.46, 1.88, 1.74, 1.3, 1.3, 0.031),
  car('car_saloon_a', 0.13, 4.58, 1.84, 1.45, 1.41, 1.4, 0.125),
  car('car_van_a', 0.06, 4.95, 1.91, 1.96, 1.518, 1.518, 0.071),
  car('car_taxi', 0.08, 4.79, 1.82, 1.62, 1.35, 1.35, 0.064, null),
  car('van_delivery', 0.08, 5.1, 1.93, 2.08, 1.566, 1.566, 0.073, null, 1.4),
];

/** Mopeds and motorbikes, with whoever rides them (shapes.ts); in every street. */
export const BIKES: readonly Kind[] = [
  { ...car('moped', 3, 1.85, 0.75, 1.75, 0.6, 0.57, -0.03, ['#a8321e', '#2c4a7a', '#d8a11c', '#3a3d42', '#4d6b3c', '#e4e4de'], 1.5), rider: true },
  { ...car('motorbike', 2, 2.15, 0.8, 1.75, 0.72, 0.7, -0.05, ['#1c4f3a', '#8f1d1d', '#16181c', '#1f3f7a', '#8e9296'], 2.6), rider: true },
];

/** 7.5 t with a box; colours of firms' lorries. */
export const LORRIES: readonly Kind[] = [
  { ...car('lorry', 0, 7.55, 2.42, 3.35, 2.35, 1.75, 0.01, ['#2f5f86', '#8f2a22', '#e4e4de', '#2f6b45', '#d8a11c', '#5a6066'], 1.1), heavy: true },
];
