// The overhead line of the railway: which tracks have one, what holds it, and that it hangs over its track and under bridges.
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RailLine } from '../../src/core/types';
import { Site, type SiteTile } from '../../src/world/dressing/site';
import { Surface, SurfaceMap } from '../../src/world/dressing/surface-map';
import { mastShape } from '../../src/world/rail-wires/look';
import { RAIL_MAST, RAIL_MASTS, TALL_RAIL_MAST, isRailMast, withRailMasts } from '../../src/world/rail-wires/mast-model';
import { CONTACT, block, planRailWires, wiredIn } from '../../src/world/rail-wires/plan';
import { RingIndex } from '../../src/world/lines';
import { Beams } from '../../src/world/tram-wires/beams';
import { Tracks, runsOf } from '../../src/world/tram-wires/tracks';
import { full, wireTiles } from './wire-tiles';

const rail = (id: string, line: number[], more: Partial<RailLine> = {}): RailLine => ({ id, class: 'rail', width: 3, electrified: 'contact_line', line, ...more });
const plan = (rails: RailLine[], beams: Beams | null = null, more: Partial<SiteTile> = {}): ReturnType<typeof planRailWires> => {
  const tiles: SiteTile[] = [{ id: '0_0', points: [], invented: [], barriers: [], roads: [], buildings: [], trees: [], shrubs: [], rails, ...more }];
  const site = new Site(tiles, [], new SurfaceMap({ x0: 0, x1: 500, z0: 0, z1: 500 }), () => 40);
  site.beams = beams;
  return planRailWires(site, tiles, [], { x0: 0, z0: 0, x1: 500, z1: 500 });
};
const pieces = (w: number[], half: number): number[][] => Array.from({ length: w.length / 7 }, (_, i) => w.slice(i * 7, i * 7 + 7)).filter((p) => p[6] === half);
const parallel = (n: number, apart = 4.5): RailLine[] => Array.from({ length: n }, (_, i) => rail(`t${i}`, [0, 100 + i * apart, 500, 100 + i * apart]));

describe('which railway tracks have a wire', () => {
  it('those the map calls electrified; sidings and harbour tracks without the tag stay bare', () => {
    const l = [0, 0, 50, 0];
    const lines = [rail('a', l), rail('b', l, { electrified: 'no' }), rail('c', l, { electrified: undefined, service: 'siding' }), rail('d', l, { tunnel: true }), rail('e', l, { class: 'tram' }), rail('f', l, { electrified: 'rail' })];
    expect(lines.filter(wiredIn([{ rails: lines }])).map((r) => r.id)).toEqual(['a']);
  });
  it('and a running line whose tag is missing between two that have it', () => {
    const gap = rail('gap', [50, 0, 80, 0], { electrified: undefined });
    const end = rail('end', [120, 0, 150, 0], { electrified: undefined });
    const lines = [rail('a', [0, 0, 50, 0]), gap, rail('b', [80, 0, 120, 0]), end];
    expect(lines.filter(wiredIn([{ rails: lines }])).map((r) => r.id)).toEqual(['a', 'gap', 'b']);
  });
});

describe('what holds the wires', () => {
  it('one track: single arms; two: a mast on each side; none nearer to a track than a train needs', () => {
    const one = plan(parallel(1));
    expect(one.stats).toMatchObject({ arms: 8, beam: 0, field: 0, none: 0 });
    expect(one.masts).toHaveLength(8);
    const two = plan(parallel(2));
    expect(two.stats).toMatchObject({ arms: 8, none: 0 });
    expect(two.masts).toHaveLength(16);
    for (const m of two.masts) expect(Math.min(Math.abs(m.z - 100), Math.abs(m.z - 104.5))).toBeGreaterThanOrEqual(2.3);
  });
  it('with no room on one side, one mast with a beam over both', () => {
    const wall = { ring: [0, 85, 500, 85, 500, 98.5, 0, 98.5], h: 6 };
    const w = plan(parallel(2), null, { buildings: [wall] });
    expect(w.stats).toMatchObject({ beam: 8, none: 0 });
    expect(w.masts.every((m) => m.z > 104.5)).toBe(true);
  });
  it('a field of tracks: wires across them all between two tall masts', () => {
    const w = plan(parallel(6));
    expect(w.stats).toMatchObject({ field: 8, none: 0 });
    expect(w.masts).toHaveLength(16);
    expect(w.masts.every((m) => m.model === TALL_RAIL_MAST && (m.z < 100 || m.z > 122.5))).toBe(true);
  });
  it('a field too wide for one span is parted where a mast has room', () => {
    const t = [0, 4.5, 9, 13.5, 19, 23.5, 28, 32.5, 37, 41.5].map((x) => ({ t: x }));
    expect(block(t).map((o) => o.t)).toEqual([0, 4.5, 9, 13.5]);
    expect(block(t.map((o) => ({ t: o.t - 23.5 })))).toHaveLength(6);
  });
});

describe('the wires', () => {
  it('hang over the track, a little to the left and to the right in turn, the carrying wire above', () => {
    const w = plan(parallel(1));
    const run = pieces(w.wires, 0.007);
    const contact = run.filter((p) => Math.abs(p[1]! - (40 + CONTACT)) < 1e-6 && Math.abs(p[4]! - (40 + CONTACT)) < 1e-6);
    const z = contact.flatMap((p) => [p[2]!, p[5]!]);
    expect(Math.max(...z)).toBeCloseTo(100.25, 5);
    expect(Math.min(...z)).toBeCloseTo(99.75, 5);
    expect(contact.reduce((n, p) => n + Math.abs(p[3]! - p[0]!), 0)).toBeCloseTo(500, 3);
    const carry = run.filter((p) => !contact.includes(p)).flatMap((p) => [p[1]!, p[4]!]);
    expect(Math.min(...carry)).toBeGreaterThan(40 + CONTACT + 0.5);
    expect(Math.max(...carry)).toBeCloseTo(40 + CONTACT + 1.6, 5);
  });
  it('come down before a bridge and go on under it, without a mast there', () => {
    const slab = new Beams([Float32Array.from([240, 80, 260, 80, 260, 120, 45.6, 45.6, 45.6, 240, 80, 260, 120, 240, 120, 45.6, 45.6, 45.6])]);
    const w = plan(parallel(1), slab);
    const over = pieces(w.wires, 0.007).filter((p) => Math.max(p[0]!, p[3]!) > 240 && Math.min(p[0]!, p[3]!) < 260);
    expect(over.length).toBeGreaterThan(1);
    // a piece may reach out from under the bridge: only what lies under it counts
    for (const p of over) for (const [x, y] of [[p[0]!, p[1]!], [p[3]!, p[4]!]] as const) if (x >= 240 && x <= 260) expect(y).toBeLessThan(45.6);
    expect(w.masts.some((m) => m.x > 239 && m.x < 261)).toBe(false);
  });
  it('one bridge too low for a wire costs it only there', () => {
    const low = new Beams([Float32Array.from([240, 80, 260, 80, 260, 120, 44.5, 44.5, 44.5, 240, 80, 260, 120, 240, 120, 44.5, 44.5, 44.5])]);
    const w = plan(parallel(1), low);
    expect(pieces(w.wires, 0.007).reduce((n, p) => n + Math.abs(p[3]! - p[0]!), 0) / 2).toBeGreaterThan(465);
    expect(w.masts.length).toBeGreaterThan(6);
  });
  it('stop at a hall', () => {
    const w = plan(parallel(1), null, { buildings: [{ ring: [200, 90, 300, 90, 300, 110, 200, 110], h: 8 }] as SiteTile['buildings'] });
    expect(pieces(w.wires, 0.007).some((p) => p[0]! > 205 && p[3]! < 295 && p[0]! < 295)).toBe(false);
  });
});

it('the masts are models of the kit, as many triangles as they say', () => {
  const kit = withRailMasts({ models: {}, decals: {}, lamps: {} }, true).models;
  for (const name of [RAIL_MAST, TALL_RAIL_MAST]) for (const level of ['near', 'far'] as const) {
    const g = mastShape(RAIL_MASTS[name]!, level === 'near', [0, 0]);
    expect(g.getAttribute('position').count / 3).toBe(kit[name]!.tris[level]);
    expect(g.boundingBox!.max.y).toBeCloseTo(RAIL_MASTS[name]!.high, 5);
  }
});

// RAILS="1_-2 2_-1" for other tiles, OUT=file for the report
describe.skipIf(!full)('the railway of real tiles', () => {
  const { layers, surfaces, planner, bridges } = wireTiles({ railWires: true });

  it('meets at the border, and stands and hangs clear', async () => {
    const wrong: string[] = [];
    const report: Record<string, unknown> = {};
    const parts = [];
    for (const id of (process.env.RAILS ?? '1_-2').split(' ')) {
      const { part, ms } = await planner.plan(id);
      const masts = part.objects.filter((o) => isRailMast(o.model));
      parts.push({ id, masts, wires: part.wires ?? new Float32Array() });
      report[id] = { ms: Math.round(ms), masts: masts.length, tall: masts.filter((o) => o.model === TALL_RAIL_MAST).length, pieces: (part.wires?.length ?? 0) / 7 };
    }
    const all = [...layers.values()];
    const beams = bridges();
    const tracks = new Tracks(all.flatMap((t) => runsOf(t.id, t.rails ?? [], { wired: (r) => !r.tunnel, apart: 60, least: 27, aside: 0.45 })));
    // how much of the electrified track has its contact wire
    const wired = wiredIn(all);
    for (const { id, wires: w } of parts) {
      const long = runsOf(id, layers.get(id)!.rails ?? [], { wired, apart: 60, least: 27, aside: 0.45 }).reduce((n, r) => n + r.long, 0);
      let there = 0;
      for (let i = 0; i < w.length; i += 7) if (Math.abs(w[i + 6]! - 0.007) < 1e-4) there += Math.hypot(w[i + 3]! - w[i]!, w[i + 5]! - w[i + 2]!) / 2;
      Object.assign(report[id] as object, { track: Math.round(long), covered: Math.round((100 * there) / long) });
    }
    const halls = new RingIndex(all.flatMap((t) => t.buildings.filter((b) => (b.h ?? 0) >= 4.5).map((b) => b.ring)));
    const masts = parts.flatMap((p) => p.masts);
    for (const o of masts) {
      const at = `${o.x.toFixed(1)},${o.z.toFixed(1)}`;
      const on = surfaces.get(`${Math.floor(o.x / 500)}_${Math.floor(o.z / 500)}`)?.at(o.x, o.z) ?? Surface.none;
      const deck = beams.over(o.x, o.z, o.y - 3) < o.y + 0.3; // it stands on a bridge, over the street
      if (!deck && (on === Surface.lane || on === Surface.drive)) wrong.push(`mast on a carriageway ${at}`);
      if (tracks.away(o.x, o.z, 3) < 2.25) wrong.push(`mast on a track ${at}`);
      if (halls.has(o.x, o.z)) wrong.push(`mast in a house ${at}`);
      if (beams.over(o.x, o.z, o.y + 1) < o.y + RAIL_MASTS[o.model]!.high) wrong.push(`mast through a bridge ${at}`);
      if (masts.some((q) => q !== o && Math.hypot(q.x - o.x, q.z - o.z) < 1.5)) wrong.push(`two masts ${at}`);
    }
    const ends = new Map<string, number[]>();
    for (const { wires: w } of parts) for (let i = 0; i < w.length; i += 7) {
      const [ax, ay, az, bx, by, bz, half] = [...w.slice(i, i + 7)] as [number, number, number, number, number, number, number];
      if (![ax, ay, az, bx, by, bz].every(Number.isFinite)) wrong.push('no number');
      const long = Math.hypot(bx - ax, bz - az);
      for (let d = 1; d < long - 1; d += 0.5) {
        const [x, y, z] = [ax + ((bx - ax) * d) / long, ay + ((by - ay) * d) / long, az + ((bz - az) * d) / long];
        const beam = beams.over(x, z, y - 1.8);
        if (beam < y - 0.05) wrong.push(`wire through a bridge ${x.toFixed(1)},${z.toFixed(1)}: ${y.toFixed(1)}, the beam ${beam.toFixed(1)}`);
        else if (halls.has(x, z)) wrong.push(`wire through a house ${x.toFixed(1)},${z.toFixed(1)}`);
        else continue;
        break;
      }
      if (Math.abs(half - 0.007) < 1e-4) for (const [x, y, z] of [[ax, ay, az], [bx, by, bz]] as const) if ([x, z].some((v) => Math.abs(v / 500 - Math.round(v / 500)) * 500 < 0.02)) {
        const k = `${Math.round(x * 5)},${Math.round(z * 5)}`;
        ends.set(k, [...(ends.get(k) ?? []), y]);
      }
    }
    let met = 0;
    for (const [k, ys] of ends) if (ys.length === 4) {
      met++;
      const h = [...ys].sort((a, b) => a - b);
      if (h[1]! - h[0]! > 0.1 || h[3]! - h[2]! > 0.1) wrong.push(`a step at the border ${k}: ${h.map((v) => v.toFixed(2)).join(' ')}`);
    }
    Object.assign(report, { met, wrong: wrong.length });
    if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ report, wrong, masts: masts.map((o) => [o.x, o.y, o.z, o.model]) }));
    console.log(JSON.stringify(report));
    expect(masts.length).toBeGreaterThan(5);
    expect(wrong).toEqual([]);
  }, 900_000);
});
