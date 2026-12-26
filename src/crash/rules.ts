// What a crash is worth: strength, bands, damage by zone and stage, what damage does to the drive, what gives
// way. Pure; every number is in content/crash.json, prices in content/balance.json.
import data from '../../content/crash.json';
import type { BoxCollision } from '../core/types';
import type { CarControls } from '../player/car';
import { LIMP } from './options';

export const CRASH = data;

export type Band = 'bump' | 'crash' | 'heavy';
export type Zone = 'front' | 'rear' | 'left' | 'right';
export type What = keyof typeof data.hardness;
/** Points per zone, 0 (fine) to 100, and what one sees of it (look.ts). */
export type Damage = Record<Zone, number> & Look;
/** A blow at a place, in the vehicle's own axes: x to the right, z backwards, from its middle. */
export interface Mark {
  x: number;
  z: number;
  /** Which way the metal goes, level, length 1. */
  nx: number;
  nz: number;
  /** Metres. */
  deep: number;
  /** Half its width in metres; 0 = something flat, as wide as the vehicle. */
  wide: number;
}
export const MARKS_MOST = 24;
/** From a save; null for nonsense. */
function readMark(raw: unknown): Mark | null {
  const m = raw as Mark;
  if (!m || ![m.x, m.z, m.nx, m.nz, m.deep, m.wide].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  const n = Math.hypot(m.nx, m.nz);
  return n < 0.5 || m.deep <= 0 ? null : { x: m.x, z: m.z, nx: m.nx / n, nz: m.nz / n, deep: Math.min(DENT.limit * 1.3, m.deep), wide: Math.max(0, m.wide) };
}
export interface Look {
  /** Metres each side is pushed in. A side without a number here shows its points instead (older saves). */
  bent?: Partial<Record<Zone, number>>;
  /** Blows whose place is known, at most `MARKS_MOST`; what they do is not in `bent`. */
  marks?: Mark[];
  /** The headlight a blow has broken; never both, somebody has to see the road. */
  lamp?: 'left' | 'right';
  /** Wheels whose tyre is flat: 0 front left, 1 front right, 2 rear left, 3 rear right. */
  flat?: number[];
}
export const ZONES: readonly Zone[] = ['front', 'rear', 'left', 'right'];

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

// ------------------------------------------------------------------ the blow
/** m/s: the speed the vehicle lost, or what the weight it hit must have taken from it. `other` null = it did not move. */
export function strengthOf(lost: number, speed: number, own: number, other: number | null): number {
  return Math.max(lost, other === null ? 0 : (speed * other) / (own + other));
}

export function bandOf(strength: number): Band | null {
  const { bump, crash, heavy } = data.bands;
  return strength >= heavy ? 'heavy' : strength >= crash ? 'crash' : strength >= bump ? 'bump' : null;
}

/** The side of a box (half width, half length) that looks at a point; x to the right, z backwards, in its own axes. */
export function sideTo(x: number, z: number, halfWidth: number, halfLength: number): Zone {
  if (Math.abs(x) / halfWidth > Math.abs(z) / halfLength) return x > 0 ? 'right' : 'left';
  return z < 0 ? 'front' : 'rear';
}

/** Which side was hit: the vehicle is pushed away from it. `right`, `back` = change of speed in the vehicle's own axes. */
export function zoneOf(right: number, back: number): Zone {
  if (Math.abs(right) > Math.abs(back)) return right > 0 ? 'left' : 'right';
  return back >= 0 ? 'front' : 'rear';
}

const MATERIALS: [RegExp, What][] = [
  [/^lamp/, 'lamp'], [/^(traffic-light|clock)/, 'signal'], [/^(sign|stop-sign|guidepost|hydrant|bollard|parking-meter)/, 'sign'],
  [/^(wheelie|bin|grit-bin|post-box)/, 'bin'], [/^bicycle/, 'bicycle'], [/^(car|van)_/, 'car'], [/^(bench-(?!concrete)|fence-picket|picnic|gate|info-board)/, 'wood'],
  [/^garden-(shed|set-wood|bench|screen|hutch|wood|compost$|birds|beans)/, 'wood'], [/^garden-(planter)/, 'block'],
  [/^(fence|railing|barrier|cycle-barrier|bike-stand)/, 'fence'], [/^(shelter|garden-glass)/, 'glass'], [/^wall/, 'wall'], [/^(recycling|litfass|fountain|planter|ticket|cabinet)/, 'block'],
];
/** What a model of the street kit or a parked car counts as. */
export const whatIs = (model: string): What => MATERIALS.find(([r]) => r.test(model))?.[1] ?? 'thing';

const SORTS: Record<string, What> = { brick: 'wall', render: 'wall', concrete: 'wall', stone: 'wall', noise: 'wall', guard: 'rail', guard2: 'rail', tube: 'rail', hedge: 'hedge', jaeger: 'wood', picket: 'wood' };
/** What a stretch of barrier counts as (sorts of src/world/barriers/plan.ts). */
export const whatSort = (sort: string): What => SORTS[sort] ?? 'fence';

/** Things of the street, not of the player or a house: breaking them is an offence. */
const PUBLIC: ReadonlySet<What> = new Set<What>(['lamp', 'signal', 'sign', 'fence', 'wood', 'hedge', 'bin', 'bicycle', 'glass', 'thing', 'rail', 'car']);
export const isPublic = (w: What): boolean => PUBLIC.has(w);

/** Metres a dent goes in: at the worst from an end and from a side; `soft` = m/s, the smaller the sooner it gets there. Of a car 4.3 m long. */
export const DENT = { limit: 0.27, side: 0.14, from: 1.2, soft: 16 } as const;

// ------------------------------------------------------------------ damage
export const noDamage = (): Damage => ({ front: 0, rear: 0, left: 0, right: 0 });

/** 0..100 over the whole vehicle; the front counts most, the engine sits there. */
export const totalOf = (d: Damage | null): number => (d ? Math.min(100, Math.round(ZONES.reduce((n, z) => n + d[z] * data.zoneShare[z], 0))) : 0);

/** 0 none, 1 scratches, 2 hanging bumper, 3 cracked glass, 4 a headlight out, 5 smoke, 6 the engine is dead. */
export const stageOf = (d: Damage | null): number => {
  const total = totalOf(d);
  return data.stages.filter((s) => total >= s).length;
};
export const LAST_STAGE = data.stages.length;
export const isDead = (d: Damage | null): boolean => stageOf(d) === LAST_STAGE;

/** 1 = sound, 0 = the engine is dead: what is left of the hundred points of `totalOf`. */
export const healthOf = (d: Damage | null): number => (100 - totalOf(d)) / 100;

/** Fewer points; the dents stay as they are. */
const scaled = (d: Damage, k: number): Damage => ({ ...d, front: Math.floor(d.front * k), rear: Math.floor(d.rear * k), left: Math.floor(d.left * k), right: Math.floor(d.right * k) });
/** Its points brought down to `share` (0..1) of a wreck's. */
export const eased = (d: Damage, share: number): Damage => scaled(d, Math.min(1, (100 * share) / Math.max(1, ZONES.reduce((n, z) => n + d[z] * data.zoneShare[z], 0))));
/** Never worse than the stage before the last. */
export function patched(d: Damage): Damage {
  const total = ZONES.reduce((n, z) => n + d[z] * data.zoneShare[z], 0);
  return total <= data.undying ? d : scaled(d, data.undying / total);
}

/** The damage after one more blow. `most` = share of the health (0..1) it may cost at the worst; `scale` = factor on what the blow costs. `mortal` false = the engine lives on (pedals, boats, mini-games). */
export function hurt(before: Damage | null, o: { zone: Zone; strength: number; what: What; mass: number; mortal: boolean; most?: number; scale?: number }): Damage {
  const d = before ? { ...before } : noDamage();
  const { perStrength, power, mostPerHit, bumpMost, scratch, normalMass } = data.damage;
  const hard = data.hardness[o.what];
  const { scale = 1 } = o;
  const points = scale * Math.min(mostPerHit, Math.max(scratch, perStrength * o.strength ** power * clamp(Math.sqrt(normalMass / o.mass), 0.4, 1.3) * hard));
  // bumps leave scratches, never more, however many
  const most = o.strength < data.bands.crash ? Math.max(d[o.zone], bumpMost) : 100;
  const was = d[o.zone];
  // whole points; tenths with a scale, so that small knocks are scaled as well
  const parts = scale === 1 ? 1 : 10;
  d[o.zone] = Math.min(most, Math.round((was + points) * parts) / parts);
  if (o.most !== undefined) d[o.zone] = Math.min(d[o.zone], Math.floor(was + (100 * o.most) / data.zoneShare[o.zone]));
  return o.mortal ? d : patched(d);
}

const sumOf = (d: Damage | null): number => (d ? ZONES.reduce((n, z) => n + d[z] * data.zoneShare[z], 0) : 0);
const FLOOR = 100 * (1 - LIMP.health);
/** As good as at the floor of `CrashOptions.limp` (whole points do not always meet it), and alive. */
export const isLimping = (d: Damage | null): boolean => sumOf(d) >= FLOOR - 1 && !isDead(d);

/** After a blow on one side: no more of it than down to the floor. Nothing that was broken before gets better. */
export function floored(before: Damage | null, after: Damage, zone: Zone): Damage {
  if (sumOf(after) <= FLOOR) return after;
  const was = before?.[zone] ?? 0;
  return { ...after, [zone]: was + Math.floor(Math.max(0, FLOOR - sumOf(before)) / data.zoneShare[zone]) };
}

/** The engine is dead, by a blow on this side. */
export function killed(d: Damage, zone: Zone): Damage {
  const out = { ...d, [zone]: 100 };
  out.front = Math.min(100, out.front + Math.max(0, 100 - sumOf(out)));
  return out;
}

/** The driver's wishes at the floor: hardly any pull, the brakes as they are. */
export const limped = (c: CarControls, d: Damage | null, speed: number): CarControls => (isLimping(d) && !(c.throttle < 0 && speed > 0.8) ? { ...c, throttle: c.throttle * LIMP.pull } : c);

/** From a save; null for nothing or nonsense. */
export function readDamage(raw: unknown): Damage | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = noDamage();
  for (const z of ZONES) {
    const v = (raw as Record<string, unknown>)[z];
    if (typeof v === 'number' && Number.isFinite(v)) d[z] = clamp(Math.round(v), 0, 100);
  }
  const bent = (raw as { bent?: unknown }).bent;
  if (bent && typeof bent === 'object') {
    for (const z of ZONES) {
      const v = (bent as Record<string, unknown>)[z];
      if (typeof v === 'number' && v > 0) (d.bent ??= {})[z] = Math.min(DENT.limit, v);
    }
  }
  const { marks } = raw as { marks?: unknown };
  if (Array.isArray(marks)) {
    const good = marks.map(readMark).filter((m): m is Mark => !!m).slice(-MARKS_MOST);
    if (good.length) d.marks = good;
  }
  const { lamp } = raw as { lamp?: unknown };
  if (lamp === 'left' || lamp === 'right') d.lamp = lamp;
  const { flat } = raw as { flat?: unknown };
  if (Array.isArray(flat)) {
    const good = [0, 1, 2, 3].filter((i) => flat.includes(i));
    if (good.length) d.flat = good;
  }
  return ZONES.some((z) => d[z] > 0) || d.bent || d.marks || d.lamp || d.flat ? d : null;
}

/** The same with one more flat tyre. */
export const punctured = (d: Damage | null, wheel: number): Damage => ({ ...(d ?? noDamage()), flat: [...new Set([...(d?.flat ?? []), wheel])].sort() });

/** Which headlight is out: the one a blow has broken, else, once one goes from wear, the one on the side that took more. */
export const deadLamp = (d: Damage | null): 'left' | 'right' | null => d?.lamp ?? (stageOf(d) >= 4 && d!.front > 0 ? (d!.left > d!.right ? 'left' : 'right') : null);

// ------------------------------------------------------------------ the drive
/** Metres from the middle of the vehicle at which a blow counts fully as one on that side. */
const ASIDE = 0.25;
/** The side its blows were on, deep ones more: 1 left, -1 right, about 0 in the middle or on both; null when no place is known. */
function hitSide(marks: readonly Mark[] | undefined): number | null {
  if (!marks?.length) return null;
  const all = marks.reduce((n, m) => n + m.deep, 0);
  return -marks.reduce((n, m) => n + m.deep * clamp(m.x / ASIDE, -1, 1), 0) / all;
}

/** What a damaged vehicle makes of the driver's wishes. The same object comes back when nothing is wrong. */
export function worn(c: CarControls, d: Damage | null, speed: number, flies = false): CarControls {
  const total = totalOf(d);
  if (!d || total < data.drive.from) return c;
  const k = (total - data.drive.from) / (100 - data.drive.from);
  const dead = isDead(d);
  const out = { ...c };
  const slows = c.throttle < 0 && speed > 0.8;
  if (slows) out.throttle = c.throttle * (1 - data.drive.brake * k);
  else if (dead) out.throttle = 0;
  else out.throttle = c.throttle * (1 - data.drive.power * k);
  if (flies) {
    const rise = c.rise ?? 0;
    // a dead rotor still turns in the wind: down it goes, gently
    out.rise = dead ? Math.min(rise, -0.35) : rise > 0 ? rise * (1 - data.drive.power * k) : rise;
    out.throttle = dead ? c.throttle : out.throttle;
  }
  const uneven = d.left - d.right;
  // a blow to the nose costs points in front only: which corner it was, the marks know
  const side = hitSide(d.marks) ?? (uneven >= 0 ? 1 : -1);
  const pull = data.drive.pull * k * clamp(0.4 * side + uneven / 60, -1, 1);
  out.steer = clamp(c.steer + pull * Math.min(1, Math.abs(speed) / 8), -1, 1);
  return out;
}

// ------------------------------------------------------------------ money
export interface RepairPrices {
  repairBase: number;
  repairPerPoint: number;
  towing: number;
  fine: number;
  /** One flat tyre. */
  tyre?: number;
}
/** Whole euros; 0 for an undamaged one. */
export const repairEuros = (d: Damage | null, p: RepairPrices): number => (totalOf(d) > 0 ? Math.round(p.repairBase + p.repairPerPoint * totalOf(d)) : 0) + (d?.flat?.length ?? 0) * (p.tyre ?? 0);

// ------------------------------------------------------------------ what gives way
/** Light vehicles need more speed for the same post. */
export const speedFor = (speed: number, mass: number): number => speed * clamp(Math.sqrt(data.damage.normalMass / mass), 0.6, 3);
/** Share of its speed a vehicle leaves in something that is torn out of the ground. */
export const lossFor = (root: number, mass: number): number => Math.min(data.mostLost, root / (root + mass));

export const givesWay = (sort: string | undefined): { speed: number; root: number; what: What } | null => (Object.hasOwn(data.gives, sort ?? '') ? (data.gives[sort as keyof typeof data.gives] as { speed: number; root: number; what: What }) : null);

/** Cuts a gap of about `width` round a point into a stretch of fence, by whole panels; the rest stands. */
export function cutGap(b: BoxCollision, x: number, z: number, width: number): { rest: BoxCollision[]; ax: number; az: number; bx: number; bz: number } {
  const [ux, uz] = [Math.cos(b.rotation), -Math.sin(b.rotation)];
  const n = Math.max(1, Math.round((2 * b.hx) / (b.step ?? 2 * b.hx)));
  const step = (2 * b.hx) / n;
  const at = clamp((x - b.x) * ux + (z - b.z) * uz + b.hx, 0, 2 * b.hx);
  const first = clamp(Math.floor((at - width / 2) / step + 1e-6), 0, n - 1);
  const last = clamp(Math.ceil((at + width / 2) / step - 1e-6), first + 1, n);
  const part = (from: number, to: number): BoxCollision[] => {
    if (to <= from) return [];
    const mid = ((from + to) / 2) * step - b.hx;
    return [{ x: b.x + ux * mid, z: b.z + uz * mid, y0: b.y0, y1: b.y1, hx: ((to - from) * step) / 2, hz: b.hz, rotation: b.rotation, sort: b.sort, step }];
  };
  const point = (k: number): [number, number] => [b.x + ux * (k * step - b.hx), b.z + uz * (k * step - b.hx)];
  const [[ax, az], [bx, bz]] = [point(first), point(last)];
  return { rest: [...part(0, first), ...part(last, n)], ax, az, bx, bz };
}
