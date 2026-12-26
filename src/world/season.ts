// The year in everything that grows. Shared values for all shaders: setting them builds no program and touches no material.
// main.ts sets them by the game's calendar (switch `winterTrees`) through `World.setSeason`.

/** 0 = in leaf, 1 = bare trees, no flowers. */
export const winter = { value: 0 };
/** How dull the lawns are, 0 … 1. It goes slower than the trees: grass greys in November and is green again in April. */
export const lawn = { value: 0 };
/** Leaves of the broadleaf trees: autumn colour (0 … 1), fresh green of spring (0 … 1), share of the leaves that hang (0 … 1). */
export const leaf = { value: [0, 0, 1] as [number, number, number] };

/** Species that lose their leaves. (Conifers, hedges and the evergreen undergrowth keep them.) */
export const DECIDUOUS: ReadonlySet<string> = new Set(['lime', 'lime_box', 'beech', 'plane', 'oak', 'chestnut', 'birch', 'maple', 'fruit']);

export interface MonthDay {
  month: number;
  day: number;
}

/** Broadleaf trees stand bare from about 10 November to the end of March. */
export const bareOn = (d: MonthDay): boolean => d.month === 12 || d.month <= 3 || (d.month === 11 && d.day >= 10);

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
  through([[9, 15, 0], [10, 25, 1], [11, 20, 1], [12, 20, 0]], d),
  through([[3, 20, 1], [4, 25, 1], [6, 10, 0], [12, 31, 0]], d),
  through([[4, 1, 0.35], [4, 28, 1], [10, 20, 1], [11, 9, 0.4], [12, 1, 0.35]], d),
];

/** Sets the values that move a little every day. Whether trees are bare is another matter: that changes their pictures (World.setWinter). */
export function setYear(d: MonthDay): void {
  lawn.value = lawnOn(d);
  leaf.value.splice(0, 3, ...leafOn(d));
}

/** GLSL: a lawn's colour in winter. Only what is green changes, by as much as it is green. */
export const WINTER_GREEN = /* glsl */ `
vec3 winterGreen( vec3 c, float winter ) {
  float green = clamp( ( c.g - max( c.r, c.b ) ) / max( c.g, 0.001 ) * 3.0, 0.0, 1.0 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  return mix( c, mix( c, l * vec3( 1.12, 1.0, 0.62 ), 0.5 ) * 0.94, winter * green );
}`;

/** GLSL: the colour of a leaf in autumn and spring. `own` = 0 … 1 of the tree: when it turns, and whether to gold or to copper. */
export const LEAF_YEAR = /* glsl */ `
vec3 leafYear( vec3 c, float own, vec3 year ) {
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 turned = mix( vec3( 2.0, 1.1, 0.14 ), vec3( 2.0, 0.72, 0.2 ), smoothstep( 0.3, 0.8, fract( own * 7.3 ) ) ) * l;
  c = mix( c, turned, clamp( year.x * 1.7 - own * 0.7, 0.0, 1.0 ) );
  return mix( c, vec3( 1.25, 1.55, 0.35 ) * l, year.y * 0.6 );
}`;
