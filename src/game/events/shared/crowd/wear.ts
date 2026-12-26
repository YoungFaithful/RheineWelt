// What people put on for carnival, made from simple bodies: hats, wigs, ears, capes, skirts, things in the hand.
// Heads are all of one size here (moves.ts, `headOf`): crown at y 0.235, sides at x ±0.085, face at z −0.1.
// A paint is a hex colour or one of the person's own: 'A', 'B' (top), 'C', 'D' (trousers).
import * as THREE from 'three';
import { toLinear } from '../sculpt';
import { WEAR } from './material';
import { AT } from './moves';

/** `glow #rrggbb` shines by itself, as strongly as `Crowds.glow` says (paper of a lantern). */
export type Paint = `#${string}` | `glow #${string}` | 'A' | 'B' | 'C' | 'D';
export type Place = keyof typeof AT;
type P2 = readonly [number, number];
const OWN = { A: WEAR.topA, B: WEAR.topB, C: WEAR.legsA, D: WEAR.legsB } as const;

/** Collects simple bodies into one piece of clothing; everything added is fastened to the place named last. */
export class Sewing {
  private p: number[] = [];
  private n: number[] = [];
  private j: number[] = [];
  private c: number[] = [];

  constructor(private place: Place) {}

  add(g: THREE.BufferGeometry, paint: Paint, at: readonly number[] = [0, 0, 0], turn: readonly number[] = [0, 0, 0], size: readonly number[] = [1, 1, 1]): this {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(at[0], at[1], at[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(turn[0], turn[1], turn[2])), new THREE.Vector3(size[0], size[1], size[2]));
    const flat = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m);
    const [p, n] = [flat.getAttribute('position'), flat.getAttribute('normal')];
    const glows = paint.startsWith('glow ');
    const own = glows ? WEAR.glow : paint.startsWith('#') ? null : OWN[paint as keyof typeof OWN];
    const c = own && !glows ? [1, 1, 1] : toLinear(glows ? paint.slice(5) : paint);
    const shade = flat.getAttribute('shade');
    for (let i = 0; i < p.count; i++) {
      this.p.push(p.getX(i), p.getY(i), p.getZ(i));
      this.n.push(n.getX(i), n.getY(i), n.getZ(i));
      this.j.push(AT[this.place], AT[this.place], 1, own ?? WEAR.fixed);
      const k = shade ? shade.getX(i) : 1;
      this.c.push(c[0]! * k, c[1]! * k, c[2]! * k);
    }
    return this;
  }
  on(place: Place): this {
    this.place = place;
    return this;
  }
  both(make: (side: 1 | -1) => void): this {
    make(1);
    make(-1);
    return this;
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aJoint', new THREE.Float32BufferAttribute(this.j, 4));
    g.setAttribute('aWear', new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}

export const ball = (r: number, n = 8): THREE.BufferGeometry => new THREE.SphereGeometry(r, n, Math.max(4, n - 3));
export const cone = (r: number, h: number, n = 10, r2 = 0): THREE.BufferGeometry => new THREE.CylinderGeometry(r2, r, h, n, 1);
export const lathe = (points: readonly P2[], n = 14): THREE.BufferGeometry => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), n);
export const box = (x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(x, y, z);
export const tube = (points: readonly (readonly number[])[], r: number, n = 8, sides = 6): THREE.BufferGeometry =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(q[0], q[1], q[2]))), n, r, sides);
/** Curls: a ball pushed in and out, darker where it goes in. */
export function curls(r: number, depth: number, times: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 5);
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  const shade = new Float32Array(p.count);
  const bump = (k: THREE.Vector3): number => Math.sin(k.x * times + 1.7 * Math.sin(k.y * 5)) * Math.sin(k.y * times + 1.3 * Math.sin(k.z * 6)) + Math.sin(k.z * times + 1.5 * Math.sin(k.x * 5)) * Math.cos(k.y * times * 0.8);
  const out = (k: THREE.Vector3): THREE.Vector3 => k.normalize().multiplyScalar(r * (1 + depth * bump(k)));
  const [v, side, up, a, b] = Array.from({ length: 5 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    shade[i] = 0.78 + 0.32 * Math.max(-1, Math.min(1, bump(v)));
    // the slope from two neighbours on the ball, so that the corners do not show
    side.set(0, 1, 0).cross(v);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    up.crossVectors(v, side);
    const at = out(v.clone());
    a.copy(out(v.clone().addScaledVector(side, 0.02))).sub(at);
    b.copy(out(v.clone().addScaledVector(up, 0.02))).sub(at);
    a.cross(b).normalize();
    p.setXYZ(i, at.x, at.y, at.z);
    n.setXYZ(i, a.x, a.y, a.z);
  }
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  return g;
}
/** A cape or veil: open in front, `rings` = [half width, height, how far behind]. */
export function drape(rings: readonly (readonly [number, number, number])[], open = 0.62, folds = 0): THREE.BufferGeometry {
  const STEPS = open > 0.9 ? 36 : 22;
  const [p, index, shade]: [number[], number[], number[]] = [[], [], []];
  rings.forEach(([w, y, back], i) => {
    for (let k = 0; k <= STEPS; k++) {
      const t = (k / STEPS - 0.5) * 2 * Math.PI * open;
      const f = 1 + (folds * (i / rings.length) * Math.sin(k * 2.1 + 0.4 * i)) / 2;
      p.push(Math.sin(t) * w * f, y, Math.cos(t) * w * 0.72 * f + back);
      shade.push(folds ? 0.86 + 0.16 * Math.sin(k * 2.1 + 0.4 * i) : 1);
      if (i + 1 < rings.length && k < STEPS) {
        const a = i * (STEPS + 1) + k;
        index.push(a, a + STEPS + 1, a + 1, a + 1, a + STEPS + 1, a + STEPS + 2);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const BLACK = '#17161a';
const GOLD = '#d8a531';
const WHITE = '#f1efe9';
/** A cap that hides the hair. */
const hood = (s: Sewing, paint: Paint, r = 0.128): Sewing => s.add(new THREE.SphereGeometry(r, 14, 9, 0, 2 * Math.PI, 0, Math.PI * 0.62), paint, [0, 0.135, 0.022], [0.42, 0, 0], [0.98, 1.02, 1.04]);

const MAKE = {
  afro: () => new Sewing('head').add(curls(0.185, 0.09, 13), 'A', [0, 0.195, 0.062], [0, 0, 0], [1.05, 0.95, 0.95]),
  afroB: () => new Sewing('head').add(curls(0.18, 0.1, 14), 'B', [0, 0.2, 0.06]),
  curlsC: () => new Sewing('head').add(curls(0.175, 0.1, 12), 'C', [0, 0.2, 0.058]),
  nose: () => new Sewing('head').add(ball(0.026, 7), '#d3201f', [0, 0.083, -0.128]),
  bowler: () => new Sewing('head').add(lathe([[0.001, 0.34], [0.05, 0.335], [0.085, 0.3], [0.098, 0.24], [0.1, 0.2], [0.15, 0.2], [0.16, 0.215]]), 'C', [0, -0.01, 0.01]).add(lathe([[0.102, 0.2], [0.102, 0.232]]), 'B', [0, -0.008, 0.01]),
  topper: () => new Sewing('head').add(lathe([[0.001, 0.42], [0.115, 0.42], [0.104, 0.3], [0.102, 0.2], [0.17, 0.2], [0.178, 0.212]]), 'A', [0, -0.01, 0.01]).add(lathe([[0.107, 0.2], [0.108, 0.24]]), 'B', [0, -0.008, 0.01]),
  minihat: () => new Sewing('head').add(lathe([[0.001, 0.11], [0.05, 0.11], [0.045, 0], [0.08, 0]], 10), 'D', [0.075, 0.3, 0.02], [0, 0, -0.45]).add(ball(0.022, 6), 'B', [0.13, 0.41, 0.02]),
  party: () => new Sewing('head').add(cone(0.082, 0.25, 12), 'A', [0, 0.335, 0.01], [-0.12, 0, 0]).add(ball(0.03, 7), 'B', [0, 0.46, 0.025]).add(curls(0.088, 0.12, 30), 'B', [0, 0.225, 0.01], [0, 0, 0], [1, 0.14, 1]),
  bandana: () => hood(new Sewing('head'), 'B', 0.121).add(ball(0.03, 6), 'B', [0.09, 0.12, 0.09]).add(cone(0.035, 0.13, 5), 'B', [0.12, 0.05, 0.11], [0, 0, 0.5]),
  patch: () => new Sewing('head').add(ball(0.03, 7), BLACK, [-0.036, 0.118, -0.098], [0, 0.3, 0], [1, 0.9, 0.35]).add(new THREE.TorusGeometry(0.112, 0.004, 4, 16), BLACK, [0, 0.14, 0.012], [Math.PI / 2, 0.22, 0]),
  tricorn: () => tricorn('#1c1b20', WHITE),
  pirate: () => tricorn('#1c1b20', GOLD).add(ball(0.03, 7), WHITE, [0, 0.27, -0.118], [0, 0, 0], [1, 1, 0.5]).add(box(0.09, 0.012, 0.012), WHITE, [0, 0.235, -0.125], [0, 0, 0.5]).add(box(0.09, 0.012, 0.012), WHITE, [0, 0.235, -0.125], [0, 0, -0.5]),
  cowboy: () => {
    const brim = new THREE.RingGeometry(0.09, 0.235, 20, 2).rotateX(-Math.PI / 2);
    const p = brim.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setY(i, 6.2 * p.getX(i) ** 2 * (Math.hypot(p.getX(i), p.getZ(i)) / 0.235) - 1.1 * p.getZ(i) ** 2);
    brim.computeVertexNormals();
    return new Sewing('head').add(brim, 'D', [0, 0.19, 0.01], [0, 0, 0], [0.9, 1, 1.1]).add(lathe([[0.001, 0.29], [0.05, 0.315], [0.085, 0.3], [0.1, 0.2], [0.103, 0.18]]), 'D', [0, 0.005, 0.01], [0, 0, 0], [0.92, 1, 1.12]).add(lathe([[0.107, 0.19], [0.106, 0.216]]), '#3a2417', [0, 0.004, 0.01], [0, 0, 0], [0.93, 1, 1.13]);
  },
  sheriff: () => new Sewing('chest').add(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 5), GOLD, [-0.1, 0.05, -0.15], [Math.PI / 2, 0, 0]),
  sailor: () => new Sewing('head').add(lathe([[0.001, 0.275], [0.12, 0.275], [0.128, 0.255], [0.104, 0.215], [0.1, 0.18]]), WHITE, [0, 0, 0.012], [-0.1, 0, 0]).add(lathe([[0.105, 0.175], [0.106, 0.212]]), '#1d2c56', [0, 0, 0.012], [-0.1, 0, 0]).add(ball(0.022, 6), '#c2261f', [0, 0.285, 0.0]),
  collar: () => new Sewing('chest').add(drape([[0.13, 0.13, 0.0], [0.2, 0.06, 0.0], [0.2, -0.05, 0.03]], 0.42), 'B').add(cone(0.05, 0.16, 5), '#c2261f', [0, 0.0, -0.14]),
  veil: () => hood(new Sewing('head'), BLACK, 0.134).add(new THREE.TorusGeometry(0.103, 0.022, 6, 16), WHITE, [0, 0.125, -0.02], [0.18, 0, 0], [0.98, 1.24, 1]).add(drape([[0.13, 0.16, 0.03], [0.165, 0, 0.045], [0.2, -0.2, 0.07], [0.215, -0.42, 0.1]], 0.4), BLACK),
  robe: () => new Sewing('hip').add(drape([[0.19, 0.34, 0], [0.205, 0.2, 0], [0.19, 0.1, 0], [0.235, -0.15, 0], [0.29, -0.5, 0], [0.34, -0.87, 0]], 1, 0.16), 'A', [0, 0, 0.0], [0, 0, 0], [1, 1, 1.12]).add(new THREE.TorusGeometry(0.188, 0.012, 5, 20), WHITE, [0, 0.1, 0], [Math.PI / 2, 0, 0], [1, 0.82, 1]),
  cross: () => new Sewing('chest').add(box(0.014, 0.1, 0.012), GOLD, [0, -0.08, -0.155]).add(box(0.056, 0.014, 0.012), GOLD, [0, -0.06, -0.156]),
  skirt: () => new Sewing('hip').add(drape([[0.155, 0.13, 0], [0.21, 0.0, 0], [0.32, -0.3, 0], [0.4, -0.72, 0]], 1, 0.16), 'C', [0, 0, 0], [0, 0, 0], [1, 1, 1.18]),
  tutu: () => {
    const s = new Sewing('hip');
    for (const [r, y, c] of [[0.36, 0.06, 'C'], [0.33, 0.02, 'D'], [0.29, -0.03, 'C']] as const) s.add(new THREE.CylinderGeometry(0.15, r, 0.09, 20, 1, true), c, [0, y, 0]);
    return s;
  },
  cape: () => new Sewing('chest').add(drape([[0.13, 0.14, 0.0], [0.23, 0.05, 0.02], [0.3, -0.35, 0.09], [0.4, -0.95, 0.16]], 0.33, 0.22), 'C'),
  kingcape: () => new Sewing('chest').add(drape([[0.13, 0.14, 0.0], [0.24, 0.05, 0.02], [0.32, -0.4, 0.1], [0.44, -1.12, 0.2]], 0.36, 0.2), 'C').add(curls(0.2, 0.09, 26), WHITE, [0, 0.1, 0.0], [0, 0, 0], [1.05, 0.3, 0.78]),
  crown: () => {
    const s = new Sewing('head').add(lathe([[0.1, 0.2], [0.108, 0.26]], 16), GOLD, [0, 0, 0.012]).add(ball(0.09, 10), '#a11d2a', [0, 0.235, 0.012], [0, 0, 0], [1, 0.7, 1]);
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * 2 * Math.PI;
      s.add(cone(0.028, 0.06, 4), GOLD, [Math.sin(t) * 0.108, 0.285, Math.cos(t) * 0.108 + 0.012]).add(ball(0.011, 5), WHITE, [Math.sin(t) * 0.108, 0.318, Math.cos(t) * 0.108 + 0.012]);
    }
    return s;
  },
  ruff: () => {
    const g = new THREE.TorusGeometry(0.115, 0.042, 6, 30);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 0.022 * Math.sin(Math.atan2(p.getY(i), p.getX(i)) * 15));
    g.computeVertexNormals();
    return new Sewing('chest').add(g, WHITE, [0, 0.165, -0.005], [Math.PI / 2 + 0.08, 0, 0], [1, 1.02, 0.8]);
  },
  bugfeelers: () => {
    const s = new Sewing('head').add(new THREE.TorusGeometry(0.115, 0.009, 5, 14, Math.PI), BLACK, [0, 0.13, 0.01]);
    return s.both((k) => s.add(tube([[k * 0.045, 0.24, 0.01], [k * 0.07, 0.32, -0.01], [k * 0.11, 0.39, -0.03]], 0.006, 5, 4), BLACK).add(ball(0.028, 7), 'A', [k * 0.115, 0.4, -0.032]));
  },
  wings: () => {
    const s = new Sewing('chest');
    return s.both((k) => s.add(ball(0.2, 8), '#dfe9ef', [k * 0.2, 0.08, 0.19], [0, k * 0.4, k * 0.45], [1, 0.62, 0.05]).add(ball(0.14, 8), '#dfe9ef', [k * 0.16, -0.13, 0.18], [0, k * 0.4, k * -0.5], [1, 0.6, 0.06]));
  },
  shell: () => new Sewing('chest').add(ball(0.23, 12), 'A', [0, -0.1, 0.14], [0, 0, 0], [1, 1.35, 0.55]).add(ball(0.05, 7), BLACK, [0.1, 0.03, 0.25], [0, 0, 0], [1, 1, 0.4]).add(ball(0.05, 7), BLACK, [-0.1, 0.03, 0.25], [0, 0, 0], [1, 1, 0.4]).add(ball(0.05, 7), BLACK, [0.09, -0.2, 0.25], [0, 0, 0], [1, 1, 0.4]).add(ball(0.05, 7), BLACK, [-0.09, -0.2, 0.25], [0, 0, 0], [1, 1, 0.4]),
  cat: () => ears('A', '#e9a7b0', 0.055, 0.085, 0.075),
  tiger: () => {
    const s = hood(new Sewing('head'), 'A');
    return s.both((k) => s.add(ball(0.045, 8), 'A', [k * 0.09, 0.255, 0.02], [0, 0, 0], [1, 1, 0.5]).add(ball(0.028, 7), WHITE, [k * 0.09, 0.255, 0.0], [0, 0, 0], [1, 1, 0.5]));
  },
  bunny: () => {
    const s = hood(new Sewing('head'), 'A');
    return s.both((k) => s.add(ball(0.05, 8), 'A', [k * 0.06, 0.36, 0.02], [0, 0, k * -0.16], [0.8, 2.7, 0.45]).add(ball(0.03, 7), '#efa9b8', [k * 0.061, 0.36, 0.0], [0, 0, k * -0.16], [0.75, 3.4, 0.4]));
  },
  cow: () => {
    const s = hood(new Sewing('head'), 'A').add(ball(0.06, 8), '#e8a49c', [0, 0.27, -0.075], [0, 0, 0], [1.1, 0.6, 0.7]);
    return s.both((k) => s.add(cone(0.022, 0.09, 7), '#e9dcc0', [k * 0.075, 0.3, 0.01], [0, 0, k * -0.6]).add(ball(0.05, 7), 'B', [k * 0.14, 0.215, 0.02], [0, 0, k * -0.3], [1.1, 0.6, 0.35]));
  },
  frog: () => {
    const s = hood(new Sewing('head'), 'A');
    return s.both((k) => s.add(ball(0.05, 9), 'A', [k * 0.065, 0.275, -0.02]).add(ball(0.037, 8), WHITE, [k * 0.068, 0.285, -0.042]).add(ball(0.018, 6), BLACK, [k * 0.07, 0.29, -0.072]));
  },
  chick: () => {
    const s = hood(new Sewing('head'), 'A').add(cone(0.035, 0.09, 6), '#ee7f1a', [0, 0.215, -0.135], [-Math.PI / 2, 0, 0]);
    for (let i = 0; i < 3; i++) s.add(ball(0.035, 7), '#d3261f', [0, 0.285 - i * 0.004, -0.03 + i * 0.045], [0, 0, 0], [0.4, 1.2, 0.9]);
    return s.both((k) => s.add(ball(0.018, 6), BLACK, [k * 0.055, 0.24, -0.09]));
  },
  mane: () => new Sewing('head').add(curls(0.19, 0.15, 21), 'B', [0, 0.14, 0.075], [0, 0, 0], [1.1, 1.15, 0.6]),
  horns: () => {
    const s = new Sewing('head').add(new THREE.TorusGeometry(0.112, 0.009, 5, 14, Math.PI), 'A', [0, 0.13, 0.005]);
    return s.both((k) => s.add(cone(0.028, 0.1, 7), 'A', [k * 0.062, 0.275, -0.01], [0, 0, k * -0.35]));
  },
  witch: () => new Sewing('head').add(lathe([[0.001, 0.62], [0.03, 0.5], [0.075, 0.33], [0.106, 0.2], [0.215, 0.185], [0.222, 0.18]], 16), 'A', [0, 0.0, 0.012], [-0.08, 0, 0]).add(lathe([[0.108, 0.2], [0.1, 0.235]], 16), 'B', [0, 0.002, 0.012], [-0.08, 0, 0]),
  hennin: () => new Sewing('head').add(cone(0.1, 0.42, 14, 0.008), 'A', [0, 0.38, 0.09], [0.35, 0, 0]).add(drape([[0.02, 0, 0], [0.09, -0.3, 0.04], [0.16, -0.62, 0.08]], 0.4), 'D', [0, 0.57, 0.155]),
  viking: () => {
    const s = new Sewing('head').add(new THREE.SphereGeometry(0.122, 14, 7, 0, 2 * Math.PI, 0, Math.PI / 2), '#8d8f94', [0, 0.16, 0.012]).add(new THREE.TorusGeometry(0.122, 0.012, 5, 18), GOLD, [0, 0.165, 0.012], [Math.PI / 2, 0, 0]);
    return s.both((k) => s.add(tube([[k * 0.11, 0.21, 0.01], [k * 0.19, 0.23, 0.0], [k * 0.225, 0.33, -0.01]], 0.022, 5, 6), '#e8dcc2').add(cone(0.021, 0.05, 6), '#e8dcc2', [k * 0.228, 0.35, -0.01]));
  },
  beard: () => new Sewing('head').add(curls(0.075, 0.2, 14), 'D', [0, 0.012, -0.062], [0.1, 0, 0], [1.05, 1.3, 0.62]),
  chef: () => new Sewing('head').add(lathe([[0.1, 0.17], [0.104, 0.25]], 14), WHITE, [0, 0, 0.012]).add(curls(0.135, 0.07, 14), WHITE, [0, 0.32, 0.012], [0, 0, 0], [1.02, 0.68, 1.02]),
  straw: () => new Sewing('head').add(lathe([[0.001, 0.275], [0.1, 0.275], [0.102, 0.2], [0.185, 0.198]], 16), '#dcbf78', [0, 0, 0.01]).add(lathe([[0.105, 0.2], [0.104, 0.235]], 16), 'A', [0, 0.002, 0.01]),
  sombrero: () => new Sewing('head').add(lathe([[0.001, 0.43], [0.035, 0.41], [0.085, 0.27], [0.105, 0.2], [0.24, 0.185], [0.33, 0.235], [0.34, 0.23]], 20), '#d9a84e', [0, 0, 0.01]).add(lathe([[0.3, 0.219], [0.332, 0.238]], 20), 'A', [0, 0.004, 0.01]).add(lathe([[0.108, 0.2], [0.098, 0.24]], 14), 'B', [0, 0.002, 0.01]),
  poncho: () => new Sewing('chest').add(lathe([[0.09, 0.17], [0.25, 0.08], [0.33, -0.15], [0.36, -0.3]], 14), 'A', [0, 0, 0], [0, 0, 0], [1, 1, 0.72]).add(lathe([[0.352, -0.262], [0.366, -0.302]], 14), 'B', [0, 0, 0], [0, 0, 0], [1.01, 1, 0.73]).add(lathe([[0.3, -0.05], [0.325, -0.1]], 14), 'C', [0, 0, 0], [0, 0, 0], [1.02, 1, 0.74]),
  fez: () => new Sewing('head').add(lathe([[0.001, 0.32], [0.07, 0.32], [0.09, 0.2]], 12), 'A', [0, 0, 0.012]).add(tube([[0, 0.325, 0.01], [0.07, 0.32, 0.03], [0.085, 0.24, 0.04]], 0.005, 5, 4), GOLD),
  bucket: () => new Sewing('head').add(lathe([[0.001, 0.27], [0.09, 0.262], [0.108, 0.19], [0.155, 0.15]], 14), 'A', [0, 0, 0.012]).add(lathe([[0.112, 0.19], [0.104, 0.225]], 14), 'B', [0, 0, 0.012]),
  helmet: () => new Sewing('head').add(new THREE.SphereGeometry(0.126, 14, 7, 0, 2 * Math.PI, 0, Math.PI / 2), 'A', [0, 0.158, 0.015], [0, 0, 0], [1, 1, 1.12]).add(lathe([[0.12, 0], [0.155, -0.008]], 14), 'A', [0, 0.16, 0.0], [0, 0, 0], [0.95, 1, 1.2]),
  hippie: () => new Sewing('head').add(curls(0.165, 0.07, 9), 'D', [0, 0.13, 0.07], [0, 0, 0], [1.05, 1.35, 0.72]).add(new THREE.TorusGeometry(0.112, 0.012, 5, 18), 'B', [0, 0.178, 0.0], [Math.PI / 2 - 0.1, 0, 0]),
  boa: () => new Sewing('chest').add(fluffy([[0.05, -0.36, -0.17], [0.13, -0.05, -0.16], [0.13, 0.13, -0.03], [0, 0.17, 0.075], [-0.13, 0.13, -0.03], [-0.12, -0.08, -0.16], [-0.06, -0.3, -0.18]], 0.046), 'B'),
  scarf: () => {
    const s = new Sewing('chest');
    const way = [[0.07, -0.34, -0.15], [0.085, 0, -0.14], [0.1, 0.13, -0.03], [0, 0.17, 0.07], [-0.1, 0.13, -0.03], [-0.08, 0, -0.15]];
    const curve = new THREE.CatmullRomCurve3(way.map((q) => new THREE.Vector3(q[0], q[1], q[2])));
    for (let i = 0; i < 12; i++) s.add(new THREE.TubeGeometry(new THREE.LineCurve3(curve.getPointAt(i / 12), curve.getPointAt((i + 1) / 12)), 1, 0.034, 6), i % 2 ? '#c5221f' : WHITE);
    return s;
  },
  tail: () => new Sewing('hip').add(tube([[0, 0, 0.11], [0.03, -0.12, 0.24], [0.09, 0.02, 0.36], [0.06, 0.2, 0.4]], 0.02, 9, 6), 'A').add(ball(0.035, 6), 'B', [0.06, 0.22, 0.4]),
  jesterCap: () => {
    const s = hood(new Sewing('head'), 'A', 0.126);
    const horn = (to: readonly number[], mid: readonly number[], paint: Paint): void => {
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.19, 0.02), new THREE.Vector3(mid[0], mid[1], mid[2]), new THREE.Vector3(to[0], to[1], to[2])]);
      for (let i = 0; i < 6; i++) s.add(ball(0.074 - i * 0.0098, 8), paint, c.getPointAt((i + 1) / 7).toArray());
      s.add(ball(0.027, 8), GOLD, to);
    };
    horn([0.25, 0.2, -0.02], [0.15, 0.36, 0], 'B');
    horn([-0.25, 0.2, -0.02], [-0.15, 0.36, 0], 'C');
    horn([0, 0.31, 0.27], [0, 0.4, 0.12], 'A');
    horn([0, 0.36, -0.2], [0, 0.4, -0.08], 'D');
    return s;
  },
  jesterCollar: () => {
    const s = new Sewing('chest').add(lathe([[0.075, 0.19], [0.14, 0.14], [0.2, 0.085]], 16), 'B', [0, 0, 0], [0, 0, 0], [1, 1, 0.8]);
    for (let i = 0; i < 10; i++) {
      const t = (i / 10) * 2 * Math.PI;
      const [x, z] = [Math.sin(t), Math.cos(t)];
      s.add(cone(0.062, 0.14, 4), i % 2 ? 'A' : 'C', [x * 0.215, 0.045, z * 0.172], [Math.PI + 0.35 * z, 0, 0.35 * -x]).add(ball(0.018, 6), GOLD, [x * 0.24, -0.03, z * 0.195]);
    }
    return s;
  },
  wigtail: () => {
    const s = new Sewing('head').add(ball(0.118, 12), '#ecebe6', [0, 0.14, 0.035], [0, 0, 0], [0.98, 1.02, 0.95]).add(tube([[0, 0.08, 0.12], [0, -0.03, 0.15], [0, -0.16, 0.14]], 0.022, 5, 6), '#ecebe6').add(box(0.09, 0.03, 0.03), BLACK, [0, 0.05, 0.15]);
    return s.both((k) => s.add(new THREE.CylinderGeometry(0.024, 0.024, 0.075, 8), '#ecebe6', [k * 0.104, 0.09, 0.005], [Math.PI / 2, 0, 0]).add(new THREE.CylinderGeometry(0.024, 0.024, 0.075, 8), '#ecebe6', [k * 0.104, 0.045, 0.01], [Math.PI / 2, 0, 0]));
  },
  coat: () => {
    const s = new Sewing('hip').add(drape([[0.165, 0.14, 0.0], [0.2, -0.05, 0.01], [0.27, -0.42, 0.06]], 0.4, 0.1), 'A').add(lathe([[0.168, 0.1], [0.172, 0.14]], 16), WHITE, [0, 0, 0], [0, 0, 0], [1, 1, 0.8]);
    return s.on('chest').both((k) => s.add(lathe([[0.001, 0.022], [0.052, 0.015], [0.058, -0.02], [0.058, -0.05]], 10), GOLD, [k * 0.2, 0.115, 0]));
  },
  drumhip: () => new Sewing('hip').add(new THREE.CylinderGeometry(0.2, 0.2, 0.24, 16), 'A', [0, 0.05, -0.36], [0.3, 0, 0]).add(new THREE.CylinderGeometry(0.21, 0.21, 0.035, 16), WHITE, [0, 0.165, -0.325], [0.3, 0, 0]).add(new THREE.CylinderGeometry(0.21, 0.21, 0.035, 16), WHITE, [0, -0.065, -0.395], [0.3, 0, 0]),
  sticks: () => {
    const s = new Sewing('left').add(tube([[0, 0, 0.02], [0.04, 0.03, -0.24]], 0.008, 2, 5), '#c99a5a');
    return s.on('right').add(tube([[0, 0, 0.02], [-0.04, 0.03, -0.24]], 0.008, 2, 5), '#c99a5a');
  },
  // held up a little: who walks looks down, and a horn is not blown into the ground
  trumpet: () => new Sewing('head').add(tube([[0, 0.045, -0.12], [0, 0.187, -0.526]], 0.011, 2, 7), GOLD).add(new THREE.TorusGeometry(0.055, 0.01, 5, 14), GOLD, [0, 0.08, -0.32], [0.336, Math.PI / 2, 0], [1.7, 1, 1]).add(lathe([[0.011, 0], [0.018, 0.08], [0.036, 0.13], [0.07, 0.16]], 14), GOLD, [0, 0.18, -0.507], [-Math.PI / 2 + 0.336, 0, 0]),
  tuba: () => new Sewing('chest').add(new THREE.TorusGeometry(0.33, 0.052, 8, 22), GOLD, [0.02, 0, 0.0], [0.9, 0.5, 0], [1, 1.2, 1]).add(lathe([[0.05, 0], [0.07, 0.25], [0.12, 0.42], [0.3, 0.55]], 18), GOLD, [-0.22, 0.18, 0.05], [-0.35, 0, 0.12]),
  beerR: () => new Sewing('right').add(new THREE.CylinderGeometry(0.031, 0.029, 0.1, 9), '#8a3c12', [0, 0.02, 0]).add(new THREE.CylinderGeometry(0.0325, 0.0325, 0.03, 9), '#f3ead2', [0, 0.083, 0]),
  flagR: () => new Sewing('right').add(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 5), '#d8c9a8', [0, 0.18, 0]).add(box(0.38, 0.12, 0.006), '#c5221f', [0.2, 0.43, 0]).add(box(0.38, 0.12, 0.006), WHITE, [0.2, 0.31, 0]),
  balloon: () => new Sewing('left').add(tube([[0, 0, 0], [0.03, 0.6, 0.02], [0.02, 1.15, 0]], 0.004, 5, 3), '#dddddd').add(ball(0.17, 12), 'B', [0.02, 1.35, 0], [0, 0, 0], [1, 1.18, 1]),
  bag: () => new Sewing('left').add(ball(0.13, 8), '#e9e2cf', [0, -0.12, 0], [0, 0, 0], [1, 1.2, 0.6]),
  scepter: () => new Sewing('left').add(new THREE.CylinderGeometry(0.013, 0.013, 0.62, 6), 'A', [0, 0.16, 0]).add(ball(0.062, 9), '#e7b18d', [0, 0.52, 0]).add(ball(0.02, 6), '#d3201f', [0, 0.52, -0.065]).add(cone(0.06, 0.14, 8), 'B', [0.045, 0.59, 0], [0, 0, -0.7]).add(cone(0.06, 0.14, 8), 'C', [-0.045, 0.59, 0], [0, 0, 0.7]).add(ball(0.02, 6), GOLD, [0.1, 0.62, 0]).add(ball(0.02, 6), GOLD, [-0.1, 0.62, 0]),
  bush: () => {
    // feathers from one point, falling over to all sides, light and dark by turns
    const s = new Sewing('head');
    for (let i = 0; i < 11; i++) {
      const [t, out] = [(i / 11) * 2 * Math.PI, i % 2 ? 0.17 : 0.1];
      const [x, z] = [Math.sin(t) * out, Math.cos(t) * out];
      s.add(fluffy([[x * 0.2, 0.26, 0.02 + z * 0.2], [x * 0.75, 0.42, 0.02 + z * 0.75], [x * 1.1, 0.47, 0.02 + z * 1.1], [x * 1.45, 0.38, 0.02 + z * 1.45]], 0.036), i % 2 ? 'A' : 'B');
    }
    return s;
  },
  foolscap: () => {
    // two stiff leaves that stand up in front and behind, a red edge, a small bush of feathers at the side
    const leaf = new THREE.Shape([[-0.115, 0], [-0.1, 0.12], [-0.045, 0.185], [0.0, 0.2], [0.045, 0.185], [0.1, 0.12], [0.115, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
    const s = new Sewing('head');
    for (const k of [-1, 1]) {
      s.add(new THREE.ShapeGeometry(leaf), '#e01f26', [0, 0.166, 0.012 + k * 0.094], [k * 0.27, 0, 0], [1.08, 1.06, 1]);
      s.add(new THREE.ShapeGeometry(leaf), WHITE, [0, 0.163, 0.012 + k * 0.099], [k * 0.27, 0, 0], [0.98, 0.97, 1]);
      s.add(ball(0.022, 6), GOLD, [0, 0.27, 0.012 + k * 0.082]);
    }
    s.add(lathe([[0.106, 0.155], [0.112, 0.2], [0.09, 0.25], [0.001, 0.26]], 16), WHITE, [0, 0, 0.012], [0, 0, 0], [0.92, 1, 1.06]);
    return s.add(fluffy([[0.09, 0.22, 0], [0.12, 0.34, 0.02], [0.08, 0.42, 0.06]], 0.024), 'B').add(fluffy([[0.09, 0.22, 0.02], [0.15, 0.31, 0.05], [0.15, 0.38, 0.1]], 0.022), 'A');
  },
  makeup: () => {
    // painted for the stage, to be read from the back of the square: white round eyes and mouth, red cheeks, a wide grin
    const s = new Sewing('head');
    const skin = (r: number, x: number, y: number, z: number, c: Paint, sx = 1, sy = 1): void => void s.add(ball(r, 10), c, [x, y, z], [0, 0, 0], [sx, sy, 0.22]);
    for (const k of [-1, 1]) {
      skin(0.021, k * 0.036, 0.128, -0.0945, WHITE, 1, 1.45);
      skin(0.0095, k * 0.035, 0.121, -0.099, BLACK, 1, 1.15);
      s.add(box(0.034, 0.007, 0.006), BLACK, [k * 0.037, 0.162, -0.095], [0, 0, k * -0.35]);
      skin(0.018, k * 0.052, 0.082, -0.088, '#e2574c');
    }
    s.add(new THREE.TorusGeometry(0.036, 0.0085, 6, 14, Math.PI), '#c0151a', [0, 0.068, -0.098], [0, 0, Math.PI], [1.05, 0.75, 1]);
    return s.add(ball(0.02, 10), '#d3201f', [0, 0.097, -0.118]);
  },
  chain: () => new Sewing('chest').add(new THREE.TorusGeometry(0.15, 0.014, 5, 20), GOLD, [0, 0.02, -0.055], [1.05, 0, 0], [0.85, 1.35, 1]).add(new THREE.CylinderGeometry(0.045, 0.045, 0.014, 12), GOLD, [0, -0.13, -0.165], [Math.PI / 2 - 0.15, 0, 0]),
  plume: () => new Sewing('head').add(fluffy([[0.09, 0.25, 0.02], [0.13, 0.36, 0.04], [0.09, 0.45, 0.12], [0.02, 0.44, 0.2]], 0.032), 'B'),
} satisfies Record<string, () => Sewing>;

function tricorn(paint: Paint, edge: Paint): Sewing {
  const s = new Sewing('head').add(new THREE.SphereGeometry(0.118, 14, 7, 0, 2 * Math.PI, 0, Math.PI / 2), paint, [0, 0.185, 0.015], [0, 0, 0], [1, 0.95, 1.08]);
  // three turned-up sides of a wide brim
  const STEPS = 30;
  const [p, q, index]: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i <= STEPS; i++) {
    const t = (i / STEPS) * 2 * Math.PI;
    const corner = (Math.cos(3 * t) + 1) / 2; // a corner over the forehead and two at the back
    const [r, y] = [0.15 + 0.1 * corner ** 1.5, 0.11 * (1 - corner) ** 0.8];
    const [x, z] = [Math.sin(t), -Math.cos(t)];
    p.push(x * 0.115, 0.19, z * 0.122 + 0.015, x * r, 0.19 + y, z * r + 0.015);
    q.push(x * r, 0.185 + y, z * r + 0.015, x * (r + 0.004), 0.207 + y, z * (r + 0.004) + 0.015);
    if (i < STEPS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  for (const [list, c] of [[p, paint], [q, edge]] as const) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    s.add(g, c);
  }
  return s;
}

function ears(paint: Paint, inner: Paint, r: number, h: number, x: number): Sewing {
  const s = new Sewing('head').add(new THREE.TorusGeometry(0.113, 0.01, 5, 14, Math.PI), paint, [0, 0.13, 0.005]);
  return s.both((k) => s.add(cone(r, h, 4), paint, [k * x, 0.27, 0.005], [0, 0.78, k * -0.22], [1, 1, 0.8]).add(cone(r * 0.6, h * 0.7, 4), inner, [k * x, 0.265, -0.018], [0, 0.78, k * -0.22], [1, 1, 0.8]));
}

/** A feather boa along a curve. */
export function fluffy(way: readonly (readonly number[])[], r: number): THREE.BufferGeometry {
  const g = tube(way, r, 34, 9);
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  for (let i = 0; i < p.count; i++) {
    const k = (((i * 7919) % 13) / 13 - 0.4) * r * 0.75;
    p.setXYZ(i, p.getX(i) + n.getX(i) * k, p.getY(i) + n.getY(i) * k, p.getZ(i) + n.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

export type WearName = keyof typeof MAKE;
const made = new Map<WearName, THREE.BufferGeometry>();
/** Sewn once each. */
export function wear(name: WearName): THREE.BufferGeometry {
  let g = made.get(name);
  if (!g) made.set(name, (g = MAKE[name]().done()));
  return g;
}
export const WEAR_NAMES = Object.keys(MAKE) as WearName[];
