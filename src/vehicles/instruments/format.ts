// The instrument panel of a vehicle as data: one file per vehicle in models/, read by the display while playing
// (src/ui/dial.ts) and by the cabins (src/player/inside/). draw.ts draws what stands still from it.
//
// Metres, origin in the middle of the cluster, x to the right, y up. Angles in degrees: 0 = right, 90 = up,
// 180 = left, −90 = down; a scale runs from `from` to `to`, clockwise if `to` is the smaller number.
// No maker's emblem, no model name, no lettering of the instrument maker.

/** What a dial shows, and the unit of its values. */
export type Shows =
  /** km/h */ | 'speed'
  /** thousands a minute */ | 'revs'
  /** share of the tank, 0 … 1 */ | 'fuel'
  /** °C */ | 'water' | 'oilTemperature'
  /** bar; `air` = the brakes' pressure in lorries and buses */ | 'oil' | 'boost' | 'air'
  | 'volts'
  /** litres on 100 km */ | 'economy'
  /** hours, 0 … 12; the hour hand is `needle`, the other one `minute` */ | 'clock'
  /** metres above the ground */ | 'height';

export interface Needle {
  colour: string;
  /** Shares of the radius: from the axle to the tip, behind the axle, width at the axle and at the tip. `tail` below nought: it begins that far out. */
  long: number;
  tail: number;
  wide: number;
  tip: number;
  cap: number;
  capColour: string;
  /** Degrees where it lies without current; default: `from`. */
  rest?: number;
}

export interface Print {
  text: string;
  /** Printed instead of the text. */
  sign?: Sign;
  x: number;
  y: number;
  /** Height of the letters, metres. */
  high: number;
  colour?: string;
  align?: 'left' | 'center' | 'right';
}

/** A round face with its rim. The scales on it are `Dial`s of their own: three of them may share one. */
export interface Disc {
  x: number;
  y: number;
  r: number;
  /** Metres it lies deeper than the plate. */
  sunk: number;
  face: string;
  rim: { colour: string; /** Metres. */ wide: number; /** Polished: light above, dark below. */ shiny?: boolean } | null;
  /** Cut off straight below, this share of the radius under the middle; the rim follows. */
  flat?: number;
}

/** A coloured field on the plate: the strip of the lamps, a dark screen. */
export interface Patch {
  x: number;
  y: number;
  wide: number;
  high: number;
  colour: string;
  round?: number;
}

/** One scale and its needle; `x`, `y` is the axle, `r` the reach of the scale. */
export interface Dial {
  shows: Shows;
  x: number;
  y: number;
  r: number;
  from: number;
  to: number;
  least: number;
  most: number;
  /** Distance of the numbers; `half` = a middle mark between two; `fine` = parts between two numbers. */
  step: number;
  half?: boolean;
  fine: number;
  /** An uneven scale: value and degrees, rising. Between two of them it is even. */
  scale?: readonly (readonly [value: number, angle: number])[];
  /** Instead of every `step`: only these get a number, or these words. */
  labels?: readonly (readonly [value: number, text: string])[];
  /** Smaller numbers between them, shares of the radius. */
  minor?: { at: readonly number[]; size: number; out: number };
  /** Broad parts of the edge; without a colour they are as the marks. */
  bands?: readonly { from: number; to: number; colour?: string; /** Shares of the radius. */ in: number; out: number }[];
  /** Marks of their own: the red ones at 30 and 50. */
  marks?: readonly { at: number; colour: string; in: number; out: number; wide: number }[];
  figures: string;
  ticks: string;
  /** Shares of the radius: height of the numbers, how far out their middle lies, inner ends of the long and the short marks, their outer end. */
  size: number;
  out: number;
  long: number;
  short: number;
  edge: number;
  /** Shares of the radius: how wide a long and a short mark is. */
  bold?: readonly [long: number, short: number];
  /** The numbers lie along the scale instead of upright. */
  turned?: boolean;
  /** A line along the scale, share of the radius. */
  line?: number;
  prints?: readonly Print[];
  needle: Needle;
  minute?: Needle;
}

export type Sign =
  'left' | 'right' | 'beam' | 'lights' | 'brake' | 'pads' | 'oil' | 'battery' | 'engine' | 'fuel' | 'water' | 'glow' | 'abs' | 'airbag' | 'belt' | 'fogRear' | 'stability' | 'washer';

export interface Lamp {
  sign: Sign;
  x: number;
  y: number;
  /** Height of the sign, metres. */
  size: number;
  colour: string;
}

export interface Field {
  shows: 'odometer' | 'trip' | 'gear' | 'clock' | 'speed' | 'outside';
  x: number;
  y: number;
  wide: number;
  high: number;
  /** Figures on turning drums, or liquid crystal. */
  kind: 'drums' | 'crystal';
  ground: string;
  figures: string;
  /** Places before the point, and behind it. */
  places: number;
  tenths?: boolean;
  /** Drums: the last one is the other way round, or red. */
  last?: { ground: string; figures: string };
}

export interface Cluster {
  /** The whole of it, metres. */
  size: readonly [wide: number, high: number];
  /** 'box' = corners of `round`; 'arch' = straight below, a bow above that ends `round` lower at the sides; 'tubes' = every disc its own round tube. */
  outline: { kind: 'box' | 'arch' | 'tubes'; round: number };
  plate: string;
  patches?: readonly Patch[];
  /** From the back to the front: a later one lies over an earlier one. */
  discs: readonly Disc[];
  /** All scales lie on top of the discs. */
  dials: readonly Dial[];
  lamps: readonly Lamp[];
  fields: readonly Field[];
  prints?: readonly Print[];
  /** The lettering on the dials. */
  type: 'grotesque' | 'narrow' | 'wide' | 'oblique';
  night: {
    figures: string;
    needles: string;
    fields: string;
    /** Only the figures are lit, or the face behind them. */
    lit: 'figures' | 'face';
  };
  /** Thousands a minute, the engine running idle. */
  idle: number;
  /** Litres on 100 km at an even 90, litres in the tank. */
  thirst: number;
  tank: number;
}
