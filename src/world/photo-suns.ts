// Where the sun stood when the state's air photos of April 2025 were taken. They come from several flights: the centre and the
// north from late morning, the south from the afternoon, three patches in the east from other hours. Read off the photos
// themselves: how bright they show 304,000 spots of tiled roofs, by the way each faces (docs/dev/photo-roofs.md).

/** Bearing and height in degrees. The heights are what fits the brightness best, not what a calendar says. */
const FLIGHTS: Readonly<Record<string, readonly [number, number]>> = { a: [151, 40], b: [238, 29], c: [252, 44], d: [116, 51], e: [138, 57] };

/** One letter per tile of 500 m, from the north down and from the west on; the first is tile -26_-26. */
const WEST = -26, NORTH = -26;
const TILES = [
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaacccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaacccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaacccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaacccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaacccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaacccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaacccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaacccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaacccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaccccccccccc',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaccccccccccc',
  'abbbbbbbbaabbbbbbbbbbbbbbbbbcccccccccc',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbccccccccc',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbcccccccc',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbcccccccc',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbddddddb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbdddddb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbdddddb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbdddddb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbddddbb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbdddbb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbeebbbb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbeebbbb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbeeeeeebbbbbb',
  'bbbbbbbbbbbbbbbbbbbbbbbbbbeeeeeeeebbbb',
];

const clamp = (n: number, most: number): number => Math.min(most, Math.max(0, n));

/** The way to the sun in the photo of the tile with this north-west corner (world metres); beyond the table as at its edge. */
export function sunOfPhoto(x0: number, z0: number): [number, number, number] {
  const row = TILES[clamp(Math.round(z0 / 500) - NORTH, TILES.length - 1)]!;
  const [bearing, height] = FLIGHTS[row[clamp(Math.round(x0 / 500) - WEST, row.length - 1)]!]!.map((d) => (d * Math.PI) / 180) as [number, number];
  return [Math.sin(bearing) * Math.cos(height), Math.sin(height), -Math.cos(bearing) * Math.cos(height)];
}
