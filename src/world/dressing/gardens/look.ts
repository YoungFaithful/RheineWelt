// What the things of kit.ts look like: made here from boxes, tubes and discs (no files), one material for all. A copy
// carries the colour of its painted parts. The full model close by, a few boxes farther off. No names, no signs on them.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { winter } from '../../season';
import type { Placed } from '../catalogue';
import { hash } from '../geometry';
import type { LayerItem, LayerModel } from '../layer';
import { GARDEN, type GardenModel, type GardenThing } from './kit';

/** What a point is made of: as it is, painted in the copy's colour, wood with grain, cloth and plastic that let light through. */
const enum Of { plain = 0, paint = 1, wood = 2, paintWood = 3 }
const WOOD = 0x8a6440;
const DARK = 0x4a3524;
const STEEL = 0x9a9c9c;
const WHITE = 0xe2e0d8;
const SOIL = 0x3a2b1e;
const GREEN = 0x40602c;

class Shape {
  private parts: THREE.BufferGeometry[] = [];

  constructor(readonly full: boolean) {}
  add(g: THREE.BufferGeometry, colour: number, of: Of = Of.plain, round = false): void {
    const flat = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(flat.attributes)) if (k !== 'position' && !(round && k === 'normal')) flat.deleteAttribute(k);
    if (!round) flat.computeVertexNormals();
    const n = flat.getAttribute('position').count;
    const c = new THREE.Color(colour);
    flat.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    flat.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(n).fill(of), 1));
    this.parts.push(flat);
  }
  /** Box by its middle on the ground plane, foot and size. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, colour: number, of: Of = Of.plain, tilt: [number, number, number] = [0, 0, 0]): void {
    this.add(new THREE.BoxGeometry(w, h, d).rotateX(tilt[0]).rotateY(tilt[1]).rotateZ(tilt[2]).translate(x, y + h / 2, z), colour, of);
  }
  /** Upright tube, wide at the top or at the foot. */
  tube(x: number, y: number, z: number, r: number, h: number, colour: number, of: Of = Of.plain, top = r, open = false): void {
    this.add(new THREE.CylinderGeometry(top, r, h, this.full ? 12 : 7, 1, open).translate(x, y + h / 2, z), colour, of, true);
  }
  /** Round bar from a to b. */
  bar(a: [number, number, number], b: [number, number, number], r: number, colour: number, of: Of = Of.plain): void {
    const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize());
    const at = p.clone().add(q).multiplyScalar(0.5);
    this.add(new THREE.CylinderGeometry(r, r, p.distanceTo(q), this.full ? 6 : 3).applyQuaternion(turn).translate(at.x, at.y, at.z), colour, of, true);
  }
  ball(x: number, y: number, z: number, w: number, h: number, d: number, colour: number, of: Of = Of.plain): void {
    this.add(new THREE.SphereGeometry(1, this.full ? 10 : 6, this.full ? 7 : 4).scale(w, h, d).translate(x, y, z), colour, of, true);
  }
  /** A sheet by its four corners, seen from both sides. */
  sheet(q: [number, number, number][], colour: number, of: Of = Of.plain): void {
    const [a, b, c, d] = q as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
    for (const t of [[a, b, c, a, c, d], [a, c, b, a, d, c]]) this.add(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(t.flat(), 3)), colour, of);
  }
  done(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    g.computeBoundingSphere();
    return g;
  }
}

/** A chair that looks to the middle from the angle `a`. */
function chair(g: Shape, a: number, away: number, seat: number, wood: boolean): void {
  const at = (u: number, w: number): [number, number] => [Math.cos(a) * (away + w) - Math.sin(a) * u, Math.sin(a) * (away + w) + Math.cos(a) * u];
  const of = wood ? Of.wood : Of.plain;
  const colour = wood ? WOOD : WHITE;
  const [x, z] = at(0, 0);
  g.box(x, 0.4, z, 0.46, 0.05, 0.46, seat, wood ? Of.wood : Of.plain, [0, -a, 0]);
  const [bx, bz] = at(0, 0.23);
  g.box(bx, 0.45, bz, 0.05, 0.42, 0.44, colour, of, [0, -a, 0]);
  if (!g.full) return;
  for (const u of [-0.2, 0.2]) {
    for (const w of [-0.2, 0.2]) {
      const [px, pz] = at(u, w);
      g.box(px, 0, pz, 0.04, w > 0 ? 0.85 : 0.62, 0.04, colour, of, [0, -a, 0]);
    }
    const [ax, az] = at(u * 1.1, 0);
    g.box(ax, 0.62, az, 0.46, 0.035, 0.05, colour, of, [0, -a, 0]);
  }
}

const MODELS: Record<GardenModel, (g: Shape) => void> = {
  'garden-set-white'(g) {
    g.tube(0, 0.68, 0, 0.46, 0.035, WHITE);
    g.tube(0, 0, 0, 0.05, 0.68, WHITE);
    g.tube(0, 0, 0, 0.24, 0.03, WHITE, Of.plain, 0.2);
    for (let i = 0; i < 4; i++) chair(g, 0.4 + (i * Math.PI) / 2, 0.76, WHITE, false);
    if (g.full) for (let i = 0; i < 4; i++) g.box(Math.cos(0.4 + (i * Math.PI) / 2) * 0.76, 0.45, Math.sin(0.4 + (i * Math.PI) / 2) * 0.76, 0.4, 0.04, 0.4, 0xffffff, Of.paint, [0, -0.4 - (i * Math.PI) / 2, 0]);
  },
  'garden-set-wood'(g) {
    if (g.full) for (let i = 0; i < 6; i++) g.box(-0.375 + i * 0.15, 0.7, 0, 0.135, 0.035, 0.9, WOOD, Of.wood);
    else g.box(0, 0.7, 0, 0.9, 0.035, 0.9, WOOD, Of.wood);
    for (const x of [-0.38, 0.38]) for (const z of [-0.38, 0.38]) g.box(x, 0, z, 0.06, 0.7, 0.06, WOOD, Of.wood);
    for (let i = 0; i < 4; i++) chair(g, (i * Math.PI) / 2, 0.68, WOOD, true);
  },
  'garden-set-cover'(g) { // put away for the winter under a tarpaulin
    g.add(new THREE.CylinderGeometry(0.52, 0.74, 0.78, g.full ? 14 : 8).scale(1, 1, 0.8).translate(0, 0.39, 0), 0xffffff, Of.paint, true);
    g.ball(0, 0.78, 0, 0.5, 0.14, 0.4, 0xffffff, Of.paint);
    if (g.full) g.add(new THREE.TorusGeometry(0.68, 0.012, 4, 16).rotateX(Math.PI / 2).scale(1, 1, 0.8).translate(0, 0.2, 0), 0x2a2a2a);
  },
  'garden-parasol'(g) { // closed
    g.tube(0, 0, 0, 0.24, 0.09, 0x8b8880);
    g.tube(0, 0.09, 0, 0.02, 2.2, WOOD, Of.wood);
    g.add(new THREE.CylinderGeometry(0.03, 0.12, 1.15, g.full ? 8 : 5).translate(0, 1.6, 0), 0xffffff, Of.paint);
  },
  'garden-grill'(g) {
    g.ball(0, 0.72, 0, 0.27, 0.16, 0.27, 0x1c1c1e);
    g.ball(0, 0.8, 0, 0.27, 0.15, 0.27, 0xffffff, Of.paint);
    for (let i = 0; i < 3; i++) g.bar([0, 0.6, 0], [Math.cos(i * 2.09) * 0.28, 0, Math.sin(i * 2.09) * 0.28], 0.012, STEEL);
    if (g.full) g.box(0, 0.94, 0, 0.12, 0.03, 0.03, DARK);
  },
  'garden-planter'(g) {
    g.tube(0, 0, 0, 0.17, 0.34, 0xffffff, Of.paint, 0.24);
    if (g.full) g.tube(0, 0.3, 0, 0.26, 0.05, 0xffffff, Of.paint);
    g.ball(0, 0.52, 0, 0.23, 0.22, 0.23, GREEN);
  },
  'garden-bench'(g) {
    const n = g.full ? 3 : 1;
    for (let i = 0; i < n; i++) {
      g.box(0, 0.42, n > 1 ? -0.16 + i * 0.14 : -0.02, 1.5, 0.035, n > 1 ? 0.12 : 0.4, 0xffffff, Of.paintWood);
      g.box(0, 0.5 + (n > 1 ? i * 0.12 : 0.02), 0.22 + i * 0.015, 1.5, n > 1 ? 0.09 : 0.32, 0.03, 0xffffff, Of.paintWood);
    }
    for (const x of [-0.6, 0.6]) {
      g.box(x, 0, -0.16, 0.06, 0.42, 0.06, DARK, Of.wood);
      g.box(x, 0, 0.24, 0.06, 0.84, 0.05, DARK, Of.wood);
    }
  },
  'garden-screen'(g) {
    for (const x of [-0.88, 0.88]) g.box(x, 0, 0, 0.09, 1.85, 0.09, 0xffffff, Of.paintWood);
    if (g.full) for (let i = 0; i < 12; i++) g.box(0, 0.08 + i * 0.142, i % 2 ? 0.012 : -0.012, 1.7, 0.135, 0.014, 0xffffff, Of.paintWood);
    else g.box(0, 0.08, 0, 1.7, 1.7, 0.03, 0xffffff, Of.paintWood);
  },
  'garden-barrel'(g) {
    g.tube(0, 0, 0, 0.26, 0.45, 0xffffff, Of.paint, 0.3);
    g.tube(0, 0.45, 0, 0.3, 0.43, 0xffffff, Of.paint, 0.27);
    g.tube(0, 0.88, 0, 0.29, 0.04, 0xffffff, Of.paint);
    if (!g.full) return;
    for (const y of [0.22, 0.45, 0.68]) g.tube(0, y, 0, 0.305, 0.03, 0xffffff, Of.paint);
    g.box(0, 0.12, -0.29, 0.04, 0.05, 0.08, 0x222222);
  },
  'garden-dish'(g) {
    g.add(new THREE.SphereGeometry(0.62, g.full ? 14 : 8, 5, 0, Math.PI * 2, 0, 0.68).scale(1, 0.55, 1).rotateX(Math.PI / 2 + 0.45).translate(0, 0.28, 0.3), 0xc9c8c2, Of.plain, true);
    g.add(new THREE.SphereGeometry(0.6, g.full ? 14 : 8, 5, 0, Math.PI * 2, 0, 0.68).scale(-1, 0.55, 1).rotateX(Math.PI / 2 + 0.45).translate(0, 0.28, 0.3), 0xb5b4ae, Of.plain);
    g.bar([0, 0.35, 0], [0, 0.4, 0.28], 0.025, STEEL);
    g.bar([0, 0.1, -0.05], [0, 0.32, -0.42], 0.012, STEEL);
    g.box(0, 0.3, -0.44, 0.06, 0.06, 0.1, 0xb0b0ac);
  },
  'garden-hutch'(g) {
    for (const x of [-0.52, 0.52]) for (const z of [-0.24, 0.24]) g.box(x, 0, z, 0.05, 0.4, 0.05, WOOD, Of.wood);
    g.box(0, 0.4, 0.02, 1.12, 0.5, 0.52, 0x7d5a38, Of.wood);
    g.box(-0.18, 0.45, -0.25, 0.68, 0.4, 0.02, 0x35332e); // behind the wire
    g.box(0.36, 0.45, -0.252, 0.3, 0.4, 0.02, WOOD, Of.wood);
    g.box(0, 0.93, 0, 1.24, 0.03, 0.68, 0x4b4c4a, Of.plain, [0.1, 0, 0]);
    if (g.full) for (let i = 0; i < 6; i++) g.box(-0.46 + i * 0.112, 0.45, -0.263, 0.006, 0.4, 0.006, STEEL);
  },
  'garden-wood'(g) {
    const [n, m] = g.full ? [11, 7] : [1, 1];
    if (!g.full) g.box(0, 0.08, 0, 1.7, 1, 0.36, 0x7b5d3f, Of.wood);
    else for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) g.add(new THREE.CylinderGeometry(0.075, 0.075, 0.36, 6).rotateX(Math.PI / 2).rotateZ(i * 1.7 + k).translate(-0.78 + i * 0.156, 0.16 + k * 0.145, 0), (i * 7 + k * 5) % 3 ? 0x8f6d49 : 0x6d5036, Of.wood);
    for (const x of [-0.87, 0.87]) g.box(x, 0, 0, 0.05, 1.2, 0.36, DARK, Of.wood);
    g.box(0, 1.17, 0, 1.9, 0.03, 0.5, 0x3d3e3c, Of.plain, [0.08, 0, 0]);
  },
  'garden-dryer': (g) => dryer(g, false),
  'garden-dryer-full': (g) => dryer(g, true),
  'garden-poles'(g) { // two posts with a crossbar and lines between, a few things on them
    for (const s of [-2.2, 2.2]) {
      g.tube(s, 0, 0, 0.03, 1.95, 0x6f7572);
      g.bar([s, 1.88, -0.55], [s, 1.88, 0.55], 0.022, 0x6f7572);
    }
    if (g.full) for (const z of [-0.5, 0, 0.5]) g.bar([-2.2, 1.9, z], [2.2, 1.86, z], 0.004, 0xdadada);
    for (const [x, w, h, c] of [[-1.3, 0.9, 1.1, 0xd9d6cb], [0.1, 0.6, 0.75, 0x6f86a4], [1.1, 0.55, 0.7, 0xb8a08a]] as const) g.sheet([[x, 1.86, 0], [x + w, 1.86, 0], [x + w, 1.86 - h, 0.05], [x, 1.86 - h, -0.03]], c);
  },
  'garden-beater'(g) { // the bar in the yard over which carpets are beaten
    for (const s of [-1, 1]) g.tube(s, 0, 0, 0.045, 1.85, 0x5f6a62);
    for (const y of [1.8, 1.25]) g.bar([-1, y, 0], [1, y, 0], 0.035, 0x5f6a62);
  },
  'garden-sandbox'(g) {
    for (const s of [-1, 1]) {
      g.box(s * 0.75, 0, 0, 0.1, 0.24, 1.6, WOOD, Of.wood);
      g.box(0, 0, s * 0.75, 1.4, 0.24, 0.1, WOOD, Of.wood);
    }
    g.box(0, 0, 0, 1.42, 0.15, 1.42, 0xb9a273);
    if (!g.full) return;
    g.add(new THREE.ConeGeometry(0.3, 0.13, 9).translate(0.3, 0.2, 0.2), 0xbfa878, Of.plain, true);
    g.tube(-0.3, 0.15, -0.2, 0.07, 0.14, 0xffffff, Of.paint, 0.09);
    g.box(-0.05, 0.15, 0.35, 0.2, 0.09, 0.11, 0xc79b1f);
  },
  'garden-swing'(g) {
    for (const s of [-1.25, 1.25]) for (const z of [-0.8, 0.8]) g.bar([s, 0, z], [s * 0.92, 2.05, 0], 0.035, 0xffffff, Of.paint);
    g.bar([-1.25, 2.05, 0], [1.25, 2.05, 0], 0.035, 0xffffff, Of.paint);
    for (const x of [-0.5, 0.5]) {
      for (const u of [-0.2, 0.2]) g.bar([x + u, 2.03, 0], [x + u, 0.45, 0.06], g.full ? 0.007 : 0.012, 0x8a8a86);
      g.box(x, 0.42, 0.06, 0.46, 0.03, 0.18, x < 0 ? 0xa8322a : 0x2c5d9a);
    }
  },
  'garden-pool'(g) {
    for (let i = 0; i < (g.full ? 3 : 1); i++) g.add(new THREE.TorusGeometry(0.88, 0.085, g.full ? 7 : 4, g.full ? 22 : 10).rotateX(Math.PI / 2).translate(0, 0.08 + i * 0.12, 0), i % 2 ? 0xe8e4d8 : 0x3d7fb8, Of.plain, true);
    g.tube(0, 0, 0, 0.86, g.full ? 0.26 : 0.1, 0x5f9fb4);
  },
  'garden-barrow'(g) {
    g.add(new THREE.CylinderGeometry(0.42, 0.24, 0.26, 4).rotateY(Math.PI / 4).scale(0.95, 1, 1.35).translate(0, 0.42, 0), 0xffffff, Of.paint);
    g.add(new THREE.TorusGeometry(0.15, 0.04, 5, g.full ? 12 : 7).rotateY(Math.PI / 2).translate(0, 0.19, -0.5), 0x222222, Of.plain, true);
    for (const s of [-0.22, 0.22]) {
      g.bar([s * 0.3, 0.2, -0.5], [s * 1.2, 0.52, 0.66], 0.016, STEEL);
      g.bar([s, 0.32, 0.18], [s, 0, 0.26], 0.014, STEEL);
    }
  },
  'garden-birds'(g) {
    for (let i = 0; i < 3; i++) g.bar([0, 1.15, 0], [Math.cos(i * 2.09) * 0.19, 0, Math.sin(i * 2.09) * 0.19], 0.016, 0x6b4d31, Of.wood);
    g.box(0, 1.15, 0, 0.36, 0.03, 0.3, WOOD, Of.wood);
    if (g.full) for (const x of [-0.14, 0.14]) for (const z of [-0.11, 0.11]) g.box(x, 1.18, z, 0.02, 0.2, 0.02, WOOD, Of.wood);
    for (const s of [-1, 1]) g.box(0, 1.44, s * 0.09, 0.42, 0.02, 0.24, 0x5a4027, Of.wood, [s * 0.7, 0, 0]);
  },
  'garden-gnome'(g) {
    g.tube(0, 0, 0, 0.1, 0.05, 0x4a3a2a);
    g.tube(0, 0.05, 0, 0.1, 0.22, 0xffffff, Of.paint, 0.07);
    g.ball(0, 0.32, 0, 0.065, 0.07, 0.065, 0xc99a7a);
    g.add(new THREE.ConeGeometry(0.075, 0.2, g.full ? 9 : 5).rotateX(0.12).translate(0, 0.46, 0.01), 0xa3231c, Of.plain, true);
    if (!g.full) return;
    g.add(new THREE.ConeGeometry(0.06, 0.15, 7).rotateX(Math.PI).translate(0, 0.25, -0.045), 0xe6e2d8, Of.plain, true);
    for (const s of [-1, 1]) g.ball(s * 0.1, 0.19, -0.03, 0.03, 0.06, 0.03, 0xffffff, Of.paint);
  },
  'garden-steps'(g) {
    for (let i = 0; i < 5; i++) g.add(new THREE.CylinderGeometry(0.21, 0.21, 0.04, g.full ? 9 : 6).scale(1, 1, 0.8 + 0.06 * (i % 3)).rotateY(i).translate((i % 2) * 0.1 - 0.05, 0, -1.2 + i * 0.6), 0x8d8a80);
  },
  'garden-compost'(g) {
    if (!g.full) {
      g.box(0, 0, 0, 1.05, 0.8, 0.95, 0x6d5236, Of.wood);
      return;
    }
    for (let i = 0; i < 5; i++) {
      for (const s of [-1, 1]) {
        g.box(0, 0.03 + i * 0.16, s * 0.47, 1.15, 0.09, 0.025, 0x7a5c3c, Of.wood);
        g.box(s * 0.52, 0.11 + i * 0.16, 0, 0.025, 0.09, 1.05, 0x7a5c3c, Of.wood);
      }
    }
    g.add(new THREE.ConeGeometry(0.62, 0.35, 8).rotateY(0.4).translate(0, 0.68, 0), SOIL);
    g.box(0, 0, 0, 0.98, 0.52, 0.88, SOIL);
  },
  'garden-composter'(g) {
    g.add(new THREE.CylinderGeometry(0.36, 0.52, 0.82, g.full ? 8 : 4).rotateY(Math.PI / 8).translate(0, 0.41, 0), 0x2f4a34);
    g.add(new THREE.CylinderGeometry(0.26, 0.4, 0.11, g.full ? 8 : 4).rotateY(Math.PI / 8).translate(0, 0.875, 0), 0x27402d);
    if (g.full) for (let i = 0; i < 4; i++) g.box(0, 0.14 + i * 0.15, -0.462 + i * 0.026, 0.3, 0.02, 0.02, 0x17261b);
  },
  'garden-shed'(g) {
    const [w, d, h] = [2, 1.7, 1.75];
    g.box(0, -0.25, 0, w + 0.06, 0.3, d + 0.06, 0x77746c);
    g.box(0, 0.05, 0, w, h, d, 0xffffff, Of.paintWood);
    for (const s of [-1, 1]) {
      g.add(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(s < 0 ? [-w / 2, h + 0.05, -d / 2, 0, h + 0.45, -d / 2, w / 2, h + 0.05, -d / 2] : [-w / 2, h + 0.05, d / 2, w / 2, h + 0.05, d / 2, 0, h + 0.45, d / 2], 3)), 0xffffff, Of.paintWood);
      const slope = Math.atan2(0.4, w / 2);
      g.box(s * 0.53, h + 0.235, 0, 1.22, 0.04, d + 0.24, 0x4c4a47, Of.plain, [0, 0, -s * slope]);
    }
    g.box(-0.42, 0.08, -d / 2 - 0.015, 0.78, 1.6, 0.03, 0xe0d8c8, Of.paintWood);
    g.box(0.52, 0.95, -d / 2 - 0.01, 0.56, 0.5, 0.03, 0x1d2529);
    if (!g.full) return;
    for (const [x, y, sx, sy] of [[0.52, 0.92, 0.64, 0.05], [0.52, 1.44, 0.64, 0.05], [0.22, 0.95, 0.05, 0.5], [0.82, 0.95, 0.05, 0.5], [0.52, 0.95, 0.03, 0.5]] as const) g.box(x, y, -d / 2 - 0.025, sx, sy, 0.03, WHITE);
    g.box(-0.1, 0.85, -d / 2 - 0.05, 0.03, 0.1, 0.04, 0x2a2a2a);
    for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) g.box(x, 0.05, z, 0.08, h, 0.08, 0xe0d8c8, Of.paintWood);
  },
  'garden-shed-flat'(g) {
    const [w, d] = [1.75, 1.3];
    g.box(0, -0.25, 0, w + 0.06, 0.3, d + 0.06, 0x77746c);
    g.box(0, 0.05, 0, w, 1.75, d, 0xffffff, Of.paintWood);
    g.box(0, 1.84, 0, w + 0.18, 0.06, d + 0.2, 0x45443f, Of.plain, [-0.07, 0, 0]);
    g.box(0, 0.08, -d / 2 - 0.015, 1.24, 1.6, 0.03, 0xd8d0c0, Of.paintWood);
    if (!g.full) return;
    g.box(0, 0.08, -d / 2 - 0.033, 0.02, 1.6, 0.01, 0x1c1916);
    for (const y of [0.35, 1.3]) for (const s of [-1, 1]) g.box(s * 0.33, y, -d / 2 - 0.035, 0.56, 0.08, 0.015, 0xb8b0a0, Of.paintWood);
    g.box(0.07, 0.85, -d / 2 - 0.05, 0.03, 0.1, 0.04, 0x2a2a2a);
  },
  'garden-glass'(g) { // greenhouse: frame and dull panes, no real glass
    const [w, d, h] = [2.3, 1.8, 1.3];
    const pane = 0x93a39c;
    for (const s of [-1, 1]) {
      g.sheet([[-w / 2, 0.05, (s * d) / 2], [w / 2, 0.05, (s * d) / 2], [w / 2, h, (s * d) / 2], [-w / 2, h, (s * d) / 2]], pane);
      g.sheet([[(s * w) / 2, 0.05, -d / 2], [(s * w) / 2, 0.05, d / 2], [(s * w) / 2, h, d / 2], [(s * w) / 2, h, -d / 2]], pane);
      g.sheet([[-w / 2, h, (s * d) / 2], [w / 2, h, (s * d) / 2], [w / 2, 1.95, 0], [-w / 2, 1.95, 0]], 0xa5b3ad);
      g.sheet([[(s * w) / 2, h, -d / 2], [(s * w) / 2, h, d / 2], [(s * w) / 2, 1.95, 0], [(s * w) / 2, 1.95, 0]], pane);
    }
    const n = g.full ? 4 : 1;
    for (let i = 0; i <= n; i++) {
      const x = -w / 2 + (i * w) / n;
      for (const s of [-1, 1]) {
        g.bar([x, 0, (s * d) / 2], [x, h, (s * d) / 2], 0.02, 0xd4d6d2);
        g.bar([x, h, (s * d) / 2], [x, 1.95, 0], 0.02, 0xd4d6d2);
      }
    }
    g.bar([-w / 2, 1.95, 0], [w / 2, 1.95, 0], 0.025, 0xd4d6d2);
    for (const s of [-1, 1]) for (const y of [0.04, h]) g.bar([-w / 2, y, (s * d) / 2], [w / 2, y, (s * d) / 2], 0.022, 0xd4d6d2);
  },
  'garden-flag'(g) { // red and white, the colours of the town
    g.tube(0, 0, 0, 0.045, 6.2, WHITE, Of.plain, 0.03);
    g.ball(0, 6.23, 0, 0.05, 0.05, 0.05, 0xb59a4a);
    g.sheet([[0.04, 6.05, 0], [0.62, 5.9, 0.1], [0.55, 5.45, 0.16], [0.04, 5.55, 0]], WHITE);
    g.sheet([[0.04, 5.55, 0], [0.55, 5.45, 0.16], [0.5, 5, 0.1], [0.04, 5.05, 0]], 0xa81f1c);
  },
  'garden-beans'(g) {
    for (let i = 0; i < 6; i++) {
      const x = -1.2 + i * 0.48;
      for (const s of [-1, 1]) g.bar([x, 0, s * 0.32], [x + 0.03 * (i % 3), 1.9, -s * 0.06], 0.013, 0x7a5c3c, Of.wood);
    }
    g.bar([-1.25, 1.62, 0], [1.25, 1.62, 0], 0.013, 0x7a5c3c, Of.wood);
  },
};

function dryer(g: Shape, full: boolean): void {
  g.tube(0, 0, 0, 0.028, 1.85, STEEL);
  const [reach, y] = [1.12, 1.78];
  const corner = (i: number, r: number): [number, number, number] => [Math.cos((i * Math.PI) / 2) * r, y - 0.35 * (1 - r / reach), Math.sin((i * Math.PI) / 2) * r];
  for (let i = 0; i < 4; i++) {
    g.bar(corner(i, 0), corner(i, reach), 0.014, STEEL);
    const rounds = g.full ? 4 : 2;
    for (let k = 1; k <= rounds; k++) g.bar(corner(i, (reach * k) / rounds), corner(i + 1, (reach * k) / rounds), g.full ? 0.004 : 0.008, 0xcfd2cf);
  }
  if (!full) return;
  const cloth = [0xe0ddd2, 0x7a8fae, 0xe0ddd2, 0xa8574c, 0x59636e, 0xd8cfae];
  for (let i = 0; i < 4; i++) {
    const [a, b] = [corner(i, reach * 0.97), corner(i + 1, reach * 0.97)];
    for (const [k, [s, e, h]] of ([[0.08, 0.45, 0.75], [0.52, 0.9, 0.55]] as const).entries()) {
      const at = (t: number, down: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, y - down, a[2] + (b[2] - a[2]) * t];
      g.sheet([at(s, 0), at(e, 0), at(e, h), at(s, h + 0.03)], cloth[(i * 2 + k) % cloth.length]!);
    }
  }
}

function material(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  m.name = 'garden things';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart; attribute vec4 iTint; varying float vPart; varying vec3 vIn; varying vec4 vTint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart; vIn = position; vTint = iTint;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vPart; varying vec3 vIn; varying vec4 vTint;
        float grain(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        float part = floor(vPart + .5);
        { float close = 1. - smoothstep(4., 16., length(vViewPosition));
          if (part == 1. || part == 3.) diffuseColor.rgb *= vTint.rgb;
          if (part >= 2.) { // boards and grain
            float board = grain(vec3((vIn.x + vIn.z) * 9., 0., 3.));
            diffuseColor.rgb *= .84 + .22 * board + (grain(vec3((vIn.x + vIn.z) * 140., vIn.y * 7., 1.)) - .5) * .22 * close;
          }
          // it has stood outside for a while: dull, dirty near the ground
          float worn = .5 * vTint.a;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .55, .15))) * vec3(1.02, 1., .93), .1 + .3 * worn);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.07, .07, .045), (.12 + .4 * worn) * smoothstep(.4, 0., vIn.y)); }`);
  };
  m.customProgramCacheKey = () => 'garden things';
  return m;
}

export function gardenModels(): Map<string, LayerModel> {
  const m = material();
  return new Map(Object.entries(GARDEN as Record<string, GardenThing>).map(([id, k]) => {
    const make = (full: boolean): THREE.BufferGeometry => {
      const s = new Shape(full);
      MODELS[id as GardenModel](s);
      return s.done();
    };
    const shadow = k.size[1] < 0.3 ? 'receive' as const : 'both' as const;
    return [id, {
      levels: [{ parts: [{ geometry: make(true), material: m }], to: k.near, shadow }, { parts: [{ geometry: make(false), material: m }], to: k.far, shadow }],
      radius: Math.hypot(k.size[0] / 2, k.size[1], k.size[2] / 2),
    }];
  }));
}

/** Things that were not given a colour have one of these. */
const COLOURS = ['#8c5a3c', '#3f5f43', '#38567d', '#8b8577', '#a08a5c', '#7d2f28'];

export function* gardenItems(things: readonly Placed[], matrixOf: (o: Placed) => THREE.Matrix4): Generator<LayerItem> {
  const c = new THREE.Color();
  for (const o of things) {
    // the season is asked for when the square comes in: a pool that is there stays till one drives away
    if (winter.value > 0.5 && (GARDEN[o.model as GardenModel] as GardenThing).summer) continue;
    const own = hash(o.x, o.z);
    c.set(o.paint ?? COLOURS[Math.floor(own * COLOURS.length)]!);
    yield { id: o.id, model: o.model, matrix: matrixOf(o), data: [c.r, c.g, c.b, hash(o.z, o.x)] };
  }
}
