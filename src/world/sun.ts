// Where the sun stands over Düsseldorf on any date and at any hour, by the usual short formulas (declination and
// equation of time from the day of the year; good to a quarter of a degree). Pure maths, for the game and for tests.

export const DUESSELDORF = { lat: 51.2, lon: 6.8 };
/** The upper edge of the disc touches the horizon, bent light included. */
export const SUNSET_DEG = -0.833;

const RAD = Math.PI / 180;

/** Days since 1 January 1970 of a date; `month` 1 … 12. */
export const dayNumber = (year: number, month: number, day: number): number => Date.UTC(year, month - 1, day) / 864e5;

export function dateOfDay(n: number): { year: number; month: number; day: number } {
  const d = new Date(Math.floor(n) * 864e5);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** Hours the clocks are ahead of Greenwich: summer time from the last Sunday of March to the last one of October. */
export function clockAhead(day: number): number {
  const { year } = dateOfDay(day);
  const lastSunday = (month: number): number => {
    const end = dayNumber(year, month, 31);
    return end - ((end + 4) % 7); // 1 January 1970 was a Thursday
  };
  return day >= lastSunday(3) && day < lastSunday(10) ? 2 : 1;
}

/** Compass bearing (0 = north, clockwise) and height above the horizon, in degrees. `day`: day number; `hour`: 0 … 24 on the town's clocks. */
export function sunAt(day: number, hour: number, at = DUESSELDORF): { bearing: number; elevation: number } {
  const utc = hour - clockAhead(day);
  const { year } = dateOfDay(day);
  const g = ((2 * Math.PI) / 365.25) * (day - dayNumber(year, 1, 1) + (utc - 12) / 24);
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const equation = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g)); // minutes
  const turn = (utc * 15 + equation / 4 + at.lon - 180) * RAD;
  const lat = at.lat * RAD;
  const up = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(turn);
  const east = -Math.cos(decl) * Math.sin(turn);
  const north = Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(turn);
  return { bearing: ((Math.atan2(east, north) / RAD) % 360 + 360) % 360, elevation: Math.asin(Math.max(-1, Math.min(1, up))) / RAD };
}

/** Hours on the town's clocks at which the sun passes this height, in the morning and in the evening of a day. */
export function sunPasses(day: number, elevation = SUNSET_DEG): { morning: number; evening: number } {
  const noon = 12 - DUESSELDORF.lon / 15 + clockAhead(day);
  const find = (low: number, high: number): number => {
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (sunAt(day, mid).elevation < elevation) low = mid;
      else high = mid;
    }
    return (low + high) / 2;
  };
  return { morning: find(noon - 12, noon), evening: find(noon + 12, noon) };
}
