// Where posters hang (issue 53): round the advertising pillars, in the cases of the shelters, back to back on lamp posts, on
// boards at house walls and pasted on walls and garages. Pure; the same on every visit. The pictures: look.ts.
import { CASE_OUT, shelterFit } from '../shelter-fit';
import { hash } from '../geometry';
import { CASE, PAPER_GAP } from '../reasons/shelter-case';
import type { Placed, StreetCatalogue } from '../catalogue';
import type { Quarter } from '../quarter';
import type { Area, Site, SiteTile } from '../site';

/** The last cell of the picture is bare paper; look.ts fills the others with the region's list. */
export const [COLUMNS, ROWS] = [4, 4] as const;
export const PAPER = COLUMNS * ROWS - 1;
export const BARE = -1;
/** The timetable at the post of a stop: the first cell of a fifth row, drawn only with `streetReasons`. */
export const TIMES = -2;
/** Height of a sheet to its width (DIN). */
export const TALL = Math.SQRT2;

export interface Poster {
  id: string;
  x: number;
  y: number;
  z: number;
  /** The way it looks. */
  r: number;
  w: number;
  h: number;
  /** Any number: look.ts takes the rest of the division by the length of the list. BARE = no poster, only paper. */
  pick: number;
  /** Bent round the pillar: `w` is not used, a sixth of its girth. */
  round?: true;
  /** In a case with a light behind it. */
  lit?: true;
}

/** Pillar of the kit: its girth hidden under six columns of paper. */
const PILLAR = { r: 0.655, foot: 0.4, top: 2.92, rows: [1.02, 2.12] };
const SIXTH = Math.PI / 3;
const SHEDS = /^31001_(246|25)/;

export function placePosters(site: Site, tiles: readonly SiteTile[], objects: readonly Placed[], kit: StreetCatalogue, quarter: Quarter, own: Area | null, reasons = false, moulded = false): Poster[] {
  const out: Poster[] = [];
  const here = (x: number, z: number): boolean => !own || (x >= own.x0 && x < own.x1 && z >= own.z0 && z < own.z1);
  /** On an object: `u` to its right, `off` out from its axis, when it is turned by `turn`. */
  const on = (o: Placed, n: number, turn: number, u: number, off: number, y: number, w: number, h: number, pick: number, round?: true): void => {
    const r = o.rotation + turn;
    const [c, s] = [Math.cos(r), Math.sin(r)];
    out.push({ id: `${o.id}#poster${n}`, x: o.x + c * u + s * off, z: o.z - s * u + c * off, y: o.y + y, r, w, h, pick, ...(round && { round }) });
  };

  for (const o of objects) {
    if (!here(o.x, o.z) || !kit.models[o.model]) continue;
    const lot = Math.floor(hash(o.x, o.z * 1.3) * 997);
    if (o.model === 'litfass') {
      for (let i = 0; i < 6; i++) {
        on(o, i, i * SIXTH, 0, 0, (PILLAR.foot + PILLAR.top) / 2, 0, PILLAR.top - PILLAR.foot, BARE, true);
        for (const [k, y] of PILLAR.rows.entries()) on(o, 6 + i * 2 + k, i * SIXTH + 0.02 * ((lot >> i) % 3), 0, 0.004, y + 0.05 * (hash(o.x + i, o.z + k) - 0.5), 0, 0.96, lot + i * 5 + k * 7, true);
      }
    } else if (o.model === 'shelter' && moulded) {
      // both sides of the one case
      const { end } = shelterFit(o.scaleX);
      on(o, 0, Math.PI / 2, 0, end + CASE_OUT, 1.3, 1.24, 1.24 * TALL, lot);
      on(o, 1, -Math.PI / 2, 0, CASE_OUT - end, 1.3, 1.24, 1.24 * TALL, lot + 4);
      if (reasons) for (const p of out.slice(-2)) p.lit = true; // the case shines at night
    } else if (o.model === 'shelter') {
      const side = 1.92 * (o.scaleX ?? 1);
      if (reasons) {
        // before the two faces of the case, wide or narrow, behind its pane (reasons/shelter-case.ts)
        for (const [k, turn, at] of [[0, Math.PI / 2, CASE.out], [1, -Math.PI / 2, -CASE.in]] as const) {
          on(o, k, turn, 0, at * (o.scaleX ?? 1) + PAPER_GAP, 1.3, 1.24, 1.24 * TALL, lot + k * 4);
          out[out.length - 1]!.lit = true;
        }
      } else for (const [k, turn] of [Math.PI / 2, -Math.PI / 2].entries()) on(o, k, turn, 0, (k ? -side : side) + 0.09, 1.3, 1.24, 1.24 * TALL, lot + k * 4);
    } else if (reasons && o.signs?.faces.some((f) => f.cell === '224') && !objects.some((s) => s.model === 'shelter' && Math.hypot(s.x - o.x, s.z - o.z) < 12)) {
      // no shelter, so the timetable hangs at the post, to be read from both sides
      const go = o.signs.faces.find((f) => f.cell === '224')!.go;
      for (const [k, s] of [1, -1].entries()) on(o, k, Math.atan2(go[0] * s, go[1] * s) - o.rotation, 0, 0.04, 1.45, 0.42, 0.42 * TALL, TIMES);
    } else if (o.model.startsWith('lamp-') && !o.signs && !o.blades) {
      // campaigns: whoever hangs some hangs the same in the whole quarter
      const [a, b] = [Math.floor(o.x / 260), Math.floor(o.z / 260)];
      if (hash(a * 7.3, b * 3.1) > 0.45 || hash(o.z, o.x) > 0.3 || quarter.at(o.x, o.z) < 0.1) continue;
      const pick = Math.floor(hash(a, b * 5.7) * 997) + (hash(o.x * 3, o.z) < 0.25 ? 3 : 0);
      for (const [k, turn] of [Math.PI / 2, -Math.PI / 2].entries()) on(o, k, turn, 0, 0.13, 2.55, 0.59, 0.59 * TALL, pick);
    }
  }

  /** Sheets side by side on a wall, the same one again and again as billposters do it; (nx, nz) = out of the wall. */
  const paste = (x: number, z: number, nx: number, nz: number, foot: number, n: number, w: number, y: number, pick: number): void => {
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * w * 1.02;
      out.push({ id: `poster ${x.toFixed(1)} ${z.toFixed(1)} ${Math.round(nx * 9)} ${i}`, x: x + nz * u + nx * 0.02, z: z - nx * u + nz * 0.02, y: foot + y + 0.03 * (hash(x + i, z) - 0.5), r: Math.atan2(nx, nz), w, h: w * TALL, pick: pick + (hash(z, x + i) < 0.2 ? 2 : 0) });
    }
  };
  /** Along one stretch of wall. `half` = its thickness, `high` = room for paper, `share` of the spots. */
  const wall = (ax: number, az: number, bx: number, bz: number, sides: readonly (1 | -1)[], half: number, high: number, share: number): void => {
    const l = Math.hypot(bx - ax, bz - az);
    for (let s = 1.6; s < l - 1.6; s += 5) {
      const [x, z] = [ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l];
      if (!here(x, z)) continue;
      for (const side of sides) {
        const [nx, nz] = [(-(bz - az) / l) * side, ((bx - ax) / l) * side];
        const q = quarter.at(x, z);
        if (hash(x * 1.9 + side, z * 2.7) > share * q || q < 0.1) continue;
        const [fx, fz] = [x + nx * (half + 0.8), z + nz * (half + 0.8)];
        const [foot, way] = [site.standAt(fx, fz), site.ways.nearest(fx, fz, 14)];
        if (foot === null || !way || site.houses.has(fx, fz) || site.kept(x, z, 0)) continue;
        const n = Math.min(2 + Math.floor(hash(z, x) * 3), Math.floor((2 * Math.min(s, l - s)) / 0.62));
        const top = (site.standAt(x, z) ?? foot) + high - foot;
        if (top > 1.5) paste(x + nx * half, z + nz * half, nx, nz, foot, n, 0.59, Math.min(1.45, top - 0.5), Math.floor(hash(x, z) * 997));
      }
    }
  };
  const ringOf = (ring: readonly number[], f: (ax: number, az: number, bx: number, bz: number, side: 1 | -1) => void): void => {
    const n = ring.length;
    let area = 0;
    for (let i = 0; i < n; i += 2) area += ring[i]! * ring[(i + 3) % n]! - ring[(i + 2) % n]! * ring[i + 1]!;
    for (let i = 0; i < n; i += 2) f(ring[i]!, ring[i + 1]!, ring[(i + 2) % n]!, ring[(i + 3) % n]!, area > 0 ? -1 : 1);
  };
  for (const t of tiles) {
    for (const b of t.runs ?? []) {
      const half = { brick: 0.12, render: 0.1, concrete: 0.12 }[b.t];
      if (half === undefined || b.retain || b.h < 1.6) continue;
      for (let i = 0; i + 3 < b.line.length; i += 2) wall(b.line[i]!, b.line[i + 1]!, b.line[i + 2]!, b.line[i + 3]!, [1, -1], half, b.h, 0.06);
    }
    for (const { fn = '', ring } of t.buildings) if (SHEDS.test(fn)) ringOf(ring, (ax, az, bx, bz, side) => wall(ax, az, bx, bz, [side], 0.01, 2.2, 0.05));
    // mapped boards: three large sheets on the nearest house wall
    for (const p of t.points) {
      if ((p.kind as string) !== 'billboard' || !here(p.x, p.z)) continue;
      let best: { d: number; x: number; z: number; nx: number; nz: number } | null = null;
      for (const { ring } of t.buildings) {
        if (Math.abs(ring[0]! - p.x) > 80 || Math.abs(ring[1]! - p.z) > 80) continue;
        ringOf(ring, (ax, az, bx, bz, side) => {
          const l = Math.hypot(bx - ax, bz - az);
          if (l < 5) return;
          const s = Math.min(l - 2.3, Math.max(2.3, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / l));
          const [x, z] = [ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l];
          const d = Math.hypot(p.x - x, p.z - z);
          if (d < (best?.d ?? 6)) best = { d, x, z, nx: (-(bz - az) / l) * side, nz: ((bx - ax) / l) * side };
        });
      }
      if (!best) continue;
      const { x, z, nx, nz } = best as { x: number; z: number; nx: number; nz: number };
      const foot = site.standAt(x + nx * 0.8, z + nz * 0.8);
      if (foot !== null) paste(x, z, nx, nz, foot, 3, 1.35, 2.2, Math.floor(hash(x, z) * 997));
    }
  }
  return out;
}
