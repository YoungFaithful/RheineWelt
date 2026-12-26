// The river wall in front of the old town: the lines, the ground it changes, floors and walls.
import { describe, expect, it } from 'vitest';
import { splitBySlope } from '../../src/player/physics';
import { RaisedGround } from '../../src/world/raised';
import { Bank, PLACES, ROOM } from '../../src/world/riverside/bank';
import { guests, KINDS, MOVES, taken } from '../../src/world/riverside/guests';
import { footOf, gaps, holes, items, loose, type Taken } from '../../src/world/riverside/plan';
import { Riverside } from '../../src/world/riverside';
import { buildSolids, furniture } from '../../src/world/riverside/solids';
import { setSwitch } from '../../src/core/switches';
import { MOVES as SHARED, RATE, straightViews, wrongMoments } from '../../src/game/events/shared/crowd/moves';
import { known } from '../../src/world/riverside/details';
import { Area, areas, cafes, groups, lowQuay, strolls, things, upperAt } from '../../src/world/riverside/square';
import { strolling, Track } from '../../src/world/riverside/strollers';
import { thingSolids } from '../../src/world/riverside/details';
import { benchSolids, buildArea } from '../../src/world/riverside/court';
import { buildBank } from '../../src/world/riverside/build';
import { Shape } from '../../src/world/riverside/shape';
import { editTile } from '../../src/world/riverside/tile';
import type { NearFiles } from '../../src/world/tiles/near';
import river from '@region/content/water/river.json';
import { River, type RiverFile } from '../../src/water/level/river';

/** A tile whose ground falls evenly from the promenade to the quay, with a road tunnel behind the wall. */
function tile(b: Bank): NearFiles {
  const [ix, iz] = b.data.tile.split('_').map(Number) as [number, number];
  const t = { x0: ix * 500, z0: iz * 500, size: 500, samples: 251, heights: new Float32Array(251 * 251) };
  for (let j = 0; j < 251; j++) for (let i = 0; i < 251; i++) {
    const q = b.find(t.x0 + i * 2, t.z0 + j * 2);
    t.heights[j * 251 + i] = !q ? 30 : q.d < -4.2 ? 25.5 : q.d < 0 ? 35.8 : q.d < 8 ? 35.8 - (q.d / 8) * 3.1 : q.d < b.wide(Math.min(b.length, Math.max(0, q.s))) ? 32.7 : 28.5;
  }
  return { heights: t, walls: null, road: { solid: { vertices: new Float32Array(0), indices: new Uint32Array(0) }, hide: new Uint8Array(0) }, ways: null, trees: [], shrubs: [], invented: [], fences: null, kerbs: [], classes: null, whole: true };
}

for (const place of PLACES) describe(place.id, () => {
  const b = new Bank(place);
  const files = tile(b);
  b.edit(files, { ...files.heights, heights: files.heights.heights.slice() });
  const { floors, walls } = buildSolids(b);

  it('leaves the river before the quay level: the ground is the water there', () => {
    if (!b.data.quayWall) return;
    const t = files.heights;
    for (let j = 0; j < t.samples; j++) for (let i = 0; i < t.samples; i++) {
      const q = b.find(t.x0 + i * 2, t.z0 + j * 2);
      if (q && q.s > 1 && q.s < b.length - 1 && q.d > b.wide(q.s) + 1) expect(t.heights[j * t.samples + i]).toBeCloseTo(28.5, 1);
    }
  });

  it('finds a point again by its place along the wall', () => {
    for (const s of [1, b.length * 0.3, b.length - 1]) for (const d of [-5, 0, 7]) {
      const q = b.find(b.at(s, d).x, b.at(s, d).z)!;
      expect(q.s).toBeCloseTo(s, 1);
      expect(q.d).toBeCloseTo(d, 1);
    }
  });

  it('has only sound numbers in its solids', () => {
    for (const t of [floors, walls]) {
      expect(t.vertices.every(Number.isFinite)).toBe(true);
      expect(Math.max(...t.indices)).toBeLessThan(t.vertices.length / 3);
    }
  });

  it('carries a player on both levels and on the stairs', () => {
    const raised = new RaisedGround();
    raised.add(floors);
    const top = (s: number, d: number, below?: number): number | null => raised.topAt(b.at(s, d).x, b.at(s, d).z, below);
    for (let s = 1; s < b.length; s += 3) {
      expect(top(s, -1)!, `promenade ${s}`).toBeCloseTo(b.top(s), 1);
      if (s < 7 || s > b.length - 7) continue; // seams
      const out = Math.min(4.5, b.wide(s) - 0.3);
      expect(Math.abs(top(s, out)! - b.floor(s, out)), `quay ${s}`).toBeLessThan(0.06);
    }
    for (const f of place.flights) {
      expect(top(f.top, 1)!).toBeCloseTo(b.top(f.top), 1);
      let last = b.top(f.top);
      for (let s = f.top; (footOf(b, f) - s) * f.to > -0.1; s += f.to * 0.3) {
        const y = top(s, 1)!;
        expect(Math.abs(y - last), `stairs at ${s}`).toBeLessThan(0.2);
        last = y;
      }
      expect(last - b.floor(footOf(b, f), 1)).toBeLessThan(0.25);
    }
    // what is steeper cannot be walked: allowed only at the seams (here the ground is made up)
    const { steep } = splitBySlope(floors.vertices, floors.indices);
    for (const i of steep) {
      const q = b.find(floors.vertices[i * 3]!, floors.vertices[i * 3 + 2]!)!;
      expect(q.s < 6.1 || q.s > b.length - 6.1, `steep at ${q.s}, ${q.d}, ${floors.vertices[i * 3 + 1]}`).toBe(true);
    }
  });

  it('digs the quay free and leaves the tunnel alone', () => {
    const { heights: t } = files;
    for (let j = 0; j < 251; j++) for (let i = 0; i < 251; i++) {
      const q = b.find(t.x0 + i * 2, t.z0 + j * 2);
      if (!q || q.s < 1 || q.s > b.length - 1) continue;
      const y = t.heights[j * 251 + i]!;
      if (q.d < -5.2) expect(y).toBeLessThan(26);
      else if (q.d > 0.1 && q.d < b.wide(q.s) - 3) expect(y).toBeLessThan(b.floor(q.s, q.d));
    }
  });

  it('takes the old paving out of the slope, not the tunnel and its walls', () => {
    const s = b.length / 2;
    const p = (d: number, y: number, along = 0): number[] => [b.at(s + along, d).x, y, b.at(s + along, d).z];
    const slope = [...p(-1.5, 35.5), ...p(1, 33), ...p(1, 33, 1)];
    const tunnel = [...p(1, 27), ...p(-6, 27), ...p(-6, 27, 1)];
    const side = [...p(-0.2, 31), ...p(-0.2, 35.5), ...p(-0.2, 31, 1)];
    const behind = [...p(-ROOM - 1, 35.5), ...p(-ROOM - 4, 35.5), ...p(-ROOM - 4, 35.5, 1)];
    const v = [...slope, ...tunnel, ...side, ...behind];
    const index = Array.from({ length: 12 }, (_, i) => i);
    expect([...b.bare(v, index)]).toEqual([3, 4, 5, 9, 10, 11]);
    expect([...b.bare(v, index, true)]).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('keeps openings, stairs and terraces apart', () => {
    const all = holes(b);
    all.forEach((h, i) => i && expect(h.s - h.w / 2, `opening ${i}`).toBeGreaterThan(all[i - 1]!.s + all[i - 1]!.w / 2 + 0.1));
    for (const [g0, g1] of gaps(b)) for (const o of items(b).items) if (o.d < 0 && o.d > -1) expect(o.s < g0 || o.s > g1, `${o.kind} in the way at ${o.s}`).toBe(true);
    for (const f of place.flights) for (const q of place.bars) expect(footOf(b, f) < q.from || footOf(b, f) > q.to).toBe(true);
  });
});

describe('guests', () => {
  const b = new Bank(PLACES.find((p) => p.bars.length)!);
  const now = (month: number, hour: number, rain = false): number => guests(b, items(b).seats, taken({ month, hour, rain })).length;

  it('fill the terraces on a summer evening, not at night, in rain or in winter', () => {
    const evening = now(6, 20);
    expect(evening).toBeGreaterThan(items(b).seats.length * 0.7);
    expect(now(6, 13)).toBeLessThan(evening);
    expect(now(6, 20, true)).toBeLessThan(evening / 2);
    expect(now(12, 20)).toBeLessThan(evening / 5);
    expect(now(6, 4)).toBe(0);
  });

  it('sit on the quay, looking at their table', () => {
    for (const g of guests(b, items(b).seats, 1)) {
      const q = b.find(g.x, g.z)!;
      expect(q.d).toBeGreaterThan(1);
      expect(g.y).toBeLessThan(b.floor(q.s, q.d) + 0.4);
    }
  });
});

describe('the castle square', () => {
  setSwitch('riverside', true);
  const flat = (id: string): NearFiles => {
    const f = tile(new Bank({ ...PLACES[0]!, tile: id }));
    f.heights.heights.fill(35.8);
    return f;
  };
  const files = ['-14_-17', '-14_-18'].map((id) => [id, flat(id)] as const);
  for (const a of areas()) for (const [id, f] of files) a.edit(id, f, { ...f.heights, heights: f.heights.heights.slice() });
  const [square, landing] = areas();
  const raised = new RaisedGround();
  for (const a of areas()) for (const [id] of files) raised.add(a.solid(id));

  it('is paved without holes from the promenade to the houses', () => {
    let n = 0;
    for (let x = -6680.43; x < -6550; x += 1.7) for (let z = -8545.1; z < -8398; z += 1.3) {
      if (landing!.inside(x, z)) expect(raised.topAt(x, z)!, `${x}, ${z}`).toBeCloseTo(landing!.heightAt(x, z)!, 1);
      else if (square!.inside(x, z)) expect(raised.topAt(x, z)!, `${x}, ${z}`).toBeCloseTo(square!.heightAt(x, z)!, 1), n++;
      else if (!areas().some((a) => a.inside(x, z))) expect(raised.topAt(x, z)).toBeNull();
    }
    expect(n).toBeGreaterThan(2000);
  });

  it('fills the gaps in the sheet over the tunnel', () => {
    const f = flat('-14_-17');
    for (let i = 0; i < 251; i++) if (Math.abs(f.heights.x0 + i * 2 + 6642) < 5) f.heights.heights[i] = 25.7; // the row at the border
    const a = new Area(square!.data);
    a.edit('-14_-17', f, f.heights);
    for (let x = -6646; x < -6638; x += 0.7) expect(a.heightAt(x, -8499.3)!).toBeGreaterThan(35.7);
  });

  it('knows how to make every thing it sets up, and has room for it', () => {
    expect(things.filter(([kind, x, z]) => !known(kind) || !areas().some((a) => !a.data.slope && a.inside(x, z)))).toEqual([]);
    expect(groups.filter(([x, z]) => upperAt(x, z) === null)).toEqual([]);
  });

  it('can be seen: every triangle faces up', () => {
    for (const a of areas()) for (const p of a.paved.values()) for (let i = 0; i < p.length; i += 9) {
      const up = (p[i + 5]! - p[i + 2]!) * (p[i + 6]! - p[i]!) - (p[i + 3]! - p[i]!) * (p[i + 8]! - p[i + 2]!);
      expect(up).toBeGreaterThan(0);
    }
  });

  it('meets the round wall and the steps on the quay', () => {
    const [steps, round] = [PLACES[2]!, PLACES[1]!].map((p) => new Bank(p)) as [Bank, Bank];
    for (const d of [13, 16, 20]) expect(Math.abs(landing!.heightAt(steps.at(steps.length, d).x, 0)! - steps.floor(steps.length, d))).toBeLessThan(0.06);
    for (const s of [5, 12, 20, 26]) expect(Math.abs(landing!.heightAt(round.at(s, round.wide(s)).x, 0)! - round.floor(s, round.wide(s)))).toBeLessThan(0.06);
  });

  it('leaves nobody a gap to fall through, on either level', () => {
    const raised = new RaisedGround();
    for (const id of ['-14_-17', '-14_-18']) {
      const f = tile(new Bank({ ...PLACES.find((p) => p.tile === id)!, tile: id }));
      const { heights: t } = f;
      for (let k = 0; k < t.heights.length; k++) t.heights[k] = 35.8;
      editTile(id, f);
      raised.add(f.road!.solid, id);
    }
    const [north, steps, round, casemates] = ['promenade-north', 'castle-steps', 'bastion', 'casemates'].map((id) => new Bank(PLACES.find((p) => p.id === id)!)) as [Bank, Bank, Bank, Bank];
    const hole: string[] = [];
    const look = (x: number, z: number, y: number, what: string): void => {
      if ((raised.topAt(x, z) ?? 0) < y - 0.35) hole.push(`${what} ${x.toFixed(1)} ${z.toFixed(1)} is ${raised.topAt(x, z)?.toFixed(2)}`);
    };
    for (const b of [north, steps, round, casemates]) for (let s = 0.2; s < b.length; s += 0.9) for (let d = 0.6; d < b.data.deck; d += 1.1) look(b.at(s, -d).x, b.at(s, -d).z, b.deck(s, -d), b.data.id);
    for (let z = -8544; z < -8402; z += 0.9) for (let x = -6643; x < -6636; x += 1.1) if (areas()[0]!.inside(x, z)) look(x, z, 35.9, 'square');
    // along the quay, from the northern promenade round the steps to the terraces
    for (let z = -8560; z < -8380; z += 0.45) for (const out of [1, 2.2]) {
      const b = z < -8500.5 ? north : z < -8458 ? steps : round;
      const q = b.find(-6665, z)!;
      const wall = b === steps ? 11 : 0;
      if (z < -8398) look(b.at(q.s, wall + out).x, b.at(q.s, wall + out).z, 32.8, 'quay');
    }
    expect(hole).toEqual([]);
  });

  it('is drawn without a gap where steps, round wall and square meet, above and on the quay', () => {
    const [steps, round] = ['castle-steps', 'bastion'].map((id) => new Bank(PLACES.find((p) => p.id === id)!)) as [Bank, Bank];
    const drawn = new RaisedGround();
    const m = new Shape();
    const v: number[] = [];
    m.tri = (a, b, c) => void v.push(...[a, b, c].flatMap((p) => m.warp(p)));
    for (const b of [steps, round]) {
      m.warp = ([x, y, z]) => [b.at(x, z).x, y, b.at(x, z).z];
      buildBank(m, b);
    }
    for (const a of areas()) buildArea(m, a, (p) => p);
    drawn.add({ vertices: Float32Array.from(v), indices: Uint32Array.from({ length: v.length / 3 }, (_, i) => i) });
    const open: string[] = [];
    const look = (x: number, z: number, y: number): void => {
      // a point on the very edge of two triangles may count for neither
      const on = [[0, 0], [0.004, 0.001], [-0.001, 0.004]].some(([i, k]) => (drawn.topAt(x + i!, z + k!, y + 0.3) ?? 0) > y - 0.15);
      if (!on) open.push(`${x.toFixed(2)} ${z.toFixed(2)} at ${y.toFixed(1)}`);
    };
    // the wedge between the two ends of the paving
    for (let d = 0.2; d < 11.5; d += 0.35) for (let t = 0; t <= 1; t += 0.1) {
      const [p, q] = [steps.at(steps.length, -d), round.at(0, -d)];
      look(p.x + (q.x - p.x) * t, p.z + (q.z - p.z) * t, 35.9);
    }
    // the joint on the quay
    for (let s = 1.6; s < 27; s += 0.21) for (let d = -0.9; d < 0.25; d += 0.09) if (s < 25 || d < -0.15) look(round.at(s, round.wide(s) + d).x, round.at(s, round.wide(s) + d).z, 32.8);
    expect(open).toEqual([]);
  });

  it('lies as high as the promenades round it: nobody can look in under their paving', () => {
    for (const id of ['promenade-north', 'castle-steps', 'bastion']) {
      const b = new Bank(PLACES.find((p) => p.id === id)!);
      const edge = [...Array.from({ length: Math.floor(b.length) }, (_, s) => [s + 0.5, -b.data.deck - 0.05]), ...[-2, -5, -8, -11].flatMap((d) => [[-0.05, d], [b.length + 0.05, d]])] as [number, number][];
      for (const [s, d] of edge) {
        const p = b.at(s, d);
        const y = square!.inside(p.x, p.z) ? square!.heightAt(p.x, p.z) : null;
        if (y !== null) expect(Math.abs(y - b.deck(Math.min(b.length, Math.max(0, s)), Math.max(d, -b.data.deck))), `${id} ${s} ${d}`).toBeLessThan(0.05);
      }
    }
  });

  it('has its cafés on the square, away from the tower', () => {
    for (const c of cafes(() => true)) for (const o of c.items) {
      const p = c.at(o.s, o.d);
      expect(areas().some((a) => !a.data.slope && a.inside(p.x, p.z)), `${c.name} ${o.s} ${o.d}`).toBe(true);
      expect(Math.hypot(p.x + 6628.1, p.z + 8473)).toBeGreaterThan(9);
    }
  });
});

describe('the movements of the guests', () => {
  it.each(Object.entries(MOVES))('%s: no raised arm is straight', (_name, move) => {
    expect(wrongMoments(move)).toEqual([]);
    expect(straightViews(move)).toEqual([]);
  });

  it('fit into a texture of 8192 rows for all figures together', () => {
    const rows = [...Object.values(MOVES), SHARED.idle, SHARED.sit, SHARED.walk].reduce((n, m) => n + Math.round((typeof m.seconds === 'number' ? m.seconds : 1.5) * (m.there ? 2 : 1) * RATE), 0);
    expect(rows * KINDS.length).toBeLessThan(8192);
  });
});

describe('people who walk up and down', () => {
  const ways = strolls();

  it('go round without a jump, and look where they go', () => {
    for (const w of ways) {
      const t = new Track(w);
      for (const side of [-0.7, 0, 0.7]) for (let m = 0; m < t.round; m += 0.25) {
        const [a, b] = [t.at(m, side), t.at(m + 0.05, side)];
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const l = Math.hypot(dx, dz);
        expect(l, `step at ${m}`).toBeLessThan(0.45);
        if (l < 0.02 || l > 0.12) continue; // on the inner side of a bend, or where the way bends
        expect((-Math.sin(a.heading) * dx - Math.cos(a.heading) * dz) / l, `looks ahead at ${m}`).toBeGreaterThan(0.8);
      }
    }
  });

  it('walk through no lamp, tub, bench or tree', () => {
    setSwitch('riverside', true);
    const b = new Bank(PLACES.find((p) => p.id === 'casemates')!);
    const f = tile(b);
    editTile(b.data.tile, f);
    const solid = [...thingSolids(things, upperAt), ...areas().flatMap((a) => benchSolids(a))].map((o) => ({ x: o.x, z: o.z, r: Math.min(o.hx, o.hz) }));
    const trunks = f.trees.map((r) => ({ x: r.x, z: r.z, r: 0.15 }));
    const talk = groups.map(([x, z, n]) => ({ x, z, r: 0.35 + 0.14 * n }));
    const hit: string[] = [];
    for (const [n, w] of ways.entries()) {
      const t = new Track(w);
      for (let m = 0; m < t.round; m += 0.5) for (const side of [-0.68, 0.68]) {
        const p = t.at(m, side);
        for (const o of [...solid, ...trunks, ...talk]) if (Math.hypot(o.x - p.x, o.z - p.z) < o.r + 0.15) hit.push(`way ${n} at ${m}: ${o.x} ${o.z}`);
      }
    }
    expect([...new Set(hit.map((h) => h.replace(/at .*:/, '')))]).toEqual([]);
  });

  it('are many on a summer afternoon and few at night', () => {
    expect(strolling({ month: 6, hour: 15, rain: false })).toBe(1);
    expect(strolling({ month: 6, hour: 3, rain: false })).toBeLessThan(0.05);
    expect(strolling({ month: 1, hour: 15, rain: true })).toBeLessThan(0.2);
  });
});

describe('the wide walk', () => {
  it('continues the promenade without a step, up to the houses', () => {
    setSwitch('riverside', true);
    const b = new Bank(PLACES.find((p) => p.id === 'casemates')!);
    const f = tile(b);
    f.heights.heights.fill(35.8);
    editTile(b.data.tile, f);
    for (let s = 1; s < b.length - 4; s += 2.5) {
      let last: number | null = null;
      for (let d = -5.9; d > -22; d -= 0.3) {
        const p = b.at(s, d);
        const y = upperAt(p.x, p.z);
        expect(y, `${s} ${d}`).not.toBeNull();
        if (last !== null) expect(Math.abs(y! - last), `step at ${s} ${d}`).toBeLessThan(0.08);
        last = y;
      }
    }
  });
});

it('has no lip where the quay of the castle square runs into the quay of the casemates', () => {
  const nets = PLACES.map((p) => buildSolids(new Bank(p)).floors);
  const top = (x: number, z: number): number => {
    let best = -Infinity;
    for (const { vertices: v, indices } of nets) for (let k = 0; k < indices.length; k += 3) {
      const [a, b, c] = [indices[k]! * 3, indices[k + 1]! * 3, indices[k + 2]! * 3];
      const [ux, uz, wx, wz] = [v[b]! - v[a]!, v[b + 2]! - v[a + 2]!, v[c]! - v[a]!, v[c + 2]! - v[a + 2]!];
      const n = ux * wz - uz * wx;
      const [px, pz] = [x - v[a]!, z - v[a + 2]!];
      const [s, t] = [(px * wz - pz * wx) / n, (ux * pz - uz * px) / n];
      const y = v[a + 1]! + s * (v[b + 1]! - v[a + 1]!) + t * (v[c + 1]! - v[a + 1]!);
      if (s >= 0 && t >= 0 && s + t <= 1 && y < 33.5) best = Math.max(best, y);
    }
    return best;
  };
  for (const [ax, az, bx, bz] of [[-6671, -8405, -6680, -8380], [-6669, -8404, -6673, -8380], [-6675, -8408, -6677, -8380], [-6677, -8398, -6680, -8380]] as const) {
    let before = top(ax, az);
    for (let i = 1; i <= 400; i++) {
      const y = top(ax + ((bx - ax) * i) / 400, az + ((bz - az) * i) / 400);
      expect(Math.abs(y - before)).toBeLessThan(0.02);
      before = y;
    }
  }
});

describe('a place that an event needs', () => {
  const b = new Bank(PLACES.find((p) => p.id === 'casemates')!);
  const all = items(b);
  const away = (s0: number, s1: number): Taken => (x, z) => {
    const q = b.find(x, z);
    return !!q && q.s > s0 && q.s < s1;
  };

  it('is free of lamps, benches, tables and awnings, also as solids, and nothing else goes', () => {
    const taken = away(20, 60);
    const left = loose(b, taken);
    const at = (o: { s: number; d: number }): boolean => taken(b.at(o.s, o.d).x, b.at(o.s, o.d).z);
    expect(left.items.some((o) => o.kind !== 'lantern' && at(o))).toBe(false);
    for (const above of [true, false]) expect(furniture(b, left.items, above).some((o) => taken(o.x, o.z))).toBe(false);
    expect(furniture(b, all.items, true).some((o) => taken(o.x, o.z))).toBe(true);
    // what stands elsewhere stays, but for the posts and flags of an awning that is cut
    for (const o of all.items) if (!at(o) && o.kind !== 'post' && o.kind !== 'flag') expect(left.items).toContainEqual(o);
    expect(left.bars.length).toBeLessThan(b.data.bars.length);
    for (const q of left.seats) expect(left.items.some((o) => Math.hypot(o.s - q.s, o.d - q.d) < 1)).toBe(true);
  });

  it('has all of it again afterwards', () => expect(loose(b, null)).toEqual({ ...all, bars: b.data.bars.map((_, i) => i) }));

  it('may be asked for by several events at once, with or without the things', () => {
    let [people, things]: (Taken | null)[] = [null, null];
    const sweep = (t: Taken | null): void => void (things = t);
    const r: Pick<Riverside, 'keepOff'> = Object.assign(Object.create(Riverside.prototype) as object, { apart: new Map(), stretches: [{ sweep }], courts: [], guests: { keepOff: (t: Taken | null) => void (people = t) } }) as unknown as Riverside;
    const seen = (): [boolean, boolean][] => [5, 25, 45].map((x) => [!!people?.(x, 5), !!things?.(x, 5)]);
    const ring = (x: number): number[] => [x, 0, x + 10, 0, x + 10, 10, x, 10];
    r.keepOff('one', [ring(0)]);
    r.keepOff('two', [ring(20)], { things: true });
    r.keepOff('three', [ring(20), ring(40)], { things: true });
    expect(seen()).toEqual([[true, false], [true, true], [true, true]]);
    r.keepOff('three', null);
    expect(seen()).toEqual([[true, false], [true, true], [false, false]]);
    r.keepOff('two', null);
    expect(seen()).toEqual([[true, false], [false, false], [false, false]]);
    r.keepOff('one', null);
    expect([people, things]).toEqual([null, null]);
  });
});

describe('what other parts change at the quay', () => {
  const steps = new Bank(PLACES.find((p) => p.id === 'castle-steps')!);
  const casemates = new Bank(PLACES.find((p) => p.id === 'casemates')!);

  it('is reached by high water all the way to the wall, and the square is not', () => {
    setSwitch('riverside', true);
    const flood = new River(river as unknown as RiverFile);
    flood.dug = lowQuay;
    for (const b of PLACES.map((p) => new Bank(p))) for (let s = 1; s < b.length - 1; s += 3) for (let d = 0.5; d < b.wide(s) - 0.2; d += 1.5) {
      const p = b.at(s, d);
      const y = b.floor(s, d) - 0.07;
      const over = flood.surface(p.x, p.z) + 5.2 - y;
      if (over > 0) expect(flood.at(p.x, p.z, y, 5.2).water, `${b.data.id} ${s} ${d}`).toBeGreaterThan(0);
    }
    for (const [x, z] of [[-6640, -8440], [-6630, -8500]] as const) expect(lowQuay(x, z)).toBe(false);
    // the road tunnel behind the wall stays dry
    const t = casemates.at(60, -8);
    expect(lowQuay(t.x, t.z)).toBe(false);
  });

  it('has the moored ship and a railing without a gap, or a gate for the ships that sail', () => {
    setSwitch('ships', false);
    expect([casemates.moored?.name !== undefined, steps.gates]).toEqual([true, []]);
    setSwitch('ships', true);
    expect([casemates.moored, steps.gates]).toEqual([null, [[10.55, 13.15]]]);
    // the gate stands where the gangway of the stage ends
    const at = steps.find(-6669.6, -8490)!;
    expect((steps.gates[0]![0] + steps.gates[0]![1]) / 2).toBeCloseTo(at.s, 1);
    setSwitch('ships', false);
  });
});
