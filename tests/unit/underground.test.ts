// The underground by numbers: rooms without a gap, stairs one can walk from the street to every platform and back, tubes in which
// nothing hangs, streets that stay whole above them, and trains that stop at the platforms.
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import tramLines from '@region/content/traffic/tram-lines.json';
import lines from '@region/content/underground/lines.json';
import { Physics, initPhysics } from '../../src/player/physics';
import { Walker } from '../../src/player/walker';
import { RailRuns, type Track } from '../../src/traffic/rails/runs';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { duck } from '../../src/traffic/rails/low';
import { roomOf } from '../../src/traffic/rails/ride/coach';
import { LOW, PAIR, Train } from '../../src/traffic/rails/train';
import { trackMouths } from '../../src/traffic/rails/lights';
import { makeWay, type WayWorld } from '../../src/people/ways';
import { Lanes, type RoadGraph } from '../../src/traffic/lanes';
import type { TileData } from '../../src/core/types';
import { World } from '../../src/world/world';
import { RoadNetwork } from '../../src/world/roads';
import { cutOutlines } from '../../src/world/dressing/plan';
import { forgetClearings, isCleared } from '../../src/world/clearings';
import { HeightField, parseBuildingCollision, type HeightTile } from '../../src/world/heightgrid';
import { cutTriangles, inside } from '../../src/world/openings';
import { RaisedGround } from '../../src/world/raised';
import { buildChunk } from '../../src/world/underground/bore';
import { buildBoards, buildMouth, buildStation, buildSteps, linesOf } from '../../src/world/underground/build';
import { departures } from '../../src/traffic/rails/departures';
import { escalatorsOf, freeOn, restOf, SIZES, standing, waiting } from '../../src/world/underground/style';
import { dig, keepFree } from '../../src/world/underground';
import { atWell, EDGE, floorsOf, liftBoxes, localOf, normalOf, rooms, STATIONS, wallsOf, worldOf, type P3, type Station } from '../../src/world/underground/plan';
import { chunks, collars, frames, masts, solidOf, TUBES, type Point } from '../../src/world/underground/tubes';
import { BEFORE, before, Lifts } from '../../src/world/underground/lifts';
import type { MenuSpec } from '../../src/game/menu';
import type { Player } from '../../src/player/player';
import { rng } from './helpers';

const WORLD = 'public/world-full';
const pairs = (v: readonly number[]): [number, number][] => Array.from({ length: v.length / 2 }, (_, i) => [v[i * 2]!, v[i * 2 + 1]!]);
const LINES = lines.lines as unknown as RailLine[];

beforeAll(async () => {
  await initPhysics();
});

/** First triangle a ray meets, and whether it is seen from its front. */
function shoot(list: readonly { p: readonly P3[] }[], o: P3, d: P3): { far: number; front: boolean } | null {
  let best: { far: number; front: boolean } | null = null;
  for (const { p } of list) for (let i = 1; i + 1 < p.length; i++) {
    const n = normalOf([p[0]!, p[i]!, p[i + 1]!]);
    const down = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
    if (Math.abs(down) < 1e-12) continue;
    const a = p[0]!;
    const far = (n[0] * (a[0] - o[0]) + n[1] * (a[1] - o[1]) + n[2] * (a[2] - o[2])) / down;
    if (far < 1e-6 || (best && far >= best.far)) continue;
    const q: P3 = [o[0] + d[0] * far, o[1] + d[1] * far, o[2] + d[2] * far];
    const long = Math.hypot(...n);
    const within = [[a, p[i]!], [p[i]!, p[i + 1]!], [p[i + 1]!, a]].every(([s, e]) => {
      const c = normalOf([s!, e!, q]);
      return (c[0] * n[0] + c[1] * n[1] + c[2] * n[2]) / long > -1e-6 * long;
    });
    if (within) best = { far, front: down < 0 };
  }
  return best;
}
const direction = (r: () => number): P3 => {
  const [a, h] = [r() * 2 * Math.PI, r() * 2 - 1];
  const w = Math.sqrt(1 - h * h);
  return [Math.cos(a) * w, h, Math.sin(a) * w];
};

describe('the stations', () => {
  it('are closed: whoever stands inside sees a wall, a floor or a ceiling in every direction, but at the tubes and under the sky', () => {
    const r = rng(5);
    for (const s of STATIONS) {
      const { floors, ceilings, walls } = rooms(s);
      const all = [...floors, ...ceilings, ...walls];
      const lost: string[] = [];
      const stand = floors.filter((f) => f.look !== 'open' && f.look !== 'cap');
      for (let k = 0; k < 6000; k++) {
        const f = stand[Math.floor(r() * stand.length)]!.p;
        const [a, b] = [0.02 + r() * 0.96, 0.02 + r() * 0.96];
        const o = [0, 1, 2].map((i) => (f[0]![i]! * (1 - a) + f[1]![i]! * a) * (1 - b) + (f[3]![i]! * (1 - a) + f[2]![i]! * a) * b) as P3;
        o[1] += 0.05 + r() * 1.7;
        const d = direction(r);
        const hit = shoot(all, o, d);
        if (hit?.front) continue;
        // through a mouth or out of a stair to the street
        const gate = [...s.gates, ...(s.open ?? [])].some(([t, , u0, u1, y0, y1]) => {
          const g = (t! - o[0]) / d[0];
          const [y, u] = [o[1] + d[1] * g, o[2] + d[2] * g];
          return g > 0 && u > u0! - 0.01 && u < u1! + 0.01 && y > y0! - 0.01 && y < y1! + 0.01;
        });
        const sky = s.entrances.some((e, i) => {
          const f2 = s.stairs.filter((q) => q.street)[i]!;
          for (let g = 0; g < 60; g += 0.05) {
            const [t, y, u] = [o[0] + d[0] * g, o[1] + d[1] * g, o[2] + d[2] * g];
            const [along, across] = f2.axis === 't' ? [t, u] : [u, t];
            if (y > e.base - 0.1 && along > Math.min(f2.a, f2.b) - 0.05 && along < Math.max(f2.a, f2.b) + 0.05 && across > f2.m0 - 0.05 && across < f2.m1 + 0.05) return true;
          }
          return false;
        });
        // or up the shaft of a lift that goes to the street: its doors and its car close it
        const shaft = s.lifts.some((l) => l.street !== undefined && Array.from({ length: 1200 }, (_, i) => i * 0.05).some((g) => o[1] + d[1] * g > l.street! - 0.1 && Math.abs(o[0] + d[0] * g - l.t) < 1 && Math.abs(o[2] + d[2] * g - l.u) < 1));
        if (!gate && !sky && !shaft) lost.push(`${o.map((v) => v.toFixed(2))} to ${d.map((v) => v.toFixed(2))}: ${hit ? 'the back of something' : 'nothing'}`);
      }
      expect(lost.slice(0, 5), `${s.name}: ${lost.length}`).toEqual([]);
    }
  });

  it('have even steps, sound numbers and a bounded picture', () => {
    for (const s of STATIONS) {
      for (const f of s.stairs) {
        const rise = (f.high - f.low) / f.n;
        expect(rise, s.name).toBeGreaterThan(0.12);
        expect(rise, s.name).toBeLessThan(0.19);
        expect(Math.abs(f.b - f.a) / f.n, s.name).toBeCloseTo(0.3, 2);
        expect(f.m1 - f.m0, s.name).toBeGreaterThan(1.5);
      }
      const g = buildStation(s);
      expect(Array.from(g.getAttribute('position').array).every(Number.isFinite)).toBe(true);
      expect(g.getAttribute('position').count / 3, s.name).toBeLessThan(100_000);
      for (const l of s.levels) expect(freeOn(s, l, l.t[0]! - 50, 0, 1)).toBe(true);
    }
  });
});

describe('the platforms', () => {
  const all = STATIONS.flatMap((s) => s.levels.flatMap((l) => l.platforms.map((p) => ({ s, l, p }))));

  it('have columns, benches and people that keep off the edge, the stairs and each other', () => {
    for (const { s, l, p } of all) {
      const things = standing(s, l, p);
      expect(things.length, s.name).toBeGreaterThan(5);
      const inside = (t: number, u: number, room: number): void => {
        const n = p.edges.length;
        const [a, b] = p.edges[Math.min(n - 1, Math.max(0, Math.floor(((t - l.t[0]!) / (l.t[1]! - l.t[0]!)) * n)))]! as [number, number];
        expect(Math.min(u - a, b - u), `${s.name} at ${t.toFixed(1)}, ${u.toFixed(1)}`).toBeGreaterThan(room);
      };
      for (const o of things) {
        inside(o.t, o.u, SIZES[o.kind][1] + 1.1);
        expect(freeOn(s, l, o.t, o.u, SIZES[o.kind][0])).toBe(true);
      }
      const people = waiting(s, l, p);
      expect(people.length, s.name).toBeGreaterThan(3);
      for (const w of people.filter((q) => !q.sits)) inside(w.t, w.u, 0.7);
    }
  });

  it('show on their boards the next trains of the right track, by the timetable', () => {
    const runs = new RailRuns({ vehicles: [], enter: () => undefined } as never, LINES, () => false, rng(4));
    for (const s of STATIONS) {
      const trains = departures(runs, s.name);
      expect(trains.length, s.name).toBeGreaterThan(3);
      const lines = linesOf(s, trains);
      expect(lines.length).toBe(s.levels.flatMap((l) => l.platforms.flatMap((p) => p.tracks.filter((k) => k))).length);
      expect(lines.filter((l) => l.length).length, s.name).toBeGreaterThan(1);
      for (const l of lines.flat()) expect(l).toMatch(/^U\d\d .+ (jetzt|\d+ min)$/);
      expect(new Set(lines.flat().map((l) => l.length)).size).toBe(1);
      const g = buildBoards(s, lines, 1270);
      expect(Array.from(g.getAttribute('position').array).every(Number.isFinite)).toBe(true);
    }
  });

  it('have escalators whose steps go on into each other', () => {
    for (const s of STATIONS) {
      const steps = buildSteps(s);
      if (!steps) continue;
      expect(steps.moves.length, s.name).toBe(steps.geometry.getAttribute('position').array.length);
      for (const e of escalatorsOf(s)) expect(restOf(e.stair)[1] - restOf(e.stair)[0], s.name).toBeGreaterThan(1.5);
    }
    expect(STATIONS.filter((s) => buildSteps(s)).length).toBeGreaterThan(5);
  });
});

describe('the tubes', () => {
  const all = [...chunks().values()];
  const panels = all.flatMap((c) => c.panels);

  it('are sound, and small enough to draw', () => {
    let most = 0;
    for (const c of all) {
      const g = buildChunk(c);
      const p = g.getAttribute('position').array;
      for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i]!)) throw new Error(`${c.id}: not a number`);
      most = Math.max(most, p.length / 9);
    }
    expect(most).toBeLessThan(16_000);
    for (const m of TUBES.mouths) expect(Array.from(buildMouth(m).getAttribute('position').array).every(Number.isFinite)).toBe(true);
  });

  it('leave room for the trains: no wall, no floor and no ceiling stands in the way of any line', () => {
    const cells = new Map<string, Point[][]>();
    const solid = [...panels.map((p) => p.p), ...collars(), ...TUBES.mouths.flatMap((m) => frames(m)),
      ...STATIONS.flatMap((s) => { const { floors, walls, ceilings } = rooms(s); return [...floors, ...walls, ...ceilings].map((f) => f.p.map(([t, y, u]): Point => { const w = worldOf(s, t, u); return [w.x, y, w.z]; })); })];
    for (const p of solid) {
      const [x, z] = [p.map((q) => q[0]), p.map((q) => q[2])];
      for (let i = Math.floor(Math.min(...x) / 10); i <= Math.floor(Math.max(...x) / 10); i++) for (let j = Math.floor(Math.min(...z) / 10); j <= Math.floor(Math.max(...z) / 10); j++) {
        const k = `${i} ${j}`;
        cells.set(k, [...(cells.get(k) ?? []), p]);
      }
    }
    const trouble: string[] = [];
    const ray = new THREE.Ray();
    const [hit, a, b, c] = Array.from({ length: 4 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    // over the rail, how far each side: the strips at the steps, the body, the mirrors at each end of a car, the roof; the collector in the middle
    const [strips, side, mirrors, roof] = [[0.8, 1.35], [1.6, 1.325], [2.45, 1.55], [3.3, 1.15]] as const;
    let near = Infinity;
    for (const l of LINES) {
      const path = new RailPath(l);
      const train = new Train(l, PAIR, path, l.under![0]! + 1, { line: l.ref, stops: [] });
      for (let end = Math.max(l.under![0]! - 5, 57); end < Math.min(l.under![1]! + 40, path.length); end += 2.7) {
        train.s = end - train.nose;
        train.place(0);
        for (const [n, o] of train.parts.entries()) {
          const [fx, fz] = [-Math.sin(o.heading), -Math.cos(o.heading)];
          for (const k of [-6.9, -3.5, 0, 3.5, 6.9]) {
            const [x, y, z] = [o.x + fx * k, o.y + Math.tan(o.pitch) * k, o.z + fz * k];
            const list = cells.get(`${Math.floor(x / 10)} ${Math.floor(z / 10)}`) ?? [];
            const outer = Math.abs(k) > 6 && (k > 0) === !o.back; // the driver's end
            for (const way of [1, -1]) for (const [up, far] of [strips, side, roof, ...(outer ? [mirrors] : [])]) {
              ray.set(a.set(x, y + up, z).clone(), b.set(-fz * way, 0, fx * way).clone());
              for (const w of list) for (let i = 1; i + 1 < w.length; i++) {
                const met = ray.intersectTriangle(a.set(...w[0]!), b.set(...w[i]!), c.set(...w[i + 1]!), false, hit);
                const gap = met ? met.distanceTo(ray.origin) - far : Infinity;
                near = Math.min(near, gap);
                if (gap < 0.02) trouble.push(`${l.ref} ${l.to}, body ${n} at ${end.toFixed(0)} m (${x.toFixed(0)}, ${y.toFixed(1)}, ${z.toFixed(0)}): ${up} m up, ${gap.toFixed(2)}`);
              }
            }
            if (o.reach === undefined || k !== -3.5) continue; // where the collector is
            ray.set(a.set(x, y + 0.1, z).clone(), b.set(0, 1, 0).clone());
            for (const w of list) for (let i = 1; i + 1 < w.length; i++) {
              const met = ray.intersectTriangle(a.set(...w[0]!), b.set(...w[i]!), c.set(...w[i + 1]!), false, hit);
              if (met && met.distanceTo(ray.origin) < o.reach + 0.03 + (TUBES.mouths.some((m) => Math.hypot(m.x - x, m.z - z) < 30) ? 0.15 : 0.1) - 0.1) trouble.push(`${l.ref} ${l.to} at ${end.toFixed(0)} m (${x.toFixed(0)}, ${y.toFixed(1)}, ${z.toFixed(0)}): collector, ${(met.distanceTo(ray.origin) + 0.1).toFixed(2)}`);
            }
          }
        }
      }
    }
    console.log('least room beside a U car', near.toFixed(3));
    expect(trouble.filter((_, i) => i % Math.ceil(trouble.length / 8) === 0), `${trouble.length}`).toEqual([]);
  });

  it('are closed for whoever looks out of a coach: a wall or a ceiling on every side of him, seen from its front', () => {
    const eye = roomOf('u_front')!.eye;
    expect(Math.abs(eye.x)).toBeLessThan(TUBES.half - 0.5);
    const r = rng(9);
    const all2 = [...panels.map((p) => p.p), ...collars(), ...TUBES.mouths.flatMap((m) => frames(m)),
      ...STATIONS.flatMap((s) => { const { floors, walls, ceilings } = rooms(s); return [...floors, ...walls, ...ceilings].map((f) => f.p.map(([t, y, u]): Point => { const w = worldOf(s, t, u); return [w.x, y, w.z]; })); })];
    const cells = new Map<string, { p: Point[] }[]>();
    for (const p of all2) {
      const [x, z] = [p.map((q) => q[0]), p.map((q) => q[2])];
      for (let i = Math.floor(Math.min(...x) / 40) - 1; i <= Math.floor(Math.max(...x) / 40) + 1; i++) for (let j = Math.floor(Math.min(...z) / 40) - 1; j <= Math.floor(Math.max(...z) / 40) + 1; j++) cells.set(`${i} ${j}`, [...(cells.get(`${i} ${j}`) ?? []), { p }]);
    }
    const lost: string[] = [];
    for (const l of LINES) {
      const path = new RailPath(l);
      for (let s = l.under![0]! + 12; s < l.under![1]! - 12; s += 31.3) {
        const [p, q] = [path.spot(s), path.spot(s + 0.5)];
        const long = Math.hypot(q.x - p.x, q.z - p.z) || 1;
        const [ux, uz] = [(q.x - p.x) / long, (q.z - p.z) / long];
        for (const side of [-1, 1]) {
          const o: P3 = [p.x - uz * eye.x * side, p.y! + eye.y, p.z + ux * eye.x * side];
          for (let k = 0; k < 4; k++) {
            const d = direction(r);
            const along = d[0] * ux + d[2] * uz;
            if (Math.abs(along) > 0.8) continue; // down the line it is far
            // backs are not drawn: what he sees is the next front, and it is no farther than a tube beside his is wide, or than a hall is long
            const seen = shoot((cells.get(`${Math.floor(o[0] / 40)} ${Math.floor(o[2] / 40)}`) ?? []).filter(({ p: w }) => { const n = normalOf(w as P3[]); return n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0; }), o, d);
            if (!seen || seen.far > 50) lost.push(`${l.ref} ${l.to} at ${s.toFixed(0)} (${o.map((v) => v.toFixed(1))}) to ${d.map((v) => v.toFixed(2))}: ${seen?.far.toFixed(1)}`);
          }
        }
      }
    }
    expect(lost.slice(0, 5), `${lost.length}`).toEqual([]);
  }, 60_000);

  it('carry the rails: the floor lies a hand below them all the way', () => {
    const floors = new RaisedGround();
    for (const c of all) floors.add(solidOf(c.panels.filter((p) => p.part === 'floor').map((p) => p.p)), c.id);
    for (const s of STATIONS) floors.add(floorsOf(s), s.name);
    const trouble: string[] = [];
    for (const l of LINES) {
      const path = new RailPath(l);
      for (let s = l.under![0]! + 0.5; s < l.under![1]! - 0.5; s += 2.3) {
        const p = path.spot(s);
        const y = floors.topAt(p.x, p.z, p.y! + 0.5);
        if (y === null || Math.abs(p.y! - y - TUBES.bed) > 0.13) trouble.push(`${l.ref} ${l.to} at ${s.toFixed(0)}: ${y === null ? 'no floor' : (p.y! - y).toFixed(2)}`);
      }
    }
    expect(trouble.slice(0, 8), `${trouble.length}`).toEqual([]);
  });
});

describe('the U lines', () => {
  it('climb no steeper than such a train can, below the ground', () => {
    for (const l of LINES) {
      const p = new RailPath(l);
      for (let s = l.under![0]!; s + 20 < l.under![1]!; s += 5) expect(Math.abs(p.spot(s + 20).y! - p.spot(s).y!) / 20, `${l.ref} ${l.to} at ${s}`).toBeLessThan(0.065);
    }
  });

  it('are seen from between their roof and the ceiling, from behind and from the front', () => {
    const [ABOVE, EYE, ROOF] = [2.9, 1.58, 3.2];
    let [low, high] = [9, 0];
    for (const line of LINES) for (const [behind, turned] of [[17, 0], [15, 0], [17, Math.PI]] as const) {
      const path = new RailPath(line);
      const cam = { pitch: 0.2, yaw: turned };
      const [from, to] = [Math.max(line.under![0]! - 60, 60), Math.min(line.under![1]! + 40, path.length - 20)];
      for (let end = from; end < to; end += 0.25) {
        const at = path.spot(end);
        const focus = at.y! + ABOVE - duck({ path, end }, at, cam, 0, behind) + EYE;
        const s = turned ? end + behind : end - behind;
        // where both the train and the camera are below the ground, a little after the mouth
        if (end < from + 90 || s < line.under![0]! + 5 || Math.max(s, end) > line.under![1]! - 5) continue;
        const over = focus + Math.sin(cam.pitch) * behind - path.spot(s).y!;
        [low, high] = [Math.min(low, over), Math.max(high, over)];
        high = Math.max(high, focus - at.y!);
      }
    }
    expect(low).toBeGreaterThan(ROOF);
    expect(high).toBeLessThan(TUBES.clear - 0.17);
  });

  it('stop at the platforms, on the side the map of the station says', () => {
    for (const s of STATIONS) {
      const calls = LINES.filter((l) => l.stops.some((q) => q.name === s.name));
      expect(calls.length, s.name).toBeGreaterThan(3);
      for (const l of calls) {
        const path = new RailPath(l);
        const stop = l.stops.find((q) => q.name === s.name)!;
        const [p, q] = [path.spot(stop.s), path.spot(stop.s + 1)];
        const [t] = localOf(s, p.x, p.z);
        const level = s.levels.find((o) => Math.abs(o.rail - p.y!) < 0.05)!;
        expect(level, `${l.ref} ${s.name} at ${p.y}`).toBeDefined();
        const way = Math.sign(localOf(s, q.x, q.z)[0] - t);
        const side = stop.side === 'right' ? way : -way;
        // the edge is a hand's breadth from the train, all along it
        for (const d of [-28, -14, 0, 14, 28]) {
          const o = path.spot(stop.s + d);
          const [t2, u2] = localOf(s, o.x, o.z);
          expect(t2, `${l.ref} ${s.name}: beyond the platform`).toBeGreaterThan(level.t[0]!);
          expect(t2, `${l.ref} ${s.name}: beyond the platform`).toBeLessThan(level.t[1]!);
          const piece = (n: number): number => Math.floor(((t2 - level.t[0]!) / (level.t[1]! - level.t[0]!)) * n);
          const gap = Math.min(...level.platforms.flatMap((f) => f.edges[piece(f.edges.length)]!.map((e) => (e - u2) * side)).filter((g) => g > 0));
          expect(gap, `${l.ref} ${s.name}`).toBeGreaterThan(1.2);
          expect(gap, `${l.ref} ${s.name}`).toBeLessThan(1.8);
        }
      }
    }
  });

  it('have signals: one behind every platform, red while a train of any line is in the piece behind it', () => {
    const all = masts();
    expect(all.length).toBeGreaterThan(60);
    // each lies on the right of its track, and every line that comes by knows it
    const runs = new RailRuns({ vehicles: [], enter: () => undefined } as never, LINES, () => false, rng(3), undefined, all);
    const known = new Set(runs.tracks.flatMap((k) => k.signals.map((m) => `${m.x} ${m.z}`)));
    expect(all.filter((m) => !known.has(`${m[0]} ${m[1]}`)).length, 'nobody heeds').toBeLessThan(all.length * 0.08);
    for (const s of STATIONS) for (const k of runs.tracks) {
      const stop = k.line.stops.find((q) => q.name === s.name);
      if (!stop) continue;
      const long = s.levels[0]!.t[1]! - s.levels[0]!.t[0]!;
      const first = k.signals.find((m) => m.s > stop.s);
      const out = k.line.under![1]! - stop.s < 150;
      if (!out) expect(first && first.s - stop.s, `${k.line.ref} ${k.line.to} at ${s.name}`).toBeLessThan(long / 2 + 45);
    }
    // two lines on one track: the train of the one makes it red for the other
    const [a, b] = ['U75', 'U77'].map((ref) => runs.tracks.find((k) => k.line.ref === ref && k.signals.some((m) => Math.hypot(m.x + 5700, m.z + 7960) < 200))!) as [Track, Track];
    const both = a.signals.filter((m) => b.signals.some((o) => o.x === m.x && o.z === m.z));
    expect(both.length).toBeGreaterThan(5);
    for (const k of runs.tracks) k.runs = [];
    const m = both[2]!;
    const twin = b.signals.find((o) => o.x === m.x && o.z === m.z)!;
    expect([m.light(), twin.light()]).toEqual(['green', 'green']);
    const plan = a.plans[0]!;
    a.runs = [{ plan, t: plan.table.timeAt(m.s + 20), train: null }];
    expect([m.light(), twin.light()]).toEqual(['red', 'red']);
    const later = a.signals[a.signals.indexOf(m) + 1]!.s + 50 + plan.formation.kind.length + 10;
    a.runs[0]!.t = plan.table.timeAt(later);
    expect([m.light(), twin.light()]).toEqual(['green', 'green']);
  });

  it('pass each other above the ground too: the mirrors of one clear the side of the other', () => {
    const paths = LINES.map((l) => ({ l, path: new RailPath(l) }));
    /** Places every metre on all tracks, with the way the trains go. */
    const places = new Map<string, { x: number; z: number; y: number; dx: number; dz: number }[]>();
    for (const { path } of paths) for (let s = 60; s < path.length - 60; s += 1) {
      const [p, q] = [path.spot(s), path.spot(s + 1)];
      const k = `${Math.floor(p.x / 4)} ${Math.floor(p.z / 4)}`;
      places.set(k, [...(places.get(k) ?? []), { x: p.x, z: p.z, y: p.y!, dx: q.x - p.x, dz: q.z - p.z }]);
    }
    // where two become one track nobody passes
    const joins = [...places.values()].flatMap((list) => list.flatMap((a) => list.filter((b) => a.dx * b.dx + a.dz * b.dz < -0.9 && Math.abs(a.y - b.y) < 2 && Math.hypot(a.x - b.x, a.z - b.z) < 1.9).slice(0, 1)));
    let least = Infinity;
    const tight: string[] = [];
    for (const { l, path } of paths) for (let s = 60; s < path.length - 60; s += 2) {
      const [p, q] = [path.spot(s), path.spot(s + 1)];
      for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const o of places.get(`${Math.floor(p.x / 4) + i} ${Math.floor(p.z / 4) + j}`) ?? []) {
        const off = Math.abs((o.x - p.x) * o.dz - (o.z - p.z) * o.dx);
        const along = Math.abs((o.x - p.x) * o.dx + (o.z - p.z) * o.dz);
        if (along > 0.8 || off < 1.9 || off > 2.95 || o.dx * (q.x - p.x) + o.dz * (q.z - p.z) > -0.9 || Math.abs(o.y - p.y!) > 2) continue; // nearer: they join there
        if (joins.some((j) => Math.hypot(j.x - p.x, j.z - p.z) < 45)) continue;
        least = Math.min(least, off);
        if (off < 2.86) tight.push(`${l.ref} ${l.to} at ${s} (${p.x.toFixed(0)}, ${p.z.toFixed(0)}): ${off.toFixed(2)}`);
      }
    }
    expect(tight.slice(0, 8), `${tight.length}, least ${least}`).toEqual([]);
  });

  it('are run by coupled trains, and no street above holds them up', () => {
    const road = (id: string, line: number[]) => ({ id, class: 'residential', width: 6, line, bridge: false, tunnel: false }) as never;
    const l = LINES[0]!;
    const path = new RailPath(l);
    const [inner, outer] = [path.spot((l.under![0]! + l.under![1]!) / 2), path.spot(l.under![0]! - 400)];
    const graph = new RoadNetwork([road('a', [inner.x - 30, inner.z - 40, inner.x + 30, inner.z + 40]), road('b', [outer.x - 30, outer.z - 40, outer.x + 30, outer.z + 40])]) as unknown as RoadGraph;
    expect(trackMouths(graph, path)).toHaveLength(1);
    const runs = new RailRuns({ vehicles: [], enter: () => undefined } as never, LINES, () => true, rng(2));
    for (const k of runs.tracks) {
      expect(k.plans).toHaveLength(1);
      expect(k.runs.length).toBeGreaterThan(1);
      expect(k.plans[0]!.formation.kind.length).toBeGreaterThan(50);
    }
  });
});

describe('the way down', () => {
  /** A way over a floor that keeps off its walls and off the edges of platforms: points t, u. */
  function wayAcross(s: Station, floor: number, from: [number, number], to: [number, number]): [number, number][] {
    const STEP = 0.4;
    const walls = rooms(s).walls.filter((w) => (w.look === 'bed' && w.p.some((q) => Math.abs(q[1] - floor) < 0.05) && w.p.some((q) => q[1] < floor - 0.8)) || (w.p.some((q) => q[1] > floor + 0.3) && w.p.some((q) => q[1] < floor + 1.5) && Math.min(...w.p.map((q) => q[1])) < floor + 0.9 && Math.max(...w.p.map((q) => q[1])) > floor + 0.3));
    const level = rooms(s).floors.filter((f) => f.look !== 'cap' && f.p.every((q) => Math.abs(q[1] - floor) < 0.01));
    const lines2 = walls.map(({ p }) => [p[0]![0], p[0]![2], p[1]![0], p[1]![2]] as const);
    const key = (i: number, j: number): string => `${i} ${j}`;
    const taken = new Map<string, boolean>();
    const shut = (i: number, j: number): boolean => {
      const k = key(i, j);
      let v = taken.get(k);
      if (v === undefined) {
        const [t, u] = [i * STEP, j * STEP];
        v = !level.some((f) => t > f.p[0]![0] - 0.01 && t < f.p[2]![0] + 0.01 && u > f.p[0]![2] - 0.01 && u < f.p[1]![2] + 0.01) || lines2.some(([a, b, c, d]) => {
          const [dx, dz] = [c - a, d - b];
          const f = Math.max(0, Math.min(1, ((t - a) * dx + (u - b) * dz) / (dx * dx + dz * dz || 1)));
          return Math.hypot(a + dx * f - t, b + dz * f - u) < 0.45;
        });
        taken.set(k, v);
      }
      return v;
    };
    const [a, b] = [from, to].map(([t, u]) => [Math.round(t / STEP), Math.round(u / STEP)] as const) as [readonly [number, number], readonly [number, number]];
    const came = new Map<string, readonly [number, number] | null>([[key(...a), null]]);
    let front: (readonly [number, number])[] = [a];
    while (front.length && !came.has(key(...b))) {
      const next: typeof front = [];
      for (const [i, j] of front) for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const k = key(i + p, j + q);
        if (came.has(k) || Math.abs(i + p) > 400 || Math.abs(j + q) > 200 || (shut(i + p, j + q) && !(i + p === b[0] && j + q === b[1]))) continue;
        came.set(k, [i, j]);
        next.push([i + p, j + q]);
      }
      front = next;
    }
    const out: [number, number][] = [];
    for (let at: readonly [number, number] | null | undefined = came.has(key(...b)) ? b : undefined; at; at = came.get(key(...at))) out.unshift([at[0] * STEP, at[1] * STEP]);
    return out;
  }

  it.runIf(existsSync(`${WORLD}/manifest.json`))('leads from the street down every stair to every platform, and back', () => {
    const open = dig(null);
    const trouble: string[] = [];
    const tile = (x: number, z: number): string => `${Math.floor(x / 500)}_${Math.floor(z / 500)}`;
    for (const s of STATIONS) {
      const p = new Physics();
      const field = new HeightField();
      const raised = new RaisedGround();
      const read = (f: string): ArrayBuffer | null => {
        if (!existsSync(`${WORLD}/${f}`)) return null;
        const b = readFileSync(`${WORLD}/${f}`);
        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
      };
      const ids = new Set(s.entrances.flatMap((e) => [[-60, -60], [60, -60], [-60, 60], [60, 60]].map(([a, b]) => { const w = worldOf(s, e.post[0]!, e.post[1]!); return tile(w.x + a!, w.z + b!); })).concat(tile(s.x, s.z), (s.ways ?? []).flatMap(([t, u]) => [[-30, -30], [30, -30], [-30, 30], [30, 30]].map(([a, b]) => { const w = worldOf(s, t!, u!); return tile(w.x + a!, w.z + b!); }))));
      for (const id of ids) {
        const [ix, iz] = id.split('_').map(Number) as [number, number];
        const t: HeightTile = { x0: ix * 500, z0: iz * 500, size: 500, samples: 251, heights: new Float32Array(read(`tiles/${id}/height.bin`)!) };
        field.add(t);
        const holes = open.of(t.x0, t.z0, 500);
        const walls = read(`tiles/${id}/buildings_col.bin`);
        const street = read(`roads/${id}/collision.bin`);
        const road = street && cutTriangles(parseBuildingCollision(street), holes);
        const whole = walls && parseBuildingCollision(walls);
        const house = whole && open.clearWalls({ vertices: whole.vertices, indices: cutOutlines(whole.vertices, whole.indices, open.goneOf(t.x0, t.z0, 500)) }, t.x0, t.z0, 500);
        if (road) raised.add(road, id);
        p.addTile({ id, ...t, buildingVertices: house?.vertices ?? null, buildingIndices: house ? Uint32Array.from(house.indices) : null, openings: holes, ...(road && { streetVertices: road.vertices, streetIndices: Uint32Array.from(road.indices) }) });
      }
      p.openTile('under');
      p.addMesh('under', { ...floorsOf(s), kind: 'kerb' });
      p.addMesh('under', { ...wallsOf(s), kind: 'building' });
      p.addObjects('under', [], liftBoxes(s));
      p.step();
      const standAt = (x: number, z: number, from = Infinity): number | null => {
        const g = field.groundAt(x, z);
        if (g === null) return null;
        const hole = open.has(x, z);
        const top = raised.topAt(x, z, from + 2);
        const low = hole || from + 2 < g ? open.floors.topAt(x, z, from + 2) : null;
        return low !== null ? (hole ? Math.max(low, top ?? low) : low) : Math.max(g, top ?? g);
      };
      const walk = (label: string, line: [number, number][], height: number, begin?: number): void => {
        const at = (i: number): { x: number; z: number } => worldOf(s, ...line[i]!);
        const me = new Walker(p, standAt, () => field.bounds, at(0).x, at(0).z, 0);
        if (begin !== undefined) me.place(at(0).x, at(0).z, 0, begin);
        const go = (i: number, way: string): boolean => {
          let left = Math.hypot(at(i).x - me.curr.x, at(i).z - me.curr.z);
          const most = left * 80 + 200;
          for (let k = 0; k < most && left > 0.35; k++) {
            const [dx, dz] = [at(i).x - me.curr.x, at(i).z - me.curr.z];
            left = Math.hypot(dx, dz);
            me.fixedUpdate({ x: dx / left, z: dz / left, run: false, jump: false }, 1 / 60);
            p.step();
          }
          if (left > 0.36) trouble.push(`${s.name}, ${label}, ${way}: stuck before ${line[i]!.map((v) => v.toFixed(1))} at ${localOf(s, me.curr.x, me.curr.z).map((v) => v.toFixed(1))}, height ${me.curr.y.toFixed(2)}`);
          return left <= 0.36;
        };
        const start = me.curr.y;
        let fine = true;
        for (let i = 1; i < line.length && fine; i++) fine = go(i, 'down');
        if (fine && Math.abs(me.curr.y - height) > 0.1) trouble.push(`${s.name}, ${label}: below at ${me.curr.y.toFixed(2)}, not ${height.toFixed(2)}`);
        for (let i = line.length - 2; i >= 0 && fine; i--) fine = go(i, 'up');
        if (fine && Math.abs(me.curr.y - start) > 0.4) trouble.push(`${s.name}, ${label}: above at ${me.curr.y.toFixed(2)}, not ${start.toFixed(2)}`);
        me.setEnabled(false);
      };
      const point = (f: Station['stairs'][number], end: 'a' | 'b', beyond: number): [number, number] => {
        const way = Math.sign(f.b - f.a);
        const v = end === 'a' ? f.a - way * beyond : f.b + way * beyond;
        const m = f.m0 + (f.m1 - f.m0) * 0.3;
        return f.axis === 't' ? [v, m] : [m, v];
      };
      // from the street by a stair, or through a door on the level
      const into = [...s.stairs.filter((f) => f.street).map((f) => ({ line: [point(f, 'b', 1.6), point(f, 'b', -0.3), point(f, 'a', 0.4)], to: point(f, 'a', 0.8), low: f.low, half: f.half })),
        ...(s.ways ?? []).map(([t0, u0, , t1, u1]) => ({ line: [[t0!, u0!], [t1!, u1!]] as [number, number][], to: [t1!, u1!] as [number, number], low: s.floor, half: false }))];
      const inner = s.stairs.filter((f) => !f.street);
      const whole = inner.filter((f) => !f.half);
      expect(into.length, s.name).toBeGreaterThan(0);
      const down = whole.filter((g) => Math.abs(g.high - s.floor) < 0.01);
      const deeper = whole.filter((g) => !down.includes(g));
      expect(down.length + deeper.length, s.name).toBe(whole.length);
      const reached = new Set<Station['stairs'][number]>();
      for (const [i, f] of into.entries()) {
        if (f.half) {
          // by a landing and a second flight down to the hall
          const g = inner.filter((q) => q.half).map((q) => ({ q, across: wayAcross(s, f.low, f.to, point(q, 'b', 0.8)) })).find((w) => w.across.length);
          if (!g) {
            trouble.push(`${s.name}: no way on from the landing of stair ${i}`);
            continue;
          }
          reached.add(g.q);
          f.line.push(...g.across, point(g.q, 'b', 0.3), point(g.q, 'a', 0.4));
          f.to = point(g.q, 'a', 0.8);
        } else if (Math.abs(f.low - s.floor) > 0.01) {
          // straight down to a platform
          walk(`stairs ${i}`, [...f.line, f.to], f.low);
          continue;
        }
        const ways = down.map((g) => ({ g, across: wayAcross(s, s.floor, f.to, point(g, 'b', 1.2)) })).filter((w) => w.across.length);
        if (!ways.length) trouble.push(`${s.name}: no way down from stair ${i}`);
        // each stair at least once, not every pair
        for (const [k, { g, across }] of ways.entries()) {
          if (i % ways.length !== k && reached.has(g)) continue;
          reached.add(g);
          walk(`stairs ${i} and ${inner.indexOf(g)}`, [...f.line, ...across, point(g, 'b', 0.3), point(g, 'a', 1.5)], g.low);
        }
      }
      for (const g of [...down, ...inner.filter((f) => f.half)]) if (!reached.has(g)) trouble.push(`${s.name}: nobody comes to stair ${inner.indexOf(g)}`);
      // from the upper platforms down to the lower ones
      for (const g of deeper) {
        const from = down.map((f) => ({ f, across: wayAcross(s, f.low, point(f, 'a', 1.2), point(g, 'b', 1.2)) })).find((w) => w.across.length);
        if (!from) trouble.push(`${s.name}: no way to the lower stair ${inner.indexOf(g)}`);
        else walk(`lower stair ${inner.indexOf(g)}`, [...from.across, point(g, 'b', 0.3), point(g, 'a', 1.5)], g.low, g.high);
      }
      // every platform has a way up
      for (const l of s.levels) for (const f of l.platforms) expect(inner.some((g) => Math.abs(g.low - l.rail - EDGE) < 0.05 && (g.m0 + g.m1) / 2 > f.u[0]! && (g.m0 + g.m1) / 2 < f.u[1]!), `${s.name}: no stair from ${f.names}`).toBe(true);
      // the lifts: from every door to every other floor, out of the shaft and on his feet there
      for (const [i, lift] of s.lifts.entries()) for (const [a, from] of lift.doors.entries()) for (const [b, to] of lift.doors.entries()) {
        if (a === b) continue;
        const label = `${s.name}, lift ${i} from ${from} to ${to}`;
        let stood = false;
        for (const side of [1, -1] as const) {
          const { x, y, z } = before({ s, lift, door: a, side });
          const floor = standAt(x, z, y + 0.3);
          if (floor === null || Math.abs(floor - y) > 0.35) continue;
          const me = new Walker(p, standAt, () => field.bounds, x, z, 0);
          me.place(x, z, 0, y);
          p.step();
          if (!me.fits(x, z, y)) trouble.push(`${label}: no room before the door`);
          stood = true;
          const player = { mover: null, mode: 'foot', walker: me, cam: { yaw: 0, pitch: 0, distance: 5 } } as unknown as Player;
          let rows: MenuSpec | null = null;
          const lifts = new Lifts(player, { standAt, openList: (spec) => ((rows = spec), true), closeList: () => {} });
          const offer = lifts.action('E');
          if (!offer) trouble.push(`${label}: not offered`);
          offer?.run();
          if (rows) (rows as MenuSpec).rows().find((r) => r.id === `lift-${b}`)!.run!();
          let [steps, jump] = [0, 0];
          for (; lifts.state() && steps < 60 * 40; steps++) {
            const was = me.curr.y;
            lifts.tick(1 / 60);
            player.mover?.fixedUpdate(false, 1 / 60);
            if (!player.mover) me.fixedUpdate({ x: 0, z: 0, run: false, jump: false }, 1 / 60);
            p.step();
            jump = Math.max(jump, Math.abs(me.curr.y - was));
          }
          const [t] = localOf(s, me.curr.x, me.curr.z);
          if (steps >= 60 * 40) trouble.push(`${label}: never there`);
          if (Math.abs(me.curr.y - to) > 0.35 || Math.abs(Math.abs(t - lift.t) - BEFORE) > 0.3) trouble.push(`${label}: came out at ${me.curr.y.toFixed(2)}, ${(t - lift.t).toFixed(2)} from the shaft`);
          if (jump > 0.36) trouble.push(`${label}: jumps by ${jump.toFixed(2)}`);
          if (player.mover) trouble.push(`${label}: still in it`);
          me.setEnabled(false);
        }
        if (!stood) trouble.push(`${label}: nowhere to stand before it`);
      }
      p.free();
    }
    expect(trouble).toEqual([]);
  }, 300_000);

  it('has a floor under every seam: nobody falls out of a station between two slabs', () => {
    const { floors } = dig(null);
    const bare: string[] = [];
    let looked = 0;
    for (const s of STATIONS) for (const f of rooms(s).floors) if (f.look !== 'cap') for (let e = 0; e < 4; e++) for (let k = 0; k <= 7; k++) {
      const [a, b] = [f.p[e]!, f.p[(e + 1) % 4]!];
      const [t, y, u] = a.map((v, i) => v + ((b[i]! - v) * k) / 7) as P3;
      const { x, z } = worldOf(s, t, u);
      const top = floors.topAt(x, z, y + 0.02);
      looked++;
      if (top === null || top < y - 0.02) bare.push(`${s.name} ${t.toFixed(3)}, ${u.toFixed(3)}: ${top}, not ${y.toFixed(3)}`);
    }
    expect(looked).toBeGreaterThan(5000);
    expect(bare.slice(0, 5), `${bare.length} of ${looked}`).toEqual([]);
    forgetClearings();
  });

  it('is known as below the ground, where no car of the street is within reach', () => {
    const world = Object.assign(Object.create(World.prototype) as object, { openings: dig(null), field: { groundAt: () => 40 } }) as unknown as World;
    for (const s of STATIONS) for (const l of s.levels) for (const p of l.platforms) {
      const { x, z } = worldOf(s, l.t[0]! + 6, p.u[0]! + 1.1);
      expect(world.isBelow(x, z, l.rail + EDGE), s.name).toBe(true);
      expect(world.isBelow(x, z, 40), `${s.name}: in the street above`).toBe(false);
    }
    forgetClearings();
  });

  it('has no tree in it: nothing is planted anywhere in an opening', () => {
    forgetClearings();
    dig(null);
    let looked = 0;
    for (const h of STATIONS.flatMap((s) => s.holes.map(pairs))) for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
      const at = (q: 0 | 1): number => (h[0]![q] * (20 - i) + h[1]![q] * i) / 20 * (1 - j / 20) + ((h[3]![q] * (20 - i) + h[2]![q] * i) / 20) * (j / 20);
      expect(isCleared({ x: at(0), z: at(1) }), `${at(0)}, ${at(1)}`).toBe(true);
      looked++;
    }
    expect(looked).toBeGreaterThan(5000);
    // the birch the map has in the stair at Nordstraße
    expect(isCleared({ x: -6106.8, z: -9338.8 })).toBe(true);
    forgetClearings();
  });

  it.runIf(existsSync(`${WORLD}/manifest.json`))('is kept clear by the town: no lane leads over a stair, and no walker takes his way through one', () => {
    const ids = new Set(STATIONS.flatMap((s) => [-300, 0, 300].flatMap((a) => [-300, 0, 300].map((b) => `${Math.floor((s.x + a) / 500)}_${Math.floor((s.z + b) / 500)}`))));
    const tiles = [...ids].filter((id) => existsSync(`${WORLD}/tiles/${id}/data.json`)).map((id) => JSON.parse(readFileSync(`${WORLD}/tiles/${id}/data.json`, 'utf8')) as TileData);
    const net = new RoadNetwork(tiles.flatMap((t) => t.roads));
    const over = new Set<string>();
    let looked = 0;
    for (const e of new Lanes(net, { x0: -9000, x1: 0, z0: -12000, z1: 0 }).edges) if (e.deckA === null) for (const off of [e.right, e.left]) for (let d = 0; d <= e.len; d += 0.5) {
      const [x, z] = [e.ax + e.ux * d - e.uz * off, e.az + e.uz * d + e.ux * off];
      if (atWell(x, z, 12)) looked++;
      if (atWell(x, z, 0.95)) over.add(`${e.road.class} ${e.road.id} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
    expect([...over].slice(0, 12), `${over.size}`).toEqual([]);
    expect(looked).toBeGreaterThan(200); // streets do pass close by
    // the trams in the street
    let beside = Infinity;
    for (const l of (tramLines as unknown as { lines: RailLine[] }).lines) {
      const path = new RailPath(l);
      for (let s = 0; s < path.length; s += 1) for (let off = 0; off < Math.min(beside, 3); off += 0.1) { const p = path.spot(s); if (atWell(p.x, p.z, off)) beside = off; }
    }
    expect(beside).toBeGreaterThan(LOW.kind.width / 2 + 0.15); // half a tram and a hand's breadth
    // and the U cars with their mirrors, where they run in the street
    for (const l of LINES) {
      const path = new RailPath(l);
      for (let s = 0; s < path.length; s += 1) if (s < l.under![0]! || s > l.under![1]!) { const p = path.spot(s); expect(atWell(p.x, p.z, 1.7), `${l.ref} at ${s}`).toBe(false); }
    }
    const world = (forbidden: WayWorld['forbidden']): WayWorld => ({ route: net.route.bind(net), nearestRoad: net.nearestRoad.bind(net), roadSpots: net.roadSpots.bind(net), groundAt: () => 0, standAt: () => 0, free: () => true, onTrack: () => false, forbidden });
    const count = (forbidden: WayWorld['forbidden']): { ways: number; within: number } => {
      const [w, r, out] = [world(forbidden), rng(3), { ways: 0, within: 0 }];
      const wells = STATIONS.flatMap((s) => s.holes);
      for (let n = 0; n < 500; n++) {
        const h = wells[n % wells.length]!;
        const from = net.nearestRoad(h[0]! + (r() - 0.5) * 60, h[1]! + (r() - 0.5) * 60, { for: 'foot', maxDistance: 40 });
        if (!from) continue;
        const [b, q] = [r() * 2 * Math.PI, 60 + r() * 90];
        const way = makeWay(w, from, { x: from.x + Math.cos(b) * q, z: from.z + Math.sin(b) * q }, r() < 0.5 ? 1 : -1);
        if (!way) continue;
        out.ways++;
        for (let i = 0; i < way.n; i++) if (way.y[i]! < 0.5 && atWell(way.x[i]!, way.z[i]!, 0.2)) out.within++;
      }
      return out;
    };
    const [before, after] = [count(() => false), count((x, z) => atWell(x, z, 0.35))];
    console.log('ways of walkers near the stairs', before, after);
    expect(before.within).toBeGreaterThan(0);
    expect(after.within).toBe(0);
    expect(after.ways).toBeGreaterThan(before.ways * 0.5);
  }, 60_000);

  it.runIf(existsSync(`${WORLD}/manifest.json`))('lies under whole streets: ground over every room, and nothing of a house in it', () => {
    const heights = new HeightField();
    const trouble: string[] = [];
    const open = dig(null);
    const seen = new Set<string>();
    for (const c of chunks().values()) seen.add(`${Math.floor(c.x / 500)}_${Math.floor(c.z / 500)}`);
    const floors = open.floors;
    for (const id of seen) {
      const [ix, iz] = id.split('_').map(Number) as [number, number];
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const f = `${WORLD}/tiles/${ix + a!}_${iz + b!}/height.bin`;
        if (!existsSync(f) || heights.groundAt((ix + a! + 0.5) * 500, (iz + b! + 0.5) * 500) !== null) continue;
        const buf = readFileSync(f);
        heights.add({ x0: (ix + a!) * 500, z0: (iz + b!) * 500, size: 500, samples: 251, heights: new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)) });
      }
    }
    const holes = STATIONS.flatMap((s) => s.holes);
    for (const s of STATIONS) for (const { look, p } of rooms(s).ceilings) for (const [t, y, u] of p) {
      if (look === 'stair') continue;
      // inside a house, which is over it
      if (holes.some((h) => { const c = pairs(h).map(([a, b]) => localOf(s, a, b)); return [t, u].every((v, k) => v > Math.min(...c.map((q) => q[k]!)) - 0.05 && v < Math.max(...c.map((q) => q[k]!)) + 0.05); })) continue;
      if (atWell(worldOf(s, t, u).x, worldOf(s, t, u).z, 4)) continue; // the ground of the world sinks round the real stairs
      const { x, z } = worldOf(s, t, u);
      const g = heights.groundAt(x, z)!;
      if (g - y < 0.4) trouble.push(`${s.name}: ceiling ${(g - y).toFixed(2)} m under the street at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
    for (const c of chunks().values()) for (const q of c.panels) if (q.part === 'ceiling') {
      const [x, y, z] = [0, 1, 2].map((k) => q.p.reduce((n, v) => n + v[k]!, 0) / q.p.length) as [number, number, number];
      const g = heights.groundAt(x, z)!;
      const mouth = TUBES.mouths.some((m) => Math.hypot(m.x - x, m.z - z) < 12);
      if (!mouth && g - y < 0.25) trouble.push(`tube ${(g - y).toFixed(2)} m under the ground at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
    // points on the walls of all houses round the stations and tubes: none in the air down there
    let looked = 0;
    for (const id of seen) {
      const f = `${WORLD}/tiles/${id}/buildings_col.bin`;
      if (!existsSync(f)) continue;
      const buf = readFileSync(f);
      const whole = parseBuildingCollision(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
      const [ix, iz] = id.split('_').map(Number) as [number, number];
      const left = open.clearWalls({ vertices: whole.vertices, indices: cutOutlines(whole.vertices, whole.indices, open.goneOf(ix * 500, iz * 500, 500)) }, ix * 500, iz * 500, 500);
      const [v, index] = [left.vertices, left.indices];
      for (let k = 0; k < index.length; k += 3) {
        const [a, b, c] = [index[k]! * 3, index[k + 1]! * 3, index[k + 2]! * 3];
        for (const [i, j] of [[1 / 3, 1 / 3], [0.05, 0.05], [0.9, 0.05], [0.05, 0.9], [0.5, 0.02], [0.02, 0.5], [0.48, 0.48]] as const) {
          const [x, y, z] = [0, 1, 2].map((q) => v[a + q]! * (1 - i - j) + v[b + q]! * i + v[c + q]! * j) as [number, number, number];
          // the map's own walls beside a ramp end in the frame of its mouth, a hand before the side of the tube
          if (TUBES.mouths.some((m) => Math.hypot(m.x - x, m.z - z) < 4.5 && Math.abs((x - m.x) * m.dz - (z - m.z) * m.dx) > 1.7)) continue;
          const g = heights.groundAt(x, z);
          if (g === null || y > g - 0.3 || (v[a]! === v[b]! && v[b]! === v[c]!)) continue;
          looked++;
          const floor = floors.topAt(x, z, y);
          if (floor === null) continue;
          const lid = Math.min(...STATIONS.flatMap((s) => {
            const [t, u] = localOf(s, x, z);
            return rooms(s).ceilings.filter((o) => t > Math.min(...o.p.map((q) => q[0])) && t < Math.max(...o.p.map((q) => q[0])) && u > Math.min(...o.p.map((q) => q[2])) && u < Math.max(...o.p.map((q) => q[2])) && o.p[0]![1] > floor).map((o) => o.p[0]![1]);
          }), floor + 4.8);
          if (y < lid - 0.02 && !holes.some((h) => inside([[h[0]!, h[1]!], [h[2]!, h[3]!], [h[4]!, h[5]!], [h[6]!, h[7]!]], x, z))) trouble.push(`house at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)} hangs over the floor at ${floor.toFixed(1)}`);
        }
      }
    }
    expect(looked).toBeGreaterThan(1000);
    expect(trouble.slice(0, 8), `${trouble.length}`).toEqual([]);
    expect(keepFree().every((k) => Object.values(k).every(Number.isFinite))).toBe(true);
  }, 300_000);
});
