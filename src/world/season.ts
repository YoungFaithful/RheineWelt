// The year in everything that grows. Shared values for all shaders: setting them builds no program and touches no material.
// main.ts sets them by the game's calendar (switch `winterTrees`) through `World.setSeason`.

import type { Events } from '../core/events';

/** 0 = in leaf, 1 = bare trees, no flowers. */
export const winter = { value: 0 };
/** How dull the lawns are, 0 … 1. It goes slower than the trees: grass greys in November and is green again in April. */
export const lawn = { value: 0 };
/** Leaves of the broadleaf trees: how far autumn is (0 = 20 September, 1 = 20 November; each tree has its own pace in it, autumn.ts), fresh green of spring (0 … 1), share of the leaves in April (0 … 1). */
export const leaf = { value: [0, 0, 1] as [number, number, number] };

/** Fallen leaves: how many lie there, 0 … 1, how fresh they are, and how many are in the air. */
export const fallen = { lie: 0, fresh: 0, air: 0 };

/** Species that lose their leaves. (Conifers, hedges and the evergreen undergrowth keep them.) */
export const DECIDUOUS: ReadonlySet<string> = new Set(['lime', 'lime_box', 'beech', 'plane', 'oak', 'chestnut', 'birch', 'maple', 'fruit']);

export interface MonthDay {
  month: number;
  day: number;
}

/** Broadleaf trees stand bare from the middle of November to the end of March. */
export const bareOn = (d: MonthDay): boolean => d.month === 12 || d.month <= 3 || (d.month === 11 && d.day >= 16);

/** The year as a line through points [month, day, value], round its end as well. */
function through(points: readonly (readonly [number, number, number])[], d: MonthDay): number {
  const at = (month: number, day: number): number => month + (day - 1) / 31;
  const t = at(d.month, d.day);
  const all = points.map(([m, day, v]) => [at(m, day), v] as const);
  const [head, tail] = [all[0]!, all[all.length - 1]!];
  const line = [[tail[0] - 12, tail[1]] as const, ...all, [head[0] + 12, head[1]] as const];
  const i = line.findIndex(([x]) => x > t);
  const [[x0, v0], [x1, v1]] = [line[i - 1]!, line[i]!];
  return v0 + ((v1 - v0) * (t - x0)) / (x1 - x0);
}

/** The lower Rhine through the year. */
export const lawnOn = (d: MonthDay): number => through([[3, 1, 1], [4, 20, 0], [10, 25, 0], [11, 25, 1]], d);
export const leafOn = (d: MonthDay): [number, number, number] => [
  through([[9, 20, 0], [11, 20, 1], [12, 20, 0]], d),
  through([[3, 20, 1], [4, 25, 1], [6, 10, 0], [12, 31, 0]], d),
  through([[4, 1, 0.35], [4, 28, 1], [11, 20, 1], [12, 20, 0.35]], d),
];
/** They are swept up and gone before Christmas. */
export const fallenOn = (d: MonthDay): typeof fallen => ({
  lie: through([[9, 24, 0], [10, 12, 0.3], [11, 6, 1], [11, 20, 0.9], [12, 16, 0]], d),
  fresh: through([[9, 24, 1], [11, 8, 1], [12, 10, 0]], d),
  air: through([[9, 28, 0], [10, 14, 0.5], [10, 24, 1], [11, 8, 1], [11, 18, 0]], d),
});

/** Sets the values that move a little every day. Whether trees are bare is another matter: that changes their pictures (World.setWinter). */
export function setYear(d: MonthDay): void {
  lawn.value = lawnOn(d);
  leaf.value.splice(0, 3, ...leafOn(d));
  Object.assign(fallen, fallenOn(d));
}

/**
 * Dresses the trees by the calendar's day: now, before the world loads; with a save; at once when the player has chosen another day;
 * and when days pass by themselves, at nightfall, when nobody sees it. `set` = `World.setSeason`.
 */
export function followYear(events: Events, today: () => MonthDay, set: (today: MonthDay, bare: boolean) => void): void {
  const dress = (bare: boolean): void => set(today(), bare);
  dress(true);
  events.on('game.start', () => dress(true));
  events.on('calendar.day', ({ jumped }) => dress(jumped));
  events.on('look.preset', ({ preset }) => preset === 'night' && dress(true));
}

/** GLSL: a lawn's colour in winter. Only what is green changes, by as much as it is green. */
export const WINTER_GREEN = /* glsl */ `
vec3 winterGreen( vec3 c, float winter ) {
  float green = clamp( ( c.g - max( c.r, c.b ) ) / max( c.g, 0.001 ) * 3.0, 0.0, 1.0 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  return mix( c, mix( c, l * vec3( 1.12, 1.0, 0.62 ), 0.5 ) * 0.94, winter * green );
}`;

/**
 * GLSL: leaves that stay on in winter (hedges, evergreen shrubs, conifers), brought to the greens of the lawns: olive, not
 * bright, darker than the grass they stand in. Only what is green changes. The models' own pictures are of midsummer.
 */
export const EVERGREEN = /* glsl */ `
vec3 evergreen( vec3 c, float winter ) {
  float green = clamp( ( c.g - c.r ) / max( c.g, 0.001 ) * 5.0, 0.0, 1.0 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  return mix( c, l * vec3( 0.88, 1.06, 0.52 ), green * ( 0.5 + 0.3 * winter ) );
}`;

/**
 * Growth beside motorways that nobody mows (motorway/weeds.ts): how dry a plant is, 0 = green … 1 = straw and rust. `own` 0 … 1 is its
 * pace: the first turn at the end of September, the last in November, and in spring they get green one after the other.
 */
export function roadsideDry(own: number, dull: number, autumn: number): number {
  const clamp = (v: number): number => Math.min(1, Math.max(0, v));
  return Math.max(clamp(dull * 1.5 - 0.5 * own), clamp(autumn * 1.7 - 0.7 * own));
}
/** GLSL of the same. `roadsideYear`: from the colour of a dead plant to that of the day; a quarter of the straw stays in summer. `year`: `leaf`. */
export const ROADSIDE_YEAR = /* glsl */ `
vec3 roadsideYear( vec3 dead, float own, float dull, vec3 year ) {
  float dry = max( clamp( dull * 1.5 - 0.5 * own, 0.0, 1.0 ), clamp( year.x * 1.7 - 0.7 * own, 0.0, 1.0 ) );
  vec3 green = dot( dead, vec3( 0.21, 0.72, 0.07 ) ) * mix( vec3( 0.72, 1.12, 0.34 ), vec3( 0.78, 1.34, 0.26 ), year.y );
  return mix( green, dead, 0.25 * ( 1.0 - 0.6 * year.y ) * ( 1.0 - dry ) + dry );
}`;
