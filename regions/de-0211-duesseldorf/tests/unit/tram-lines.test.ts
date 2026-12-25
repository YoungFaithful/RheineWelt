// The trams of the north (content/traffic/tram-lines.json of the region): every line can be driven from end to end, at every stop, with
// others behind it and coming towards it.
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Lanes } from '../../../../src/traffic/lanes';
import { gapBetween } from '../../../../src/traffic/bodies';
import { RailPath, type RailLine } from '../../../../src/traffic/rails/path';
import { EVERY } from '../../../../src/traffic/rails/runs';
import { SharedTracks } from '../../../../src/traffic/rails/shared';
import { Train, formationsOf } from '../../../../src/traffic/rails/train';
import { TrafficSim } from '../../../../src/traffic/sim';
import data from '@region/content/traffic/tram-lines.json';
import { rng } from '../../../../tests/unit/helpers';

const LINES = data.lines as RailLine[];

/** How long all lines together send trams; MINUTES=10 for a quick look. */
const MINUTES = Number(process.env.MINUTES ?? 30);

describe('tram-lines.json', () => {
  it('has both directions, stops in order and smooth heights', () => {
    expect(data.credit).toContain('OpenStreetMap');
    expect(LINES.length % 2).toBe(0);
    for (const l of LINES) {
      const path = new RailPath(l);
      expect(l.line.length).toBe(l.speed.length * 3);
      const at = l.stops.map((s) => s.s);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(at[at.length - 1]).toBeLessThan(path.length);
      let steepest = 0;
      const [p, q] = [{ x: 0, z: 0, y: 0 as number | null }, { x: 0, z: 0, y: 0 as number | null }];
      for (let s = 0; s < path.length - 10; s += 5) {
        path.at(s, p);
        path.at(s + 10, q);
        steepest = Math.max(steepest, Math.abs(q.y! - p.y!) / 10);
      }
      expect(steepest, `${l.ref} ${l.to}`).toBeLessThan(0.09); // 8.7 % where the 707 goes through a dip of the ground at -8256, -7007
    }
  });

  it('every tram gets from one end to the other and stops everywhere, one every few minutes each way', { timeout: 600_000 }, () => {
    for (const ref of new Set(LINES.map((l) => l.ref))) {
      const lanes = new Lanes({ segments: [], nodes: [] } as unknown as ConstructorParameters<typeof Lanes>[0], { x0: -2e4, x1: 2e4, z0: -2e4, z1: 2e4 });
      const sim = new TrafficSim(lanes, [], () => 0, new Set(), rng(1));
      const env = { x: 0, z: 0, budget: 0, people: [], bodies: [], sees: () => false };
      const [formation, dt] = [formationsOf(LINES[0]!)[0]!, 0.05];
      const both = LINES.filter((l) => l.ref === ref).map((line) => {
        const path = new RailPath(line);
        const stops = line.stops.map((p) => ({ s: Math.min(path.length - 2, Math.max(formation.kind.length + 2, p.s + formation.kind.length / 2)), stay: formation.stay }));
        return { line, path, stops, stood: new Map<Train, number>(), done: 0 };
      });
      const tracks = new SharedTracks(both.map((b) => b.path)); // the 704 has a single track
      let longest = 0;
      let where = '';
      for (let step = 0; step * dt < 5400; step++) { // the 706 alone takes over half an hour
        if (step * dt < 1800 && step % Math.round(EVERY.tram / dt) === 0) for (const b of both) {
          const t = new Train(b.line, formation, b.path, formation.kind.length + 1, { line: ref, to: b.line.to, stops: b.stops.map((q) => ({ ...q })) });
          t.gate = tracks.gate.bind(tracks);
          b.stood.set(t, 0);
          sim.enter(t);
        }
        const before = new Map(sim.vehicles.map((v) => [v, v.staying]));
        sim.step(dt, env);
        for (const b of both) for (const [t, n] of b.stood) {
          if ((before.get(t) ?? 0) <= 0 && t.staying > 0) b.stood.set(t, n + 1);
          if (t.waited > longest) [longest, where] = [t.waited, `${t.x.toFixed(0)}, ${t.z.toFixed(0)}`];
          if (t.path.length - t.end < 3 && t.staying <= 0 && !t.service!.stops.length && sim.vehicles.includes(t)) {
            sim.vehicles.splice(sim.vehicles.indexOf(t), 1);
            b.done++;
            expect(b.stood.get(t), `${ref} to ${b.line.to}`).toBe(b.stops.length);
          }
        }
        if (step * dt > 1800 && !sim.vehicles.length) break;
      }
      for (const b of both) expect(b.done, `${ref} to ${b.line.to}`).toBe(b.stood.size);
      expect(longest, `${ref} waited at ${where}`).toBeLessThan(30);
    }
  });

  it('all lines at once for half an hour: every tram gets to the other end, none waits long or touches another', { timeout: 600_000 }, () => {
    const lanes = new Lanes({ segments: [], nodes: [] } as unknown as ConstructorParameters<typeof Lanes>[0], { x0: -2e4, x1: 2e4, z0: -2e4, z1: 2e4 });
    const sim = new TrafficSim(lanes, [], () => 0, new Set(), rng(1));
    const env = { x: 0, z: 0, budget: 0, people: [], bodies: [], sees: () => false };
    const dt = 0.05;
    const paths = LINES.map((l) => new RailPath(l));
    const tracks = new SharedTracks(paths);
    const lines = LINES.map((line, i) => {
      const formation = formationsOf(line)[0]!;
      const path = paths[i]!;
      const stops = line.stops.map((p) => ({ s: Math.min(path.length - 2, Math.max(formation.kind.length + 2, p.s + formation.kind.length / 2)), stay: formation.stay }));
      return { line, path, formation, stops, due: 0, came: 0, done: 0 };
    });
    let [longest, where, nearest, touch, most] = [0, '', Infinity, '', 0];
    const spot = (t: Train): string => `${t.service!.line} to ${t.service!.to} at ${t.x.toFixed(0)}, ${t.z.toFixed(0)}`;
    for (let step = 0; step * dt < 9000; step++) {
      // the lines begin one after the other, as in the timetable
      if (step * dt < MINUTES * 60) lines.forEach((l, i) => {
        if ((step - i * Math.round(23 / dt)) % Math.round(EVERY.tram / dt) === 0 && step * dt >= i * 23) l.due++;
        if (!l.due || step % 20) return;
        const t = new Train(l.line, l.formation, l.path, l.formation.kind.length + 1, { line: l.line.ref, to: l.line.to, stops: l.stops.map((q) => ({ ...q })) });
        t.gate = tracks.gate.bind(tracks);
        if (sim.vehicles.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < 90)) return; // it would not appear there either
        l.due--;
        l.came++;
        sim.enter(t);
      });
      sim.step(dt, env);
      most = Math.max(most, sim.vehicles.length);
      for (const t of [...sim.vehicles] as Train[]) {
        if (t.waited > longest) [longest, where] = [t.waited, spot(t)];
        if (t.path.length - t.end >= 3) continue;
        sim.leave(t);
        lines.find((l) => l.path === t.path)!.done++;
      }
      if (step % 10 === 0) sim.vehicles.forEach((a, i) => {
        for (const b of sim.vehicles.slice(i + 1)) {
          if (Math.hypot(a.x - b.x, a.z - b.z) > 90) continue;
          const gap = Math.min(...a.boxes().flatMap((p) => b.boxes().map((q) => gapBetween(p, q))));
          if (gap < nearest) [nearest, touch] = [gap, `${spot(a as Train)} and ${spot(b as Train)}`];
        }
      });
      if (step * dt > MINUTES * 60 && !sim.vehicles.length) break;
    }
    if (process.env.OUT) appendFileSync(process.env.OUT, `${JSON.stringify({ came: lines.map((l) => [l.line.ref, l.line.to, l.came, l.done]), longest, where, nearest, touch, most, left: (sim.vehicles as Train[]).map((t) => [spot(t), t.reason, Math.round(t.waited)]) })}\n`);
    expect(most).toBeGreaterThan(20);
    for (const l of lines) expect([l.came > 0, l.done], `${l.line.ref} to ${l.line.to}`).toEqual([true, l.came]);
    expect(nearest, touch).toBeGreaterThan(0);
    expect(longest, where).toBeLessThan(90);
  });
});
