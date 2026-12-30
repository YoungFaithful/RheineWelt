import { beforeEach, expect, test } from 'vitest';
import type { WaterShape } from '../../src/core/types';
import { BEYOND, forgetLevels, noteSheet, sheetAt, streamCuts, waterLevels, waterSheet } from '../../src/water/flat-water';

const TILE = { x0: 0, z0: 0, size: 100, samples: 51 };
/** A channel along z round x = 50: falls to the south by 1 cm per metre, its bed uneven, one bank higher than the other. */
const channel = (x: number, z: number): number => {
  const bed = 40 - z * 0.01 + 0.12 * Math.sin(z * 0.7) + 0.1 * (x - 50);
  return Math.min(43, bed + Math.max(0, Math.abs(x - 50) - 2) * 0.9);
};
const stream: WaterShape = { id: 's', kind: 'stream', width: 5, line: [50, 0, 50, 100] };

beforeEach(forgetLevels);

test('a stream is flat from bank to bank and never runs uphill', () => {
  const cuts = streamCuts([stream], channel);
  expect(cuts.length).toBeGreaterThan(40);
  for (let i = 1; i < cuts.length; i++) expect(cuts[i]!.level).toBeLessThanOrEqual(cuts[i - 1]!.level + 1e-9);
  const w = waterLevels([stream], TILE, channel)!;
  for (let j = 2; j < 49; j++) {
    const across = [24, 25, 26].map((i) => w.level[j * 51 + i]!);
    expect(Math.max(...across) - Math.min(...across)).toBeLessThan(0.01);
    expect(w.over[j * 51 + 25]!).toBeLessThan(0); // the bed is under water
    expect(w.over[j * 51 + 28]!).toBeGreaterThan(0); // the bank is not
  }
});

test('the level steps where the bed does', () => {
  const cuts = streamCuts([stream], (x, z) => channel(x, 0) - (z > 50 ? 1 : 0));
  expect(cuts.find((c) => c.z > 44)!.level - cuts.find((c) => c.z > 54)!.level).toBeCloseTo(1, 1);
});

test('a pond has one level, below its bank, also when tiles cut it', () => {
  const bowl = (x: number, z: number): number => 30 + 0.1 * Math.sin(x) + Math.max(0, Math.hypot(x - 100, z - 50) - 20) * 0.5;
  const ring = (from: number, to: number): number[] => Array.from({ length: 41 }, (_, i) => from + ((to - from) * i) / 40).flatMap((a) => [100 + 21 * Math.sin(a), 50 + 21 * Math.cos(a)]);
  const pond: WaterShape[] = [
    { id: 'p', kind: 'water', water: 'pond', rings: [ring(Math.PI, 2 * Math.PI)] },
    { id: 'p', kind: 'water', water: 'pond', rings: [ring(0, Math.PI)] },
  ];
  const [a, b] = [waterLevels(pond, TILE, bowl)!, waterLevels(pond, { ...TILE, x0: 100 }, bowl)!];
  const levels = [...a.level, ...b.level].filter((v) => !Number.isNaN(v));
  expect(Math.max(...levels) - Math.min(...levels)).toBe(0);
  expect(levels[0]).toBeGreaterThan(30);
  expect(levels[0]).toBeLessThan(31);
});

test('a harbour, and a pond that was half filled in, keep the painted water', () => {
  const ring = [10, 10, 90, 10, 90, 90, 10, 90];
  const of = (water: string, ground: (x: number, z: number) => number) => waterLevels([{ id: water, kind: 'water', water, rings: [ring] }], TILE, ground);
  expect(of('pond', () => 30)).not.toBeNull();
  expect(of('harbour', () => 30)).toBeNull();
  forgetLevels();
  expect(of('pond', (x) => (x > 40 ? 37 : 30))).toBeNull();
});

test('a pond whose survey tilts keeps the painted water where a level under its low bank would leave one end dry', () => {
  // as the pond at the palace: flat at 40.67, then up to 41.45; the bank at the low end is at 41.15
  const ground = (_: number, z: number): number => (z < 10 ? 41.15 : z > 90 ? 41.48 : 40.67 + Math.max(0, z - 40) * 0.0156);
  const pond: WaterShape = { id: 'tilted', kind: 'water', water: 'pond', rings: [[10, 10, 90, 10, 90, 90, 10, 90]] };
  expect(waterLevels([pond], TILE, ground)).toBeNull();
  // tilted a little, the level covers it
  const w = waterLevels([{ ...pond, id: 'level' }], TILE, (x, z) => (z < 10 || z > 90 || x < 10 || x > 90 ? 41.15 : 40.67 + z * 0.001))!;
  expect(w.over[25 * 51 + 25]!).toBeLessThan(0);
});

test('the sheet lies at the level and ends soon after the mapped edge', () => {
  const w = waterLevels([stream], TILE, channel)!;
  const s = waterSheet(w, TILE)!;
  expect(s.index.length).toBeGreaterThan(0);
  for (let i = 0; i < s.over.length; i++) {
    expect(Math.abs(s.position[i * 3]! - 50)).toBeLessThan(2.5 + BEYOND + 0.2);
    expect(s.sheet[i * 4]).toBe(1);
  }
});

test('a wall along the edge holds the water', () => {
  const low = (x: number, z: number): number => (x > 54 ? 39.8 : channel(x, 0) - z * 0); // low land behind it
  const wall = [52.5, 0, 52.5, 100];
  const reach = (walls: number[][]): number => Math.max(...waterSheet(waterLevels([stream], TILE, low, walls)!, TILE)!.position.filter((_, i) => i % 3 === 0));
  expect(reach([wall])).toBeLessThan(52.7);
  expect(reach([])).toBeGreaterThan(53);
});

test('the drawn sheet tells its height until its tile goes', () => {
  const w = waterLevels([stream], TILE, channel)!;
  const forget = noteSheet(w, TILE);
  expect(sheetAt(50, 50)).toBeCloseTo(w.level[25 * 51 + 25]!, 1);
  expect(sheetAt(50, 50)!).toBeGreaterThan(channel(50, 50));
  expect(sheetAt(70, 50)).toBeNull();
  forget();
  expect(sheetAt(50, 50)).toBeNull();
});

test('big rivers and land without water are left alone', () => {
  expect(waterLevels([{ id: 'r', kind: 'river', width: 200, line: [50, 0, 50, 100] }], TILE, () => 30)).toBeNull();
  expect(waterLevels([], TILE, () => 30)).toBeNull();
});

test('a stream runs on over a low bar of mud, a high bank stays dry', () => {
  const bar = (high: number) => (x: number, z: number): number => channel(x, z) + (Math.abs(z - 50) < 3 ? high : 0);
  const middle = 25 * 51 + 25;
  expect(waterLevels([stream], TILE, bar(0.45))!.over[middle]!).toBeGreaterThan(0);
  expect(waterLevels([stream], TILE, bar(0.45), [], false, {}, true)!.over[middle]!).toBeLessThan(0);
  forgetLevels();
  expect(waterLevels([stream], TILE, (x, z) => (Math.abs(z - 50) < 30 && x > 51 ? 42 : channel(x, z)), [], false, {}, true)!.over[middle + 1]!).toBeGreaterThan(0);
});
