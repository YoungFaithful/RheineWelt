// Why is it paved here? (switches `realPavements` with `cleanGround`.) The class picture calls all ground laid that is not clearly
// green in the photo from the air: dry lawns, shade behind houses, bare earth. Here laid ground has to have a reason: the map names
// it, a drive lies there, or it is the yard of something other than a home. The rest becomes what grows beside it. Streets leave no
// trace: below them the picture goes on with what lies beside them, or a rim of paving would show along every pavement. Comes before
// the outlines are put straight (ground-plan.ts). Pure; pixels as in that file.
import type { Slab } from './drives/plan';
import { eachRoadTriangle } from './dressing/surface-map';
import { patches } from './patches';
import { townOf } from './town';

const [ASPHALT, PAVED, GRAVEL, LAWN, FOREST, SOIL, WATER, BALLAST, HOUSE] = [1, 2, 3, 4, 6, 7, 8, 10, 11];
/** Classes that may spread over ground without a reason. */
const GREEN = [0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0];

/** Areas of the map that are laid as a whole; their class stays. */
const TAGGED = /^(square|parking|bicycle_parking|platform|road_area|pitch|sports_track|playground)$/;
/** Grounds where a yard is likely. */
const WORK = /^(industrial|school_ground|farmyard|construction)$/;
/** Function codes of the cadastre: homes, and what stands beside them. */
const HOME = /^31001_(10|11)/;
const SHED = /^31001_(246|131|2513|2723)|^5/;
/** Small buildings of a trade in the middle of gardens are sheds too, square metres. */
const SMALL = 90;

/** A house claims the ground round it so far, metres. */
const ROUND = 22;
/** The yard of a home is one only when it is at least so wide in all directions; else it is a garden. */
const COURT = 12;
/** Other yards. */
const YARD = 3;
/** From so wide a yard is laid in asphalt, not in small stones. */
const TARRED = 16;
/** How far a neighbour's file may hold the carriageway at the rim of a tile, metres. */
const RIM = 4;
/** On street land what is laid belongs to the pavement as far as this from it, metres. */
const REACH = 12;
/** Dust and gravel beside tracks, metres. */
const RAILS = 9;

export interface Reasons {
  /** `roads.glb` of the tile. */
  streets: ArrayBuffer | null;
  /** `bridges.glb` of the tile: a rebuilt motorway's carriageway is in this file and in no other. */
  decks?: ArrayBuffer | null;
  areas: readonly { kind: string; rings: number[][]; name?: string }[];
  buildings: readonly { ring: number[]; fn?: string }[];
  roads: readonly { line: readonly number[]; width?: number; bridge?: unknown; class?: string; surface?: string }[];
  /** Shops, offices, markets: `type` is the value of the map's tag. */
  pois?: readonly { type?: string; x: number; z: number }[];
  /** Outlines of street land (street-land.ts), holes among them. */
  land?: readonly (readonly number[])[];
  x0: number;
  z0: number;
}

/** What the streets cover; the higher counts where two meet. */
const enum Cover {
  nothing = 0,
  green = 1,
  earth = 2,
  gravel = 3,
  track = 4,
  hard = 5,
}
const coverOf = (kind: string): Cover =>
  /^(verge|bank_grass)/.test(kind) ? Cover.green : /_earth$/.test(kind) ? Cover.earth : /_gravel$/.test(kind) ? Cover.gravel : /^(ballast|rail|sleeper)/.test(kind) ? Cover.track : Cover.hard;
/** … and the class of each for whoever asks. */
const CLASS = [0, LAWN, SOIL, GRAVEL, BALLAST, ASPHALT];

function covered(file: ArrayBuffer, n: number, metres: number, x0: number, z0: number, only?: RegExp): Uint8Array {
  const out = new Uint8Array(n * n);
  eachRoadTriangle(file, (kind, t) => {
    if (/_edge$/.test(kind)) return;
    const v = coverOf(kind);
    const [ax, ay, bx, by, cx, cy] = [0, 1, 2, 3, 4, 5].map((i) => (t[i]! - (i % 2 ? z0 : x0)) / metres - 0.5) as [number, number, number, number, number, number];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) return;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(n - 1, Math.max(ay, by, cy)); y++) {
      for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(n - 1, Math.max(ax, bx, cx)); x++) {
        const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
        const w = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
        if (u < -0.01 || w < -0.01 || u + w > 1.01) continue;
        if (v > out[y * n + x]!) out[y * n + x] = v;
      }
    }
  }, only);
  return out;
}

const size = (ring: readonly number[]): number => Math.abs(ring.reduce((s, v, i) => (i % 2 ? s : s + v * ring[(i + 3) % ring.length]! - ring[i + 1]! * ring[(i + 2) % ring.length]!), 0)) / 2;

/** Calls back for every pixel inside an outline of world metres. */
function inside(ring: readonly number[], n: number, metres: number, x0: number, z0: number, visit: (k: number) => void): void {
  const [X, Y] = [ring.filter((_, i) => !(i & 1)).map((v) => (v - x0) / metres - 0.5), ring.filter((_, i) => i & 1).map((v) => (v - z0) / metres - 0.5)];
  let [lo, hi] = [Infinity, -Infinity];
  for (const v of Y) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  for (let y = Math.max(0, Math.ceil(lo)); y <= Math.min(n - 1, hi); y++) {
    const cut: number[] = [];
    for (let i = 0, j = X.length - 1; i < X.length; j = i++) if (Y[i]! > y !== Y[j]! > y) cut.push(X[i]! + ((y - Y[i]!) / (Y[j]! - Y[i]!)) * (X[j]! - X[i]!));
    cut.sort((a, b) => a - b);
    for (let c = 0; c + 1 < cut.length; c += 2) for (let x = Math.max(0, Math.ceil(cut[c]!)); x <= Math.min(n - 1, cut[c + 1]!); x++) visit(y * n + x);
  }
}

/** Metres to the nearest pixel that counts, in two passes; good to a few per cent. */
function distances(n: number, metres: number, counts: (k: number) => boolean): Float32Array {
  const d = new Float32Array(n * n).fill(1e6);
  const [a, b] = [metres, metres * Math.SQRT2];
  for (let k = 0; k < n * n; k++) {
    if (counts(k)) {
      d[k] = 0;
      continue;
    }
    const x = k % n;
    let v = 1e6;
    if (x) v = Math.min(v, d[k - 1]! + a);
    if (k >= n) {
      v = Math.min(v, d[k - n]! + a);
      if (x) v = Math.min(v, d[k - n - 1]! + b);
      if (x < n - 1) v = Math.min(v, d[k - n + 1]! + b);
    }
    d[k] = v;
  }
  for (let k = n * n - 1; k >= 0; k--) {
    const x = k % n;
    let v = d[k]!;
    if (x < n - 1) v = Math.min(v, d[k + 1]! + a);
    if (k < n * n - n) {
      v = Math.min(v, d[k + n]! + a);
      if (x) v = Math.min(v, d[k + n - 1]! + b);
      if (x < n - 1) v = Math.min(v, d[k + n + 1]! + b);
    }
    d[k] = v;
  }
  return d;
}

/** The places of `wide` or more in all directions, with their rims. `deep`: metres to the border. */
function broad(n: number, metres: number, deep: Float32Array, wide: number): (k: number) => boolean {
  const core = distances(n, metres, (k) => deep[k]! >= wide / 2);
  return (k) => core[k]! <= wide / 2 + metres;
}

/** Open pixels take the class next to them, from all sides at once. */
function spread(classes: Uint8Array, n: number, open: (k: number) => boolean, from: (c: number) => boolean, else_: number): void {
  let front: number[] = [];
  const sides = (k: number): number[] => {
    const [x, s] = [k % n, [] as number[]];
    if (x) s.push(k - 1);
    if (x < n - 1) s.push(k + 1);
    if (k >= n) s.push(k - n);
    if (k < n * n - n) s.push(k + n);
    return s;
  };
  const todo = new Uint8Array(n * n);
  for (let k = 0; k < n * n; k++) if (open(k)) todo[k] = 1;
  for (let k = 0; k < n * n; k++) if (todo[k] && sides(k).some((q) => !todo[q] && from(classes[q]!))) front.push(k);
  while (front.length) {
    const next: number[] = [];
    const set: number[] = [];
    for (const k of front) if (todo[k]) set.push(k, classes[sides(k).find((q) => !todo[q] && from(classes[q]!))!]!);
    for (let i = 0; i < set.length; i += 2) [classes[set[i]!], todo[set[i]!]] = [set[i + 1]!, 0];
    for (let i = 0; i < set.length; i += 2) for (const q of sides(set[i]!)) if (todo[q]) next.push(q);
    front = [...new Set(next)];
  }
  for (let k = 0; k < n * n; k++) if (todo[k]) classes[k] = else_;
}

/** Metres: gravel narrower than this beside a path is the path's ragged hem. */
const HEM = 4;

/** Square metres: trees on a smaller island between the paths of a park stand in mown grass; only bigger ground is a wood. */
const GROVE = 1200;

/** Laid out by a gardener: its shapes are curves, not plots along houses. */
const PARK = /^(park|garden|cemetery)$/;

export interface Reasoned {
  picture: Uint8Array;
  /** 1 in parks. */
  park: Uint8Array;
  /** What a street or a carriageway of the structures' file covers there, 0 where nothing does: for whoever asks what the ground is, not how it is drawn. */
  street: Uint8Array;
}

export function reasonGround(picture: Uint8Array, n: number, metres: number, slabs: readonly Slab[], r: Reasons): Reasoned {
  const N2 = n * n;
  const cover = r.streets ? covered(r.streets, n, metres, r.x0, r.z0) : new Uint8Array(N2);
  const [tagged, work, home, other] = [0, 0, 0, 0].map(() => new Uint8Array(N2)) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
  const paint = (ring: readonly number[], to: Uint8Array): void => inside(ring, n, metres, r.x0, r.z0, (k) => (to[k] = 1));
  for (const a of r.areas) {
    const to = TAGGED.test(a.kind) ? tagged : WORK.test(a.kind) ? work : null;
    if (to && a.rings[0]) paint(a.rings[0], to);
  }
  const park = new Uint8Array(N2);
  for (const a of r.areas) if (PARK.test(a.kind) && a.rings[0]) paint(a.rings[0], park);
  for (const b of r.buildings) if (!SHED.test(b.fn ?? '') && (HOME.test(b.fn ?? '31001_1000') || size(b.ring) > SMALL)) paint(b.ring, HOME.test(b.fn ?? '31001_1000') ? home : other);
  for (const s of slabs) {
    const [ax, az] = [-s.nz * s.half, s.nx * s.half];
    const [ex, ez] = [s.x + s.nx * s.long, s.z + s.nz * s.long];
    paint([s.x + ax, s.z + az, ex + ax, ez + az, ex - ax, ez - az, s.x - ax, s.z - az].map((v, i) => v + (i % 2 ? r.z0 : r.x0)), tagged);
  }
  // what is driven on a bridge is not in the street file: the picture shows it from above
  for (const { line, width, bridge } of r.roads) {
    if (!bridge) continue;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const [ox, oz] = [((bz - az) / l) * ((width ?? 6) / 2 + 1), (-(bx - ax) / l) * ((width ?? 6) / 2 + 1)];
      paint([ax + ox, az + oz, bx + ox, bz + oz, bx - ox, bz - oz, ax - ox, az - oz], tagged);
    }
  }
  // carriageways in the structures' file are a reason of their own: else grass grows on the lanes of a motorway far from houses.
  // `deck` holds what the picture calls laid there, and stays so for whoever asks even where an outline is drawn straight
  const deck = new Uint8Array(N2);
  if (r.decks) {
    const driven = covered(r.decks, n, metres, r.x0, r.z0, /^road_/);
    // a triangle lies in the file of the square its middle is in: at the rim the carriageway is taken from a little further in
    const rim = Math.min(Math.round(RIM / metres), (n - 1) >> 1);
    const inner = (v: number): number => Math.min(n - 1 - rim, Math.max(rim, v));
    for (let k = 0; k < N2; k++) {
      if ((picture[k] !== ASPHALT && picture[k] !== PAVED) || !(driven[k] || driven[inner(Math.floor(k / n)) * n + inner(k % n)])) continue;
      [tagged[k], deck[k]] = [1, picture[k]!];
    }
  }
  const [toHome, toOther] = [distances(n, metres, (k) => home[k] === 1), distances(n, metres, (k) => other[k] === 1)];
  const toRails = distances(n, metres, (k) => cover[k] === Cover.track || (picture[k] === BALLAST && !cover[k]));

  const laid = (k: number): boolean => !cover[k] && (picture[k] === ASPHALT || picture[k] === PAVED);
  // the rim ends a yard too: the tile beside it cannot know how it goes on here
  const deep = distances(n, metres, (k) => !laid(k) || k % n === 0 || k % n === n - 1 || k < n || k >= N2 - n);
  const [court, yard, tarred] = [COURT, YARD, TARRED].map((w) => broad(n, metres, deep, w)) as [ReturnType<typeof broad>, ReturnType<typeof broad>, ReturnType<typeof broad>];
  const out = picture.slice();
  const town = townOf(r);
  if (town) for (let k = 0; k < N2; k++) {
    if (picture[k] === HOUSE || picture[k] === WATER || !town(r.x0 + ((k % n) + 0.5) * metres, r.z0 + (Math.floor(k / n) + 0.5) * metres)) continue;
    [out[k], tagged[k]] = [PAVED, 1];
  }
  // no garden lies on street land: what the picture calls laid there is laid, and a pavement goes on over it up to the plots
  if (r.streets && r.land?.length) {
    const own = new Uint8Array(N2);
    for (const ring of r.land) inside(ring, n, metres, r.x0, r.z0, (k) => (own[k]! ^= 1));
    const walk = covered(r.streets, n, metres, r.x0, r.z0, /^pave_/);
    const toWalk = distances(n, metres, (k) => walk[k]! > 0);
    for (let k = 0; k < N2; k++) if (own[k] && laid(k) && !tagged[k] && !park[k] && toWalk[k]! <= REACH) [out[k], tagged[k]] = [PAVED, 1];
  }
  const gone = new Uint8Array(N2);
  for (let k = 0; k < N2; k++) {
    if (!laid(k) || tagged[k]) continue;
    const near = Math.min(toHome[k]!, toOther[k]!);
    const homely = !work[k] && toHome[k]! <= toOther[k]!;
    if (toRails[k]! < RAILS && near > 3) out[k] = GRAVEL;
    else if (near > ROUND && !work[k]) gone[k] = 1;
    else if (homely ? !court(k) : !yard(k)) gone[k] = 1;
    else if (tarred(k)) out[k] = ASPHALT;
  }
  // the photo's own copy of a gravel path, wider and more ragged than the path that is drawn; squares of gravel stay
  const loose = (k: number): boolean => !cover[k] && picture[k] === GRAVEL;
  const square = broad(n, metres, distances(n, metres, (k) => !loose(k)), HEM);
  const toPath = distances(n, metres, (k) => cover[k] === Cover.gravel || cover[k] === Cover.earth);
  for (let k = 0; k < N2; k++) if (loose(k) && !tagged[k] && toPath[k]! < HEM && !square(k)) gone[k] = 1;
  spread(out, n, (k) => gone[k] === 1, (c) => GREEN[c] === 1, LAWN);
  // the picture calls all ground below trees a wood, on every island between the paths of a park too
  const wood = Uint8Array.from({ length: N2 }, (_, k) => (!cover[k] && out[k] === FOREST ? 1 : 0));
  patches(wood, n, (v) => v === 1, (pixels) => {
    if (pixels.length * metres * metres >= GROVE) return;
    let within = 0;
    for (const k of pixels) {
      // the tile beside it may hold the bigger part
      if (k % n === 0 || k % n === n - 1 || k < n || k >= N2 - n) return;
      within += park[k]!;
    }
    if (within * 2 > pixels.length) for (const k of pixels) out[k] = LAWN;
  });
  // below the streets
  spread(out, n, (k) => cover[k]! > 0 && picture[k] !== HOUSE && picture[k] !== WATER, (c) => c !== HOUSE && c !== WATER && c !== SOIL, LAWN);
  return { picture: out, park, street: cover.map((c, k) => CLASS[c]! || deck[k]!) };
}
