import { describe, expect, it } from 'vitest';
import { flight, stepsOnGround, type PartRange } from '../../src/world/door-steps';

type Fit = { part: string; x: number; y: number; z?: number; yaw?: number; w?: number; h?: number; d?: number };
/** Fittings as in `instances.bin`, sorted by part. */
function chunk(list: Fit[]): { file: DataView; parts: PartRange[] } {
  const parts = [...new Set(list.map((f) => f.part))].map((part): PartRange => [part, 0, list.filter((f) => f.part === part).length]);
  const file = new DataView(new ArrayBuffer(list.length * 32));
  let i = 0;
  return { file, parts: parts.map(([part, , count]) => {
    const start = i;
    for (const f of list.filter((o) => o.part === part)) {
      const o = i++ * 32;
      [f.x, f.y, f.z ?? 0].forEach((v, k) => file.setFloat32(o + k * 4, v, true));
      file.setInt16(o + 12, (f.yaw ?? 0) * 1e4, true);
      [f.w ?? 1, f.h ?? 2, f.d ?? 0].forEach((v, k) => file.setUint16(o + 16 + k * 2, Math.round(v * 1000), true));
    }
    return [part, start, count] as const;
  }) };
}
const read = (s: { file: DataView; count: number }) => Array.from({ length: s.count }, (_, i) => {
  const [f, u] = [(k: number) => s.file.getFloat32(i * 32 + k, true), (k: number) => s.file.getUint16(i * 32 + k, true) / 1000];
  return { x: f(0), y: f(4), z: f(8), w: u(16), h: u(18), d: u(20), top: f(4) + u(18) };
});

describe('steps before house doors', () => {
  // a door of Schwarzbachstrasse in Gerresheim: its ground lies 57 cm lower than where its one step was baked
  const door = (sill: number): Fit[] => [{ part: 'door2', x: 5, y: sill }, { part: 'step1', x: 5, y: sill - 0.3, w: 1.4, h: 0.3, d: 0.55 }];

  it('leaves no door hanging: from the ground to the sill no step is higher than 19 cm', () => {
    for (const rise of [0.07, 0.3, 0.55, 0.88, 1.36, 2.1]) {
      const { file, parts } = chunk(door(70));
      const made = stepsOnGround(file, parts, () => 70 - rise);
      expect(made.map((s) => s.part)).toEqual(['step1']);
      const tops = read(made[0]!).map((s) => s.top);
      let at = 70 - rise;
      for (const top of tops) {
        expect(top - at, `rise ${rise}`).toBeLessThanOrEqual(0.192);
        expect(top).toBeGreaterThan(at);
        at = top;
      }
      expect(at).toBeCloseTo(70, 2);
    }
  });

  it('gives steps to a door that had none, and none where the sill is on the ground', () => {
    const { file, parts } = chunk([{ part: 'door1', x: 5, y: 70 }]);
    expect(read(stepsOnGround(file, parts, () => 69.6)[0]!)).toHaveLength(3);
    expect(stepsOnGround(file, parts, () => 69.95)).toEqual([]);
    expect(stepsOnGround(file, parts, () => 70.1)).toEqual([]);
  });

  it('goes down to where the ground lies at the end of the flight', () => {
    const { file, parts } = chunk(door(70));
    const steps = read(stepsOnGround(file, parts, (_, z) => 69.5 - Math.max(0, z - 0.5) * 0.4)[0]!);
    expect(steps[0]!.y).toBeLessThan(69.35);
  });

  it('takes a long flight down along the wall, away from what stands there', () => {
    expect(Math.max(...flight(0.9, 1.5).map((b) => b.deep))).toBeLessThanOrEqual(1.65);
    for (const b of flight(1.4, 1.5)) expect(b.deep).toBe(1);
    for (const side of [1, -1]) {
      const { file, parts } = chunk([...door(70), { part: 'garage1', x: 5 + side * 2.5, y: 68.6, w: 2.4 }]);
      const low = read(stepsOnGround(file, parts, () => 68.6)[0]!)[0]!;
      expect(Math.sign(low.x - 5)).toBe(-side);
    }
  });

  it('keeps off the public pavement: along the wall where the plot is shallow, a hand less than before where there is none', () => {
    const { file, parts } = chunk(door(70));
    for (const [from, most] of [[0, 0.45], [0.8, 0.9], [3, 1.65]] as const) {
      const steps = read(stepsOnGround(file, parts, () => 69.1, (_, z) => z > from)[0]!);
      expect(Math.max(...steps.map((s) => s.d)), `pavement from ${from} m`).toBeLessThanOrEqual(most + 1e-6);
      expect(steps).toHaveLength(5);
    }
  });

  it('never goes down into a wall beside the door', () => {
    // a bay begins 1.25 m to one side, as at Schwarzbachstrasse in Gerresheim
    for (const side of [1, -1]) {
      const { file, parts } = chunk([...door(70), { part: 'bin', x: 5 - side * 2, y: 69 }]);
      const low = read(stepsOnGround(file, parts, () => 68.9, () => true, (x) => (x - 5) * side > 1.25)[0]!)[0]!;
      expect(Math.sign(low.x - 5)).toBe(-side);
    }
    // walls on both sides: straight out over the plot, but not onto the pavement
    const { file, parts } = chunk(door(70));
    const niche = (isPublic: boolean) => read(stepsOnGround(file, parts, () => 69.1, () => isPublic, (x) => Math.abs(x - 5) > 1.25)[0]!);
    expect(niche(false).every((s) => Math.abs(s.x - 5) < 0.01)).toBe(true);
    for (const s of niche(true)) {
      expect(s.d).toBeLessThanOrEqual(0.45);
      expect(Math.abs(s.x - 5) + s.w / 2).toBeLessThanOrEqual(1.3);
    }
  });

  it('puts bins and plant tubs on the ground', () => {
    const { file, parts } = chunk([{ part: 'bin', x: 8, y: 70 }, { part: 'planter', x: 6, y: 70 }]);
    const on = (y: number | null) => stepsOnGround(file, parts, () => y).map((s) => [s.part, +read(s)[0]!.y.toFixed(2)]);
    expect(on(69.6)).toEqual([['bin', 69.6], ['planter', 69.6]]);
    expect(on(null)).toEqual([['bin', 70], ['planter', 70]]);
  });

  it('leaves out a bin or a tub that a flight would run through', () => {
    // things on both sides: the flight has to take one of them
    const { file, parts } = chunk([...door(70), { part: 'planter', x: 3.8, y: 69, w: 0.5 }, { part: 'planter', x: 6.2, y: 69, w: 0.5 }]);
    const all = stepsOnGround(file, parts, () => 68.6);
    expect(all.find((s) => s.part === 'planter')!.count).toBe(1);
    // a short flight straight ahead leaves both
    expect(stepsOnGround(file, parts, () => 69.7).find((s) => s.part === 'planter')!.count).toBe(2);
  });

  it('leaves alone what it cannot judge', () => {
    const far = chunk([...door(70), { part: 'step3', x: 20, y: 69, h: 0.8, d: 1 }]);
    expect(stepsOnGround(far.file, far.parts, () => 69.5).map((s) => [s.part, s.count])).toEqual([['step1', 3], ['step3', 1]]);
    const { file, parts } = chunk(door(70));
    for (const ground of [() => null, () => 60]) expect(read(stepsOnGround(file, parts, ground)[0]!)).toEqual(read({ file: new DataView(file.buffer, 32), count: 1 }));
  });
});
