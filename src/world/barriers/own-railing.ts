// A landmark model can bring its own railing (the monument to Jan Wellem on the Marktplatz). The map has a fence there too,
// surveyed along the same line, and the bake made a mesh fence of it: the same railing twice. Pure, no three.js.
import data from '@region/content/landmarks/finish.json';
import { isOn, type SwitchName } from '../../core/switches';
import type { BarrierFile } from './plan';

/** The corners [x, z] of a closed railing. */
export type Ring = readonly (readonly [number, number])[];

type Entry = { switch?: SwitchName; railing?: Ring };

/** The railings of the landmark models whose switch is on. */
export const ownRailings = (): Ring[] =>
  Object.values(data as unknown as Record<string, Entry | Entry[]>)
    .flat()
    .flatMap((f) => (f.railing && f.switch && isOn(f.switch) ? [f.railing] : []));

/** So far outside the ring a point of the survey may lie, in metres. */
const NEAR = 0.4;

/** Inside the ring or close to its line. */
export function within(ring: Ring, x: number, z: number): boolean {
  let inside = false;
  let near = Infinity;
  ring.forEach(([bx, bz], i) => {
    const [ax, az] = ring[(i + ring.length - 1) % ring.length]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    const [ux, uz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz || 1)));
    near = Math.min(near, Math.hypot(x - ax - ux * t, z - az - uz * t));
  });
  return inside || near < NEAR;
}

/** The file without the surveyed runs that lie wholly within a railing of a landmark's own. */
export function withoutTwins(file: BarrierFile, rings: readonly Ring[]): BarrierFile {
  if (!rings.length) return file;
  const twin = (line: number[]): boolean => rings.some((r) => line.every((x, i) => i % 2 === 1 || within(r, x, line[i + 1]!)));
  const runs = file.runs.filter((r) => r.from !== 'map' || !twin(r.line));
  return runs.length === file.runs.length ? file : { ...file, runs };
}
