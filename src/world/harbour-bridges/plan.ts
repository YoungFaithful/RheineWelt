// The bridges of the harbour that are built here instead of by the bake (docs/dev/harbour-bridges.md): where their decks, piers
// and houses stand, what of the world gives way to them, and the floors one walks on. Numbers in the region's
// content/harbour-bridges/. Pure, no three.js.
import data from '@region/content/harbour-bridges/bridges.json';

export type XZ = readonly [number, number];
type Pair = readonly [number, number];

/** A frame along a bridge: `s` metres from its first end, `o` metres across, to the right of who walks along it. */
export class Axis {
  readonly long: number;
  readonly u: XZ;
  constructor(readonly a: XZ, readonly b: XZ) {
    this.long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.u = [(b[0] - a[0]) / this.long, (b[1] - a[1]) / this.long];
  }
  at(s: number, o: number): XZ {
    return [this.a[0] + this.u[0] * s - this.u[1] * o, this.a[1] + this.u[1] * s + this.u[0] * o];
  }
  /** The place of a point in the frame: [s, o]. */
  of(x: number, z: number): XZ {
    const [dx, dz] = [x - this.a[0], z - this.a[1]];
    return [dx * this.u[0] + dz * this.u[1], -dx * this.u[1] + dz * this.u[0]];
  }
  /** As `Form.at` and the solid boxes turn. */
  get turn(): number {
    return Math.atan2(-this.u[1], this.u[0]);
  }
  ring(s0: number, s1: number, o0: number, o1: number): XZ[] {
    return [this.at(s0, o0), this.at(s1, o0), this.at(s1, o1), this.at(s0, o1)];
  }
}

export const PAVILION = data.pavilion as unknown as {
  a: XZ; b: XZ;
  water: number;
  /** `starts`: where the deck leaves the quay at its two edges; the height is a flat bow on both sides of its crown [s, y], never below `foot`. */
  deck: { from: number; to: number; edges: Pair; starts: Pair; foot: number; crown: Pair; bend: Pair };
  /** White cubes to sit on, [s, o]: they stand where the planks across end. */
  cubes: { size: number; south: Pair[]; north: Pair[] };
  piers: { s: number; o: Pair; long: number }[];
  /** `glass`: where the glass storeys begin; `door`: the way in from the deck; `ring`: the house of the building model that goes. */
  house: { s: Pair; o: Pair; glass: number; eaves: number; top: number; door: Pair; ring: number[] };
  /** `stone`: up to there concrete, then planks; `bench`: width of the step along its end. */
  platform: { s: Pair; o: Pair; stone: number; y: number; bench: number; poles: Pair[] };
  /** `plates`: where its side plates begin, inside the deck's edge. */
  stair: { s: Pair; o: Pair; plates: number; steps: number };
};
export const PAVILION_AXIS = new Axis(PAVILION.a, PAVILION.b);

/** Height of the deck's planks. */
export function deckAt(s: number): number {
  const { foot, crown: [at, y], bend } = PAVILION.deck;
  return Math.max(foot, y - (s - at) ** 2 * bend[s < at ? 0 : 1]);
}

/** Where the planks across end on a side: a line through the cubes. */
export function edgeOfPlanks(side: 'south' | 'north', s: number): number {
  const line = PAVILION.cubes[side];
  for (let i = 0; i + 1 < line.length; i++) {
    const [[a, p], [b, q]] = [line[i]!, line[i + 1]!];
    if (s <= b) return p + ((q - p) * Math.max(0, s - a)) / (b - a);
  }
  return line[line.length - 1]![1];
}

/** Steps in the strips between the cubes and the edges: shares of the strip's width, and how far down. */
export const LEDGES: readonly Pair[] = [[0.34, 0.06], [0.67, 0.12], [1, 0.18]];

/** Places along the deck where its pieces meet. */
export const joints = (from: number, to: number, step: number): number[] => {
  const n = Math.max(1, Math.round((to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
};

/** Where the railing stands, side by side, without the way into the house and the head of the stair. */
export function railings(): { o: number; from: number; to: number }[] {
  const { deck: { edges, starts, to }, house: { door }, stair } = PAVILION;
  return [
    { o: edges[0] + 0.12, from: starts[0], to: door[0] - 0.15 },
    { o: edges[0] + 0.12, from: door[1] + 0.15, to },
    { o: edges[1] - 0.12, from: starts[1], to: stair.s[0] - 0.12 },
    { o: edges[1] - 0.12, from: stair.s[1] + 0.12, to },
  ];
}

/** The floor of the house's glass storeys over the lower edge of the glass: level with the way in, and how high its open door is over the sill. */
export const HOUSE_FLOOR = 0.85;
export const DOOR_HIGH = 2.5;

type Corner = readonly [number, number, number];
/** The floors of the bridge with the pavilion, as four corners [s, y, o] each, anticlockwise seen from above. */
function pavilionFloors(): Corner[][] {
  const { deck, house, platform: p, stair } = PAVILION;
  const out: Corner[][] = [];
  const plane = (s0: number, s1: number, o0: number, o1: number, y: (s: number, o: number) => number): void => {
    out.push([[s0, y(s0, o0), o0], [s0, y(s0, o1), o1], [s1, y(s1, o1), o1], [s1, y(s1, o0), o0]]);
  };
  const s = joints(deck.from, deck.to, 4);
  for (let i = 0; i + 1 < s.length; i++) {
    const [a, b] = [s[i]!, s[i + 1]!];
    if (b < 6) {
      plane(a, b, deck.edges[0], deck.edges[1], deckAt);
      continue;
    }
    const across = (k: number): number[] => [deck.edges[0], edgeOfPlanks('south', k), edgeOfPlanks('north', k), deck.edges[1]];
    const [p, q] = [across(a), across(b)];
    // the strips beside the planks across lie a little lower
    for (const [j, down] of [[0, LEDGES[1]![1]], [1, 0], [2, LEDGES[1]![1]]] as const) out.push([[a, deckAt(a) - down, p[j]!], [a, deckAt(a) - down, p[j + 1]!], [b, deckAt(b) - down, q[j + 1]!], [b, deckAt(b) - down, q[j]!]]);
  }
  const sill = deckAt((house.door[0] + house.door[1]) / 2);
  plane(house.door[0], house.door[1], house.o[1], deck.edges[0], () => sill);
  plane(house.s[0] + 0.3, house.s[1] - 0.3, house.o[0] + 0.3, house.o[1], () => house.glass + HOUSE_FLOOR);
  plane(p.s[0], p.s[1], p.o[0], p.o[1], () => p.y);
  plane(p.stone, p.s[1], p.o[1], p.o[1] + p.bench, () => p.y - 0.45);
  const head = deckAt((stair.s[0] + stair.s[1]) / 2);
  plane(stair.s[0], stair.s[1], stair.o[0], stair.o[1], (_, o) => head + ((p.y - head) * (o - stair.o[0])) / (stair.o[1] - stair.o[0]));
  return out;
}

export const MOUTH = data.mouth as unknown as {
  a: XZ; b: XZ;
  water: number;
  /** `ends`: height at both corners of the bridge; `bow`: how much higher the middle lies than a straight line. */
  deck: { from: number; to: number; edges: Pair; ends: Pair; bow: number };
  /** The landings at both ends: outline, where a ramp comes in at the last but one side or beside the first corner, and the block below. */
  ends: { ring: Pair[]; open: Pair; block: Pair }[];
  /** The mast: two tubes from each end, `apart` metres from the middle line at their feet, that meet at `top` [s, y]; `ties` = tubes across. */
  tubes: { feet: Pair; apart: number; middle: number; top: Pair; r: number; ties: Pair };
  stays: number[];
  /** A stone post at the way in. */
  post: Pair;
};
export const MOUTH_AXIS = new Axis(MOUTH.a, MOUTH.b);

/** Height of the footbridge's deck; on the landings that of its ends. */
export function mouthAt(s: number): number {
  const { from, to, ends, bow } = MOUTH.deck;
  const t = Math.min(1, Math.max(0, (s - from) / (to - from)));
  return ends[0] + (ends[1] - ends[0]) * t + bow * 4 * t * (1 - t);
}

/** The edges of a landing that carry a railing: not where deck and ramp go on. */
export function landingSides({ ring, open }: (typeof MOUTH.ends)[number]): [Pair, Pair][] {
  const [o0, o1] = MOUTH.deck.edges;
  const out: [Pair, Pair][] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (Math.abs(a[0] - b[0]) < 0.01) {
      // the side to the deck: what is left beside it
      const [low, high] = a[1] < b[1] ? [a, b] : [b, a];
      out.push([low, [a[0], o0]], [[a[0], o1], high]);
    } else if (Math.abs(a[1] - b[1]) < 0.01 && open[0] >= Math.min(a[0], b[0]) - 0.1 && open[1] <= Math.max(a[0], b[0]) + 0.1 && Math.sign(a[1]) === (ring[0]![0] < 50 ? 1 : -1)) {
      const [low, high] = a[0] < b[0] ? [a, b] : [b, a];
      out.push([low, [open[0], a[1]]], [[open[1], a[1]], high]);
    } else out.push([a, b]);
  });
  return out.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.15);
}

function mouthFloors(): Corner[][] {
  const { deck: { from, to, edges: [o0, o1] }, ends } = MOUTH;
  const out: Corner[][] = [];
  const s = joints(from, to, 4);
  for (let i = 0; i + 1 < s.length; i++) {
    const [a, b] = [s[i]!, s[i + 1]!];
    out.push([[a, mouthAt(a), o0], [a, mouthAt(a), o1], [b, mouthAt(b), o1], [b, mouthAt(b), o0]]);
  }
  for (const { ring } of ends) {
    const turn = ring.reduce((n, [x, z], i) => n + x * ring[(i + 1) % ring.length]![1] - ring[(i + 1) % ring.length]![0] * z, 0);
    const y = mouthAt(ring[0]![0]);
    const corners = ring.map(([x, z]): Corner => [x, y, z]);
    out.push(turn < 0 ? corners : corners.reverse());
  }
  return out;
}

/** All floors: convex outlines, each in the frame of its bridge. */
export const floors = (): { axis: Axis; corners: Corner[] }[] => [...pavilionFloors().map((corners) => ({ axis: PAVILION_AXIS, corners })), ...mouthFloors().map((corners) => ({ axis: MOUTH_AXIS, corners }))];

/** Outlines on which decks, stairs and railings of the world go, drawn and solid. */
export function clear(): XZ[][] {
  const { deck, platform: p, house } = PAVILION;
  return [
    PAVILION_AXIS.ring(deck.from, deck.to + 1.6, deck.edges[0] - 0.3, deck.edges[1] + 0.3),
    PAVILION_AXIS.ring(p.s[0] - 0.5, p.s[1] + 0.5, deck.edges[1] + 0.3, p.o[1] + 2),
    PAVILION_AXIS.ring(house.s[0] - 1.5, house.s[1] + 1.5, house.o[0] - 1.5, deck.edges[0] - 0.3),
    MOUTH_AXIS.ring(MOUTH.deck.from, MOUTH.deck.to, MOUTH.deck.edges[0] - 0.4, MOUTH.deck.edges[1] + 0.4),
    ...MOUTH.ends.map(({ ring }) => ring.map(([s, o]) => MOUTH_AXIS.at(s, o))),
  ];
}

/** Does a mapped fence belong to one of the bridges, with both ends and its middle? */
export function onBridge(line: readonly number[]): boolean {
  return line.length > 2 && (onPavilion(line) || onMouth(line));
}
function onMouth(line: readonly number[]): boolean {
  for (let i = 0; i < line.length; i += 2) {
    const [s, o] = MOUTH_AXIS.of(line[i]!, line[i + 1]!);
    if (s < -7.5 || s > 110.5 || Math.abs(o) > (s < 2 || s > 101 ? 4.5 : 3.2)) return false;
  }
  return true;
}
function onPavilion(line: readonly number[]): boolean {
  const { deck, platform: p } = PAVILION;
  for (let i = 0; i < line.length; i += 2) {
    const [s, o] = PAVILION_AXIS.of(line[i]!, line[i + 1]!);
    const wide = s > p.s[0] - 3 && s < p.s[1] + 3 ? p.o[1] + 3 : deck.edges[1] + 2;
    if (s < deck.from || s > deck.to + 3 || o < deck.edges[0] - 3 || o > wide) return false;
  }
  return true;
}
