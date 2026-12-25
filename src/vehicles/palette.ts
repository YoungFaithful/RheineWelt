// The colours of the cars in the street, parked and moving: one list, weighted as on German roads around 2005.
// Which one a car has follows from its id alone, so it keeps it out of sight, after a reload and when somebody takes it.
// No three.js here: the parked cars are placed in a worker.

export interface StreetColour {
  name: string;
  /** sRGB. */
  hex: string;
  /** Out of 100 cars. */
  share: number;
  /** With metal flake, or plain. */
  metallic: boolean;
}
const c = (name: string, hex: string, share: number, metallic: boolean): StreetColour => ({ name, hex, share, metallic });

export const STREET_COLOURS: readonly StreetColour[] = [
  c('silver', '#a9adb0', 17, true),
  c('light grey', '#8b9094', 10, true),
  c('black metallic', '#0e0f11', 11, true),
  c('black', '#111214', 6, false),
  c('anthracite', '#3d4145', 10, true),
  c('dark blue metallic', '#18294a', 9, true),
  c('dark blue', '#1b2c50', 3, false),
  c('white', '#dddeda', 7, false),
  c('red', '#a3171b', 6, false),
  c('dark green', '#1b3a2d', 5, true),
  c('light blue', '#6d8ba6', 4, true),
  c('burgundy', '#4e1220', 4, true),
  c('champagne', '#b3a487', 3, true),
  c('beige', '#c2b797', 2, false),
  c('petrol', '#1f4a55', 1, true),
  c('yellow', '#d8ad1c', 1, false),
  c('orange', '#c2541a', 1, false),
];

/** 0..1, the same for the same id; neighbouring ids lie far apart. */
function dice(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function streetColour(id: string): StreetColour {
  let at = dice(`paint ${id}`) * 100;
  for (const k of STREET_COLOURS) if ((at -= k.share) < 0) return k;
  return STREET_COLOURS[0]!;
}

const plain = new Set(STREET_COLOURS.filter((k) => !k.metallic).map((k) => k.hex));
/** Whether a colour of the list is one without flake. */
export const isPlain = (hex: string): boolean => plain.has(hex);
