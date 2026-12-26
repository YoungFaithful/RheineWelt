// How high the Rhine stands on a day of the year: straight lines between the points of a flood or of a dry summer
// (content/water/levels.json). Pure.

export interface Wave {
  id: string;
  /** [day of the year "MM-DD", centimetres on the gauge]; before the first and after the last point the river is normal. */
  points: [string, number][];
}

export interface LevelsFile {
  gauge: { name: string; zero: number; normal: number };
  /** The three levels, centimetres on the gauge. */
  levels: { normal: number; high: number; low: number };
  waves: Wave[];
}

const DAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

/** Days since 1 January, 29 February counted as 1 March. */
export const dayOfYear = (month: number, day: number, hour = 0): number => DAYS[month - 1]! + day - 1 + hour / 24;

const parse = (text: string): number => {
  const [m, d] = text.split('-').map(Number) as [number, number];
  return dayOfYear(m, d);
};

/** Centimetres on the gauge. */
export function gaugeOn(file: LevelsFile, d: { month: number; day: number; hour: number }): number {
  const t = dayOfYear(d.month, d.day, d.hour);
  const { normal } = file.levels;
  for (const w of file.waves) {
    const p = w.points.map(([day, cm]) => [parse(day), cm] as const);
    if (t < p[0]![0] || t > p[p.length - 1]![0]) continue;
    const i = Math.max(1, p.findIndex(([day]) => day >= t));
    const [[a, from], [b, to]] = [p[i - 1]!, p[i]!];
    return from + ((to - from) * (t - a)) / (b - a || 1);
  }
  return normal;
}
