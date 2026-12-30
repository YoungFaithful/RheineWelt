// Parked cars: along the kerbs in the mapped parking rows, on car parks and in driveways. Pure and always
// the same: every choice comes from a hash of the place. A car never stands in a lane, on a crossing, in
// front of a driveway, over a hydrant, against a tree, a lamp or another car.
import type { AreaShape, ParkingRow, PointObject, RoadLine } from '../../core/types';
import { busNear, tramNear } from '../line-ways';
import { RoadIndex, insideRing } from '../lines';
import type { CarCatalogue, CarModel, Placed } from './catalogue';
import { streetColour } from '../../vehicles/palette';
import { face, hash, pointToSegment, rectCorners, rectPoint, rectSamples, type Rect } from './geometry';
import { findJunctions } from './place-kit';
import { STREET, type Site } from './site';
import { Surface } from './surface-map';

export interface CarStats {
  rows: number;
  /** Placed: at the kerb, on car parks, in driveways, at the taxi rank. */
  kerb: number;
  lots: number;
  drives: number;
  taxis: number;
  /** Slots in rows left empty by chance, and those where something was in the way. */
  gaps: number;
  blocked: Record<string, number>;
  /** Half on the pavement, so that the bus gets past. */
  pushed: number;
  models: Record<string, number>;
}

/** Why a car does not stand in front of a drive. */
const KEPT = 'kept free';

/** Benrath station: more cars the nearer. */
const STATION: [number, number] = [676, -1001];
/** Width of carriageway that stays free beside a parked car, up to the other kerb or the cars there (the traffic code asks for 3 m). */
const FREE_WIDTH = 3;
/** ... where a bus or tram line runs, and somebody comes the other way; and in a one-way street. */
const LINE_WIDTH = { both: 6, oneway: 3.5 };
/** Share of a car that may stand on the pavement there. */
const HALF_ON = 0.65;
/** ... and between the car and the mapped middle of the road. */
const HALF_LANE = 1.1;
/** Half the width of the way between bays that stays free. */
const AISLE = 2.4;
/** Distance between the tyres and the kerb stones. */
const TO_KERB = 0.2;

export function placeCars(site: Site, rows: readonly ParkingRow[], catalogue: CarCatalogue, asParked = false): { placed: Placed[]; stats: CarStats } {
  const placed: Placed[] = [];
  const stats: CarStats = { rows: rows.length, kerb: 0, lots: 0, drives: 0, taxis: 0, gaps: 0, blocked: {}, pushed: 0, models: {} };
  const points: PointObject[] = site.tiles.flatMap((t) => t.points);
  const roads: RoadLine[] = site.tiles.flatMap((t) => t.roads);
  const areas: AreaShape[] = site.tiles.flatMap((t) => t.areas ?? []);
  const crossings = [
    ...points.filter((p) => p.kind === 'crossing' || p.kind === 'tram_crossing').map((p) => ({ line: [p.x, p.z, p.x, p.z], gap: 4 })),
    ...roads.filter((r) => r.footway === 'crossing').map((r) => ({ line: r.line, gap: 2.2 })),
  ];
  const keep = points.filter((p) => p.kind === 'fire_hydrant' || p.kind === 'bus_stop' || p.kind === 'tram_stop').map((p) => ({ x: p.x, z: p.z, r: p.kind === 'fire_hydrant' ? 1.2 : 11 }));
  const junctions = findJunctions(roads).filter((j) => j.arms.length >= 3);
  const mids = new RoadIndex(roads.filter((r) => STREET.test(r.class) && !r.bridge && (r.layer ?? 0) === 0));
  const service = new RoadIndex(roads.filter((r) => /^service/.test(r.class) && !r.bridge && !r.tunnel));

  const models = Object.entries(catalogue.models);
  const shares = models.reduce((sum, [, m]) => sum + m.share, 0);
  const pick = (h: number): string => {
    let sum = 0;
    for (const [id, m] of models) if (h * shares < (sum += m.share)) return id;
    return 'car_hatch_b';
  };
  const busy = (x: number, z: number): number => {
    const d = Math.hypot(x - STATION[0], z - STATION[1]);
    return d < 260 ? 0.86 : d < 480 ? 0.74 : 0.62;
  };

  /** Part of a car's id: the same whatever else is planned. */
  const place = (x: number, z: number): string => `${Math.round(x * 10)}_${Math.round(z * 10)}`;

  /** The ground the car covers, from its collision box. */
  const cover = (m: CarModel, x: number, z: number, r: number): Rect => {
    const [cx, , cz] = m.box.centre;
    const q: Rect = { x, z, hx: m.size[0] / 2, hz: m.box.halfExtents[2], r };
    [q.x, q.z] = rectPoint(q, cx, cz);
    return q;
  };

  /** Heights under the four wheels give the car's height and lean; null on ground too steep to park on. */
  const stand = (m: CarModel, x: number, z: number, r: number): Pick<Placed, 'y' | 'pitch' | 'roll'> | null => {
    const q = { x, z, hx: 0, hz: 0, r };
    const h = m.wheels.map(([u, v]) => site.standAt(...rectPoint(q, u, v)));
    if (h.some((v) => v === null)) return null;
    let [front, rear, left, right] = [0, 0, 0, 0];
    m.wheels.forEach(([u, v], i) => {
      if (v < 0) front += h[i]! / 2;
      else rear += h[i]! / 2;
      if (u < 0) left += h[i]! / 2;
      else right += h[i]! / 2;
    });
    const base = Math.abs(m.wheels[0]![1] - m.wheels[2]![1]);
    const track = Math.abs(m.wheels[0]![0] - m.wheels[1]![0]);
    const pitch = Math.atan2(front - rear, base);
    const roll = Math.atan2(left - right, track);
    if (Math.abs(pitch) > 0.14 || Math.abs(roll) > 0.14) return null;
    return { y: (front + rear) / 2, pitch, roll };
  };

  /** `lot` = car park off the street, `bay` = mapped parking strip beside the lanes. */
  type Where = 'kerb' | 'lot' | 'bay' | 'drive';
  /** Why a car cannot stand here, or null. */
  const fault = (q: Rect, where: Where, row?: ParkingRow, half = false, rank = false): string | null => {
    const pts = rectSamples(q, 0.45);
    if (pts.some(([x, z]) => site.standAt(x, z) === null)) return 'edge of the world';
    if (pts.some(([x, z]) => site.houses.has(x, z))) return 'house';
    if (site.taken.touches(q, 0.2)) return 'object or car';
    if (site.trunk(q, 0.15)) return 'tree';
    const reach = Math.hypot(q.hx, q.hz);
    // at the kerb only the car itself counts: people park right up to the lowered stones of a drive
    if (where === 'kerb' && site.hasDrives ? site.kept(q.x, q.z, reach + 0.2) && [...pts, ...rectCorners(q, 0.2)].some(([x, z]) => site.kept(x, z, 0)) : site.kept(q.x, q.z, reach * 0.8)) return KEPT;
    if (keep.some((k) => rectCorners(q).some(([x, z]) => Math.hypot(x - k.x, z - k.z) < k.r) || Math.hypot(q.x - k.x, q.z - k.z) < k.r)) return 'hydrant or stop';
    for (const { line, gap } of crossings) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        if (pointToSegment(q.x, q.z, line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!) > reach + gap) continue;
        if (pts.some(([x, z]) => pointToSegment(x, z, line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!) < gap)) return 'crossing';
      }
    }
    if (pts.some(([x, z]) => site.surface.at(x, z) === Surface.track)) return 'track';
    if (site.atDeck(q.x, q.z, reach, 1.6)) return 'bridge';
    if (where === 'kerb') {
      if (junctions.some((j) => Math.hypot(q.x - j.x, q.z - j.z) < q.hz + 6.5)) return 'junction';
      for (const [x, z] of [...rectCorners(q, 0.2), [q.x, q.z] as [number, number]]) {
        const k = site.kerbs.nearest(x, z, 2.6);
        if (k?.p.drop) return k.p.drop === 'crossing' ? 'crossing' : 'driveway';
      }
      // the lane beside it stays wide enough, measured from the middle of its road
      const all = pts.map(([x, z]) => mids.nearest(x, z, 14));
      const own = (n: (typeof all)[number]): boolean => !row || n!.road.id === row.road || n!.road.name === row.name;
      // the line of a side street ends in the middle of the wide road: its row does not go on across the lanes there
      if (all.some((n) => n && !own(n) && n.distance < n.road.width / 2 - 0.3)) return 'lane of another road';
      const near = all.filter((n) => n && own(n));
      if (near.some((n) => n!.distance < HALF_LANE) || freeBeside(q, FREE_WIDTH) < FREE_WIDTH) return 'lane';
      // a taxi at its rank stays: people start a shift there
      if (!rank && tight(q)) return 'lane of a line';
      if (row?.kind !== 'half_on_kerb' && row?.kind !== 'on_kerb' && pts.some(([x, z]) => site.surface.at(x, z) === Surface.pavement)) {
        // the row's middle can lie a little too close to the kerb: a hand's breadth of pavement is what cars do
        const over = pts.filter(([x, z]) => site.surface.at(x, z) === Surface.pavement).length / pts.length;
        if (over > (half ? HALF_ON : 0.12)) return 'pavement';
      }
    } else {
      const never = where === 'drive' ? [Surface.lane, Surface.drive, Surface.pavement, Surface.path, Surface.verge] : where === 'lot' ? [Surface.lane, Surface.pavement, Surface.path] : [Surface.path];
      const on = pts.filter(([x, z]) => never.includes(site.surface.at(x, z))).length;
      if (on > (where === 'drive' ? 0 : pts.length * 0.04)) return 'way';
      const edge = rectCorners(q, 0.1);
      if (where !== 'drive' && edge.some(([x, z]) => (service.nearest(x, z, 4)?.distance ?? 9) < AISLE)) return 'aisle';
      if (where === 'bay' && edge.some(([x, z]) => { const n = mids.nearest(x, z, 14); return n && n.distance < Math.min(n.road.width / 2 - 1.9, 3); })) return 'lane';
      if (site.bush(q, -0.35)) return 'bushes';
    }
    return null;
  };

  /** What a line needs beside a car here, metres; 0 = none runs along this street. */
  const lineWidth = (q: Rect): number => {
    const mid = mids.nearest(q.x, q.z, 14);
    if (!mid) return 0;
    const reach = mid.distance + 2.5;
    return busNear(q.x, q.z, reach, q.r) || tramNear(q.x, q.z, reach, q.r) ? (mid.road.oneway ? LINE_WIDTH.oneway : LINE_WIDTH.both) : 0;
  };

  /** A bus or tram line runs here and has too little room beside this car. */
  const tight = (q: Rect): boolean => {
    const line = lineWidth(q);
    return line > 0 && freeBeside(q, line) < line;
  };

  /** Metres of free carriageway beside a car at the kerb, on its side away from the kerb. */
  const freeBeside = (q: Rect, wanted: number): number => {
    const mid = mids.nearest(q.x, q.z, 14);
    if (!mid) return Infinity;
    const side = (mid.x - q.x) * Math.cos(q.r) - (mid.z - q.z) * Math.sin(q.r) >= 0 ? 1 : -1;
    let least = Infinity;
    for (const v of [-q.hz, 0, q.hz]) {
      let d = 0;
      for (; d < wanted + 0.2; d += 0.2) {
        const [x, z] = rectPoint(q, side * (q.hx + 0.1 + d), v);
        const ground = site.surface.at(x, z);
        // a track in the street is part of the way there
        if ((ground !== Surface.lane && !(wanted > FREE_WIDTH && ground === Surface.track)) || site.taken.touches({ x, z, hx: 0.05, hz: 0.05, r: 0 })) break;
      }
      least = Math.min(least, d);
    }
    return least;
  };

  /** What was in the way of the last car. */
  let last: string | null = null;
  const put = (id: string, model: string, x: number, z: number, r: number, where: Where, row?: ParkingRow, half = false): boolean => {
    const m = catalogue.models[model]!;
    const q = cover(m, x, z, r);
    const why = fault(q, where, row, half, id.startsWith('taxi:'));
    last = why;
    const s = why ? null : stand(m, x, z, r);
    if (!s) {
      const k = why ?? 'too steep';
      stats.blocked[k] = (stats.blocked[k] ?? 0) + 1;
      return false;
    }
    const seed = hash(x, z);
    placed.push({ id, model, x, z, ...s, rotation: r, invented: true, paint: m.paint ? '' : streetColour(id).hex, plate: Math.floor(seed * catalogue.plates) });
    site.taken.add(q);
    stats.models[model] = (stats.models[model] ?? 0) + 1;
    return true;
  };

  // ------------------------------------------------------------------ taxi rank first: it needs its place
  for (const p of points.filter((o) => o.kind === 'taxi_stand' && site.wants([o.x, o.z]))) rank(p);
  function rank(p: PointObject): void {
    // the nearest kerb or parking row holds the queue
    let best: { row: ParkingRow; d: number } | null = null;
    for (const row of rows) {
      for (let i = 0; i + 1 < row.line.length; i += 2) {
        const d = Math.hypot(row.line[i]! - p.x, row.line[i + 1]! - p.z);
        if (d < 30 && row.length > 12 && (!best || d < best.d)) best = { row, d };
      }
    }
    if (best) {
      stats.taxis += fill(best.row, `taxi:${p.id}`, 1, 3, () => 'car_taxi');
      return;
    }
    let here = 0; // every rank has its own three, however many ranks the world has
    for (const { p: k } of site.kerbs.near(p.x, p.z, 25)) {
      if (here >= 3) break;
      const m = catalogue.models['car_taxi']!;
      const off = m.size[0] / 2 + 0.25;
      const r = face(k.nz, -k.nx);
      const at = (out: number, half: boolean): boolean => put(`taxi:${p.id}#${here}`, 'car_taxi', k.x - k.nx * out, k.z - k.nz * out, r, 'kerb', undefined, half);
      const half = tight(cover(m, k.x - k.nx * off, k.z - k.nz * off, r)) && at(0, true);
      if (half) stats.pushed++;
      if (half || at(off, false)) here++;
    }
    stats.taxis += here;
  }

  /** Fills a row from its start; returns how many cars went in. */
  function fill(row: ParkingRow, id: string, share: number, most: number, which: (h: number) => string): number {
    const L = row.line;
    const at = (s: number): { x: number; z: number; ux: number; uz: number } | null => {
      for (let i = 0; i + 3 < L.length; i += 2) {
        const [ax, az, bx, bz] = [L[i]!, L[i + 1]!, L[i + 2]!, L[i + 3]!];
        const l = Math.hypot(bx - ax, bz - az);
        if (s <= l && l > 1e-6) return { x: ax + ((bx - ax) * s) / l, z: az + ((bz - az) * s) / l, ux: (bx - ax) / l, uz: (bz - az) / l };
        s -= l;
      }
      return null;
    };
    const dir = (-row.dir * Math.PI) / 180;
    let done = 0;
    let behindDrive = false;
    let s = 0.3 + 1.2 * hash(L[0]!, L[1]!);
    while (done < most) {
      const start = at(s);
      if (!start) break;
      const h = hash(start.x, start.z);
      const name = which(h);
      const m = catalogue.models[name]!;
      const mid = at(s + m.size[2] / 2);
      const end = at(s + m.size[2]);
      if (!mid || !end) break;
      // the first place behind a drive is always taken: the drives cost a street enough of its cars
      if (!behindDrive && hash(start.z, start.x + 5) > share) {
        stats.gaps++;
        s += m.size[2] + 0.8;
        continue;
      }
      // parallel to the row at this spot, the way the lane beside it runs; a few stand against it in side streets
      const [dx, dz] = [end.x - start.x, end.z - start.z];
      let r = face(dx, dz);
      if (Math.cos(r - dir) < 0) r += Math.PI;
      if (/^(residential|living_street|service)/.test(mids.nearest(mid.x, mid.z, 14)?.road.class ?? '') && hash(mid.x, 17) < 0.12) r += Math.PI;
      let [px, pz] = [mid.x, mid.z];
      let push: [number, number] | null = null;
      if (row.kind === 'lane' || row.kind === 'bay') {
        // against the kerb stones, as people park; rows are drawn for a car of 2.0 m
        const k = site.kerbs.nearest(mid.x, mid.z, 3)?.p;
        if (k && Math.abs(k.nx * dz - k.nz * dx) > 0.97 * Math.hypot(dx, dz)) {
          const now = (k.x - mid.x) * k.nx + (k.z - mid.z) * k.nz;
          const shift = Math.max(-0.4, Math.min(0.9, now - m.size[0] / 2 - TO_KERB));
          px += k.nx * shift;
          pz += k.nz * shift;
          const q = cover(m, px, pz, r);
          // two wheels on the pavement
          if (tight(q)) push = [k.nx * (m.size[0] / 2 + TO_KERB), k.nz * (m.size[0] / 2 + TO_KERB)];
        }
      }
      // nobody parks along a ruler: up to 1° askew, one in seven up to 3.5° and further from the kerb (`asParked`)
      const poor = asParked && hash(mid.x + 3, mid.z) < 0.15;
      const wobble = (hash(mid.z, 23) - 0.5) * (poor ? 0.12 : asParked ? 0.045 : 0.035);
      const side = (hash(mid.x, 29) - 0.5) * (poor ? 0.26 : asParked ? 0.16 : 0.1);
      const l = Math.hypot(dx, dz) || 1;
      const taxi = id.startsWith('taxi');
      const park = (by: [number, number], half: boolean): boolean => put(taxi ? `${id}#${done}` : `${id}@${place(mid.x, mid.z)}`, name, px + by[0] - (dz / l) * side, pz + by[1] + (dx / l) * side, r + wobble, 'kerb', row, half);
      const half = push !== null && park(push, true);
      if (half) stats.pushed++;
      if (half || ((!push || taxi) && park([0, 0], false))) {
        done++;
        behindDrive = false;
        s += m.size[2] + 0.55 + 0.9 * hash(mid.x, mid.z);
      } else {
        behindDrive = site.hasDrives && last === KEPT;
        s += behindDrive ? 0.4 : 1;
      }
    }
    return done;
  }

  for (const row of rows) {
    if (!site.wants(row.line)) continue;
    const [x, z] = [row.line[0]!, row.line[1]!];
    stats.kerb += fill(row, `row:${row.road}`, busy(x, z), Infinity, (h) => pick(h));
  }

  // ------------------------------------------------------------------ car parks
  // no rank is mapped at the station itself: the small car park nearest to its entrance serves as one (invented)
  const toStation = (p: { x: number; z: number }): number => Math.hypot(p.x - STATION[0], p.z - STATION[1]);
  const entrance = points.filter((p) => p.kind === 'station_entrance' && toStation(p) < 150).sort((a, b) => toStation(a) - toStation(b))[0];
  let stationRank: AreaShape | null = null;
  let nearest = 60;
  for (const a of areas) {
    if (!entrance || a.kind !== 'parking' || !a.rings[0] || a.type !== 'surface') continue;
    const d = Math.hypot(a.rings[0][0]! - entrance.x, a.rings[0][1]! - entrance.z);
    if (d < nearest) [nearest, stationRank] = [d, a];
  }
  for (const a of areas) {
    if (a.kind !== 'parking' || a.type === 'underground' || a.type === 'multi-storey' || !a.rings[0] || !site.wants(a.rings[0])) continue;
    lot(a);
  }
  function lot(a: AreaShape): void {
    const where: Where = a.type === 'lane' || a.type === 'street_side' ? 'bay' : 'lot';
    const ring = a.rings[0]!;
    const n = ring.length / 2;
    // the long side sets the direction
    let [long, ux, uz] = [0, 1, 0];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [dx, dz] = [ring[2 * j]! - ring[2 * i]!, ring[2 * j + 1]! - ring[2 * i + 1]!];
      const l = Math.hypot(dx, dz);
      if (l > long) [long, ux, uz] = [l, dx / l, dz / l];
    }
    const [vx, vz] = [-uz, ux];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < n; i++) {
      const u = ring[2 * i]! * ux + ring[2 * i + 1]! * uz;
      const v = ring[2 * i]! * vx + ring[2 * i + 1]! * vz;
      [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
    }
    const depth = v1 - v0;
    if (a === stationRank) {
      // two files of taxis, noses the way they leave
      let here = 0;
      for (const v of depth > 5 ? [v0 + depth * 0.27, v0 + depth * 0.73] : [(v0 + v1) / 2]) {
        for (let u = u0 + 3.4; u < u1 - 2.6 && here < 6; u += 5.6) {
          if (hash(u, v) < 0.8 && put(`taxi:${a.id}#${here}`, 'car_taxi', u * ux + v * vx, u * uz + v * vz, face(-ux, -uz), 'bay')) here++;
        }
      }
      stats.taxis += here;
      return;
    }
    const share = Math.min(0.85, busy(ring[0]!, ring[1]!) * 0.95);
    /** One bay with its middle at (x, z), the car's nose along ±(dx, dz). */
    const park = (x: number, z: number, dx: number, dz: number): void => {
      const h = hash(x, z);
      if (hash(z + 2, x) > share) return void stats.gaps++;
      const name = pick(h);
      const m = catalogue.models[name]!;
      const turn = hash(x, 41) < 0.3 ? -1 : 1; // some back in
      const r = face(dx * turn, dz * turn) + (hash(z, 43) - 0.5) * 0.04;
      const q = cover(m, x, z, r);
      if (!rectCorners(q, -0.25).every(([px, pz]) => insideRing(px, pz, ring)) || a.rings.slice(1).some((hole) => insideRing(x, z, hole))) return;
      if (put(`lot:${a.id}@${place(x, z)}`, name, x, z, r, where)) stats.lots++;
    };
    const bay = (u: number, v: number, across: boolean): void => park(u * ux + v * vx, u * uz + v * vz, across ? vx : ux, across ? vz : uz);
    // where the map has the ways inside the car park, the bays lie on both sides of them
    let aisles = 0;
    for (const r of roads) {
      if (!/^service/.test(r.class) || r.bridge || r.tunnel) continue;
      for (let i = 0; i + 3 < r.line.length; i += 2) {
        const [ax, az, bx, bz] = [r.line[i]!, r.line[i + 1]!, r.line[i + 2]!, r.line[i + 3]!];
        const l = Math.hypot(bx - ax, bz - az);
        if (l < 6 || !insideRing((ax + bx) / 2, (az + bz) / 2, ring)) continue;
        aisles++;
        const [ex, ez] = [(bx - ax) / l, (bz - az) / l];
        for (const side of [1, -1]) for (let s = 1.5; s < l - 1.2; s += 2.5) park(ax + ex * s - ez * side * 5.3, az + ez * s + ex * side * 5.3, -ez * side, ex * side);
      }
    }
    if (aisles) return;
    if (depth < 3.6) {
      for (let u = u0 + 2.9; u < u1 - 2.2; u += 5.7) bay(u, (v0 + v1) / 2, false);
      return;
    }
    // rows of bays (5 m) with aisles (6 m) between them; aisles that the map has as service roads stay free by themselves
    const starts: number[] = [];
    if (depth < 9.5) starts.push((v0 + v1) / 2);
    else {
      const [bayDepth, aisle] = [5, 6];
      const inner = depth - 2 * bayDepth;
      starts.push(v0 + bayDepth / 2);
      if (inner > 4.5) starts.push(v1 - bayDepth / 2);
      // double rows in the middle of a large car park
      for (let v = v0 + bayDepth + aisle; v + 2 * bayDepth + aisle <= v1 - bayDepth + 0.5; v += 2 * bayDepth + aisle) starts.push(v + bayDepth / 2, v + 1.5 * bayDepth);
    }
    for (const v of starts) for (let u = u0 + 1.4; u < u1 - 1.2; u += 2.5) bay(u, v, true);
  }

  // ------------------------------------------------------------------ driveways: in front of garages and beside houses
  for (const run of site.kerbs.runs) {
    if (!run[0] || !site.wants(run[0].kerb.line)) continue;
    for (let i = 0; i < run.length; ) {
      const why = run[i]!.drop;
      if (why !== 'garage' && why !== 'driveway') {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < run.length && run[j + 1]!.drop === why) j++;
      const k = run[Math.floor((i + j) / 2)]!;
      i = j + 1;
      if (hash(k.x, k.z) > 0.55 || service.nearest(k.x, k.z, 4)) continue;
      const name = pick(hash(k.z, k.x));
      const m = catalogue.models[name]!;
      let out = 0;
      for (let d = 0.2; d < 9; d += 0.25) if (site.surface.at(k.x + k.nx * d, k.z + k.nz * d) !== Surface.none) out = d;
      let wall = 0;
      for (let d = out + 0.4; d < 16; d += 0.2) {
        if (site.houses.has(k.x + k.nx * d, k.z + k.nz * d)) {
          wall = d;
          break;
        }
      }
      const at = wall ? wall - 0.7 - m.size[2] / 2 : out + 0.9 + m.size[2] / 2;
      if (at - m.size[2] / 2 < out + 0.2) continue;
      const turn = hash(k.x, 47) < 0.35 ? -1 : 1;
      if (put(`drive:${place(k.x, k.z)}`, name, k.x + k.nx * at, k.z + k.nz * at, face(k.nx * turn, k.nz * turn), 'drive')) stats.drives++;
    }
  }
  // cars that share a place with another: the plan itself stays as it is
  for (const car of placed) {
    let h = hash(car.z + 17, car.x);
    for (const [id, m] of models) {
      if (m.instead?.of !== car.model) continue;
      if ((h -= m.instead.share) >= 0) continue;
      stats.models[car.model]!--;
      stats.models[id] = (stats.models[id] ?? 0) + 1;
      car.model = id;
      break;
    }
  }
  return { placed, stats };
}
