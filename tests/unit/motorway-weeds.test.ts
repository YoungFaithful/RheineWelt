import { describe, expect, it } from 'vitest';
import { paintGeometry } from '../../src/world/motorway/graffiti';
import { readWeeds } from '../../src/world/motorway/weeds';

/** One plant, two stations of dirt, two of a band, as tools/bake/motorway/weeds/weeds.py packs them. */
function file(): ArrayBuffer {
  const b = new ArrayBuffer(24 + 10 + 2 * 12 + 2 * 10);
  const v = new DataView(b);
  [0x44454557, 2, 1, 2, 2].forEach((n, i) => v.setUint32(i * 4, n, true));
  v.setFloat32(20, 40, true);
  v.setUint16(24, 32768, true); // x: the middle of the square
  v.setUint16(26, 0, true);
  v.setUint16(28, 1500, true);
  v.setUint8(30, 3);
  v.setUint8(31, 120);
  v.setUint16(34, 643, true); // the first station of dirt: 0 m
  v.setInt8(40, 127);
  v.setUint8(34 + 12 + 11, 1);
  v.setUint8(58 + 6, 100);
  v.setUint8(58 + 10 + 8, 1);
  return b;
}

describe('weeds and paint of the motorways', () => {
  it('reads a square as the bake packs it', () => {
    const t = readWeeds(file(), 1000, -500);
    expect(t.plants[0]).toBeCloseTo(1250, 1);
    expect(t.plants[1]).toBeCloseTo(41.5);
    expect(t.plants[2]).toBeCloseTo(-500);
    expect(t.plants[3]).toBeCloseTo(1.2);
    expect(t.kinds[0]).toBe(3);
    expect([t.starts[10], t.starts[11]]).toEqual([0, 1]);
    expect(t.strips[0]!.x).toBeCloseTo(0, 1);
    expect(t.strips.map((s) => s.last)).toEqual([false, true]);
    expect(t.bands[0]!.high).toBeCloseTo(0.5);
    expect(t.bands.map((s) => s.last)).toEqual([false, true]);
  });

  it('turns paint towards the side it is read from', () => {
    // along +x, read by somebody who looks to −z: the face looks to +z
    const g = paintGeometry({ v: 1, paint: [[0, 0, 0.2, 40, 41, 3, 7, 0, 5, 7, 1]] }, { size: [64, 64], cells: [{ kind: 'tag', at: [0, 0, 32, 32] }] }, 0, 0);
    const [p, n, i] = [g.getAttribute('position'), g.getAttribute('normal'), g.index!];
    expect(n.getZ(0)).toBeCloseTo(1);
    const at = (k: number): number[] => [p.getX(i.getX(k)), p.getY(i.getX(k))];
    const [a, b, c] = [at(0), at(1), at(2)] as [number[], number[], number[]];
    expect((b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)).toBeGreaterThan(0);
  });
});
