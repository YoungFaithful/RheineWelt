// Everything in the hall that shines in the air: beams, lamps, haze, smoke, flames, lighters. One mesh, one material:
// flat pieces turned to the camera, added to the picture. They are light without a lamp (only look.ts makes those).
import * as THREE from 'three';

/** The camera in the hall's frame. */
export interface View {
  up: THREE.Vector3;
  right: THREE.Vector3;
  eye: THREE.Vector3;
}

export const SOFT = 0;
export const BEAM = 1;
export const SMOKE = 2;
export const STAR = 3;
const CELL = 256;

/** Four small pictures in one: a soft round, a beam, a puff of smoke, a lamp with rays. */
function pictures(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * 2;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(CELL * 2, CELL * 2);
  const puffs = Array.from({ length: 26 }, (_, i) => [0.5 + 0.27 * Math.cos(i * 2.4) * Math.sqrt(i / 26), 0.5 + 0.27 * Math.sin(i * 2.4) * Math.sqrt(i / 26), 0.05 + 0.09 * ((i * 0.618) % 1)]);
  for (let y = 0; y < CELL; y++)
    for (let x = 0; x < CELL; x++) {
      const [u, v] = [(x + 0.5) / CELL, (y + 0.5) / CELL];
      const [dx, dy] = [u * 2 - 1, v * 2 - 1];
      const r = Math.hypot(dx, dy);
      const edge = Math.max(0, 1 - r * r);
      const soft = Math.exp(-r * r * 4.5) * edge;
      const beam = Math.exp(-dx * dx * 7) * Math.max(0, 1 - dx * dx) * (1 - v) ** 0.9 * Math.min(1, v * 60);
      const smoke = puffs.reduce((s, [a, b, q]) => s + Math.exp(-((u - a!) ** 2 + (v - b!) ** 2) / (q! * q!)) * 0.2, 0) * edge ** 0.7;
      const rays = Math.exp(-Math.abs(dx) * 34) * Math.exp(-Math.abs(dy) * 3.6) + Math.exp(-Math.abs(dy) * 34) * Math.exp(-Math.abs(dx) * 3.6);
      const star = (Math.exp(-r * r * 90) + Math.exp(-r * r * 9) * 0.22 + rays * 0.4) * edge;
      [soft, beam, smoke, star].forEach((k, i) => {
        const at = ((y + (i > 1 ? CELL : 0)) * CELL * 2 + x + (i % 2) * CELL) * 4;
        image.data[at] = image.data[at + 1] = image.data[at + 2] = Math.round(255 * Math.min(1, k));
        image.data[at + 3] = 255;
      });
    }
  ctx.putImageData(image, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = false;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  return t;
}

export function glowMaterial(): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ map: pictures(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  material.name = 'concert glow';
  return material;
}

/** Large soft pieces fade before the camera goes through them. */
const clear = (away: number, w: number): number => (w < 2 ? 1 : Math.min(1, Math.max(0, away / (w * 1.6) - 0.35)));
const [d, side, to, up, right] = Array.from({ length: 5 }, () => new THREE.Vector3());

export class Glow {
  readonly mesh: THREE.Mesh;
  private at: Float32Array;
  private uv: Float32Array;
  private colour: Float32Array;
  private n = 0;

  constructor(private most: number, material: THREE.Material) {
    const g = new THREE.BufferGeometry();
    this.at = new Float32Array(most * 12);
    this.uv = new Float32Array(most * 8);
    this.colour = new Float32Array(most * 12);
    const index: number[] = [];
    for (let i = 0; i < most; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    for (const [name, list, size] of [['position', this.at, 3], ['uv', this.uv, 2], ['color', this.colour, 3]] as const) g.setAttribute(name, new THREE.BufferAttribute(list, size).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'concert glow';
    this.mesh.userData.shadow = 'none';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  begin(): void {
    this.n = 0;
  }

  private corner(i: number, p: THREE.Vector3, u: number, v: number, cell: number, r: number, g: number, b: number): void {
    const k = this.n * 4 + i;
    this.at.set([p.x, p.y, p.z], k * 3);
    // half a dot away from the next picture
    this.uv.set([((cell % 2) + 0.004 + u * 0.992) / 2, ((cell > 1 ? 1 : 0) + 0.004 + v * 0.992) / 2], k * 2);
    this.colour.set([r, g, b], k * 3);
  }

  private four(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, e: THREE.Vector3, cell: number, r: number, g: number, bl: number): void {
    if (this.n >= this.most) return;
    this.corner(0, a, 0, 0, cell, r, g, bl);
    this.corner(1, b, 1, 0, cell, r, g, bl);
    this.corner(2, c, 1, 1, cell, r, g, bl);
    this.corner(3, e, 0, 1, cell, r, g, bl);
    this.n++;
  }

  /** From `a` to `b`, `w0` and `w1` wide at its ends. `eye`: the camera in the hall's frame. */
  beam(a: THREE.Vector3, b: THREE.Vector3, w0: number, w1: number, r: number, g: number, bl: number, eye: THREE.Vector3): void {
    d.subVectors(b, a).normalize();
    side.crossVectors(d, to.subVectors(eye, a)).normalize();
    this.four(a.clone().addScaledVector(side, -w0), a.clone().addScaledVector(side, w0), b.clone().addScaledVector(side, w1), b.clone().addScaledVector(side, -w1), BEAM, r, g, bl);
  }

  /** Round piece of half width `w` and half height `h`. */
  spot(x: number, y: number, z: number, w: number, h: number, cell: number, r: number, g: number, bl: number, view: View): void {
    const p = to.set(x, y, z);
    const k = clear(p.distanceTo(view.eye), w);
    if (k <= 0) return;
    right.copy(view.right).multiplyScalar(w);
    up.copy(view.up).multiplyScalar(h);
    this.four(p.clone().sub(right).add(up), p.clone().add(right).add(up), p.clone().add(right).sub(up), p.clone().sub(right).sub(up), cell, r * k, g * k, bl * k);
  }

  end(): void {
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.n * 6);
    for (const name of ['position', 'uv', 'color']) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 4 * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
