import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setSwitch } from '../../../../src/core/switches';
import type { BoxCollision } from '../../../../src/core/types';
import { Form } from '../../../../src/world/boulevard/form';
import { buildDeck, buildDeckGlass, buildHouse, buildHouseGlass, buildPlatform } from '../../../../src/world/harbour-bridges/pavilion';
import { buildMast, buildMouthDeck } from '../../../../src/world/harbour-bridges/mouth';
import { HOUSE_FLOOR, clear, deckAt, edgeOfPlanks, landingSides, MOUTH, MOUTH_AXIS, mouthAt, onBridge, PAVILION, PAVILION_AXIS as AXIS } from '../../../../src/world/harbour-bridges/plan';
import { editTile, floorsIn } from '../../../../src/world/harbour-bridges/tile';
import { inside } from '../../../../src/world/openings';
import { RaisedGround } from '../../../../src/world/raised';
import type { NearFiles } from '../../../../src/world/tiles/near';

const TILE = '-16_-15';
/** Does somebody 0.3 m thick touch a solid there? */
const blocked = (all: readonly BoxCollision[], [x, z]: readonly [number, number], y: number): boolean => all.some((b) => {
  const [c, d] = [Math.cos(b.rotation), Math.sin(b.rotation)];
  const [dx, dz] = [x - b.x, z - b.z];
  return Math.abs(dx * c - dz * d) < b.hx + 0.3 && Math.abs(dx * d + dz * c) < b.hz + 0.3 && y > b.y0 && y < b.y1;
});
const parts = { deck: buildDeck, house: buildHouse, platform: buildPlatform, deckGlass: buildDeckGlass, houseGlass: buildHouseGlass };
const made = Object.fromEntries(Object.entries(parts).map(([k, build]) => {
  const f = new Form([-7890, 36, -7220]);
  const solids = build(f);
  return [k, { f, solids, g: f.geometry() }];
})) as Record<keyof typeof parts, { f: Form; solids: BoxCollision[]; g: ReturnType<Form['geometry']> }>;

describe('the bridge with the pavilion', () => {
  beforeAll(() => setSwitch('harbourBridges', true));
  afterAll(() => setSwitch('harbourBridges', false));
  const ground = (): RaisedGround => {
    const r = new RaisedGround();
    r.add(floorsIn(TILE)!, TILE);
    return r;
  };

  it('is made of whole numbers only and of few triangles', () => {
    for (const { g } of Object.values(made)) expect([...g.getAttribute('position').array].every(Number.isFinite)).toBe(true);
    const sum = Object.values(made).reduce((n, { f }) => n + f.triangles, 0);
    expect(sum).toBeGreaterThan(5000);
    expect(sum).toBeLessThan(30000);
  });

  it('leads from quay to quay without a step higher than a kerb', () => {
    const r = ground();
    for (let s = -2; s < 145.8; s += 0.5) expect(Math.abs(r.topAt(...AXIS.at(s, 0))! - deckAt(s))).toBeLessThan(0.05);
    expect(Math.abs(deckAt(0) - 36)).toBeLessThan(0.1);
    expect(Math.abs(deckAt(146) - 36.5)).toBeLessThan(0.15);
  });

  it('has a stair from the deck to the low platform, and no plane that floats over it', () => {
    const r = ground();
    const { stair, platform } = PAVILION;
    const mid = (stair.s[0] + stair.s[1]) / 2;
    let was = r.topAt(...AXIS.at(mid, 5))!;
    for (let o = 5; o < 26; o += 0.25) {
      const now = r.topAt(...AXIS.at(mid, o))!;
      expect(was - now).toBeLessThan(0.25);
      expect(now - was).toBeLessThan(0.05);
      was = now;
    }
    expect(was).toBeCloseTo(platform.y);
  });

  it('takes the plain house, deck and stair of the world away, and nothing on the quays', () => {
    const gone = (s: number, o: number): boolean => clear().some((c) => inside(c, ...AXIS.at(s, o)));
    for (const [s, o] of [[20, 0], [80, 3], [140, -3], [43, 20], [48, -6.5]] as const) expect(gone(s, o)).toBe(true);
    for (const [s, o] of [[-6, 0], [152, 0], [3, 12], [145, 9]] as const) expect(gone(s, o)).toBe(false);
  });

  it('leaves no solid in the way of who walks along it or into the house', () => {
    const all = Object.values(made).flatMap((m) => m.solids);
    const hit = (s: number, o: number, y: number): boolean => blocked(all, AXIS.at(s, o), y);
    for (let s = 8; s < 143; s += 0.5) expect(hit(s, (edgeOfPlanks('south', s) + edgeOfPlanks('north', s)) / 2, deckAt(s) + 1)).toBe(false);
    for (let o = -1; o > -10.9; o -= 0.25) expect(hit(48.5, o, deckAt(48.5) + 1)).toBe(false);
    // the glass beside the door holds, and the step over the sill is a low one
    expect(hit(44, PAVILION.house.o[1] - 0.1, deckAt(48.5) + 1)).toBe(true);
    expect(Math.abs(PAVILION.house.glass + HOUSE_FLOOR - deckAt(48.5))).toBeLessThan(0.3);
    const { stair: t, platform: p } = PAVILION;
    for (let o = 3; o < 25; o += 0.25) expect(hit((t.s[0] + t.s[1]) / 2, o, (o < t.o[0] ? deckAt(43.6) : Math.max(p.y, deckAt(43.6) + ((p.y - deckAt(43.6)) * (o - t.o[0])) / (t.o[1] - t.o[0]))) + 0.9)).toBe(false);
  });

  it('puts its own floors into its tile and takes the mapped railings of the old deck out', () => {
    const run = (line: number[]): object => ({ line });
    const files = { road: { solid: { vertices: new Float32Array(), indices: new Uint32Array() } }, fences: { runs: [run([...AXIS.at(10, 5), ...AXIS.at(40, 5)]), run([...AXIS.at(10, 5), ...AXIS.at(10, 30)]), run([...AXIS.at(-20, 8), ...AXIS.at(-9, 8)])] } } as unknown as NearFiles;
    editTile('0_0', files);
    expect(files.fences!.runs.length).toBe(3);
    editTile(TILE, files);
    expect(files.fences!.runs.length).toBe(2);
    expect(files.road!.solid.indices.length).toBeGreaterThan(60);
    expect(onBridge([])).toBe(false);
  });

  it('lays the water below level, but leaves the bank and what is further off', () => {
    const samples = 251;
    const heights = { x0: -8000, z0: -7500, size: 500, samples, heights: new Float32Array(samples * samples).fill(PAVILION.water + 0.1) };
    const at = (x: number, z: number): number => Math.round((z + 7500) / 2) * samples + Math.round((x + 8000) / 2);
    const [below, bank, far] = [at(...AXIS.at(60, 0)), at(...AXIS.at(30, 0)), at(...AXIS.at(60, 40))];
    heights.heights[bank] = PAVILION.water + 2;
    editTile(TILE, { heights } as unknown as NearFiles);
    expect(heights.heights[below]! - PAVILION.water).toBeCloseTo(0, 4);
    expect(heights.heights[bank]! - PAVILION.water).toBeCloseTo(2, 4);
    expect(heights.heights[far]! - PAVILION.water).toBeCloseTo(0.1, 4);
  });
});

describe('the footbridge at the harbour mouth', () => {
  const made = [buildMouthDeck, buildMast].map((build) => {
    const f = new Form([-7663, 43, -7466]);
    return { f, solids: build(f) };
  });
  const r = new RaisedGround();
  for (const t of [TILE, '-16_-16']) r.add(floorsIn(t)!, t);

  it('has a deck without a step from landing to landing, at the height of the ramps', () => {
    for (let s = -6; s < 109; s += 0.5) expect(Math.abs(r.topAt(...MOUTH_AXIS.at(s, 0))! - mouthAt(s))).toBeLessThan(0.05);
    expect(mouthAt(0)).toBeCloseTo(43.74);
    expect(mouthAt(105)).toBeCloseTo(43.35);
    for (const [s, o] of [[-1, 3.4], [103.4, -3.8]] as const) expect(r.topAt(...MOUTH_AXIS.at(s, o))).toBeCloseTo(mouthAt(s));
  });

  it('is open along its deck and where the ramps come in, and closed on all other sides', () => {
    const all = made.flatMap((m) => m.solids);
    for (let s = -5; s < 108; s += 0.5) expect(blocked(all, MOUTH_AXIS.at(s, -0.25), mouthAt(s) + 1)).toBe(false);
    expect(blocked(all, MOUTH_AXIS.at(-1, 3.5), 44.7)).toBe(false);
    expect(blocked(all, MOUTH_AXIS.at(103.4, -3.9), 44.3)).toBe(false);
    for (const [s, o] of [[50, -2], [50, 1.5], [-4.7, -1.8], [-5, 1.8], [107.8, 1.3], [107.7, -2.2], [104, 3]] as const) expect(blocked(all, MOUTH_AXIS.at(s, o), mouthAt(s) + 0.7)).toBe(true);
    expect(MOUTH.ends.map((e) => landingSides(e).length)).toEqual([7, 7]);
  });

  it('carries a mast that meets over the middle, without a number that is none', () => {
    for (const { f } of made) expect([...f.geometry().getAttribute('position').array].every(Number.isFinite)).toBe(true);
    const y = made[1]!.f.geometry().getAttribute('position').array.filter((_, i) => i % 3 === 1);
    expect(Math.max(...y) + 43).toBeGreaterThan(64.8);
    expect(made.reduce((n, { f }) => n + f.triangles, 0)).toBeLessThan(25000);
  });
});
