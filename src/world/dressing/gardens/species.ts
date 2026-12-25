// The plants of the beds: which there are, how far apart they stand, and which go together. Looks: flora.ts. Pure.

export const enum Flora {
  /** Clipped ball of box. */
  ball = 0,
  /** Narrow evergreen cone. */
  cone = 1,
  /** Hydrangea: a round shrub that keeps its dry heads over the winter. */
  hydrangea = 2,
  /** Roses, cut back in winter. */
  rose = 3,
  /** Heather, lavender: a low grey-green cushion. */
  heather = 4,
  /** Perennials, dry stalks in winter. */
  perennial = 5,
  /** A tall tuft of grass. */
  grass = 6,
  /** Leaves close to the ground, green all year. */
  cover = 7,
  /** Kale and leek in the vegetable rows. */
  kale = 8,
}

/** Metres high, and metres from one to the next. */
export const FLORA: Record<Flora, { high: number; apart: number }> = {
  [Flora.ball]: { high: 0.55, apart: 0.95 },
  [Flora.cone]: { high: 1.45, apart: 1.5 },
  [Flora.hydrangea]: { high: 0.95, apart: 1.15 },
  [Flora.rose]: { high: 0.75, apart: 0.85 },
  [Flora.heather]: { high: 0.3, apart: 0.48 },
  [Flora.perennial]: { high: 0.7, apart: 0.65 },
  [Flora.grass]: { high: 0.9, apart: 0.95 },
  [Flora.cover]: { high: 0.24, apart: 0.42 },
  [Flora.kale]: { high: 0.5, apart: 0.55 },
};

/** What one garden is planted with: tall at the wall, between, low in front. */
export const SETS: readonly (readonly [Flora, Flora, Flora])[] = [
  [Flora.hydrangea, Flora.ball, Flora.cover],
  [Flora.rose, Flora.ball, Flora.heather],
  [Flora.cone, Flora.heather, Flora.cover],
  [Flora.hydrangea, Flora.perennial, Flora.cover],
  [Flora.grass, Flora.perennial, Flora.heather],
  [Flora.rose, Flora.perennial, Flora.ball],
  [Flora.cone, Flora.ball, Flora.heather],
];
/** On gravel: few, and apart. */
export const DRY: readonly (readonly [Flora, Flora, Flora])[] = [
  [Flora.cone, Flora.ball, Flora.heather],
  [Flora.grass, Flora.heather, Flora.ball],
];
