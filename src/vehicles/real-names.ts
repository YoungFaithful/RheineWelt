// The real names of the vehicles that have one, as plain lettering in lists and on the dial; nothing
// of a maker goes onto a model. Shown only in a build with VITE_NAMES=real, see src/core/names.ts;
// every other build shows the invented names (car-profiles.ts).
export const REAL_NAMES: Readonly<Record<string, string>> = {
  suv_turbo: 'Porsche Cayenne Turbo',
  gt_track: 'Porsche 911 GT3',
  saloon_80s: 'BMW 325i',
  saloon_diesel: 'Mercedes 240 D',
  hatch_2000: 'Audi A3',
  saloon_1997: 'Audi A6',
  proto_silver: 'Audi R8 LMP',
  flat_twelve: 'Porsche 917K',
  gt_sixties: 'Ford GT40',
};
