import { describe, expect, it } from 'vitest';
import { compassToHeading, headingToDir, latLonToWorld } from '../../src/core/coords';

// Reference values from pyproj (EPSG:4326 -> EPSG:25832), the same call the bake uses
// in `latlon_to_world`. Also listed in docs/contracts/world.md.
const POINTS: [string, number, number, number, number][] = [
  ['Schloss Benrath (label)', 51.161, 6.8705, 98.857, -884.706],
  ['Benrath station (label)', 51.1622, 6.8787, 676.019, -1001.562],
  ['Rheinfähre Zons–Urdenbach', 51.1299, 6.8543, -1134.68, 2540.374],
  ['Bezirkssportanlage Hassels', 51.1749, 6.8821, 954.409, -2406.832],
];

describe('latLonToWorld', () => {
  for (const [name, lat, lon, x, z] of POINTS) {
    it(`matches pyproj at ${name}`, () => {
      const p = latLonToWorld(lat, lon);
      expect(Math.abs(p.x - x)).toBeLessThan(0.002);
      expect(Math.abs(p.z - z)).toBeLessThan(0.002);
    });
  }

  it('north is −z and east is +x', () => {
    const a = latLonToWorld(51.16, 6.87);
    expect(latLonToWorld(51.161, 6.87).z).toBeLessThan(a.z);
    expect(latLonToWorld(51.16, 6.871).x).toBeGreaterThan(a.x);
  });

  it('heading convention: 0 = north, compass east = +x', () => {
    const n = headingToDir(compassToHeading(0));
    expect(n.x).toBeCloseTo(0);
    expect(n.z).toBeCloseTo(-1);
    const e = headingToDir(compassToHeading(90));
    expect(e.x).toBeCloseTo(1);
    expect(e.z).toBeCloseTo(0);
  });
});
