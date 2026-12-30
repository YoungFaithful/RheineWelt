import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clippedVariant } from '../../src/world/finer/plants';
import { alongLine } from '../../src/world/vegetation/hedges';
import { onSlope } from '../../src/world/vegetation/plant';

interface Gltf { meshes: { name: string; primitives: { attributes: Record<string, number> }[] }[]; nodes: { mesh: number; scale: number[] }[]; accessors: { min?: number[]; max?: number[] }[] }
const file = readFileSync('public/models/finer/hedges.glb');
const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString()) as Gltf;

describe('clipped hedges', () => {
  it('takes the knee-high piece for low hedges only', () => {
    expect([0.3, 0.3, 1, 1].map((s, i) => clippedVariant(s, i % 2))).toEqual([2, 3, 0, 1]);
  });

  it('runs with a slope without steps between its pieces', () => {
    const ground = (x: number, z: number): number => 40 + 0.2 * x + 0.1 * z + 0.3 * Math.sin(x);
    const ends = alongLine([0, 0, 12, 9], 1.5, 0.9).map((h) => {
      const { y, rise } = onSlope(h, ground(h.x, h.z), ground);
      return [y - (rise * h.length) / 2, y + (rise * h.length) / 2] as const;
    });
    for (let i = 1; i < ends.length; i++) expect(ends[i]![0]).toBeCloseTo(ends[i - 1]![1], 6);
    expect(ends[0]![0]).toBeCloseTo(ground(0, 0), 6);
    expect(ends.at(-1)![1]).toBeCloseTo(ground(12, 9), 6);
  });

  it('has a closed body in every level, as long and as high as the game reckons', () => {
    for (let k = 0; k < 4; k++) {
      for (let level = 0; level < 3; level++) {
        const i = gltf.meshes.findIndex((m) => m.name === `clipped_${k}.${level}.face`);
        const at = gltf.accessors[gltf.meshes[i]!.primitives[0]!.attributes['POSITION']!]!;
        const scale = gltf.nodes.find((n) => n.mesh === i)!.scale[0]!;
        expect(at.max![0]! * scale).toBeCloseTo(1, 2);
        expect(at.min![0]! * scale).toBeCloseTo(-1, 2);
        expect(at.max![1]! * scale).toBeCloseTo(1.45, 2);
        expect(at.max![2]! * scale).toBeLessThan(0.57);
      }
    }
  });
});
