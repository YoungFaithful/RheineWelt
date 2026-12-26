// Where somebody has been with a spray can: abutments and underpasses, walls along the tracks, garages, works,
// cabinets, the backs of signs. None on churches, landmarks and show streets. Pure; the same on every visit.
// The pictures are made in graffiti-look.ts.
import { hash } from './geometry';
import { CLUB_COLOURS, CLUB_SHARE, SLOGAN_SHARE } from './graffiti-words';
import type { Placed, StreetCatalogue } from './catalogue';
import type { Quarter } from './quarter';
import type { Area, Site, SiteTile } from './site';
import { Surface, eachRoadTriangle } from './surface-map';

/** Size of the picture. */
export const SHEET = [1024, 1664] as const;
/** Cells of the picture: x, y, width, height. */
export const CELLS: readonly (readonly [number, number, number, number])[] = [
  ...[0, 1, 2, 3].map((i) => [(i % 2) * 512, Math.floor(i / 2) * 256, 512, 256] as const), // throw-ups
  ...Array.from({ length: 12 }, (_, i) => [(i % 4) * 256, 512 + Math.floor(i / 4) * 128, 256, 128] as const), // tags
  [0, 896, 256, 128], // the city's grey roller
  ...[0, 1, 2, 3].map((i) => [256 + i * 128, 896, 128, 128] as const), // stickers
  [0, 1024, 512, 256], [512, 1024, 512, 256], // the club, large
  ...[0, 1, 2, 3].map((i) => [i * 256, 1280, 256, 128] as const), // the club, by four hands
  ...[0, 1, 2].map((i) => [(i % 2) * 512, 1408 + Math.floor(i / 2) * 128, 512, 128] as const), // slogans in one line
  ...[0, 1].map((i) => [512 + i * 256, 1536, 256, 128] as const), // slogans in two lines
];
export const [BIG, TAGS, ROLLER, STICKERS, CLUB, CLUB_TAGS, SLOGANS, STACKED] = [0, 4, 16, 17, 21, 23, 27, 30] as const;

/** One picture on a wall: the middle, the way it looks, its size in metres. */
export interface Graffito {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Heading of the wall's outer side. */
  r: number;
  w: number;
  h: number;
  cell: number;
  /** Fill and outline, 0xrrggbb. */
  a: number;
  b: number;
  /** 0 = fresh … 1 = nearly gone. */
  worn: number;
}

/** Standing faces of bridges and tunnels: per triangle x, y, z of the corners. */
export type Faces = Float32Array;
const WALLS = /^(concrete|concrete_light|brick|render_wall|noise_wall)$/;
export function facesOf(bridges: ArrayBuffer): Faces {
  const out: number[] = [];
  eachRoadTriangle(bridges, (_, t, h) => {
    const [ax, az, bx, bz, cx, cz] = t as unknown as [number, number, number, number, number, number];
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, h[1]! - h[0]!, bz - az, cx - ax, h[2]! - h[0]!, cz - az];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(nx, ny, nz);
    if (l > 0.5 && Math.abs(ny) < 0.08 * l) out.push(ax, h[0]!, az, bx, h[1]!, bz, cx, h[2]!, cz);
  }, WALLS);
  return Float32Array.from(out);
}

const FILLS: readonly (readonly [number, number])[] = [[0xc9ccd0, 0x101114], [0xc9ccd0, 0x1b2a6b], [0x7fb4d8, 0x14204a], [0xd97fa6, 0x151216], [0xe0c23a, 0x8c1a1a], [0x7fb06a, 0x12240f], [0xd8d4c8, 0x7a1414], [0x9a7fc2, 0x1a1030]];
const INKS = [0x111214, 0x111214, 0x1a2350, 0x7c1518, 0x2a2c30, 0x174024, 0xb9bcc0, 0x4a1a55];
/** Slogans are there to be read: strong colours, and light ones on brick. */
const LOUD = [0x111214, 0x111214, 0x1a2350, 0x7c1518];
const CHALK = 0xe2e2dc;
const GREYS = [0x8d8f8e, 0x9b9a95, 0x7f8384, 0xa7a49a];
/** Garages, transformer houses and the like by the key of the land survey; works only where all is works. */
const SHEDS = /^31001_(246|25)/;
/** Free-standing walls: they are drawn up to half a metre beside their outline, so paint would hang in the air or in the stone. */
const LOOSE = /^51009_17/;
const WORKS = /^31001_(2000|21|1310|2140)/;
const CHURCH = /^31001_304/;

export function placeGraffiti(site: Site, tiles: readonly SiteTile[], objects: readonly Placed[], kit: StreetCatalogue, quarter: Quarter, own: Area | null, faces: readonly Faces[], quiet: readonly { x: number; z: number }[]): Graffito[] {
  const out: Graffito[] = [];
  const here = (x: number, z: number): boolean => !own || (x >= own.x0 && x < own.x1 && z >= own.z0 && z < own.z1);
  const holy = [...quiet.map((q) => ({ ...q, r: 110 })), ...tiles.flatMap((t) => t.buildings.filter((b) => CHURCH.test(b.fn ?? '')).map((b) => ({ x: b.ring[0]!, z: b.ring[1]!, r: 60 })))];
  const spared = (x: number, z: number): boolean => quarter.at(x, z) < 0.1 || holy.some((q) => Math.hypot(q.x - x, q.z - z) < q.r);
  /** By squares of 6 m: they do not cover each other. */
  const used = new Map<string, Graffito[]>();
  const covered = (x: number, z: number, r: number, w: number): boolean => {
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const o of used.get(`${Math.floor(x / 6) + i}_${Math.floor(z / 6) + j}`) ?? []) if (Math.cos(o.r - r) > 0.7 && Math.hypot(o.x - x, o.z - z) < (o.w + w) * 0.5) return true;
    return false;
  };

  /** Squares of a metre along the loose walls. */
  const loose = new Set<string>();
  for (const { fn = '', ring } of tiles.flatMap((t) => t.buildings)) {
    if (!LOOSE.test(fn)) continue;
    for (let i = 0; i < ring.length; i += 2) {
      const [ax, az, bx, bz] = [ring[i]!, ring[i + 1]!, ring[(i + 2) % ring.length]!, ring[(i + 3) % ring.length]!];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) * 2) + 1;
      for (let k = 0; k <= n; k++) for (let u = -1; u < 2; u++) for (let v = -1; v < 2; v++) loose.add(`${Math.floor(ax + ((bx - ax) * k) / n) + u}_${Math.floor(az + ((bz - az) * k) / n) + v}`);
    }
  }

  /** The ground in front of a wall: a bank rises towards it, a wall that is ground itself does not count. */
  const footOf = (x: number, z: number, nx: number, nz: number): number | null => {
    const [far, close] = [site.standAt(x + nx * 0.7, z + nz * 0.7), site.standAt(x + nx * 0.2, z + nz * 0.2)];
    return far === null ? close : close !== null && close > far && close < far + 0.8 ? close : far;
  };

  /** `fits`: does the wall reach round this rectangle? Sizes in metres; `room` = the height there is to paint on; `under` a bridge people write larger. */
  const spray = (x: number, z: number, nx: number, nz: number, foot: number, room: number, wide: number, big: number, fits: (w: number, h: number, y: number) => boolean, { under = false, brick = false } = {}): boolean => {
    if (!here(x, z) || room < 0.7 || loose.has(`${Math.floor(x)}_${Math.floor(z)}`)) return false;
    const front = [x + nx * 0.7, z + nz * 0.7] as const;
    if (site.houses.has(...front)) return false;
    const h1 = hash(x * 1.7, z);
    const h2 = hash(z * 2.3, x);
    const theme = hash(x * 3.3, z * 5.9);
    const club = theme < CLUB_SHARE;
    const slogan = !club && theme < CLUB_SHARE + SLOGAN_SHARE;
    for (const [large, times] of [...(h1 < big ? [[true, 1]] : []), ...(under ? [[false, 1.7]] : []), [false, 1]] as [boolean, number][]) {
      const r = Math.atan2(nx, nz);
      const long = slogan && large ? 4 : 2; // times as wide as high
      const w = Math.min(wide * 0.94, large ? 2.3 + 1.9 * h2 : ((slogan ? 1.4 : 0.75) + 0.95 * h2) * times, (room - 0.25) * long);
      if (w < (large ? 1.9 : 0.6)) continue;
      const h = w / long;
      const y = foot + 0.15 + h / 2 + Math.min(room - 0.25 - h, large ? 0.55 : 1) * hash(x + 3, z + 5);
      if (!fits(w, h, y) || covered(x, z, r, w)) continue;
      const pick = hash(x + 13, z * 3.1);
      const lot = hash(x, z * 7.7);
      const [dark, light] = CLUB_COLOURS;
      const [a, b] = club ? (pick < 0.65 ? [dark, light] : [light, dark]) : large && !slogan ? FILLS[Math.floor(pick * FILLS.length)]! : slogan ? [brick ? CHALK : LOUD[Math.floor(pick * LOUD.length)]!, 0] : [INKS[Math.floor(pick * INKS.length)]!, 0];
      const worn = hash(z, x * 5.1) ** 2 * (slogan ? 0.35 : 1);
      const id = `spray ${x.toFixed(1)} ${z.toFixed(1)} ${Math.round(r * 10)}`;
      const base = { x: x + nx * 0.012, z: z + nz * 0.012, y, r, w, h };
      const of = (first: number, n: number): number => first + Math.floor(lot * n);
      const cell = club ? (large ? of(CLUB, 2) : of(CLUB_TAGS, 4)) : slogan ? (large ? of(SLOGANS, 3) : of(STACKED, 2)) : large ? of(BIG, 4) : of(TAGS, 12);
      const made: Graffito = { id, ...base, cell, a, b, worn };
      out.push(made);
      const key = `${Math.floor(x / 6)}_${Math.floor(z / 6)}`;
      used.set(key, [...(used.get(key) ?? []), made]);
      // the city came with grey paint, not always with enough of it
      if (!slogan && hash(x * 9.1, z + 2) < 0.16) {
        const part = 0.5 + 0.55 * hash(z, x + 8);
        const aside = (w * (1 - part)) / 2 * (h1 * 997 % 1 < 0.5 ? 1 : -1);
        out.push({ id: `${id} grey`, x: base.x + nz * aside + nx * 0.008, z: base.z - nx * aside + nz * 0.008, y: y + 0.04, r, w: w * part * 1.05, h: h * 1.1, cell: ROLLER, a: GREYS[Math.floor(pick * 4)]!, b: 0, worn: 0.1 });
      }
      return true;
    }
    return false;
  };

  // ------------------------------------------------------------------ bridges and underpasses
  for (const f of faces) {
    const planes = new Map<string, number[]>();
    for (let i = 0; i < f.length; i += 9) {
      if (own && (f[i]! < own.x0 - 60 || f[i]! > own.x1 + 60 || f[i + 2]! < own.z0 - 60 || f[i + 2]! > own.z1 + 60)) continue;
      const [nx, nz] = [(f[i + 4]! - f[i + 1]!) * (f[i + 8]! - f[i + 2]!) - (f[i + 5]! - f[i + 2]!) * (f[i + 7]! - f[i + 1]!), (f[i + 3]! - f[i]!) * (f[i + 7]! - f[i + 1]!) - (f[i + 4]! - f[i + 1]!) * (f[i + 6]! - f[i]!)];
      const l = Math.hypot(nx, nz);
      const a = Math.round((Math.atan2(nx, nz) * 57.3) / 3) % 120;
      const [ux, uz] = [Math.sin((a * 3) / 57.3), Math.cos((a * 3) / 57.3)];
      const key = `${a}_${Math.round((f[i]! * ux + f[i + 2]! * uz) * 5)}`;
      const list = planes.get(key);
      if (list) list.push(i, nx / l, nz / l);
      else planes.set(key, [i, nx / l, nz / l]);
    }
    for (const list of planes.values()) {
      const [nx, nz] = [list[1]!, list[2]!];
      // u to the right along the wall, v up
      const flat: number[] = [];
      let [u0, u1] = [Infinity, -Infinity];
      for (let k = 0; k < list.length; k += 3) {
        for (let c = 0; c < 3; c++) {
          const i = list[k]! + c * 3;
          const u = f[i]! * nz - f[i + 2]! * nx;
          [u0, u1] = [Math.min(u0, u), Math.max(u1, u)];
          flat.push(u, f[i + 1]!);
        }
      }
      if (u1 - u0 < 1.6) continue;
      const d = f[list[0]!]! * nx + f[list[0]! + 2]! * nz;
      const on = (u: number, v: number): boolean => {
        for (let i = 0; i < flat.length; i += 6) {
          const [ax, ay, bx, by, cx, cy] = [flat[i]!, flat[i + 1]!, flat[i + 2]!, flat[i + 3]!, flat[i + 4]!, flat[i + 5]!];
          const [p, q, s] = [(bx - ax) * (v - ay) - (by - ay) * (u - ax), (cx - bx) * (v - by) - (cy - by) * (u - bx), (ax - cx) * (v - cy) - (ay - cy) * (u - cx)];
          if ((p >= -0.01 && q >= -0.01 && s >= -0.01) || (p <= 0.01 && q <= 0.01 && s <= 0.01)) return true;
        }
        return false;
      };
      for (let u = u0 + 0.9; u < u1 - 0.7; u += 1.5) {
        const m = u + (hash(u, d) - 0.5) * 0.9;
        const [x, z] = [nx * d + nz * m, nz * d - nx * m];
        if (!here(x, z) || hash(x, z) > 0.5 || spared(x, z)) continue;
        const foot = footOf(x, z, nx, nz);
        if (foot === null) continue;
        let top = foot + 0.4;
        while (top < foot + 2.6 && on(m, top + 0.2)) top += 0.2;
        spray(x, z, nx, nz, foot, top - foot, 9, 0.5, (w, h, y) => [-0.5, 0, 0.5].every((s) => [-0.5, 0.5].every((t) => on(m + s * w, y + t * h))), { under: true });
      }
    }
  }

  for (const t of tiles) {
    // ---------------------------------------------------------------- garden and railway walls, noise walls
    for (const b of t.runs ?? []) {
      const half = { brick: 0.12, render: 0.1, concrete: 0.12, noise: 0.12 }[b.t];
      if (half === undefined || (b.h < 1.1 && !b.retain)) continue;
      for (let i = 0; i + 3 < b.line.length; i += 2) {
        const [ax, az, bx, bz] = [b.line[i]!, b.line[i + 1]!, b.line[i + 2]!, b.line[i + 3]!];
        const l = Math.hypot(bx - ax, bz - az);
        for (let s = 1; s < l - 0.8; s += 2.5) {
          const [x, z] = [ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l];
          if (!here(x, z)) continue;
          const g = site.standAt(x, z);
          if (g === null) continue;
          for (const side of [1, -1]) {
            const [nx, nz] = [(-(bz - az) / l) * side, ((bx - ax) / l) * side];
            const ground = site.surface.at(x + nx * 1.2, z + nz * 1.2);
            const open = ground === Surface.track || ground === Surface.pavement || ground === Surface.path || ground === Surface.lane;
            const q = quarter.at(x, z);
            if (hash(x + side, z * 1.9) > (open ? 0.11 : 0.02) * (q > 1.5 ? 3 : q) * (b.t === 'concrete' || b.t === 'noise' ? 2 : 1) || spared(x, z)) continue;
            const foot = footOf(x + nx * half, z + nz * half, nx, nz) ?? g;
            const top = b.retain ? Math.max(g, site.standAt(x - nx * 1.2, z - nz * 1.2) ?? g) + 0.05 : g + b.h - 0.12;
            const wide = 2 * Math.min(s, l - s);
            spray(x + nx * (half + 0.005), z + nz * (half + 0.005), nx, nz, foot, Math.min(2.6, top - foot), wide, 0.3, () => true, { brick: b.t === 'brick' });
          }
        }
      }
    }
    // ---------------------------------------------------------------- garages and works
    const near = (ring: readonly number[]): boolean => !own || (ring[0]! > own.x0 - 90 && ring[0]! < own.x1 + 90 && ring[1]! > own.z0 - 90 && ring[1]! < own.z1 + 90);
    for (const { fn = '', ring } of t.buildings) {
      const shed = SHEDS.test(fn);
      if ((!shed && !WORKS.test(fn)) || !near(ring) || (!shed && !quarter.rough(ring[0]!, ring[1]!))) continue;
      const n = ring.length;
      let area = 0;
      for (let i = 0; i < n; i += 2) area += ring[i]! * ring[(i + 3) % n]! - ring[(i + 2) % n]! * ring[i + 1]!;
      const out = area > 0 ? -1 : 1;
      for (let i = 0; i < n; i += 2) {
        const [ax, az, bx, bz] = [ring[i]!, ring[i + 1]!, ring[(i + 2) % n]!, ring[(i + 3) % n]!];
        const l = Math.hypot(bx - ax, bz - az);
        const [nx, nz] = [(-(bz - az) / l) * out, ((bx - ax) / l) * out];
        for (let s = 1.5; s < l - 1; s += 4) {
          const [x, z] = [ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l];
          if (!here(x, z) || hash(x * 2.1, z) > (shed ? 0.13 : 0.1) * Math.max(0.5, quarter.at(x, z)) || spared(x, z)) continue;
          const foot = footOf(x, z, nx, nz);
          if (foot !== null) spray(x + nx * 0.02, z + nz * 0.02, nx, nz, foot, shed ? 2 : 0.95, 2 * Math.min(s, l - s), shed ? 0.25 : 0, () => true); // works have windows: below the sills
        }
      }
    }
  }

  // ------------------------------------------------------------------ cabinets, containers, shelters, the backs of signs
  for (const o of objects) {
    if (!here(o.x, o.z)) continue;
    const m = kit.models[o.model];
    const lot = hash(o.x * 4.3, o.z);
    const club = hash(o.x * 3.3, o.z * 5.9) < CLUB_SHARE;
    const ink = club ? CLUB_COLOURS[0] : INKS[Math.floor(hash(o.z, o.x + 1) * INKS.length)]!;
    const word = club ? CLUB_TAGS + Math.floor(lot * 997 % 4) : TAGS + Math.floor(lot * 997 % 12);
    const on = (turn: number, u: number, off: number, y: number, w: number, h: number, cell: number, a: number, b: number): void => {
      const r = o.rotation + turn;
      const [c, s] = [Math.cos(r), Math.sin(r)];
      out.push({ id: `${o.id}#tag`, x: o.x + c * u + s * off, z: o.z - s * u + c * off, y: o.y + y, r, w, h, cell, a, b, worn: 0.6 * hash(o.x, o.z + 4) });
    };
    if (m && /^(cabinet-|recycling-|grit-bin)/.test(o.model)) {
      if (lot > 0.55 * Math.min(1.2, quarter.at(o.x, o.z)) || spared(o.x, o.z)) continue;
      const w = Math.min(m.size[0] * 0.78, m.size[1] * 1.1);
      const back = hash(o.z, o.x) < 0.5;
      on(back ? 0 : Math.PI, 0, m.size[2] / 2 + 0.012, m.size[1] * (0.45 + 0.15 * lot), w, w / 2, word, ink, 0);
    } else if (m && o.model === 'shelter') {
      if (lot < 0.45 * quarter.at(o.x, o.z) && !spared(o.x, o.z)) on(0, (lot * 97 % 1 - 0.5) * 2, m.size[2] / 2 + 0.012, 1.25, 0.9, 0.45, word, ink, 0);
    } else if (o.signs?.faces[0] && lot < 0.14 && !spared(o.x, o.z)) {
      const f = o.signs.faces[0];
      on(f.turn, f.aside + 0.12, -0.01 - o.signs.radius, f.y - 0.06, 0.13, 0.13, STICKERS + Math.floor(lot * 997 % 4), FILLS[Math.floor(lot * 57 % 8)]![0], 0x15161a);
    }
  }
  return out;
}
