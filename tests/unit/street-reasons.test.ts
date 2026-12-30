// Marks and furniture with a cause (src/world/dressing/reasons/): each placing rule by itself, on plain lines.
import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../src/core/types';
import { rectsTouch } from '../../src/world/dressing/geometry';
import { BIN_SLACK, binPlace, binRows, type Border } from '../../src/world/dressing/reasons/bins';
import { bendsOf, linksOf, meeting, network, shaftsOf, spotOn } from '../../src/world/dressing/reasons/lines';
import { drainsOf, GRATE, lowered, sections, thin, trench } from '../../src/world/dressing/reasons/marks';
import { poseOf } from '../../src/world/dressing/reasons/pose';

const road = (id: string, name: string, ...line: number[]): RoadLine => ({ id, name, class: 'residential', width: 7, line });

describe('the lines under a street', () => {
  // one street in three pieces, the middle one drawn the other way round, and a side street
  const pieces = [road('a', 'Long', 0, 0, 100, 0), road('b', 'Long', 220, 0, 100, 0), road('c', 'Long', 220, 0, 300, 0), road('d', 'Side', 100, 0, 100, 90)];

  it('joins the pieces of a street from junction to junction, whatever their order and direction', () => {
    const seen = (roads: RoadLine[]): string[] => linksOf(network(roads)).map((l) => `${l.name} ${l.from.x},${l.from.z} ${l.length} ${l.sewer.toFixed(3)}`).sort();
    expect(seen(pieces).map((s) => s.split(' ').slice(0, 3).join(' '))).toEqual(['Long 0,0 100', 'Long 100,0 200', 'Side 100,0 90']);
    expect(seen([...pieces].reverse())).toEqual(seen(pieces));
    expect(seen(pieces.map((r) => ({ ...r, line: [...r.line].reverse().map((_, i, a) => a[i % 2 ? i - 1 : i + 1]!) })))).toEqual(seen(pieces));
  });
  it('keeps the sewer on one side of the whole street', () => {
    const z = linksOf(network(pieces)).filter((l) => l.name === 'Long').map((l) => spotOn(l, 50, l.sewer).z);
    expect(z[0]).toBeCloseTo(z[1]!);
    expect(Math.abs(z[0]!)).toBeGreaterThan(0.6);
  });
  it('puts a shaft where the lines of two streets cross', () => {
    const n = network(pieces).find((q) => q.x === 100 && q.z === 0)!;
    const m = meeting(n, (a) => (a.road.name === 'Side' ? 0.8 : a.ux > 0 ? 0.9 : -0.9))!;
    // 0.9 to the right of the long street going east is south (+z); 0.8 to the right going south is west (−x)
    expect(m.z).toBeCloseTo(0.9);
    expect(m.x).toBeCloseTo(100 - 0.8);
  });
  it('spaces the shafts evenly and has one at a bend', () => {
    const [l] = linksOf(network([road('e', 'Bent', 0, 0, 150, 0, 150, 100)]));
    expect(bendsOf(l!)).toEqual([150]);
    expect(shaftsOf(l!).map((s) => s.s)).toEqual([50, 100, 150, 200]);
  });
});

describe('mended trenches', () => {
  it('lie end to end without rims between the pieces', () => {
    const t = trench(0, 0, 12, 0, 0.7, 1, [true, true]);
    const n = t.length;
    expect(12 / n, 'short enough to follow the waves of the road').toBeLessThanOrEqual(1.5);
    for (const d of t) {
      expect(d.long! * 2.4 * d.scale).toBeGreaterThan(12 / n);
      expect(d.long! * 2.4 * d.scale).toBeLessThan(12 / n + 0.05);
    }
    t.forEach((d, i) => expect(d.x).toBeCloseTo(((i + 0.5) * 12) / n));
    const ends = t.map((d) => d.cut ?? [0, 1]);
    expect([0, 1]).toContain(ends[0]![0]);
    expect([0, 1]).toContain(ends[n - 1]![1]);
    for (let i = 1; i < n; i++) expect(ends[i]![0], 'each begins with what the last one ended with').toBe(ends[i - 1]![1]);
    for (let i = 0; i < n - 1; i++) expect(ends[i]![1] * (1 - ends[i]![1])).toBeGreaterThan(0.05);
  });
  it('turn with their street, not with the axes of the world', () => {
    const [d] = trench(0, 0, 2, 2, 0.7, 1, [true, true]);
    expect(d!.rotation).toBeCloseTo(-Math.PI / 4);
  });
});

describe('marks kept apart', () => {
  it('gives the same whatever the order, and none too close', () => {
    const all = Array.from({ length: 200 }, (_, i) => ({ x: (i * 37) % 101, z: (i * 53) % 97, first: i % 3 }));
    const kept = thin(all, 20);
    expect(new Set(thin([...all].reverse(), 20))).toEqual(new Set(kept));
    for (const a of kept) for (const b of kept) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(20);
  });
});

describe('drains', () => {
  const run = (n: number, from = -1, to = -1): { drop: string | null }[] => Array.from({ length: n }, (_, i) => ({ drop: i >= from && i <= to ? 'crossing' : null }));
  it('stand before a lowered kerb where the water comes from, none in it', () => {
    const kerb = run(121, 60, 66);
    const falling = drainsOf(kerb, kerb.map((_, i) => 10 - i * 0.01));
    expect(falling.filter((d) => d.why === 'crossing')).toEqual([{ i: 58, why: 'crossing', up: -1 }]);
    const flat = drainsOf(kerb, kerb.map(() => 10));
    expect(flat.filter((d) => d.why === 'crossing').map((d) => d.i)).toEqual([58, 68]);
    for (const d of [...falling, ...flat]) expect(kerb[d.i]!.drop).toBeNull();
  });
  it('stand at low points, and never more than 30 m apart', () => {
    const kerb = run(300);
    const d = drainsOf(kerb, kerb.map((_, i) => 10 + Math.abs(i - 100) * 0.005));
    expect(d.find((o) => o.why === 'low')?.i).toBe(100);
    for (let i = 1; i < d.length; i++) expect((d[i]!.i - d[i - 1]!.i) / 2).toBeLessThanOrEqual(30.5);
    expect(d[0]!.i / 2).toBeLessThanOrEqual(30);
  });
  it('fit into the gutter of 34 cm, and are 30 by 50 cm', () => {
    const [deep, wide] = [0.5 * GRATE.scale, 0.5 * GRATE.scale * GRATE.long];
    expect([deep, wide].map((v) => +v.toFixed(3))).toEqual([0.3, 0.5]);
    expect(GRATE.out - deep / 2).toBeGreaterThanOrEqual(0);
    expect(GRATE.out + deep / 2).toBeLessThanOrEqual(0.34);
  });
  it('stand before a stop, on the side the water comes from', () => {
    const kerb = run(200);
    expect(drainsOf(kerb, kerb.map((_, i) => 10 - i * 0.01), undefined, [90]).find((d) => d.why === 'stop')).toEqual({ i: 82, why: 'stop', up: -1 });
  });
  it('leave no kerb of 12 m or more without one, and pass by places that are not free', () => {
    for (let n = 24; n < 400; n += 7) {
      const kerb = run(n);
      const free = (i: number): boolean => i % 9 > 5;
      const d = drainsOf(kerb, kerb.map((_, i) => 10 + 0.02 * Math.sin(i / 6)), free);
      expect(d.length).toBeGreaterThan(0);
      expect(d.every((o) => free(o.i))).toBe(true);
      for (let q = 1; q < d.length; q++) expect((d[q]!.i - d[q - 1]!.i) / 2).toBeLessThanOrEqual(30);
    }
  });
  it('knows lowered stretches by their reason', () => {
    expect(lowered([...run(5, 1, 2), { drop: 'garage' }, { drop: 'garage' }], /^garage$/)).toEqual([[5, 6]]);
  });
});

describe('house bins', () => {
  // a house of 10 by 8 m, five metres behind the pavement; the street runs along x to the north of it
  const ring = [0, 0, 10, 0, 10, 8, 0, 8];
  const plot: Border[] = Array.from({ length: 20 }, (_, i) => ({ x: i * 0.5, z: -5, front: 5, k: { x: i * 0.5, z: -8, nx: 0, nz: 1, depth: 3, at: i / 2, drop: null, kerb: null! } }));
  const door = { x: 5, z: 0, nx: 0, nz: -1, garage: false };
  const rows = binRows(ring, plot, 10, [door], () => true);
  it('stand in the front garden only behind something', () => {
    expect(binRows(ring, plot, 10, [door], () => false).some((r) => r.why === 'gate')).toBe(false);
  });
  it('go to the side wall first, and to the front wall last, two at most', () => {
    expect(rows.map((r) => r.why)).toEqual(['side', 'side', 'gate', 'gate', 'door', 'door', 'corner', 'corner']);
    for (const r of rows.filter((q) => q.why === 'side')) {
      expect(r.x < 0 || r.x > 10, 'outside the house').toBe(true);
      expect(r.z).toBeGreaterThan(0);
      expect(r.uz, 'one behind the other, away from the street').toBeCloseTo(1);
      expect(Math.sign(r.fx), 'fronts away from the wall').toBe(r.x < 0 ? -1 : 1);
    }
    expect(rows.filter((r) => /door|corner/.test(r.why)).every((r) => r.most === 2)).toBe(true);
  });
  it('stand a little off and turned, each in its own way, within limits, the same each time', () => {
    const row = rows[0]!;
    let [used, exact] = [0, 0];
    for (let house = 1; house < 400; house++) {
      const set = [0, 1, 2, 3].map((i) => binPlace(row, i, house));
      expect(set).toEqual([0, 1, 2, 3].map((i) => binPlace(row, i, house)));
      for (const p of set) {
        const out = (p.x - row.x) * row.fx;
        const turn = Math.abs(p.r - Math.atan2(-row.fx, -row.fz));
        expect(out).toBeGreaterThanOrEqual(-1e-9);
        expect(out).toBeLessThanOrEqual(BIN_SLACK.usedOut + 1e-9);
        expect(turn).toBeLessThanOrEqual(BIN_SLACK.usedTurn + 1e-9);
        if (out > BIN_SLACK.out || turn > BIN_SLACK.turn) used++;
        if (turn < 0.5 * (Math.PI / 180)) exact++;
      }
    }
    expect(used / 400, 'about every third house has one that was just used').toBeGreaterThan(0.15);
    expect(used / 400).toBeLessThan(0.45);
    expect(exact, 'none in line with the wall').toBe(0);
  });
  it('fit beside each other once they are set straight', () => {
    for (let house = 1; house < 200; house++) {
      const [a, b] = [0, 1].map((i) => binPlace(rows[0]!, i, house, 1));
      const body = (p: { x: number; z: number; r: number }): { x: number; z: number; hx: number; hz: number; r: number } => ({ ...p, hx: 0.25, hz: 0.29 });
      expect(rectsTouch(body(a!), body(b!), 0.02)).toBe(false);
    }
  });
});

describe('the last bit of a pose', () => {
  it('belongs to what people handle; what is surveyed stands exact', () => {
    for (const m of ['lamp-gas-ansatz', 'traffic-light-red', 'cabinet-power', 'fence-panel']) expect(poseOf(m, 3, 4)).toBeNull();
    const all = Array.from({ length: 1000 }, (_, i) => poseOf('bollard-steel', i * 1.5, i * 0.7)!);
    const lean = all.map((p) => Math.hypot(p.pitch, p.roll) * (180 / Math.PI));
    expect(Math.max(...lean)).toBeLessThan(9.1);
    const bent = lean.filter((l) => l > 3).length;
    expect(bent).toBeGreaterThan(30);
    expect(bent).toBeLessThan(120);
    expect(poseOf('bollard-steel', 12, 8)).toEqual(poseOf('bollard-steel', 12, 8));
  });
});

describe('a trench closed in sections', () => {
  it('stays closed and near its line, but is neither straight nor of one tone', () => {
    const whole = trench(0, 0, 24, 0, 0.7, 0.8, [true, true]);
    const made = sections(whole);
    expect(made).toHaveLength(whole.length);
    made.forEach((d, i) => {
      expect(Math.hypot(d.x - whole[i]!.x, d.z - whole[i]!.z)).toBeLessThan(0.04);
      expect(d.scale * d.long!).toBeCloseTo(whole[i]!.scale * whole[i]!.long!, 6);
    });
    expect(new Set(made.map((d) => d.alpha.toFixed(3))).size).toBeGreaterThan(3);
    expect(new Set(made.map((d) => d.scale.toFixed(3))).size).toBeGreaterThan(3);
  });
});
