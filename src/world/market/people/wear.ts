// Winter things for people who stand about: made from simple bodies. Heads have one size here (moves.ts, `headOf`): crown at
// y 0.235, sides at x ±0.085, face at z −0.1. Another part of the game sews its own with `Sewing` and hands them to
// `MarketPeople.bring`.
import * as THREE from 'three';
import { WEAR } from './material';
import { AT } from './moves';

type Whose = keyof typeof WEAR;
type Three = readonly number[];
export class Sewing {
  private p: number[] = [];
  private n: number[] = [];
  private j: number[] = [];
  private c: number[] = [];

  /** `place`: what it is fastened to; `whose`: its own colour, or the person's jacket or scarf colour times `hex`. */
  add(place: keyof typeof AT, g: THREE.BufferGeometry, whose: Whose, hex: number, at: Three = [0, 0, 0], turn: Three = [0, 0, 0], size: Three = [1, 1, 1]): this {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(at[0], at[1], at[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(turn[0], turn[1], turn[2])), new THREE.Vector3(size[0], size[1], size[2]));
    const flat = (g.index ? g.toNonIndexed() : g).applyMatrix4(m);
    const [p, n, c, shade] = [flat.getAttribute('position'), flat.getAttribute('normal'), new THREE.Color(hex), flat.getAttribute('shade')];
    for (let i = 0; i < p.count; i++) {
      this.p.push(p.getX(i), p.getY(i), p.getZ(i));
      this.n.push(n.getX(i), n.getY(i), n.getZ(i));
      this.j.push(AT[place], AT[place], 1, WEAR[whose]);
      const k = shade ? shade.getX(i) : 1;
      this.c.push(c.r * k, c.g * k, c.b * k);
    }
    return this;
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((this.p.length / 3) * 2), 2));
    g.setAttribute('aJoint', new THREE.Float32BufferAttribute(this.j, 4));
    g.setAttribute('aWear', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}
/** Turned round the upright axis: radius and height, from below to above. */
export const lathe = (points: readonly (readonly [number, number])[], n = 14): THREE.BufferGeometry => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), n);

/** Knitted: ribs of light and dark run up it. Radius, height and how far each ring lies behind the first. */
function knit(rings: readonly (readonly [number, number, number])[], ribs: number, deep: number): THREE.BufferGeometry {
  const steps = ribs * 2;
  const [p, shade, index]: [number[], number[], number[]] = [[], [], []];
  rings.forEach(([r, y, back], i) => {
    for (let k = 0; k <= steps; k++) {
      const t = (k / steps) * 2 * Math.PI;
      const q = r * (k % 2 ? 1 : 1 - deep);
      p.push(Math.sin(t) * q, y, Math.cos(t) * q * 1.2 + back);
      shade.push(k % 2 ? 1 : 0.72);
      if (i + 1 < rings.length && k < steps) index.push(i * (steps + 1) + k, i * (steps + 1) + k + 1, (i + 1) * (steps + 1) + k, i * (steps + 1) + k + 1, (i + 1) * (steps + 1) + k + 1, (i + 1) * (steps + 1) + k);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
/** A close cap that follows the head: high on the brow, low at the neck, the brim turned up. */
const cap = (s: Sewing): Sewing => s
  .add('head', knit([[0.092, 0.118, 0], [0.095, 0.15, 0], [0.093, 0.185, 0.002], [0.081, 0.219, 0.006], [0.058, 0.243, 0.011], [0.028, 0.256, 0.015], [0, 0.259, 0.016]], 17, 0.025), 'scarf', 0xffffff, [0, -0.012, 0.004], [0.2, 0, 0])
  .add('head', knit([[0.092, 0.108, 0], [0.0985, 0.112, 0], [0.0995, 0.142, 0], [0.095, 0.148, 0]], 20, 0.035), 'scarf', 0xdadada, [0, -0.012, 0.004], [0.2, 0, 0]);
const TWEED = 0xffffff;

/** What covers the hair, so that it is pressed in under it. */
export const CAPS: readonly string[] = ['cap', 'bobble', 'santa', 'flat', 'hat', 'hood'];
export type WearName = 'cap' | 'bobble' | 'santa' | 'flat' | 'hat' | 'hood' | 'muffs' | 'scarf' | 'coat' | 'mug' | 'apron';
const MAKE: Record<WearName, () => Sewing> = {
  cap: () => cap(new Sewing()),
  bobble: () => cap(new Sewing()).add('head', new THREE.IcosahedronGeometry(0.024, 1), 'scarf', 0xf4f0e8, [0, 0.255, 0.07]),
  santa: () => new Sewing()
    .add('head', lathe([[0.094, 0.13], [0.088, 0.18], [0.062, 0.235], [0.034, 0.275], [0, 0.3]], 16), 'own', 0x9c1518, [0, 0, 0.004], [0.24, 0, 0.1], [1, 1, 1.18])
    .add('head', new THREE.TorusGeometry(0.093, 0.013, 6, 18), 'own', 0xeae5da, [0, 0.125, 0.006], [Math.PI / 2 + 0.2, 0, 0], [1, 1.18, 1])
    .add('head', new THREE.IcosahedronGeometry(0.021, 1), 'own', 0xeae5da, [-0.035, 0.285, 0.09]),
  // a flat cap: a low crown drawn forward over a short peak
  flat: () => new Sewing()
    .add('head', lathe([[0.09, 0], [0.108, 0.012], [0.112, 0.028], [0.092, 0.052], [0.05, 0.066], [0, 0.07]], 18), 'scarf', TWEED, [0, 0.145, -0.006], [0.1, 0, 0], [0.95, 1, 1.22])
    .add('head', lathe([[0.02, 0], [0.085, -0.004], [0.086, 0.002], [0.02, 0.008]], 16), 'scarf', 0xc4c4c4, [0, 0.142, -0.088], [-0.22, 0, 0], [0.95, 1, 0.75]),
  // a felt hat with a ribbon
  hat: () => new Sewing()
    .add('head', lathe([[0.094, 0], [0.09, 0.05], [0.082, 0.092], [0.05, 0.1], [0, 0.088]], 18), 'scarf', TWEED, [0, 0.155, 0.004], [0.08, 0, 0], [0.98, 1, 1.2])
    .add('head', lathe([[0.088, 0.004], [0.13, -0.004], [0.142, 0.006], [0.13, 0.003], [0.088, 0.012]], 20), 'scarf', 0xe6e6e6, [0, 0.155, 0.004], [0.08, 0, 0], [0.98, 1, 1.2])
    .add('head', lathe([[0.096, 0.008], [0.0935, 0.032]], 18), 'own', 0x1a1715, [0, 0.155, 0.004], [0.08, 0, 0], [0.98, 1, 1.2]),
  // the jacket's hood drawn up, open in front
  hood: () => new Sewing()
    .add('head', new THREE.LatheGeometry([[0.15, -0.1], [0.128, -0.045], [0.108, 0.02], [0.107, 0.1], [0.104, 0.165], [0.085, 0.215], [0.05, 0.245], [0, 0.256]].map(([x, y]) => new THREE.Vector2(x, y)), 16, -Math.PI + 0.82, 2 * Math.PI - 1.64), 'top', 0xffffff, [0, 0, 0.006], [0, 0, 0], [0.95, 1, 1.12])
    .add('head', new THREE.TorusGeometry(0.094, 0.012, 6, 18, Math.PI * 1.25), 'own', 0x8a7a66, [0, 0.1, -0.078], [0.05, 0, -Math.PI * 0.125], [0.86, 1.5, 1]),
  muffs: () => new Sewing()
    .add('head', new THREE.TorusGeometry(0.098, 0.006, 5, 14, Math.PI), 'own', 0x2a2a2c, [0, 0.13, 0.01], [0, 0, 0], [1, 1.18, 1])
    .add('head', new THREE.IcosahedronGeometry(0.036, 1), 'scarf', 0xffffff, [0.095, 0.105, 0.01], [0, 0, 0], [0.6, 1, 1])
    .add('head', new THREE.IcosahedronGeometry(0.036, 1), 'scarf', 0xffffff, [-0.095, 0.105, 0.01], [0, 0, 0], [0.6, 1, 1]),
  // wound round once, one end hangs down in front
  scarf: () => new Sewing()
    .add('chest', new THREE.TorusGeometry(0.077, 0.027, 7, 16), 'scarf', 0xffffff, [0, 0.19, -0.008], [Math.PI / 2 - 0.25, 0, 0], [1, 1.1, 1.3])
    .add('chest', new THREE.TorusGeometry(0.083, 0.022, 7, 16), 'scarf', 0xd6d6d6, [0, 0.165, -0.014], [Math.PI / 2 - 0.42, 0.08, 0], [1, 1.12, 1.2])
    .add('chest', new THREE.BoxGeometry(0.075, 0.2, 0.02), 'scarf', 0xe4e4e4, [0.035, 0.07, -0.122], [0.1, 0, 0.06]),
  // the lower half of a long coat, open in front, and its belt
  coat: () => new Sewing()
    .add('hip', new THREE.CylinderGeometry(0.182, 0.25, 0.7, 16, 3, true, Math.PI + 0.1, 2 * Math.PI - 0.2), 'top', 0xe8e8e8, [0, -0.19, 0.012], [0, 0, 0], [1, 1, 0.8])
    .add('hip', new THREE.TorusGeometry(0.181, 0.014, 4, 16), 'own', 0x1d1a18, [0, 0.13, 0.012], [Math.PI / 2, 0, 0], [1, 0.8, 1.6]),
  mug: () => new Sewing()
    .add('right', lathe([[0, -0.045], [0.034, -0.045], [0.04, 0.05], [0.036, 0.05], [0.034, 0.03], [0, 0.03]], 10), 'own', 0x8e2a26)
    .add('right', new THREE.TorusGeometry(0.024, 0.006, 5, 8), 'own', 0x8e2a26, [0.05, 0.002, 0]),
  apron: () => new Sewing()
    .add('hip', new THREE.CylinderGeometry(0.19, 0.2, 0.62, 10, 1, true, Math.PI - 1.15, 2.3), 'own', 0xcfc6b2, [0, 0.03, 0], [0, 0, 0], [1, 1, 0.82]),
};
export const wear = (name: WearName): THREE.BufferGeometry => MAKE[name]().done();
