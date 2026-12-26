// The shells of a Japanese firework, as numbers: what bursts where, how wide, in which colours. Pure; sky.ts draws them.

export type Form = 'ball' | 'ring' | 'picture' | 'rise' | 'thousand' | 'fan';
/** Numbers of the forms in the shader (sky.ts). */
export const FORM: Readonly<Record<Form, number>> = { ball: 0, ring: 1, picture: 2, rise: 3, thousand: 4, fan: 5 };

export type Colour = readonly [number, number, number];
/** Light colours of burning salts, far over 1 because they shine. */
export const COLOURS = {
  gold: [2.6, 1.35, 0.42], silver: [2.0, 2.1, 2.3], red: [3.4, 0.36, 0.22], green: [0.4, 2.7, 0.6], blue: [0.4, 0.8, 3.6], violet: [1.9, 0.5, 3.2],
  pink: [3.3, 0.75, 1.6], orange: [3.3, 1.05, 0.2], lemon: [2.7, 2.3, 0.4], turquoise: [0.3, 2.3, 2.4], white: [2.7, 2.6, 2.4],
} as const satisfies Record<string, Colour>;
export type ColourName = keyof typeof COLOURS;

/** One sort of shell. Metres and seconds. */
export interface Sort {
  form: Form;
  /** Radius of the full bloom. */
  wide: number;
  life: number;
  /** Seconds of flight that stay visible behind a spark. */
  trail: number;
  /** How hard the air brakes: high = opens with a jolt and then hangs. */
  drag: number;
  /** Share of gravity. */
  fall: number;
  /** Share of the sparks a shell can have. */
  dense: number;
  /** 0..1: glitters towards its end. */
  glitter: number;
  /** Second at which the first colour turns into the second. */
  turns: number;
}

export const SORTS = {
  /** Chrysanthemum: a round ball, every spark draws its petal. */
  kiku: { form: 'ball', wide: 190, life: 4.6, trail: 1.25, drag: 1.7, fall: 0.6, dense: 1, glitter: 0, turns: 1.5 },
  /** Peony: only the points of light. */
  botan: { form: 'ball', wide: 165, life: 3.6, trail: 0.32, drag: 2.0, fall: 0.6, dense: 0.9, glitter: 0, turns: 1.3 },
  /** The heart of a double bloom: a small ball in the middle of another. */
  core: { form: 'ball', wide: 78, life: 3.4, trail: 0.35, drag: 2.0, fall: 0.6, dense: 0.38, glitter: 0, turns: 9 },
  /** Golden crown: hangs down to the water, glittering. */
  kamuro: { form: 'ball', wide: 185, life: 9.5, trail: 3.4, drag: 1.25, fall: 2.9, dense: 0.85, glitter: 1, turns: 99 },
  /** Willow: few, long boughs. */
  yanagi: { form: 'ball', wide: 150, life: 10.5, trail: 4.6, drag: 1.15, fall: 3.1, dense: 0.34, glitter: 0.85, turns: 99 },
  ring: { form: 'ring', wide: 160, life: 3.6, trail: 0.35, drag: 2.0, fall: 0.55, dense: 0.26, glitter: 0, turns: 1.5 },
  /** A thousand small blooms out of one shell. */
  senrin: { form: 'thousand', wide: 185, life: 4.2, trail: 0.3, drag: 2.8, fall: 0.45, dense: 1, glitter: 0.2, turns: 9 },
  picture: { form: 'picture', wide: 120, life: 4.2, trail: 0.16, drag: 2.4, fall: 0.35, dense: 0.62, glitter: 0, turns: 9 },
  /** Out of many mortars at once, from the ground. */
  fan: { form: 'fan', wide: 170, life: 3.8, trail: 1.3, drag: 1.3, fall: 1.2, dense: 0.2, glitter: 0.5, turns: 1.4 },
  /** The tail of a shell on its way up. */
  rise: { form: 'rise', wide: 1, life: 1, trail: 0.9, drag: 1, fall: 0, dense: 0.02, glitter: 0.6, turns: 99 },
} as const satisfies Record<string, Sort>;
export type SortName = keyof typeof SORTS;

/** A shell that is lit. World metres. */
export interface Shell {
  sort: SortName;
  x: number;
  y: number;
  z: number;
  /** Second of the show at which it bursts. */
  at: number;
  a: ColourName;
  b: ColourName;
  /** Against the full bloom, 0..1 and a little over. */
  size: number;
  /** Share of its sparks that burn. */
  full: number;
  seed: number;
  /** For `picture`: which one. */
  picture: number;
  /** For `rise`: where it comes from. */
  from?: readonly [number, number, number];
  life?: number;
}

export const lifeOf = (s: Shell): number => s.life ?? SORTS[s.sort].life;
/** Something of it can still be seen. */
export const burns = (s: Shell, now: number): boolean => now >= s.at && now < s.at + lifeOf(s) + (s.sort === 'senrin' ? 0.8 : 0);

/** Where a spark of a ball is, metres from the middle: the same sum as in the shader. `dir` = share of the radius it flies to. */
export function flight(sort: Sort, wide: number, t: number): { out: number; down: number } {
  const e = 1 - Math.exp(-sort.drag * t);
  return { out: wide * e, down: ((9.81 * sort.fall) / sort.drag) * (t - e / sort.drag) };
}
