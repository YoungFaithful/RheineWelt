// The far view: its rules, and the join of its ground with the detailed tiles.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { crownGeometry } from '../../src/world/overview/crown';
import { EDGE, INNER, readTile, snapBorder, type OverviewManifest } from '../../src/world/overview/format';
import { FAR, KEEP, SHARP_KEEP, aloft, dropTile, photoBudget, photoBytes, photoSize, tileDistance, wantedTiles } from '../../src/world/overview/rules';
import { loadWorld } from './helpers';

const grid = Array.from({ length: 400 }, (_, k) => ({ id: `${(k % 20) - 10}_${Math.floor(k / 20) - 10}`, x0: ((k % 20) - 10) * 500, z0: (Math.floor(k / 20) - 10) * 500 }));
const NONE = new Set<string>();
const spec = FAR.medium;

describe('far view: which tiles', () => {
  const detailed = new Set(['0_-2', '1_-2', '0_-1', '1_-1']);
  it('never one that is shown in detail, never beyond the far distance, never more than the budget', () => {
    for (const s of Object.values(FAR)) {
      const w = wantedTiles(grid, { x: 100, z: -900 }, () => true, s, detailed);
      expect(w.length).toBeLessThanOrEqual(s.tiles);
      expect(w.length).toBeGreaterThan(20);
      for (const t of w) {
        expect(detailed.has(t.id)).toBe(false);
        expect(tileDistance(t, 100, -900)).toBeLessThan(s.far);
      }
    }
  });
  it('those in the picture first, near before far', () => {
    const east = (t: { x0: number }): boolean => t.x0 >= 0;
    const w = wantedTiles(grid, { x: 100, z: -900 }, east, spec, NONE);
    const firstBehind = w.findIndex((t) => !east(t));
    expect(firstBehind).toBeGreaterThan(5);
    expect(w.slice(firstBehind).some(east)).toBe(false);
    const d = w.slice(0, firstBehind).map((t) => tileDistance(t, 100, -900));
    expect([...d].sort((a, b) => a - b)).toEqual(d);
  });
  it('in the air holds the whole circle and what comes into it ahead', () => {
    for (const q of ['low', 'medium', 'high'] as const) {
      const s = aloft(FAR[q]);
      const big = Array.from({ length: 1600 }, (_, k) => ({ id: `${k}`, x0: ((k % 40) - 20) * 500, z0: (Math.floor(k / 40) - 20) * 500 }));
      const eye = { x: 130, z: -70 };
      const ids = new Set(wantedTiles(big, eye, () => true, s, NONE, { x: 530, z: 130 }).map((t) => t.id));
      expect(big.filter((t) => tileDistance(t, eye.x, eye.z) < s.far && !ids.has(t.id))).toEqual([]);
    }
  });

  it('turning round does not change the set, also when the budget is full', () => {
    const tight = { ...spec, tiles: 30 };
    const ids = (f: (t: { x0: number }) => boolean): string[] => wantedTiles(grid, { x: 130, z: -870 }, f, tight, NONE).map((t) => t.id).sort();
    expect(ids((t) => t.x0 >= 0)).toEqual(ids((t) => t.x0 < 0));
  });
  it('a held tile goes only well beyond the far distance', () => {
    const t = { id: 'a', x0: 0, z0: 0 };
    const at = (d: number): boolean => dropTile(t, { x: 500 + d, z: 0 }, spec, NONE, 10, NONE);
    expect(at(spec.far + KEEP - 1)).toBe(false);
    expect(at(spec.far + KEEP + 1)).toBe(true);
    expect(dropTile(t, { x: 0, z: 0 }, spec, new Set(['a']), 10, new Set(['a']))).toBe(true);
    expect(dropTile(t, { x: 500 + spec.far + 50, z: 0 }, spec, NONE, spec.tiles + 1, NONE)).toBe(true);
  });
  it('photo sizes do not flicker and stay within the memory budget', () => {
    expect(photoSize(spec.sharp - 1, spec, 256)).toBe(512);
    expect(photoSize(spec.sharp + 1, spec, 512)).toBe(512);
    expect(photoSize(spec.sharp + 1, spec, 256)).toBe(256);
    expect(photoSize(spec.sharp + SHARP_KEEP + 1, spec, 512)).toBe(256);
    for (const s of Object.values(FAR)) {
      for (const [x, z] of [[250, 250], [500, 500], [10, 499]] as const) {
        const sum = wantedTiles(grid, { x, z }, () => true, s, NONE).reduce((n, t) => n + photoBytes(photoSize(tileDistance(t, x, z), s, 512)), 0);
        expect(sum).toBeLessThanOrEqual(photoBudget(s));
      }
      expect(photoBudget(s)).toBeLessThan(110e6);
    }
  });
});

const DIR = fileURLToPath(new URL('../../public/overview/', import.meta.url));
describe.skipIf(!existsSync(`${DIR}manifest.json`))('far view: the data', () => {
  const manifest = (): OverviewManifest => JSON.parse(readFileSync(`${DIR}manifest.json`, 'utf8')) as OverviewManifest;
  const read = (id: string) => {
    const t = manifest().tiles.find((x) => x.id === id)!;
    const b = readFileSync(`${DIR}${id}.bin`);
    return { t, data: readTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, t.x0, t.z0) };
  };
  it('neighbouring far tiles share their border exactly', () => {
    const a = read('-1_-2').data.ground.position;
    const b = read('-2_-2').data.ground.position;
    for (let k = 0; k < EDGE; k++) {
      const [west, east] = [(INNER + 2 * EDGE + k) * 3, (INNER + 3 * EDGE + k) * 3];
      expect(a[west]).toBe(b[east]);
      expect(a[west + 1]).toBe(b[east + 1]);
      expect(a[west + 2]).toBe(b[east + 2]);
    }
  });
  it('ground and roofs face up, every triangle covers something', () => {
    const { data } = read('-1_-2');
    const { position: P, index } = data.ground;
    let area = 0;
    for (let k = 0; k < index.length; k += 3) {
      const [a, b, c] = [index[k]! * 3, index[k + 1]! * 3, index[k + 2]! * 3];
      const up = (P[b + 2]! - P[a + 2]!) * (P[c]! - P[a]!) - (P[b]! - P[a]!) * (P[c + 2]! - P[a + 2]!);
      expect(up).toBeGreaterThan(0);
      area += up / 2;
    }
    expect(area).toBeCloseTo(250000, 0);
    expect(data.trees.at.length).toBeGreaterThan(0);
    expect(data.blocks.index.length).toBeGreaterThan(0);
  });
  it('the border lies on the detailed ground: within a centimetre as filed, exactly after the join', () => {
    const { field, manifest: world } = loadWorld();
    const inWorld = new Set(world.tiles.map((t) => t.id));
    let joined = 0;
    for (const id of ['-1_-2', '-1_-1', '0_-3', '1_-3', '2_-2', '2_-1', '0_0', '1_0']) {
      if (inWorld.has(id)) continue;
      const P = read(id).data.ground.position;
      let off = 0;
      let touching = 0;
      for (let k = INNER; k < INNER + 4 * EDGE; k++) {
        const y = field.groundAt(P[k * 3]!, P[k * 3 + 2]!);
        if (y === null) continue;
        touching++;
        const d = y - P[k * 3 + 1]!;
        if (Math.abs(d) > 0.0051 && Math.abs(d - 1) > 0.0051) off++; // 1 m lower under open water
      }
      if (touching > 10) expect(off, `${id}: border points off the detailed ground, of ${touching}`).toBe(0);
      snapBorder(P, field.groundAt);
      for (let k = INNER; k < INNER + 4 * EDGE; k++) {
        const y = field.groundAt(P[k * 3]!, P[k * 3 + 2]!);
        if (y !== null) expect(Math.abs(y - P[k * 3 + 1]!)).toBeLessThan(1e-5);
      }
      joined += touching;
    }
    expect(joined).toBeGreaterThan(1000);
  });
});

describe('far view: the crown', () => {
  it('is closed and faces outward everywhere', () => {
    const g = crownGeometry();
    const P = g.getAttribute('position');
    const I = g.index!.array;
    const at = (i: number): number[] => [P.getX(i), P.getY(i) - 0.5, P.getZ(i)];
    const edges = new Set<string>();
    for (let k = 0; k < I.length; k += 3) {
      const [a, b, c] = [I[k]!, I[k + 1]!, I[k + 2]!];
      for (const e of [`${a}>${b}`, `${b}>${c}`, `${c}>${a}`]) {
        expect(edges.has(e)).toBe(false);
        edges.add(e);
      }
      const [p, q, r] = [at(a), at(b), at(c)] as [number[], number[], number[]];
      const [u, w] = [q.map((v, i) => v - p[i]!), r.map((v, i) => v - p[i]!)] as [number[], number[]];
      const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
      expect(n.reduce((s, v, i) => s + v * (p[i]! + q[i]! + r[i]!), 0)).toBeGreaterThan(0);
    }
    for (const e of edges) expect(edges.has(e.split('>').reverse().join('>'))).toBe(true);
  });
});
