// The ways of the bus and tram lines, for whoever keeps them free: no barrier where a bus drives along a tram track
// (roads.ts), no row of parked cars that leaves a bus no room (dressing/place-cars.ts). Pure.
import buses from '@region/content/traffic/city-lines.json';
import south from '@region/content/traffic/rails/lines.json';
import trams from '@region/content/traffic/tram-lines.json';
import { addTo, placeOn, Squares, type Segment } from './lines';

const CELL = 24;

function gridOf(lines: Iterable<ArrayLike<number>>): Squares<Segment> {
  const squares = new Squares<Segment>(CELL);
  for (const l of lines) for (let i = 0; i + 3 < l.length; i += 2) addTo(squares, { ax: l[i]!, az: l[i + 1]!, bx: l[i + 2]!, bz: l[i + 3]! });
  return squares;
}

/** Steps in decimetres, as city-lines.json has them. */
function unfold(steps: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < steps.length; i++) out.push(steps[i]! + (out[i - 2] ?? 0));
  return out.map((v) => v / 10);
}

/** x, height, z, as the tram lines have them, without the height. */
const flat = (line: readonly number[]): number[] => line.filter((_, i) => i % 3 !== 1);

let busGrid: Squares<Segment> | null = null;
let tramGrid: Squares<Segment> | null = null;

function near(squares: Squares<Segment>, x: number, z: number, reach: number, heading?: number): boolean {
  for (let i = squares.of(x - reach); i <= squares.of(x + reach); i++) {
    for (let j = squares.of(z - reach); j <= squares.of(z + reach); j++) {
      for (const s of squares.in(i, j)) {
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const k = placeOn(s, x, z);
        if (Math.hypot(s.ax + dx * k - x, s.az + dz * k - z) > reach) continue;
        if (heading === undefined || Math.abs(dx * -Math.sin(heading) + dz * -Math.cos(heading)) > 0.8 * Math.sqrt(dx * dx + dz * dz)) return true;
      }
    }
  }
  return false;
}

/** A bus line runs within `reach` metres; with `heading` only one that runs that way or against it. */
export function busNear(x: number, z: number, reach: number, heading?: number): boolean {
  return near((busGrid ??= gridOf(buses.lines.map((l) => unfold(l.steps)))), x, z, reach, heading);
}

/** The same for a tram line. */
export function tramNear(x: number, z: number, reach: number, heading?: number): boolean {
  return near((tramGrid ??= gridOf([...south.lines.filter((l) => l.kind === 'tram'), ...trams.lines].map((l) => flat(l.line)))), x, z, reach, heading);
}
