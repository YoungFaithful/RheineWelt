// Winter things for people who stand about: made from simple bodies. Heads have one size here (moves.ts, `headOf`): crown at
// y 0.235, sides at x ±0.085, face at z −0.1. Another part of the game sews its own with `Sewing` and hands them to
// `MarketPeople.bring`.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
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
      p.push(Math.sin(t) * q, y, Math.cos(t) * q * 1.23 + back);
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
/** Cloth that hangs: like `lathe`, with folds that grow downwards by `deep`, and the line in front where it closes. */
function cloth(points: readonly (readonly [number, number])[], deep: number, n = 36): THREE.BufferGeometry {
  const g = lathe(points, n);
  const p = g.getAttribute('position');
  const [top, low] = [points.at(-1)![1], points[0]![1]];
  const shade = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const t = Math.atan2(x, z);
    const down = (top - y) / (top - low);
    const wave = Math.sin(t * 7 + 1.3 + Math.sin(y * 9) * 0.6) * 0.6 + Math.sin(t * 13 + y * 6) * 0.4;
    const k = 1 + deep * down * wave;
    p.setXYZ(i, x * k, y, z * k);
    const front = Math.abs(Math.abs(t) - Math.PI);
    shade[i] = (0.86 + 0.14 * wave * Math.min(1, 0.4 + down)) * (front < 0.1 ? 0.62 : 1);
  }
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  g.computeVertexNormals();
  return g;
}
/** A knitted roll: like a torus, with stitches of light and dark round it. */
function roll(r: number, thick: number): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, thick, 8, 48);
  const p = g.getAttribute('position');
  const shade = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const [ring, along] = [Math.floor(i / 49), i % 49];
    const k = (along + ring) % 2;
    const t = (along / 48) * 2 * Math.PI;
    const q = 1 + (k ? 0.05 : -0.05) + 0.06 * Math.sin(t * 5 + ring);
    const [cx, cy] = [Math.cos(t) * r, Math.sin(t) * r];
    p.setXYZ(i, cx + (p.getX(i) - cx) * q, cy + (p.getY(i) - cy) * q, p.getZ(i) * q);
    shade[i] = k ? 1 : 0.74;
  }
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  g.computeVertexNormals();
  return g;
}
/** A soft knitted cap: on the brow in front, over the ears, low at the neck, with a little slack at the back; the brim turned up. */
const LIES = [[0, -0.009, 0.001], [0.26, 0, 0]] as const;
const cap = (s: Sewing): Sewing => s
  .add('head', knit([[0.09, 0.1, 0], [0.097, 0.135, 0.002], [0.098, 0.17, 0.008], [0.092, 0.2, 0.017], [0.076, 0.224, 0.028], [0.05, 0.239, 0.038], [0.022, 0.244, 0.044], [0, 0.243, 0.046]], 26, 0.012), 'scarf', 0xffffff, ...LIES)
  .add('head', knit([[0.09, 0.094, 0], [0.0965, 0.096, 0], [0.0995, 0.112, 0], [0.099, 0.128, 0.001], [0.095, 0.135, 0.002]], 30, 0.016), 'scarf', 0xe8e8e8, ...LIES);
/** A ball of wool ends. */
function pompom(r: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 2);
  const p = g.getAttribute('position');
  const shade = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i) / r, p.getY(i) / r, p.getZ(i) / r];
    const k = 0.5 + 0.5 * Math.sin(x * 23 + 1) * Math.sin(y * 21 + 2) * Math.sin(z * 25 + 3);
    const q = 0.84 + 0.36 * k;
    p.setXYZ(i, p.getX(i) * q, p.getY(i) * q, p.getZ(i) * q);
    shade[i] = 0.62 + 0.5 * k;
  }
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  return g;
}
const TWEED = 0xffffff;

/** What covers the hair, so that it is pressed in under it. */
/** The hood drawn up: radius and height; it is open in front, this many radians to each side. */
const HOOD = [[0.112, -0.07], [0.11, -0.03], [0.105, 0.02], [0.107, 0.1], [0.104, 0.165], [0.085, 0.215], [0.05, 0.245], [0, 0.256]] as const;
const OPEN = 0.82;
/** The hem runs along its edge, up one side and down the other. */
function hem(): THREE.BufferGeometry {
  const side = (k: number): THREE.Vector3[] => HOOD.slice(0, -1).map(([r, y]) => new THREE.Vector3(k * r * Math.sin(OPEN), y, -r * Math.cos(OPEN)));
  const [, top] = HOOD.at(-1)!;
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3([...side(-1), new THREE.Vector3(0, top, 0), ...side(1).reverse()]), 26, 0.007, 5);
}

export const CAPS: readonly string[] = ['cap', 'bobble', 'santa', 'flat', 'hat', 'hood'];
/** What closes over the figure's own clothes. */
export const OVER: readonly string[] = ['coat', 'parka'];
export type WearName = 'cap' | 'bobble' | 'santa' | 'flat' | 'hat' | 'hood' | 'muffs' | 'scarf' | 'coat' | 'parka' | 'mug' | 'apron' | 'satchel' | 'rucksack' | 'shopper';
const MAKE: Record<WearName, () => Sewing> = {
  cap: () => cap(new Sewing()),
  bobble: () => cap(new Sewing()).add('head', pompom(0.036), 'scarf', 0xffffff, [0, 0.222, 0.115]),
  santa: () => new Sewing()
    .add('head', lathe([[0.094, 0.13], [0.088, 0.18], [0.062, 0.235], [0.034, 0.275], [0, 0.3]], 16), 'own', 0x9c1518, [0, 0, 0.004], [0.24, 0, 0.1], [1, 1, 1.18])
    .add('head', new THREE.TorusGeometry(0.093, 0.013, 6, 18), 'own', 0xeae5da, [0, 0.125, 0.006], [Math.PI / 2 + 0.2, 0, 0], [1, 1.18, 1])
    .add('head', new THREE.IcosahedronGeometry(0.021, 1), 'own', 0xeae5da, [-0.035, 0.285, 0.09]),
  // a flat cap: a low crown drawn forward over a short peak
  flat: () => new Sewing()
    .add('head', lathe([[0.09, 0], [0.108, 0.012], [0.112, 0.028], [0.092, 0.052], [0.05, 0.066], [0, 0.07]], 18), 'scarf', TWEED, [0, 0.158, -0.004], [0.1, 0, 0], [0.95, 1, 1.22])
    .add('head', lathe([[0.02, 0], [0.085, -0.004], [0.086, 0.002], [0.02, 0.008]], 16), 'scarf', 0xc4c4c4, [0, 0.157, -0.086], [-0.16, 0, 0], [0.95, 1, 0.75]),
  // a felt hat with a ribbon
  hat: () => new Sewing()
    .add('head', lathe([[0.094, 0], [0.09, 0.05], [0.082, 0.092], [0.05, 0.1], [0, 0.088]], 18), 'scarf', TWEED, [0, 0.155, 0.004], [0.08, 0, 0], [0.98, 1, 1.2])
    .add('head', lathe([[0.088, 0.004], [0.13, -0.004], [0.142, 0.006], [0.13, 0.003], [0.088, 0.012]], 20), 'scarf', 0xe6e6e6, [0, 0.155, 0.004], [0.08, 0, 0], [0.98, 1, 1.2])
    .add('head', lathe([[0.096, 0.008], [0.0935, 0.032]], 18), 'own', 0x1a1715, [0, 0.155, 0.004], [0.08, 0, 0], [0.98, 1, 1.2]),
  // the jacket's hood drawn up, open in front
  hood: () => new Sewing()
    .add('head', new THREE.LatheGeometry(HOOD.map(([x, y]) => new THREE.Vector2(x, y)), 16, -Math.PI + OPEN, 2 * Math.PI - 2 * OPEN), 'top', 0xffffff, [0, 0, 0.006], [0, 0, 0], [0.95, 1, 1.12])
    .add('head', hem(), 'top', 0xa8a8a8, [0, 0, 0.006], [0, 0, 0], [0.95, 1, 1.12]),
  muffs: () => new Sewing()
    .add('head', new THREE.TorusGeometry(0.098, 0.006, 5, 14, Math.PI), 'own', 0x2a2a2c, [0, 0.13, 0.01], [0, 0, 0], [1, 1.18, 1])
    .add('head', new THREE.IcosahedronGeometry(0.036, 1), 'scarf', 0xffffff, [0.095, 0.105, 0.01], [0, 0, 0], [0.6, 1, 1])
    .add('head', new THREE.IcosahedronGeometry(0.036, 1), 'scarf', 0xffffff, [-0.095, 0.105, 0.01], [0, 0, 0], [0.6, 1, 1]),
  // wound round twice, the ends are in the collar
  scarf: () => new Sewing()
    .add('chest', roll(0.074, 0.026), 'scarf', 0xffffff, [0, 0.195, -0.006], [Math.PI / 2 - 0.25, 0, 0], [1, 1.1, 1.25])
    .add('chest', roll(0.079, 0.021), 'scarf', 0xd6d6d6, [0, 0.17, -0.012], [Math.PI / 2 - 0.42, 0.08, 0], [1, 1.1, 1.15]),
  // what of a closed wool coat hangs below the jacket, and its collar; the person's own top is smoothed to plain cloth (material.ts)
  coat: () => new Sewing()
    .add('hip', cloth([[0.232, -0.5], [0.238, -0.485], [0.222, -0.3], [0.202, -0.12], [0.186, 0.04], [0.168, 0.12], [0.14, 0.17]], 0.045), 'top', 0xf0f0f0, [0, 0, 0.01], [0, 0, 0], [1, 1, 0.86])
    .add('chest', new THREE.TorusGeometry(0.086, 0.018, 6, 18), 'top', 0xc8c8c8, [0, 0.172, 0.004], [Math.PI / 2 - 0.3, 0, 0], [1, 1.08, 1.9]),
  // a quilted jacket down over the hips, the hood lies on the back
  parka: () => new Sewing()
    .add('hip', cloth([[0.19, -0.2], [0.204, -0.185], [0.206, -0.13], [0.198, -0.115], [0.204, -0.09], [0.202, -0.02], [0.19, 0], [0.194, 0.02], [0.184, 0.09], [0.14, 0.15]], 0.02), 'top', 0xf0f0f0, [0, 0, 0.008], [0, 0, 0], [1, 1, 0.86])
    .add('chest', new THREE.TorusGeometry(0.09, 0.022, 7, 18), 'top', 0xc8c8c8, [0, 0.172, 0.006], [Math.PI / 2 - 0.3, 0, 0], [1, 1.1, 1.8])
    .add('chest', new THREE.SphereGeometry(0.1, 16, 10), 'top', 0xececec, [0, 0.135, 0.088], [0.3, 0, 0], [1.25, 0.85, 0.5]),
  mug: () => new Sewing()
    .add('right', lathe([[0, -0.045], [0.034, -0.045], [0.04, 0.05], [0.036, 0.05], [0.034, 0.03], [0, 0.03]], 10), 'own', 0x8e2a26)
    .add('right', new THREE.TorusGeometry(0.024, 0.006, 5, 8), 'own', 0x8e2a26, [0.05, 0.002, 0]),
  // a bag at the right hip, its strap over the left shoulder
  satchel: () => new Sewing()
    .add('chest', new THREE.TorusGeometry(0.2, 0.011, 4, 28), 'own', 0x2a1d14, [0.045, -0.11, 0], [Math.PI / 2, -1, 0], [1.6, 0.93, 1])
    .add('chest', new RoundedBoxGeometry(0.09, 0.22, 0.29, 2, 0.03), 'own', 0x3a281b, [0.25, -0.42, 0])
    .add('chest', new RoundedBoxGeometry(0.02, 0.13, 0.3, 1, 0.008), 'own', 0x4a3424, [0.296, -0.37, 0]),
  rucksack: () => new Sewing()
    .add('chest', new RoundedBoxGeometry(0.29, 0.4, 0.15, 3, 0.055), 'scarf', 0x6e6e6e, [0, -0.08, 0.215])
    .add('chest', new RoundedBoxGeometry(0.21, 0.17, 0.06, 2, 0.025), 'scarf', 0x8c8c8c, [0, -0.16, 0.3])
    .add('chest', new THREE.TorusGeometry(0.03, 0.006, 4, 10), 'own', 0x15181c, [0, 0.13, 0.2]),
  // a paper bag from one of the stalls
  shopper: () => new Sewing()
    .add('right', new THREE.BoxGeometry(0.11, 0.3, 0.25), 'own', 0xb99c72, [0.03, -0.27, 0])
    .add('right', new THREE.TorusGeometry(0.055, 0.004, 4, 12, Math.PI), 'own', 0x6a5238, [0.03, -0.12, 0], [0, Math.PI / 2, 0], [1, 1.9, 1]),
  apron: () => new Sewing()
    .add('hip', new THREE.CylinderGeometry(0.19, 0.2, 0.62, 10, 1, true, Math.PI - 1.15, 2.3), 'own', 0x5a1c1a, [0, 0.03, 0], [0, 0, 0], [1, 1, 0.82]),
};
export const wear = (name: WearName): THREE.BufferGeometry => MAKE[name]().done();
