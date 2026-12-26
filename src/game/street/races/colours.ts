// A colour for every rival's dot on the map: the paint of its car, or one from the list where that paint is too dark or
// too pale to tell on the map, or too much like the dot of another. Pure.
import { GUIDE } from '../../../core/guide-colours';

type RGB = readonly [number, number, number];

/** Bright, far apart, and none of the map's own: the way there is orange, the way-point pink, the player white, water blue. */
const LIST = ['#ff2d2d', '#35e0ff', '#ffe03a', '#4ade5f', '#b57bff', '#c98a5a'];
/** What else moves or lies on the map. */
const TAKEN = ['#ffffff', GUIDE.goal, GUIDE.way, '#2c78b8'];
const APART = 90;

const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as unknown as RGB;
const between = (a: string, b: string): number => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]!));
/** A colour one can name: not black, grey or white. */
const strong = (hex: string): boolean => Math.max(...rgb(hex)) > 130 && Math.max(...rgb(hex)) - Math.min(...rgb(hex)) > 70;

/** `paints`: "#rrggbb" of each rival's car, null = its paint is a picture. */
export function dotColours(paints: readonly (string | null)[]): string[] {
  const used: string[] = [];
  const free = (hex: string): boolean => [...TAKEN, ...used].every((o) => between(o, hex) >= APART);
  // first those who keep their paint, so that nobody from the list takes it away from them
  const out = paints.map((p) => (p && strong(p) && free(p) ? (used.push(p), p) : null));
  return out.map((p, i) => {
    if (p) return p;
    const next = LIST.find(free) ?? LIST.find((hex) => !used.includes(hex)) ?? LIST[i % LIST.length]!;
    used.push(next);
    return next;
  });
}
