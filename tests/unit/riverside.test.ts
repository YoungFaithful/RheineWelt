// The river wall in front of the old town: the lines, the ground it changes, floors and walls.
import { describe, expect, it } from 'vitest';
import { splitBySlope } from '../../src/player/physics';
import { RaisedGround } from '../../src/world/raised';
import RIVER from '@region/content/water/river.json';
import { bedUnder } from '../../src/world/riverside/low-water';
import { banks, Bank, join, PLACES, ROOM } from '../../src/world/riverside/bank';
import { Basin, basins, OUT } from '../../src/world/riverside/basin';
import { buildBasin } from '../../src/world/riverside/harbour';
import { Ledge, ledges } from '../../src/world/riverside/ledge';
import { guests, KINDS, MOVES, taken } from '../../src/world/riverside/guests';
import { footOf, gaps, holes, items, loose, lowStones, type Taken } from '../../src/world/riverside/plan';
import { Riverside } from '../../src/world/riverside';
import { buildSolids, furniture } from '../../src/world/riverside/solids';
import { setSwitch } from '../../src/core/switches';
import { MOVES as SHARED, RATE, straightViews, wrongMoments } from '../../src/game/events/shared/crowd/moves';
import { known } from '../../src/world/riverside/details';
import { Area, areas, cafes, covered, groups, lowQuay, strolls, things, upperAt } from '../../src/world/riverside/square';
import { strolling, Track } from '../../src/world/riverside/strollers';
import { thingSolids } from '../../src/world/riverside/details';
import { benchSolids, buildArea } from '../../src/world/riverside/court';
import { buildBank } from '../../src/world/riverside/build';
import { Shape } from '../../src/world/riverside/shape';
import { buildItems } from '../../src/world/riverside/terrace';
import { editTile, keepFree } from '../../src/world/riverside/tile';
import { DECK, drawFloats, drawGangways, floatSolids, LANDING, MARINA, piers, QUAYS, tilt } from '../../src/world/riverside/marina';
import { tips } from '../../src/world/riverside/tip';
import { MOORINGS } from '../../src/water/moorings';
import type { NearFiles } from '../../src/world/tiles/near';
import river from '@region/content/water/river.json';
import levels from '@region/content/water/levels.json';
import { RiverLevel, level } from '../../src/water/level';
import type { LevelsFile } from '../../src/water/level/days';
import { River, type RiverFile } from '../../src/water/level/river';
import { Swimmer } from '../../src/water/swimmer';
import { Water } from '../../src/vehicles/water';

/** A tile whose ground falls evenly from the promenade to the quay, with a road tunnel behind the wall. */
function tile(b: Bank): NearFiles {
  const [ix, iz] = b.data.tile.split('_').map(Number) as [number, number];
  const t = { x0: ix * 500, z0: iz * 500, size: 500, samples: 251, heights: new Float32Array(251 * 251) };
  for (let j = 0; j < 251; j++) for (let i = 0; i < 251; i++) {
    const q = b.find(t.x0 + i * 2, t.z0 + j * 2);
    t.heights[j * 251 + i] = !q ? 30 : q.d < -4.2 ? 25.5 : q.d < 0 ? 35.8 : q.d < 8 ? 35.8 - (q.d / 8) * 3.1 : q.d < b.wide(Math.min(b.length, Math.max(0, q.s))) ? 32.7 : b.data.water;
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
      if (q && q.s > 1 && q.s < b.length - 1 && q.d > b.wide(q.s) + 1) expect(Math.abs(t.heights[j * t.samples + i]! - b.data.water)).toBeLessThan(0.11);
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

  it('draws wall and things with sound numbers only', () => {
    const m = new Shape();
    const halos: number[] = [];
    m.warp = ([s, y, d]) => [b.at(s, d).x, y, b.at(s, d).z];
    buildBank(m, b);
    buildItems(m, b, items(b).items, { halos }, (v) => v);
    const g = m.geometry();
    for (const name of Object.keys(g.attributes)) expect([...g.getAttribute(name).array].every(Number.isFinite), name).toBe(true);
    expect(halos.every(Number.isFinite)).toBe(true);
  });

  it('carries a player on both levels and on the stairs', () => {
    const raised = new RaisedGround();
    raised.add(floors);
    const top = (s: number, d: number, below?: number): number | null => raised.topAt(b.at(s, d).x, b.at(s, d).z, below);
    for (let s = 1; s < b.length; s += 3) {
      if (!b.data.plain) expect(top(s, -1)!, `promenade ${s}`).toBeCloseTo(b.top(s), 1);
      if (s < 7 || s > b.length - 7) continue; // seams
      const out = Math.min(4.5, b.wide(s) - 0.3);
      expect(Math.abs(top(s, out)! - (b.riseAt(s, out) ?? b.floor(s, out))), `quay ${s}`).toBeLessThan(0.06);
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
    // nothing but the ground lies at the parliament and in the harbour: there all stays
    if (b.data.keeps) return expect([...b.bare(v, index)]).toEqual(index);
    expect([...b.bare(v, index)]).toEqual([3, 4, 5, 9, 10, 11]);
    expect([...b.bare(v, index, true)]).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('leaves the deck of a bridge that crosses it alone', () => {
    const [s, y] = [b.length / 2, b.top(b.length / 2) + 9];
    for (const d of [-3, 1, b.wide(s) + 2]) {
      const deck = [[d, 0], [d + 1, 0], [d, 1]].flatMap(([e, along]) => [b.at(s + along!, e!).x, y, b.at(s + along!, e!).z]);
      expect([...b.bare(deck, [0, 1, 2])], `${d} m from the wall`).toEqual([0, 1, 2]);
      expect(covered(deck[0]!, y, deck[2]!), `${d} m from the wall`).toBe(false);
    }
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
    const f = tile(new Bank(PLACES.find((p) => p.id === 'casemates')!));
    editTile('-14_-17', f);
    const south = tile(new Bank(PLACES.find((p) => p.id === 'rathausufer-south')!));
    editTile('-14_-16', south);
    f.trees.push(...south.trees);
    const solid = [...PLACES.flatMap((p) => furniture(new Bank(p), items(new Bank(p)).items, true)), ...thingSolids(things, upperAt), ...areas().flatMap((a) => benchSolids(a))].map((o) => ({ x: o.x, z: o.z, r: Math.min(o.hx, o.hz) }));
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

describe.each(PLACES.filter((p) => p.joins?.[1]))('where the next stretch follows on $id', (place) => {
  const [b, c] = [new Bank(place), new Bank(PLACES.find((p) => p.id === place.joins![1])!)];
  for (const q of [b, c]) {
    const f = tile(q);
    q.edit(f, { ...f.heights, heights: f.heights.heights.slice() });
  }
  const raised = new RaisedGround();
  raised.add(join(buildSolids(b).floors, buildSolids(c).floors));

  it('both know of each other and end at one point, turned alike', () => {
    expect(c.data.joins![0]).toBe(b.data.id);
    for (const d of [-12, 0, 5]) expect(Math.hypot(b.at(b.length, d).x - c.at(0, d).x, b.at(b.length, d).z - c.at(0, d).z)).toBeLessThan(0.02);
  });
  it('there is neither a gap nor a lip', () => {
    for (let d = -Math.min(b.data.deck, c.data.deck) + 0.3; d < Math.min(b.wide(b.length), c.wide(0)) - 0.3; d += 0.353) {
      if (Math.abs(d) < 0.3) continue;
      let last: number | null = null;
      for (let s = -3.03; s < 3; s += 0.1) {
        const p = s < 0 ? b.at(b.length + s, d) : c.at(s, d);
        const y = raised.topAt(p.x, p.z);
        expect(y, `${s} ${d}`).not.toBeNull();
        if (last !== null) expect(Math.abs(y! - last), `${s} ${d}`).toBeLessThan(0.05);
        last = y;
      }
    }
  });
});

describe('the ramp at the old harbour', () => {
  const b = new Bank(PLACES.find((p) => p.rise)!);
  const f = tile(b);
  b.edit(f, { ...f.heights, heights: f.heights.heights.slice() });
  const raised = new RaisedGround();
  raised.add(buildSolids(b).floors);
  const { from, up, to, wide, stair } = b.data.rise!;
  const top = (s: number, d: number): number => raised.topAt(b.at(s, d).x, b.at(s, d).z)!;

  it('leads from the quay up to the promenade without a step, no steeper than one in fifteen', () => {
    for (const d of [1.01, 3.3, 6.03]) {
      for (let s = from - 3.013; s < up + 2; s += 0.25) expect(Math.abs(top(s + 0.25, d) - top(s, d)), `${s} ${d}`).toBeLessThan(0.25 / 15 + 0.004);
      expect(top(to - 2, d)).toBeCloseTo(b.top(to - 2), 1);
    }
    for (let d = -2.03; d < wide - 1; d += 0.25) expect(Math.abs(top(up + 3, d + 0.25) - top(up + 3, d)), `${d}`).toBeLessThan(0.05);
  });
  it('has steps down from its level end that one can walk', () => {
    for (let d = -1.03; d < wide; d += 0.25) expect(Math.abs(top(to + stair / 2 + 0.07, d + 0.25) - top(to + stair / 2 + 0.07, d)), `${d}`).toBeLessThan(0.2);
    expect(top(to + stair / 2 + 0.07, wide + 0.5)).toBeCloseTo(b.floor(to + stair / 2, wide + 0.5), 1);
  });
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

describe('somebody on the bank at high water', () => {
  /** Every point of the bank at every half metre of rise: the height of its floor, and metres of water he stands in there. */
  const stands = (floorOf: (b: Bank, s: number, d: number) => number, ds: readonly number[], see: (o: { at: string; floor: number; solid: number; surface: number; depth: number; blind: number }) => void): void => {
    setSwitch('riverside', true);
    const flood = new River(river as unknown as RiverFile);
    flood.dug = lowQuay;
    const now = (level.now = new RiverLevel(flood, levels as unknown as LevelsFile));
    const own = PLACES.map((p) => new Bank(p));
    const raised = new RaisedGround();
    for (const id of new Set(own.map((b) => b.data.tile))) {
      const f = tile(own.find((b) => b.data.tile === id)!);
      const t = f.heights;
      for (let k = 0; k < t.heights.length; k++) {
        const [x, z] = [t.x0 + (k % 251) * 2, t.z0 + Math.floor(k / 251) * 2];
        const q = own.map((b) => b.find(x, z)).find((o) => o && o.d > 0);
        t.heights[k] = q ? 32.7 : 35.8;
      }
      editTile(id, f);
      raised.add(f.road!.solid, id);
      now.take(f.heights);
    }
    const water = new Water([]);
    for (const rise of [3.5, 4, 4.5, 5, 5.5, 'high'] as const) {
      now.set(rise);
      const stand = (ground: number | null, x: number, z: number, from = Infinity): number | null => (ground === null ? null : Math.max(ground, raised.topAt(x, z, from + 2) ?? ground));
      const surface = (x: number, z: number): number => now.groundAt(x, z)! + Math.max(0, now.water(x, z) ?? 0);
      const world = { water: () => water, groundAt: (x: number, z: number, from?: number) => stand(surface(x, z), x, z, from), bounds: () => ({ x0: -1e4, x1: 1e4, z0: -1e4, z1: 1e4 }), firm: () => false };
      const [seeing, blind] = [new Swimmer({ ...world, floorAt: (x, z, from) => stand(now.groundAt(x, z), x, z, from) }), new Swimmer(world)];
      for (const b of own) for (let s = 8; s < b.length - 8; s += 3) for (const d of ds) {
        if (d < 0 && b.data.plain) continue; // no promenade there, only the ground
        const { x, z } = b.at(s, d);
        const floor = floorOf(b, s, d);
        const wet = surface(x, z);
        const feet = Math.max(floor, wet);
        see({ at: `${b.data.id} ${s} ${d} at ${rise}`, floor, solid: raised.topAt(x, z, feet + 0.2) ?? floor, surface: wet, depth: seeing.depthFor(x, feet, z), blind: blind.depthFor(x, feet, z) });
      }
    }
    level.now = null;
  };

  it('stands on the paving of the promenade, not in it, though the water reaches in under it', () => {
    let sunk = 0;
    stands((b, s, d) => b.deck(s, d), [-0.5, -1, -2, -3], (o) => {
      if (o.blind > 0.9) sunk++;
      if (o.floor > o.surface) expect(o.depth, o.at).toBe(0);
    });
    expect(sunk).toBeGreaterThan(0); // by the map alone he would be in it to the chest
  });

  it('stands in the water on the quay below, as deep as it is over the floor', () => {
    let wet = 0;
    stands((b, s, d) => b.floor(s, d), [1.5, 3], (o) => {
      if (o.surface <= o.solid + 0.1) return; // `solid`: a flight of stairs stands on the quay here and there
      wet++;
      expect(Math.abs(o.depth - (o.surface - o.solid)), o.at).toBeLessThan(0.15);
    });
    expect(wet).toBeGreaterThan(0);
  });

  it('is wet in the casemates under the promenade', () => {
    let wet = 0;
    stands((b, s) => b.floor(s, 0.5), [-2], (o) => {
      if (!o.at.startsWith('casemates') || o.surface <= o.floor + 0.1) return;
      wet++;
      expect(o.depth, o.at).toBeGreaterThan(0);
    });
    expect(wet).toBeGreaterThan(0);
  });
});

/** Ground at one height, with nothing on it. */
function level0(id: string, y: number): NearFiles {
  const [ix, iz] = id.split('_').map(Number) as [number, number];
  return { heights: { x0: ix * 500, z0: iz * 500, size: 500, samples: 251, heights: new Float32Array(251 * 251).fill(y) }, walls: null, road: { solid: { vertices: new Float32Array(0), indices: new Uint32Array(0) }, hide: new Uint8Array(0) }, ways: null, trees: [], shrubs: [], invented: [], fences: null, kerbs: [], classes: null, whole: true };
}
const sound = (m: Shape, halos: number[]): void => {
  const g = m.geometry();
  for (const name of Object.keys(g.attributes)) expect([...g.getAttribute(name).array].every(Number.isFinite), name).toBe(true);
  expect(halos.every(Number.isFinite)).toBe(true);
};

describe('the old harbour', () => {
  setSwitch('riverside', true);
  const made = basins().map((o) => new Basin(o.data));
  const b = made[0]!;
  const f = level0(b.data.tile, 33);
  const { heights: t } = f;
  b.edit(f, { ...t, heights: t.heights.slice() });

  it('has level water with no ground looking out of it, and leaves the land beyond its paving alone', () => {
    for (let k = 0; k < t.heights.length; k++) {
      const away = b.away(t.x0 + (k % 251) * 2, t.z0 + Math.floor(k / 251) * 2);
      if (away < 0) expect(t.heights[k]).toBeCloseTo(b.data.level, 3);
      if (away > OUT) expect(t.heights[k]).toBe(33);
    }
  });

  it('is drawn with sound numbers only, and so are its solids', () => {
    const [m, halos]: [Shape, number[]] = [new Shape(), []];
    buildBasin(m, b, (v) => v, halos);
    sound(m, halos);
    for (const s of [f.walls!, f.road!.solid]) expect(s.vertices.every(Number.isFinite)).toBe(true);
    expect(b.things().every((o) => Object.values(o).every((v) => typeof v !== 'number' || Number.isFinite(v)))).toBe(true);
  });

  it('has a floor all the way round', () => {
    const floors = new RaisedGround();
    floors.add(f.road!.solid, 'floors');
    b.data.sides.forEach((_, i) => {
      for (let s = 0.5; s < b.long(i) - 0.5; s += 1) for (const d of [0.4, 1.5]) {
        const p = b.at(i, s, d);
        expect(floors.topAt(p.x, p.z), `${i} ${s} ${d}`).toBeGreaterThan(b.data.level + 1);
      }
    });
  });

  it('has its boat afloat, clear of the walls', () => {
    const { side, from, off, length, wide } = b.data.boat;
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const p = b.at(side, from + (x * length) / 2, off + (z * wide) / 2);
      expect(b.away(p.x, p.z)).toBeLessThan(-0.5);
    }
  });
});

describe('the wall over the lawn', () => {
  const o = new Ledge(ledges()[0]!.data);
  const f = level0(o.data.tile, 34);
  o.edit(f, { ...f.heights, heights: f.heights.heights.slice() });

  it('has sound numbers only', () => {
    const [m, halos]: [Shape, number[]] = [new Shape(), []];
    o.draw(m, (v) => v, halos);
    sound(m, halos);
    for (const s of [f.walls!, f.road!.solid]) expect(s.vertices.every(Number.isFinite)).toBe(true);
  });

  it('carries whoever walks above it and at its foot, with no ground through the bed', () => {
    const floors = new RaisedGround();
    floors.add(f.road!.solid, 'floors');
    for (let s = 1; s < o.length - 1; s += 2) {
      const [a, c] = [o.at(s, -1.5), o.at(s, 2)];
      expect(floors.topAt(a.x, a.z)).toBeCloseTo(o.data.top, 2);
      expect(floors.topAt(c.x, c.z)).toBeCloseTo(o.bed(s), 1);
    }
  });
});

describe('the high quays from the parliament to the old trade harbour', () => {
  const high = PLACES.filter((p) => p.keeps && p.quayWall).map((p) => new Bank(p));

  it('are upright down to the water, at every place', () => {
    for (const b of high) {
      const t = level0(b.data.tile, b.data.foot).heights;
      const f = { ...level0(b.data.tile, b.data.foot), heights: t };
      b.edit(f, { ...t, heights: t.heights.slice() });
      const { walls } = buildSolids(b);
      for (let s = 3; s < b.length - 3; s += 5) {
        const d = b.wide(s);
        // some triangle of the wall spans from under the water to the paving there
        const p = b.at(s, d);
        let [low, top] = [Infinity, -Infinity];
        for (let k = 0; k < walls.indices.length; k += 3) {
          const c = [0, 1, 2].map((e) => walls.indices[k + e]! * 3);
          if (Math.min(...c.map((i) => Math.hypot(walls.vertices[i]! - p.x, walls.vertices[i + 2]! - p.z))) > 3) continue;
          for (const i of c) (low = Math.min(low, walls.vertices[i + 1]!)), (top = Math.max(top, walls.vertices[i + 1]!));
        }
        expect(low, `${b.data.id} ${s}`).toBeLessThan(b.data.water - 1);
        expect(top).toBeGreaterThan(b.data.edge);
      }
    }
  });

  it('one can walk from the low path up the steps onto the half round at the bridge', () => {
    const b = high.find((o) => o.data.head)!;
    const { floors } = buildSolids(b);
    const ground = new RaisedGround();
    ground.add(floors, 'floors');
    let last = b.data.head!.low;
    for (let s = -7; s <= 0.9; s += 0.2) {
      const p = b.at(s, -1.3);
      const y = ground.topAt(p.x, p.z) ?? last;
      expect(Math.abs(y - last), `${s}`).toBeLessThan(0.25);
      last = y;
    }
    expect(last).toBeGreaterThan(b.data.foot - 0.1);
    const p = b.at(-b.wide(0) / 4, b.wide(0) / 2);
    expect(ground.topAt(p.x, p.z)).toBeCloseTo(b.data.foot, 1);
  });

  it('find a place for every point round them, past a short neighbour as well', () => {
    for (const b of high) for (let i = 0; i < b.data.line.length; i++) for (let dx = -58; dx <= 58; dx += 7) for (let dz = -38; dz <= 38; dz += 7) {
      const [x, z] = [b.data.line[i]![0]! + dx, b.data.line[i]![1]! + dz];
      const q = b.find(x, z);
      if (q) expect(Number.isFinite(q.s + q.d + b.lower(x, z)), `${b.data.id} ${x} ${z}`).toBe(true);
    }
  });

  it('keep what the map has from hanging in the air before their edge, or where the old wall over the lawn stood', () => {
    setSwitch('riverside', true);
    const strips = keepFree();
    const kept = (x: number, z: number): boolean => strips.some((k) => {
      const l = Math.hypot(k.bx - k.ax, k.bz - k.az) || 1;
      const u = Math.min(1, Math.max(0, ((x - k.ax) * (k.bx - k.ax) + (z - k.az) * (k.bz - k.az)) / l / l));
      return Math.hypot(k.ax + (k.bx - k.ax) * u - x, k.az + (k.bz - k.az) * u - z) < k.r;
    });
    for (const b of high) for (let s = 1; s < b.length; s += 5) for (const over of [-2.6, 0.5, 4]) {
      const p = b.at(s, b.wide(s) + over);
      expect(kept(p.x, p.z), `${b.data.id} ${s} ${over}`).toBe(true);
    }
    for (const [x, z] of [[-6882.7, -7846.7], [-6900, -7808]] as const) expect(kept(x, z)).toBe(true);
  });

  it('let everybody through where a bridge lands', () => {
    const b = high.find((o) => o.data.id === 'trade-harbour')!;
    expect(b.gates).toHaveLength(1);
    expect(b.gates[0]![1] - b.gates[0]![0]).toBeGreaterThan(7);
  });
});

describe('the marina and the point before it', () => {
  it('has piers that begin at the quay, with boats that touch neither each other nor the house there', () => {
    setSwitch('riverside', true);
    expect(piers()).toHaveLength(6);
    const boxes = floatSolids(0);
    for (const b of boxes) for (const v of Object.values(b)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
    for (const p of piers()) {
      expect(p.to - p.foot, 'room for boats').toBeGreaterThan(9);
      const by = (side: number) => p.boats.filter((b) => b.side === side).sort((a, b) => a.s - b.s);
      for (const side of [1, -1]) by(side).slice(1).forEach((b, i) => expect(b.s - by(side)[i]!.s).toBeGreaterThan(3.5));
    }
    expect(piers().flatMap((p) => p.boats).length).toBeGreaterThan(25);
  });

  it('floats: a gangway stays on the quay at one end and rides with its pier at the other', () => {
    for (const quay of ['high', 'low'] as const) {
      const [a, b, c] = tilt(quay)!;
      for (const p of piers()) if (p.quay > MARINA.level + 5 === (quay === 'high')) {
        expect(Math.abs(a * p.x + b * p.z + c)).toBeLessThan(0.05);
        expect(Math.abs(a * (p.x + p.ux * p.foot) + b * (p.z + p.uz * p.foot) + c - 1)).toBeLessThan(0.05);
      }
    }
    const [low, up] = [floatSolids(-1), floatSolids(3)];
    expect(up[2]!.y1 - low[2]!.y1).toBeCloseTo(4);
  });

  it('leaves water under all that floats when the river is at its lowest, and stones reach below that', () => {
    const [low, { level }] = [-3.57, MARINA];
    const [tip] = tips();
    tip!.before = { ...level0(tip!.data.tile, 29) } as never;
    const n = tip!.data.crest.length;
    const fans = Array.from({ length: n }, (_, i) => Array.from({ length: 16 }, (_, k) => tip!.stone(i, k)));
    for (const f of fans) expect(f.at(-1)![1]).toBeLessThan(level + low - 0.8);
    // the pontoon at the point: no stone sticks out of the water where it lies
    const [stage] = floatSolids(low);
    for (const f of fans) for (let k = 1; k < f.length; k++) for (const t of [0, 0.25, 0.5, 0.75]) {
      const [x, y, z] = [0, 1, 2].map((c) => f[k - 1]![c]! + (f[k]![c]! - f[k - 1]![c]!) * t) as [number, number, number];
      const [dx, dz, c, s] = [x - stage!.x, z - stage!.z, Math.cos(stage!.rotation!), Math.sin(stage!.rotation!)];
      if (Math.abs(dx * c - dz * s) < stage!.hx && Math.abs(dx * s + dz * c) < stage!.hz!) expect(y, `${x} ${z}`).toBeLessThan(level + low);
    }
    // its gangway passes over all stones, also between their corners
    for (let i = 1; i < n; i++) for (let k = 1; k < 16; k++) for (let u = 0; u <= 1; u += 0.1) for (let v = 0; v <= 1; v += 0.1) {
      const [x, y, z] = [0, 1, 2].map((c) => (fans[i - 1]![k - 1]![c]! * (1 - v) + fans[i - 1]![k]![c]! * v) * (1 - u) + (fans[i]![k - 1]![c]! * (1 - v) + fans[i]![k]![c]! * v) * u) as [number, number, number];
      const [s, d] = [(x - LANDING.x) * LANDING.ux + (z - LANDING.z) * LANDING.uz, (z - LANDING.z) * LANDING.ux - (x - LANDING.x) * LANDING.uz];
      if (s < 0 || s > LANDING.foot || Math.abs(d) > 0.8) continue;
      expect(y, `${s} ${d}`).toBeLessThan(LANDING.quay + (level + low + DECK - LANDING.quay) * (s / LANDING.foot) - 0.14);
    }
    // at the survey's level the stones that sink with it close the hollow
    const sinking = new Shape();
    tip!.drawSinking(sinking, (v) => v);
    const sunk = sinking.geometry().getAttribute('position');
    expect(sunk.count).toBeGreaterThan(0);
    expect(sunk.count / 3).toBeLessThan(80);
    for (let i = 0; i < sunk.count; i++) expect(Number.isFinite(sunk.getX(i) + sunk.getY(i) + sunk.getZ(i))).toBe(true);
    // it ends on the pontoon at every level
    const [a, b, c] = tilt('point')!;
    const end = [LANDING.x + LANDING.ux * LANDING.foot, LANDING.z + LANDING.uz * LANDING.foot] as const;
    expect(a * end[0] + b * end[1] + c).toBeCloseTo(1);
    expect(a * LANDING.x + b * LANDING.z + c).toBeCloseTo(0);
    for (const b of banks()) if (b.data.quayWall || b.data.rocks) expect(b.data.water + lowStones(b.data).at(-1)![1], b.data.id).toBeLessThan(b.data.water + low);
    for (const q of banks()) if (q.data.keeps && q.data.quayWall) for (const p of piers()) {
      const f = q.find(p.x + p.ux * p.from, p.z + p.uz * p.from);
      if (!f || f.s < 0 || f.s > q.length) continue;
      const out = f.d - q.wide(f.s);
      const steps = lowStones(q.data);
      const y = out > steps[1]![0] ? -9 : steps[0]![1] + ((steps[1]![1] - steps[0]![1]) * (out - steps[0]![0])) / (steps[1]![0] - steps[0]![0]);
      if (out > 0 && out < 15) expect(y, `${q.data.id} ${out}`).toBeLessThan(low);
    }
  });

  it('has a bed that lies just under the stones at low water, and deep enough for the boats behind them', () => {
    const river = new River(RIVER as never);
    river.built = bedUnder();
    const low = -3.57;
    for (const b of banks()) if (b.data.quayWall || b.data.rocks) for (let s = 24; s < b.length - 24; s += 11) {
      const steps = lowStones(b.data);
      for (let d = steps[0]![0]; d < steps.at(-1)![0] - 1; d += 1.3) {
        const p = b.at(s, b.wide(s) + d);
        const [x, z] = [Math.round(p.x / 2) * 2, Math.round(p.z / 2) * 2];
        const q = b.find(x, z)!;
        const out = q.d - b.wide(q.s);
        const k = steps.findIndex(([e]) => e >= out);
        if (k < 1) continue;
        const [[e0, y0], [e1, y1]] = [steps[k - 1]!, steps[k]!];
        const stone = y0 + ((y1 - y0) * (out - e0)) / (e1 - e0);
        const w = river.at(x, z, b.data.water, low);
        if (w.water >= 0) continue;
        expect(w.y - b.data.water, `${b.data.id} ${s} ${d}`).toBeLessThan(stone);
        expect(w.y - b.data.water, `${b.data.id} ${s} ${d}`).toBeGreaterThan(stone - 1.2);
      }
      if (!b.data.keeps || !b.data.quayWall || (b.data.toe ?? 5.5) > 10) continue;
      const p = b.at(s, b.wide(s) + steps.at(-1)![0] + 3);
      expect(river.at(Math.round(p.x / 2) * 2, Math.round(p.z / 2) * 2, b.data.water, low).water, `${b.data.id} ${s}`).toBeGreaterThan(1);
    }
  });

  it('shows no ground through the stones, whatever the level: the drawn triangles, not only their corners', () => {
    const river = new River(RIVER as never);
    river.built = bedUnder();
    const worst: string[] = [];
    type Line = readonly (readonly [number, number])[];
    const look = (id: string, level: number, line: Line | ((i: number) => Line), n: number, at: (i: number, d: number) => readonly [number, number]): void => {
      for (const low of [-3.57, -2.6, -1.5]) {
        const corner = (x: number, z: number): number => river.at(x, z, level, low).y - level;
        let [most, where] = [0, ''];
        for (let i = 0; i <= n; i++) for (let stones = typeof line === 'function' ? line(i) : line, d = stones[0]![0] + 1; d < stones.at(-1)![0]; d += 0.35) {
          const [x, z] = at(i, d);
          const [u, v] = [Math.floor(x / 2) * 2, Math.floor(z / 2) * 2];
          const [s, r] = [(x - u) / 2, (z - v) / 2];
          // the two triangles of a cell meet in the line from its corner in the east to the one in the south
          const [b, c] = [corner(u + 2, v), corner(u, v + 2)];
          const y = s + r < 1 ? corner(u, v) * (1 - s - r) + b * s + c * r : corner(u + 2, v + 2) * (s + r - 1) + b * (1 - r) + c * (1 - s);
          const k = stones.findIndex(([e]) => e >= d);
          const [[e0, y0], [e1, y1]] = [stones[k - 1]!, stones[k]!];
          const over = y - Math.max(low, y0 + ((y1 - y0) * (d - e0)) / (e1 - e0));
          if (over > most) [most, where] = [over, `${i}/${n} ${d.toFixed(1)}`];
        }
        if (most > 0.12) worst.push(`${id} ${low}: ${most.toFixed(2)} at ${where}`);
      }
    };
    for (const b of banks()) if (b.data.quayWall || b.data.rocks) {
      const n = Math.floor((b.length - 48) / 1.7);
      const { rocks, keeps, toe = 5.5 } = b.data;
      look(b.data.id, b.data.water, keeps && !rocks ? [[toe * 0.8 - 0.6, 0.14], ...lowStones(b.data)] : lowStones(b.data), n, (i, d) => {
        const p = b.at(24 + i * 1.7, b.wide(24 + i * 1.7) + d);
        return [p.x, p.z];
      });
    }
    for (const t of tips()) {
      // its first and last three metres lie on the stones of the walls beside it
      const n = (t.data.crest.length - 1) * 4 - 6;
      look(t.data.id, t.data.level, (i) => t.outside((i + 3) / 4).stones, n, (i, d) => t.outside((i + 3) / 4).at(d));
    }
    expect(worst).toEqual([]);
  });

  it('leaves the berths free where a boat waits for the player', () => {
    const berths = piers().flatMap((p) => p.berth ?? []);
    expect(berths).toHaveLength(3);
    berths.forEach((b, i) => {
      const m = MOORINGS.find((o) => o.id === `marina-${i + 1}`)!;
      expect(Math.hypot(m.x - b.x, m.z - b.z), `${m.id} ${b.x} ${b.z} ${b.bow}`).toBeLessThan(0.2);
      expect(Math.abs(m.bow! - b.bow)).toBeLessThan(1);
    });
  });

  it('is drawn with sound numbers and little enough, and the stones look up', () => {
    const m = new Shape();
    drawFloats(m, (v) => v, []);
    for (const quay of QUAYS) drawGangways(m, (v) => v, quay);
    const [tip] = tips();
    tip!.before = { ...level0(tip!.data.tile, 34) } as never;
    const from = m.geometry().getAttribute('position').count;
    expect(from / 3).toBeLessThan(40000);
    tip!.draw(m, (v) => v);
    const [p, n] = [m.geometry().getAttribute('position'), m.geometry().getAttribute('normal')];
    for (let i = 0; i < p.count; i++) if (!Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))) throw new Error(`bad number at ${i}`);
    for (let i = from; i < from + 6 * 6; i++) expect(n.getY(i)).toBeGreaterThan(0);
  });
});
