// Where a tram or bus stops on a street that a race course uses, a field gets past: room beside it on
// one side all along, and no road of the course closed by it.
import { expect, it } from 'vitest';
import courses from '@region/content/races/candidates.json';
import { Line, type LinePoint } from '../../src/game/street/races/line';
import { SignalPlan, type SignalPost } from '../../src/signals/plan';
import { Aside } from '../../src/traffic/aside';
import { Bus, LONG_BUS } from '../../src/traffic/bus';
import { Lanes, type RoadGraph } from '../../src/traffic/lanes';
import busData from '@region/content/traffic/lines.json';
import { trackLights } from '../../src/traffic/rails/lights';
import railData from '@region/content/traffic/rails/lines.json';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { LOW, Train } from '../../src/traffic/rails/train';
import { servicePath, type LineData } from '../../src/traffic/service';
import type { Box } from '../../src/traffic/sim';
import { loadTown } from './town';

/** A racer is 1.9 m wide; this is him and some air. */
const ROOM = 2.6;
/** Metres from kerb to kerb that a bus and a racer beside it need: in a narrower street nobody gets past, wherever the bus stops. */
const WIDE = 5.6;

/** Metres free beside the bodies, on the better side; null = the course does not come by here. */
function roomBeside(line: Line, boxes: readonly Box[]): number | null {
  let [left, right, by] = [Infinity, Infinity, false];
  for (const b of boxes) {
    const [fx, fz] = [-Math.sin(b.heading), -Math.cos(b.heading)];
    const near = line.points.filter((q) => Math.hypot(q.x - b.x, q.z - b.z) < b.halfLength + q.half + 3 && (q.y == null || Math.abs(q.y - b.y) < 3));
    for (let u = -b.halfLength; u <= b.halfLength; u += 0.5) for (const w of [-b.halfWidth, b.halfWidth]) {
      const [x, z] = [b.x + fx * u - fz * w, b.z + fz * u + fx * w];
      const across = (q: LinePoint): number => (z - q.z) * q.ux - (x - q.x) * q.uz;
      for (const q of near) {
        if (Math.abs((x - q.x) * q.ux + (z - q.z) * q.uz) > 1.6 || Math.abs(across(q)) > q.half) continue;
        by = true;
        left = Math.min(left, across(q) + q.half + 0.2);
        right = Math.min(right, q.half + 0.2 - across(q));
      }
    }
  }
  return by ? Math.max(left, right) : null;
}

it('a tram or bus at a stop or a red light leaves room for a race', { timeout: 300_000 }, () => {
  const town = loadTown();
  const { net, standAt } = town;
  const { bounds } = town.world.manifest;
  const inside = (p: { x: number; z: number }, by = 30): boolean => p.x > bounds.x0 + by && p.x < bounds.x1 - by && p.z > bounds.z0 + by && p.z < bounds.z1 - by && standAt(p.x, p.z) !== null;
  const plan = new SignalPlan(net, town.tiles.flatMap((t) => t.points ?? []).filter((p) => p.kind === 'traffic_signal') as unknown as SignalPost[]);
  const trams = (railData.lines as RailLine[]).filter((l) => l.kind === 'tram').map((l) => ({ l, path: new RailPath(l) }));
  const lanes = new Lanes(net, bounds);
  const places: { what: string; boxes: Box[] }[] = trams.flatMap(({ l, path }) => {
    const at = [...l.stops.map((q) => [q.name, q.s + LOW.kind.length / 2] as const), ...trackLights(plan, net as unknown as RoadGraph, path).map((q) => ['red light', q.s] as const)];
    return at.filter(([, s]) => s > LOW.kind.length && s < path.length - 2).map(([name, s]) => ({ what: `701 to ${l.to}, ${name}`, boxes: new Train(l, LOW, path, s, { line: '', stops: [] }).boxes() }));
  });
  for (const l of (busData.lines as LineData[]).filter((q) => q.mode === 'bus')) {
    const way = servicePath(l, lanes, trams.map((t) => t.path))!;
    const aside = new Aside(way.path, () => true, () => true, way.service.stops);
    aside.update(0, Infinity);
    const bus = new Bus(LONG_BUS, way.path, way.service);
    bus.place(0, standAt);
    for (const stop of way.service.stops) {
      for (; bus.s + bus.nose < stop.s; bus.s += 0.5, bus.place(0.5, standAt)) aside.update(bus.s + bus.nose, Infinity);
      places.push({ what: `730 to ${l.to}, stop at ${bus.x.toFixed(0)}, ${bus.z.toFixed(0)}`, boxes: bus.boxes().map((b) => ({ ...b })) });
    }
  }
  const met: string[] = [];
  for (const c of courses) {
    // in a small world only the stretches between two places of the course that lie in it
    const round = c.kind === 'circuit' ? [...c.via, c.via[0]!] : c.via;
    const corners = round.slice(1).flatMap((b, i) => {
      const [from, to] = [{ x: round[i]![0]!, z: round[i]![1]! }, { x: b[0]!, z: b[1]! }];
      return inside(from) && inside(to) ? [net.route(from, to, { for: 'car' }).points.map((p) => ({ x: p.x, z: p.z, y: p.y }))] : [];
    });
    const lines = corners.filter((k) => k.length > 1).map((k) => new Line(k, false, (x, z) => Math.max(2.4, (net.nearestRoad(x, z, { for: 'car', maxDistance: 15 })?.width ?? 6) / 2 - 0.2)));
    for (const { what, boxes } of places) {
      if (!boxes.some((b) => inside(b))) continue;
      const rooms = lines.flatMap((l) => roomBeside(l, boxes) ?? []);
      if (!rooms.length) continue;
      const room = Math.min(...rooms);
      const narrow = boxes.some((b) => (net.nearestRoad(b.x, b.z, { for: 'car', maxDistance: 15 })?.width ?? 0) < WIDE);
      met.push(`${c.id}, ${what}: ${room.toFixed(1)} m${narrow ? ', a narrow street' : ''}`);
      if (!narrow) expect.soft(room, `${c.id}, ${what}`).toBeGreaterThan(ROOM);
    }
  }
  console.log(met.join('\n'));
  expect(met.length).toBeGreaterThan(0);
});
