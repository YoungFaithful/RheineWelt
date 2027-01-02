import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../src/core/types';
import { rectPoint, rectsTouch } from '../../src/world/dressing/geometry';
import { HOOP, hoopBodies, placePits, type PitPlan } from '../../src/world/dressing/pits/place';
import { openPits, pitAt, setPits } from '../../src/world/dressing/pits/open';
import { pitItems, pitModels } from '../../src/world/dressing/pits/look';
import { placeWeeds, Weed } from '../../src/world/dressing/place-weeds';
import { quarterOf } from '../../src/world/dressing/quarter';
import { Site, type SiteTile } from '../../src/world/dressing/site';
import { Surface, SurfaceMap } from '../../src/world/dressing/surface-map';
import { withRoots } from '../../src/world/vegetation/roots';

/** A street along x: lanes to z = 3, kerb stones, slabs to z = 7, a lawn beyond; the ground rises to the east. */
class Street extends SurfaceMap {
  override empty = false;
  constructor() {
    super({ x0: -50, z0: -50, x1: 250, z1: 50 } as never);
  }
  override at(_x: number, z: number): Surface {
    return z < -3 ? Surface.verge : z < 3 ? Surface.lane : z < 3.2 ? Surface.kerb : z < 7 ? Surface.pavement : Surface.none;
  }
}
const height = (x: number): number => 40 + 0.03 * x;
function town(name: string, trees: [number, number][], cls = 4, ground: (x: number, z: number) => number = height): { site: Site; tiles: SiteTile[]; plan: PitPlan } {
  const road = { class: 'residential', name, width: 6, line: [-20, 0, 220, 0] } as RoadLine;
  const tiles = [{ id: 'a', points: [], invented: [], barriers: [], roads: [road], buildings: [], areas: [], water: [], trees: trees.map(([x, z]) => ({ x, z })), shrubs: [] } as unknown as SiteTile];
  const kerb = { line: [220, 3, -20, 3], up: 0.12, behind: 'pavement', depth: [4, 4], drops: [] } as never;
  const site = new Site(tiles, [kerb], new Street(), ground);
  return { site, tiles, plan: placePits(site, tiles, () => cls) };
}
const row: [number, number][] = Array.from({ length: 24 }, (_, i) => [5 + i * 8, 4.4]);
const STREETS = Array.from({ length: 30 }, (_, i) => `Teststraße ${i}`);

describe('tree pits', () => {
  it('every tree in the slabs gets one, none on the lawn', () => {
    const { plan } = town('Teststraße', [...row, [50, 12], [60, -10]]);
    expect(plan.pits.map((p) => p.tree.x)).toEqual(row.map(([x]) => x));
  });
  it('stay in the paving, hold their trunk and lie in its slope', () => {
    for (const name of STREETS) for (const p of town(name, [...row, [100.5, 6.6], [101.9, 6.4]]).plan.pits) {
      if (p.kind === 'heap') continue;
      for (const v of Object.values(p)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const [x, z] = rectPoint({ ...p, r: p.rotation }, a * p.hx, b * p.hz);
        expect(z).toBeGreaterThan(3.19);
        expect(z).toBeLessThan(7.01);
        const y = p.y - Math.tan(p.pitch) * b * p.hz - Math.tan(p.roll) * a * p.hx;
        expect(y).toBeCloseTo(height(x), 3);
      }
      expect(Math.abs(p.x - p.tree.x)).toBeLessThan(p.hx);
      expect(Math.abs(p.z - p.tree.z)).toBeLessThan(p.hz);
    }
  });
  it('do not run into each other', () => {
    const { pits } = town('Teststraße', [[10, 4.6], [11.4, 4.6], [12.2, 5.4]]).plan;
    for (const a of pits) for (const b of pits) if (a !== b) expect(rectsTouch({ ...a, r: a.rotation }, { ...b, r: b.rotation })).toBe(false);
  });
  it('streets differ, and one street has one kind', () => {
    const kinds = STREETS.map((n) => new Set(town(n, row).plan.pits.map((p) => p.kind)));
    for (const k of kinds) expect(k.size).toBe(1);
    expect(new Set(kinds.flatMap((k) => [...k])).size).toBeGreaterThanOrEqual(2);
  });
  it('many have two hoops, which stand clear of the trunk and give way', () => {
    const plans = STREETS.map((n) => town(n, row).plan);
    const hoops = plans.flatMap((p) => p.hoops);
    const share = hoops.length / 2 / (STREETS.length * row.length);
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.8);
    for (const h of hoops) for (const [x, z] of row) expect(Math.hypot(h.x - x, h.z - z)).toBeGreaterThan(0.25);
    for (const p of plans) expect(new Set(p.hoops.map((h) => h.id)).size).toBe(p.hoops.length);
    const b = hoopBodies(hoops)[0]!;
    expect(b.knock).toBe('breaks');
    expect(b.shape.kind === 'box' && b.shape.half[1] * 2).toBeCloseTo(HOOP.size[1]);
  });
  it('are round where trees stand free in wide paving, one shape for all that stand together', () => {
    /** Paving from z = 3.2 to 40. */
    class Square extends Street {
      override at(x: number, z: number): Surface {
        return z >= 7 && z < 40 ? Surface.pavement : super.at(x, z);
      }
    }
    const plan = (trees: [number, number][]): PitPlan => {
      const t = town('Testplatz', trees);
      return placePits(new Site(t.tiles, [{ line: [220, 3, -20, 3], up: 0.12, behind: 'pavement', depth: [4, 4], drops: [] } as never], new Square(), height), t.tiles, () => 4);
    };
    const round = (p: PitPlan): boolean[] => p.pits.map((q) => q.kind === 'ring' || q.kind === 'disc');
    const grid: [number, number][] = [0, 1, 2].flatMap((i) => [0, 1].map((j): [number, number] => [60 + i * 8, 20 + j * 8]));
    expect(round(plan([[20, 20]]))).toEqual([true]);
    expect(round(plan(grid))).toEqual(grid.map(() => true));
    // the row at the kerb stays as it is, also beside a square; one that is no good turns its whole group
    expect(round(plan([...row, [60, 30]]))).toEqual([...row.map(() => false), true]);
    expect(round(plan([[60, 20], [60, 30], [60, 39.5]]))).toEqual([false, false, false]);
    for (const p of plan([[20, 20], ...grid]).pits) {
      expect([p.hx, p.x, p.z]).toEqual([p.hz, p.tree.x, p.tree.z].map((v) => expect.closeTo(v, 6)));
    }
    expect(plan(grid)).toEqual(plan(grid));
    expect(plan([...grid].reverse()).pits.map((p) => p.kind).reverse()).toEqual(plan(grid).pits.map((p) => p.kind));
  });
  it('on uneven paving are smaller squares that lie as the street runs, above every bump', () => {
    const rough = (x: number, z: number): number => 40 + 0.06 * Math.sin(x * 3.1) * Math.cos(z * 2.3);
    const { plan } = town('Teststraße', row, 4, rough);
    expect(plan.pits.filter((p) => p.kind === 'heap').length).toBe(0);
    for (const p of plan.pits) {
      expect(Math.abs(Math.sin(2 * p.rotation))).toBeLessThan(1e-6);
      expect(Math.min(p.hx, p.hz)).toBeGreaterThanOrEqual(0.32);
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        const [x, z] = rectPoint({ ...p, r: p.rotation }, a * p.hx, b * p.hz);
        expect(z).toBeGreaterThan(3.19);
        expect(p.y - Math.tan(p.pitch) * b * p.hz - Math.tan(p.roll) * a * p.hx).toBeGreaterThan(rough(x, z) - 0.03);
      }
    }
  });
  it('leave no trunk in bare slabs: at a kerb, a step or beside another tree there is a heap of earth', () => {
    const tight: [number, number][] = [[10, 3.25], [20, 6.97], [30, 4.4], [30.4, 4.4], [40, 2.9]];
    const { plan } = town('Teststraße', tight);
    expect(plan.pits.map((p) => [p.tree.x, p.tree.z])).toEqual(tight);
    const heaps = plan.pits.filter((p) => p.kind === 'heap');
    expect(heaps.length).toBeGreaterThanOrEqual(3);
    for (const p of heaps) {
      expect([p.x, p.z]).toEqual([p.tree.x, p.tree.z]);
      expect(p.hx).toBeGreaterThanOrEqual(0.4);
      expect(Math.atan(-0.03 * -1)).toBeCloseTo(-p.roll, 2);
    }
  });
  it('are told to the arrows of the way, tile by tile', () => {
    const p = town('Teststraße', [[20, 5]]).plan.pits[0]!;
    const before = openPits.changes;
    setPits('a', [p]);
    expect([pitAt(20, 5, 0), pitAt(20, 5 + p.hz + 0.6, 0.5), openPits.changes]).toEqual([true, false, before + 1]);
    setPits('a', []);
    expect(pitAt(20, 5, 0)).toBe(false);
  });
  it('are left out where a path is loose or a garden is painted', () => {
    const { site, tiles } = town('Teststraße', [[20, 9]]);
    expect(placePits(site, tiles, () => 2).pits.length).toBe(1);
    expect(placePits(site, tiles, () => 6).pits.length).toBe(0);
  });
  it('grow tall grass, inside the edge', () => {
    const { site, tiles, plan } = town('Teststraße', [[20, 5]]);
    const w = placeWeeds(site, tiles, [], { models: {} } as never, quarterOf(site, tiles), { x0: 0, z0: 0, x1: 200, z1: 50 }, 1e6, plan.pits);
    const p = plan.pits[0]!;
    let tall = 0;
    for (let i = 0; i < w.at.length / 4; i++) {
      const [x, z] = [w.at[i * 4]!, w.at[i * 4 + 2]!];
      if (Math.abs(x - p.x) < p.hx - 0.05 && Math.abs(z - p.z) < p.hz - 0.05 && w.look[i * 4] === Weed.tuft && w.at[i * 4 + 3]! > 0.17) tall++;
    }
    expect(tall).toBeGreaterThan(8);
  });
  it('are drawn: every copy has its model, finite and in place', () => {
    const { plan } = town('Teststraße 3', row);
    const models = pitModels();
    for (const m of models.values()) for (const l of m.levels) for (const { geometry: g } of l.parts) {
      expect((g.getAttribute('position').array as Float32Array).every(Number.isFinite)).toBe(true);
      expect(g.getAttribute('aPart').count).toBe(g.getAttribute('position').count);
    }
    const matrixOf = (o: { x: number; y: number; z: number }): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(o.x, o.y, o.z);
    const items = [...pitItems(plan.pits, plan.hoops, matrixOf, () => 0)];
    expect(items.length).toBe(plan.pits.length + plan.hoops.length);
    for (const i of items) expect(models.has(i.model)).toBe(true);
  });
});

describe('the foot of a trunk', () => {
  const pipe = (): THREE.BufferGeometry => {
    const g = new THREE.CylinderGeometry(0.3, 0.4, 3, 14, 1, true).translate(0, 1.38, 0);
    const n = g.getAttribute('position').count;
    return g.setAttribute('_wind', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  };
  it('widens to the ground and goes below it', () => {
    const [a, b] = [pipe(), withRoots(pipe())];
    const p = b.getAttribute('position');
    let [low, wide] = [0, 0];
    for (let i = a.getAttribute('position').count; i < p.count; i++) {
      low = Math.min(low, p.getY(i));
      if (Math.abs(p.getY(i)) < 0.01) wide = Math.max(wide, Math.hypot(p.getX(i), p.getZ(i)));
      const n = b.getAttribute('normal');
      expect(n.getX(i) * p.getX(i) + n.getZ(i) * p.getZ(i)).toBeGreaterThan(0);
    }
    expect(low).toBeLessThan(-0.5);
    expect(wide).toBeGreaterThan(0.5);
    expect(Object.keys(b.attributes)).toEqual(Object.keys(a.attributes));
  });
  it('leaves other shapes as they are', () => {
    const g = new THREE.BufferGeometry();
    expect(withRoots(g)).toBe(g);
  });
});
