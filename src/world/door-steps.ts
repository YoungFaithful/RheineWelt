// Steps before house doors (switch `doorSteps`). The baked ones stand on the ground of the survey and are single
// blocks up to 42 cm high; the ground that is drawn may lie half a metre lower (levels.ts). Here every door gets a flight that ends on the ground before
// it, made of the kit's single step: boxes one behind the other, each with its foot 30 cm in the ground. The bins and
// plant tubs beside them were baked on the same old ground and go with it. Pure, no three.js.

/** Bytes of one fitting in `instances.bin` (docs/contracts/world.md, houses/). */
const RECORD = 32;
/** The highest a single step may be, metres; a sill nearer to the ground than `FLUSH` needs none. */
const RISER = 0.19;
const FLUSH = 0.06;
/** How deep the top step is and each one below it, metres. */
const TOP = 0.5;
const TREAD = 0.28;
/** A flight that would reach farther from the wall goes down along it instead, from a landing this deep. */
const REACH = 1.65;
const LANDING = 1;
/** So much of a public pavement a step may take where the house stands right on it, metres: less than the baked ones took. */
const NARROW = 0.45;
/** Higher than this is no flight of steps: a door over a yard or a ditch keeps what was baked. */
const MOST = 2.2;
/** How much wider than its door a flight is, metres. */
const WIDER = 0.5;

export type PartRange = readonly [name: string, start: number, count: number];
export interface Box {
  /** Middle, metres along the wall to the right as seen from outside. */
  along: number;
  wide: number;
  high: number;
  deep: number;
}

/**
 * The steps for a sill `rise` metres above the ground, the lowest first. `side`: to which hand a flight goes down that finds no
 * room before the door. `room`: metres from the wall to the public pavement.
 */
export function flight(rise: number, wide: number, side: 1 | -1 = 1, room = Infinity): Box[] {
  const most = Math.max(NARROW, Math.min(REACH, room));
  const ahead = straight(rise, wide);
  if (ahead.length < 2 || ahead[0]!.deep <= most) return ahead.map((b) => ({ ...b, deep: Math.min(b.deep, most) }));
  return ahead.map((b) => ({ ...b, along: (side * (b.deep - TOP)) / 2, wide: wide + b.deep - TOP, deep: Math.min(LANDING, most) }));
}

/** The same, straight ahead whatever lies there. */
function straight(rise: number, wide: number): Box[] {
  const n = rise < FLUSH ? 0 : Math.ceil(rise / RISER - 1e-6);
  return Array.from({ length: n }, (_, i) => ({ along: 0, wide, high: (rise * (i + 1)) / n, deep: TOP + (n - 1 - i) * TREAD }));
}

interface Fitting {
  part: string;
  at: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
}

const DOOR = /^(door\d|shop)$/;
const STEP = /^step\d$/;
/** Baked on the same old ground: they come down to the new one, or up. */
const STANDS = /^(bin|planter)$/;
/** The middle of such a thing is so far from its wall, metres. */
const BEFORE = 0.4;
/** So far before the wall of a door it is asked whether another one stands there, metres. */
const CLEAR = 0.3;
/** What stands at the foot of a wall or opens there: a flight along the wall goes the other way. */
const INWAY = /^(door\d|shop|garage\d|bin|planter)$/;

type Where = (x: number, z: number) => boolean;

/** Records of one part, to be drawn like those of the file. */
export interface Steps {
  part: string;
  file: DataView;
  count: number;
}

/**
 * The steps of one chunk made anew, and its bins and plant tubs on the ground, without those that a new flight would run through; the other fittings stay as they are. `ground`: the open ground as it is drawn;
 * where it is not known a door keeps its baked steps, and so do steps that lead to no door. `isPublic`: is a place on the
 * pavement of the street? No flight goes farther onto it than `NARROW`.
 * `isWall`: does a building stand there? No flight goes down into one.
 */
export function stepsOnGround(file: DataView, parts: readonly PartRange[], ground: (x: number, z: number) => number | null, isPublic: Where = () => false, isWall: Where = () => false): Steps[] {
  const read = (what: RegExp): Fitting[] => parts.filter(([part]) => what.test(part)).flatMap(([part, start, count]) => Array.from({ length: count }, (_, i): Fitting => {
    const at = (start + i) * RECORD;
    return { part, at, x: file.getFloat32(at, true), y: file.getFloat32(at + 4, true), z: file.getFloat32(at + 8, true), yaw: file.getInt16(at + 12, true) / 1e4, w: file.getUint16(at + 16, true) / 1000 };
  }));
  const [baked, inway] = [new Set(read(STEP)), read(INWAY)];
  const made = new Map<string, Uint8Array[]>();
  /** Does a new step stand where this thing has its middle, or cut into it? */
  const under: ((x: number, z: number, half: number) => boolean)[] = [];
  const copy = (part: string, at: number): DataView => {
    const one = new Uint8Array(file.buffer, file.byteOffset + at, RECORD).slice();
    made.set(part, [...(made.get(part) ?? []), one]);
    return new DataView(one.buffer);
  };
  for (const d of inway) {
    if (!DOOR.test(d.part)) continue;
    const [nx, nz] = [Math.sin(d.yaw), Math.cos(d.yaw)];
    const old = [...baked].find((s) => Math.hypot(s.x - d.x, s.z - d.z) < 0.35 && Math.abs(s.yaw - d.yaw) < 0.02);
    const wide = Math.max(d.w + WIDER, old?.w ?? 0);
    const rise = (off: number): number => d.y - (ground(d.x + nx * off, d.z + nz * off) ?? NaN);
    // the ground may fall away under the flight
    const near = rise(TOP);
    let room = 0.3;
    while (room < REACH && !isPublic(d.x + nx * room, d.z + nz * room)) room += 0.1;
    const high = Math.max(near, rise(flight(near, wide, 1, room)[0]?.deep ?? TOP));
    if (Number.isNaN(high) || high > MOST) continue;
    if (old) baked.delete(old);
    const taken = (side: 1 | -1): number => inway.filter((o) => {
      const along = ((o.x - d.x) * nz - (o.z - d.z) * nx) * side;
      return along > 0.1 && along - o.w / 2 < wide / 2 + (high / RISER) * TREAD && Math.abs((o.x - d.x) * nx + (o.z - d.z) * nz) < 1;
    }).length;
    /** Metres along the wall to the next one that stands out from it, as far as a flight goes. */
    const long = wide / 2 + (Math.ceil(high / RISER) - 1) * TREAD;
    const free = (side: 1 | -1): number => {
      let u = wide / 2;
      while (u < long && !isWall(d.x + nz * (u + 0.1) * side + nx * CLEAR, d.z - nx * (u + 0.1) * side + nz * CLEAR)) u += 0.1;
      return Math.min(u, long);
    };
    const [right, left] = [free(1), free(-1)];
    const side = right === left ? (taken(1) <= taken(-1) ? 1 : -1) : right > left ? 1 : -1;
    let boxes = flight(high, wide, side, room);
    const reach = Math.max(right, left);
    // in a niche: straight out if the plot has room for it, else along the wall with narrower treads
    if (boxes.some((b) => b.along) && reach < long) {
      const ahead = straight(high, wide);
      const less = (reach - wide / 2) / (long - wide / 2);
      boxes = ahead[0]!.deep <= room ? ahead : boxes.map((b) => ({ ...b, along: b.along * less, wide: wide + (b.wide - wide) * less }));
    }
    let low = d.y - high;
    for (const box of boxes) {
      // each one begins on the one below it
      const top = d.y - high + box.high;
      const one = copy('step1', old?.at ?? d.at);
      one.setFloat32(0, d.x + nz * box.along, true);
      one.setFloat32(4, low, true);
      one.setFloat32(8, d.z - nx * box.along, true);
      one.setInt16(12, Math.round(d.yaw * 1e4), true);
      [box.wide, top - low, box.deep].forEach((v, i) => one.setUint16(16 + i * 2, Math.round(v * 1000), true));
      low = top;
      under.push((x, z, half) => {
        const [u, v] = [(x - d.x) * nz - (z - d.z) * nx, (x - d.x) * nx + (z - d.z) * nz];
        return Math.abs(u - box.along) < box.wide / 2 + half && v > -half && v < box.deep + half;
      });
    }
  }
  for (const s of baked) copy(s.part, s.at);
  for (const t of inway) {
    if (!STANDS.test(t.part)) continue;
    const [x, z] = [t.x + Math.sin(t.yaw) * BEFORE, t.z + Math.cos(t.yaw) * BEFORE];
    // where the steps are now there is no room for it
    if (under.some((step) => step(x, z, t.w / 2 - 0.05))) continue;
    const y = ground(x, z);
    copy(t.part, t.at).setFloat32(4, y === null || Math.abs(y - t.y) > MOST ? t.y : y, true);
  }
  return [...made].map(([part, list]) => {
    const all = new Uint8Array(list.length * RECORD);
    list.forEach((one, i) => all.set(one, i * RECORD));
    return { part, file: new DataView(all.buffer), count: list.length };
  });
}

/** Is this part one that `stepsOnGround` puts out anew? */
export const onGround = (part: string): boolean => STEP.test(part) || STANDS.test(part);
