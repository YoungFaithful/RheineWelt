import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { finishOf, recolour } from '../../src/world/landmark-finish';

/** One corner with a byte colour, as the model files store it. */
function corner(rgb: number[], up = 0): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array([...rgb, 90]), 4, true));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, up, 1 - up]), 3));
  return g;
}
const rules = finishOf('schloss')!.colours;

describe('landmark finish', () => {
  it('recolours every shade of the plaster and keeps the metres below the eaves', () => {
    for (const rgb of [[194, 99, 92], [107, 54, 51]]) {
      const g = corner(rgb);
      expect(recolour(g, 'corps', 'render', rules)).toBe(1);
      const c = g.getAttribute('color');
      expect(c.getY(0) / c.getX(0)).toBeCloseTo(0.5 / 0.8, 1);
      expect((c.array as Uint8Array)[3]).toBe(90);
    }
  });
  it('leaves the walls of the towers, the ashlar and other parts alone', () => {
    expect(recolour(corner([190, 97, 19]), 'towers', 'render', rules)).toBe(0);
    expect(recolour(corner([152, 144, 125]), 'terrace', 'stone', rules)).toBe(0);
    expect(recolour(corner([36, 35, 34]), 'corps', 'stone', rules)).toBe(0);
  });
  it('darkens a sculpture evenly, also where its highlight was cut off at full white', () => {
    const lit = corner([255, 253, 235]);
    const plain = corner([214, 210, 196]);
    expect(recolour(lit, 'terrace', 'stone', rules) + recolour(plain, 'terrace', 'stone', rules)).toBe(2);
    expect(lit.getAttribute('color').getX(0)).toBeLessThan(0.8);
  });
  it('makes risers lighter than treads', () => {
    const riser = corner([36, 35, 34], 0);
    const tread = corner([59, 57, 54], 1);
    recolour(riser, 'terrace', 'stone', rules);
    recolour(tread, 'terrace', 'stone', rules);
    expect(riser.getAttribute('color').getX(0)).toBeGreaterThan(tread.getAttribute('color').getX(0));
  });
  it('has nothing to correct at other landmarks', () => expect(finishOf('rathaus')).toBeNull());
});
