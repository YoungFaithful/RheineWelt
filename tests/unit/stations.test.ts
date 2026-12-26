// Platforms of the railway stations: clear of the trains, level with their floors, solid, and furnished on the surface only.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import data from '@region/content/traffic/rails/lines.json';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { RaisedGround } from '../../src/world/raised';
import { buildPlatform } from '../../src/world/stations/build';
import { ramps, solids, STATIONS, surface, topAt, worldOf, type Platform } from '../../src/world/stations/plan';

const S6 = (data.lines as unknown as RailLine[]).filter((l) => l.kind === 'sbahn').map((l) => new RailPath(l));
const all = STATIONS.flatMap((s) => s.platforms.map((p) => ({ s, p })));
/** Nearest point of the S-Bahn tracks: metres away, and its height. */
const track = (x: number, z: number): { d: number; y: number } => {
  let best = { d: Infinity, y: 0 };
  for (const { line } of S6) {
    const l = line.line;
    for (let i = 3; i < l.length; i += 3) {
      const [ax, ay, az, bx, by, bz] = l.slice(i - 3, i + 3) as [number, number, number, number, number, number];
      if (Math.abs(ax - x) > 60 || Math.abs(az - z) > 60) continue;
      const n = (bx - ax) ** 2 + (bz - az) ** 2;
      const u = n ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / n)) : 0;
      const d = Math.hypot(x - ax - (bx - ax) * u, z - az - (bz - az) * u);
      if (d < best.d) best = { d, y: ay + (by - ay) * u };
    }
  }
  return best;
};
const edgePoints = (p: Platform): { t: number; u: number }[] => p.edges.flatMap(({ line }) => Array.from({ length: line.length / 2 }, (_, i) => ({ t: line[i * 2]!, u: line[i * 2 + 1]! })));

describe('stations', () => {
  it('every stop of the S6 has a platform, but the main station', () => {
    const names = new Set(S6.flatMap((p) => p.line.stops.map((s) => s.name)));
    expect(STATIONS.filter((s) => s.platforms.length).map((s) => s.name).sort()).toEqual([...names].filter((n) => n !== 'Düsseldorf Hauptbahnhof').sort());
  });

  it('a platform stands clear of the trains and at the mapped height above the rail', () => {
    for (const { s, p } of all) {
      for (const q of edgePoints(p)) {
        const w = worldOf(p, q.t, q.u);
        const r = track(w.x, w.z);
        expect(r.d, `${s.name} ${p.id} at ${q.t}`).toBeGreaterThan(1.6);
        if (r.d > 2.6) continue;
        expect(topAt(p, q.t) - r.y, `${s.name} ${p.id} at ${q.t}`).toBeGreaterThan(p.height - 0.15);
        expect(topAt(p, q.t) - r.y, `${s.name} ${p.id} at ${q.t}`).toBeLessThan(p.height + 0.3);
      }
    }
  });

  it('the surface is whole, looks up and carries him', () => {
    for (const { s, p } of all) {
      const raised = new RaisedGround();
      raised.add(solids(p).ground, 'x');
      for (const [a, b, c] of [...surface(p), ...ramps(p).top]) {
        const v = [a, b, c].map(([t, y, u]) => new THREE.Vector3(u, y, -t));
        expect(v[1]!.clone().sub(v[0]!).cross(v[2]!.clone().sub(v[0]!)).y, p.id).toBeGreaterThanOrEqual(-1e-6);
      }
      for (const [kind, t, u] of p.items) {
        const w = worldOf(p, t, u);
        expect(raised.topAt(w.x, w.z), `${s.name} ${kind}`).toBeCloseTo(topAt(p, t), 1);
      }
    }
  });

  it('no ramp is steeper than one in six, and the first stations a player sees have one', () => {
    for (const { s, p } of all) for (const [t, , , , long, foot] of p.ramps) expect(Math.abs(topAt(p, t) - foot) / long, s.name).toBeLessThan(1 / 6);
    for (const name of ['Düsseldorf-Benrath', 'Düsseldorf-Garath', 'Düsseldorf-Hellerhof']) {
      expect(all.some(({ s, p }) => s.name === name && p.ramps.length > 0), name).toBe(true);
    }
  });

  it('is built from few triangles', () => {
    for (const { s, p } of all) {
      const b = buildPlatform(p, s.name);
      const n = (b.body.getAttribute('position').count + b.ground.getAttribute('position').count) / 3;
      expect(n, s.name).toBeLessThan(9000);
      expect(b.halos.every(Number.isFinite)).toBe(true);
    }
  });
});
