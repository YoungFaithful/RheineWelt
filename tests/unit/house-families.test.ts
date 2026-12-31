// The colours of house rows: the caps hold for any town, neighbours differ in lightness, and a row that two tiles share
// gets one answer. Rules: src/world/house-families/rules.ts.
import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../src/core/types';
import { calm, linear, repaint, srgb } from '../../src/world/house-families';
import { BRICK, FLAT, PLASTER, ROOF, dressRows, hsv, plasterOf, type Dress, type House, type Range, type Rgb } from '../../src/world/house-families/rules';

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const street = (name: string, line: number[], cls = 'residential'): RoadLine => ({ id: name, class: cls, name, width: 6, line }) as RoadLine;
const box = (x: number, z: number, w: number, d: number): number[] => [x, z, x + w, z, x + w, z + d, x, z + d];

/** Two sides of a street and a side street, in any colours at all. */
function town(seed: number): { houses: House[]; roads: RoadLine[] } {
  const roll = seeded(seed);
  const any = (): Rgb => [roll(), roll(), roll()];
  const houses: House[] = [];
  for (const [n, z] of [['a', -18], ['b', 8]] as const) {
    for (let x = 0; x < 300; ) {
      const w = 8 + roll() * 8;
      const id = `${n}${Math.floor(roll() * 1e9)}`;
      houses.push({ id, fn: '31001_1000', h: 6 + roll() * 9, ring: box(x, z, w, 10), wall: any(), roof: any() });
      if (roll() < 0.1) houses.push({ id, fn: '31001_1000', h: 5, ring: box(x + 1, z + 10, 4, 2) }); // a second outline of the same house
      if (roll() < 0.4) houses.push({ id: `g${id}`, fn: '31001_2460', h: 2.6, ring: box(x + w, z + 3, 3, 6), wall: any(), roof: any() });
      x += w + (roll() < 0.5 ? 0 : 3 + roll() * 8);
    }
  }
  return { houses, roads: [street('Hauptstrasse', [-50, 0, 350, 0]), street('Querstrasse', [150, -100, 150, 100])] };
}
const fits = (c: Rgb, r: Range): boolean => {
  const [h, s, v] = hsv(c);
  const e = 1e-6;
  return h >= r.h[0] - e && h <= r.h[1] + e && s >= r.s[0] - e && s <= r.s[1] + e && v >= r.v[0] - e && v <= r.v[1] + e;
};
const rowsOf = (d: Map<string, Dress>): Dress[][] => {
  const rows = new Map<string, Dress[]>();
  for (const x of d.values()) rows.set(x.row, [...(rows.get(x.row) ?? []), x]);
  return [...rows.values()];
};

describe('colours of house rows', () => {
  it('keeps the caps in 300 towns of random colours', async () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { houses, roads } = town(seed);
      const all = await dressRows(houses, roads);
      expect(all.size).toBe(new Set(houses.map((h) => h.id)).size);
      for (const row of rowsOf(all)) {
        expect(new Set(row.map((d) => d.family)).size).toBeLessThanOrEqual(2); // brick is the third
        expect(new Set(row.map((d) => d.roofFamily)).size).toBe(1);
      }
      for (const d of all.values()) {
        expect(fits(d.plaster, PLASTER[d.family]) && fits(d.brick, BRICK) && fits(d.roof, ROOF[d.roofFamily]) && fits(d.flat, FLAT[d.roofFamily]), JSON.stringify(d)).toBe(true);
      }
    }
  });

  it('parts rows at streets and between the sides of one street', async () => {
    const { houses, roads } = town(7);
    const all = await dressRows(houses, roads);
    const main = houses.filter((h) => h.h > 4);
    const row = (h: House): string => all.get(h.id)!.row;
    const [a, b] = ['a', 'b'].map((n) => main.filter((h) => h.id.startsWith(n)));
    for (const h of a!) for (const o of b!) expect(row(h)).not.toBe(row(o));
  });

  it('keeps variety: houses next door (up to 8 m) differ in lightness', async () => {
    let [close, pairs] = [0, 0];
    for (let seed = 1; seed <= 60; seed++) {
      const { houses, roads } = town(seed);
      const all = await dressRows(houses, roads);
      const main = houses.filter((h, i) => h.h > 4 && houses.findIndex((o) => o.id === h.id) === i); // one outline each
      main.forEach((h, i) => {
        const o = main[i + 1];
        const [p, q] = [all.get(h.id)!, o && all.get(o.id)!];
        if (!q || p.row !== q.row || o!.ring[0]! - h.ring[2]! > 8) return;
        pairs++;
        if (Math.abs(hsv(p.plaster)[2] - hsv(q.plaster)[2]) < 0.02) close++;
      });
    }
    expect(pairs).toBeGreaterThan(500);
    expect(close / pairs).toBeLessThan(0.02);
  });

  it('gives a row one answer from both tiles it stands in, though each knows only its own colours', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { houses, roads } = town(seed);
      const from = (mine: (h: House) => boolean): Promise<Map<string, Dress>> =>
        dressRows([...houses].sort((a, b) => Number(mine(b)) - Number(mine(a))).map((h) => (mine(h) ? h : { id: h.id, fn: h.fn, h: h.h, ring: h.ring, beside: true })), roads);
      const [west, east] = [await from((h) => h.ring[0]! < 75), await from((h) => h.ring[0]! >= 75)];
      const [worn, roofs] = [new Map<string, Set<string>>(), new Map<string, Set<string>>()];
      for (const h of houses) {
        const d = (h.ring[0]! < 75 ? west : east).get(h.id)!;
        expect(west.get(h.id)!.row).toBe(east.get(h.id)!.row);
        worn.set(d.row, (worn.get(d.row) ?? new Set()).add(d.family));
        roofs.set(d.row, (roofs.get(d.row) ?? new Set()).add(d.roofFamily));
      }
      for (const families of worn.values()) expect(families.size).toBeLessThanOrEqual(2);
      for (const families of roofs.values()) expect(families.size).toBe(1);
    }
  });

  it('takes haze for haze, and leaves no loud colour on a painted corner', async () => {
    expect(plasterOf([0.7, 0.66, 0.78])).not.toBe('cream');
    const byte = (c: Rgb): Rgb => c.map((v) => Math.round(v * 255) / 255) as unknown as Rgb; // the file and the graphics card hold 8 bits
    const roll = seeded(3);
    const { houses, roads } = town(5);
    for (const dress of (await dressRows(houses, roads)).values()) {
      const any = (): Rgb => byte(linear([0.2 + 0.7 * roll(), 0.2 + 0.7 * roll(), 0.2 + 0.7 * roll()]));
      const [wall, roof] = [any(), any()];
      for (const brick of [false, true]) {
        const house = { dress, wall, roof, brick };
        const strength = (c: Rgb, kind: string, up: boolean): number => hsv(srgb(byte(repaint(c, kind, up, house))))[1];
        expect(strength(wall, 'render', false)).toBeLessThan(brick ? 0.45 : 0.24);
        expect(strength(any(), 'render', false)).toBeLessThan(brick ? 0.45 : 0.24);
        expect(strength(roof, 'tiles', true)).toBeLessThan(0.3);
        expect(strength(any(), 'gravel', true)).toBeLessThan(0.18);
      }
      const orange: Rgb = [0.8, 0.45, 0.2];
      expect(hsv(calm(orange))[1]).toBeCloseTo(0.36);
    }
  });

  it('leaves a house the colours that were read from its own picture', async () => {
    const { houses, roads } = town(5);
    const [dress] = (await dressRows(houses, roads)).values();
    const [wall, roof]: Rgb[] = [linear([0.72, 0.42, 0.38]), linear([0.55, 0.33, 0.29])];
    const house = { dress: dress!, wall, roof, brick: false, real: true };
    for (const [c, kind, up] of [[wall, 'render', false], [roof, 'tiles', true]] as const) repaint(c, kind, up, house).forEach((v, k) => expect(v).toBeCloseTo(c[k]!));
    expect(repaint(wall, 'render', false, { ...house, real: false })).not.toEqual(wall);
  });
});
