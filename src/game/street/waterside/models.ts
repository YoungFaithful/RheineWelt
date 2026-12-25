// What one sees at the bank: rod, line and float, a fish, a stone, rings on the water. Made here from plain shapes.
import * as THREE from 'three';
import { unlit } from '../../../world/night/unlit';
import { MAT, Sketch, type V3 } from '../../../vehicles/sketch';
import type { Kind } from './fishing';

const std = (color: THREE.ColorRepresentation, roughness = 0.6): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness });
const cork = std(0xb08a5a, 0.9);
const blank = std(0x2a3a2e, 0.35);

/** Metres from the hand to the tip; the rod lies along −z. */
export const ROD = 2.4;
export function rod(): THREE.Group {
  const s = new Sketch().tube(cork, [0, 0, 0.35], [0, 0, -0.05], 0.017, 10).tube(blank, [0, 0, -0.05], [0, 0, -ROD], 0.009, 8, 0.0025);
  s.drum(MAT.dullSteel, 0.035, 0.03, [0, -0.06, 0.02], 14).tube(MAT.dullSteel, [0, -0.06, 0.02], [0, 0, 0.02], 0.006, 5).tube(MAT.black, [0.03, -0.06, 0.02], [0.05, -0.095, 0.02], 0.005, 5);
  for (const z of [-0.6, -1.2, -1.75, -2.38]) s.ring(MAT.dullSteel, 0.012, 0.0015, [0, -0.013, z], Math.PI * 2, 0, 10);
  return s.build('fishing rod');
}

export function float(): THREE.Group {
  return new Sketch().ball(std(0xd8d4c8), [0.05, 0.05, 0.05], [0, 0, 0]).ball(std(0xd23a1c), [0.052, 0.034, 0.052], [0, 0.026, 0]).tube(std(0xe8a020), [0, 0.04, 0], [0, 0.19, 0], 0.008, 6).build('float');
}

/** Bars across the back: how many and how dark. */
const BARS: Record<string, [number, number]> = { barsch: [6, 0.75], zander: [9, 0.4], hecht: [15, 0.28] };

/** Side view, head to the left (−x), as long as its weight says. */
export function fish(kind: Kind, kg: number): THREE.Group {
  const { slim, back, belly, fins } = kind.shape;
  const long = Math.min(1.5, (kg * 4.2 * (slim / 3.2) ** 1.3 / 45) ** (1 / 3));
  const high = long / slim;
  const [top, low] = [new THREE.Color(back), new THREE.Color(belly)];
  const eel = slim > 8;
  /** Half its height at `k` = 0 (mouth) … 1 (root of the tail), 1 at the thickest. */
  const thick = (k: number): number => {
    if (eel) return Math.min(1, 0.45 + 4 * k) * (1 - 0.8 * Math.max(0, k - 0.45) ** 1.5 * 2);
    const rise = Math.min(1, k / 0.36);
    return k < 0.36 ? 0.2 + 0.8 * Math.sin((rise * Math.PI) / 2) ** 0.85 : 0.22 + 0.78 * Math.cos((((k - 0.36) / 0.64) * Math.PI) / 2) ** 1.15;
  };
  const [nx, na] = [44, 24];
  const [pos, col, idx]: [number[], number[], number[]] = [[], [], []];
  const bend = (k: number): number => (eel ? 0.35 * high * Math.sin(k * 7) : 0);
  const c = new THREE.Color();
  const bars = BARS[kind.id];
  for (let i = 0; i <= nx; i++) {
    const k = i / nx;
    const r = i === 0 ? 0.08 : thick(k);
    for (let j = 0; j <= na; j++) {
      const w = (j / na) * Math.PI * 2;
      const up = Math.cos(w);
      pos.push((k - 0.5) * 0.86 * long, up * r * high * 0.5 + bend(k), Math.sin(w) * r * high * 0.27);
      // dark back, a wide shimmer on the side, pale belly
      const t = THREE.MathUtils.smoothstep(up, -0.35, 0.75);
      c.copy(low).lerp(top, t);
      if (bars && up > -0.45) c.multiplyScalar(1 - bars[1] * THREE.MathUtils.smoothstep(Math.sin(k * bars[0] * Math.PI * 2 + up), 0.35, 0.8) * (0.4 + 0.6 * t));
      if (Math.abs(k - 0.235) < 0.012 && Math.abs(up) < 0.75) c.multiplyScalar(0.45); // the gill
      if (k < 0.05 && up < 0 && up > -0.4) c.multiplyScalar(0.4); // the mouth
      col.push(c.r, c.g, c.b);
      if (i < nx && j < na) {
        const q = i * (na + 1) + j;
        idx.push(q, q + 1, q + na + 1, q + 1, q + na + 2, q + na + 1);
      }
    }
  }
  const body = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  body.setIndex(idx);
  body.computeVertexNormals();
  const g = new THREE.Group();
  const skin = new THREE.Mesh(body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.15 }));
  skin.castShadow = true;
  g.add(skin);

  const fin = std(new THREE.Color(fins).lerp(top, 0.25), 0.5);
  fin.side = THREE.DoubleSide;
  /** A fin with soft edges through these points (in lengths and heights of the fish). */
  const flat = (points: [number, number][], z = 0): THREE.BufferGeometry => {
    const v = points.map(([x, y]) => new THREE.Vector2(x * long, y * high));
    const shape = new THREE.Shape().moveTo(v[0]!.x, v[0]!.y);
    for (let i = 1; i < v.length; i++) {
      const [p, n] = [v[i]!, v[(i + 1) % v.length]!];
      if (i === v.length - 1) shape.lineTo(p.x, p.y);
      else shape.quadraticCurveTo(p.x, p.y, (p.x + n.x) / 2, (p.y + n.y) / 2);
    }
    return new THREE.ShapeGeometry(shape, 8).translate(0, 0, z);
  };
  const s = new Sketch();
  if (eel) {
    // one low seam from the back round the end to the belly
    const edge = (side: number, out: number): THREE.Vector2[] => Array.from({ length: 21 }, (_, i) => {
      const k = 0.38 + 0.62 * (i / 20);
      return new THREE.Vector2((k - 0.5) * 0.86 * long + (i === 20 ? out * high * 0.5 : 0), bend(k) + side * high * (thick(k) * 0.45 + out * Math.min(1, i / 5)));
    });
    for (const side of [1, -1]) s.add(fin, new THREE.ShapeGeometry(new THREE.Shape([...edge(side, 0), ...edge(side, 0.16).reverse()])));
  } else {
    s.add(fin, flat([[0.35, 0], [0.47, 0.3], [0.57, 0.62], [0.55, 0.34], [0.5, 0]])).add(fin, flat([[0.35, 0], [0.47, -0.3], [0.57, -0.62], [0.55, -0.34], [0.5, 0]]));
    // the pike carries it far back, perch and zander have two
    const at = kind.id === 'hecht' ? 0.2 : 0;
    s.add(fin, flat([[-0.12 + at, 0.4], [-0.06 + at, 0.86], [0.08 + at, 0.66], [0.14 + at, 0.3]]));
    if (kind.id === 'barsch' || kind.id === 'zander') s.add(fin, flat([[0.14, 0.34], [0.18, 0.62], [0.28, 0.44], [0.3, 0.18]]));
    s.add(fin, flat([[0.12, -0.34], [0.19, -0.72], [0.25, -0.46], [0.27, -0.2]])).add(fin, flat([[-0.06, -0.42], [0, -0.74], [0.05, -0.56], [0.06, -0.42]]));
  }
  const eyeAt = (eel ? 0.05 : 0.11);
  const deep = thick(eyeAt) * high;
  const red = kind.id === 'rotauge';
  for (const z of [-1, 1]) {
    s.add(fin, flat([[-0.2, -0.08], [-0.12, -0.05], [-0.06, -0.3], [-0.14, -0.3]], z * high * 0.262));
    const eye: V3 = [(eyeAt - 0.5) * 0.86 * long, 0.13 * deep, z * deep * 0.255];
    const size = Math.min(0.075 * high, 0.028);
    s.ball(std(red ? '#b8301c' : '#c8a83c', 0.2), [size, size, size * 0.4], eye).ball(MAT.black, [size * 0.55, size * 0.55, size * 0.5], eye);
  }
  if (kind.id === 'wels' || kind.id === 'barbe') for (const z of [-1, 1]) s.pipe(std(back), [[-0.42 * long, -0.04 * high, z * 0.06 * high], [-0.5 * long, -0.14 * high, z * 0.26 * high], [-0.47 * long, (kind.id === 'wels' ? -0.62 : -0.32) * high, z * 0.32 * high]], 0.014 * high, 5);
  g.add(s.build('fins'));
  g.name = 'fish';
  return g;
}

export const stone = (): THREE.Mesh => new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 9).scale(1, 0.32, 0.8), std(0x7a7770, 0.8));

/** Rings that spread on the water; the oldest makes room. */
export class Rings {
  readonly root = new THREE.Group();
  private list: { m: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; t: number; size: number }[] = [];
  private crowns: { m: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>; t: number; size: number }[] = [];
  private next = 0;
  private nextCrown = 0;
  private white = new THREE.Color(0xb9c6cc);
  constructor(most = 16) {
    const g = new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < most; i++) {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      m.visible = false;
      m.renderOrder = 6;
      m.userData.shadow = 'none';
      this.root.add(m);
      this.list.push({ m, t: 9, size: 1 });
    }
    const crown = new THREE.CylinderGeometry(1, 0.45, 1, 18, 1, true).translate(0, 0.5, 0);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(crown, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false;
      m.renderOrder = 7;
      m.userData.shadow = 'none';
      this.root.add(m);
      this.crowns.push({ m, t: 9, size: 1 });
    }
  }
  /** Water thrown up for a moment. */
  splash(x: number, y: number, z: number, size: number): void {
    const r = this.crowns[(this.nextCrown = (this.nextCrown + 1) % this.crowns.length)]!;
    r.m.position.set(x, y, z);
    r.t = 0;
    r.size = size;
  }
  add(x: number, y: number, z: number, size: number): void {
    const r = this.list[(this.next = (this.next + 1) % this.list.length)]!;
    r.m.position.set(x, y + 0.03, z);
    r.t = 0;
    r.size = size;
  }
  update(dt: number): void {
    for (const r of this.crowns) {
      r.t += dt;
      const k = r.t / 0.45;
      if (!(r.m.visible = k < 1)) continue;
      const w = r.size * (0.3 + 0.7 * k);
      r.m.scale.set(w, r.size * 2.2 * Math.max(0.02, 4 * k * (1 - k)), w);
      unlit(r.m.material.color, this.white);
      r.m.material.opacity = 0.7 * (1 - k);
    }
    for (const r of this.list) {
      r.t += dt;
      r.m.visible = r.t < 1.8;
      if (!r.m.visible) continue;
      const k = r.t / 1.8;
      const w = r.size * (0.15 + 0.85 * Math.sqrt(k));
      r.m.scale.set(w, 1, w);
      unlit(r.m.material.color, this.white);
      r.m.material.opacity = 0.42 * (1 - k) ** 1.5;
    }
  }
}
