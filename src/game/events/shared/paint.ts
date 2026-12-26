// Everything at an event that is painted and does not walk: stages, wagons, papier-mâché, barriers. One
// material for all of it, with one picture that holds the lettering; colours lie on the corners of the shapes.
import * as THREE from 'three';
import { toLinear, type Skin } from './sculpt';

const SIZE = 2048;
export interface Sign {
  text: string;
  /** Colour of the letters and of the ground they stand on. */
  ink: string;
  ground: string;
  /** CSS font family with weight, e.g. `900 1em Arial Black`; the size is found by itself. */
  font?: string;
  /** Width against height of the board. */
  wide: number;
  /** Lines round the edge. */
  frame?: string;
  /** Dark edge round the letters. */
  edge?: string;
}
type Rect = readonly [number, number, number, number];

/** The board painter's sheet: signs side by side, in shelves. The first pixels are white, for everything without letters. */
export class Lettering {
  readonly texture: THREE.CanvasTexture;
  private p: CanvasRenderingContext2D;
  /** Rows of signs of one height: how far each is filled. */
  private shelves: { y: number; h: number; x: number }[] = [];
  private done = new Map<string, Rect>();

  constructor() {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    this.p = c.getContext('2d')!;
    this.clear();
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  /** An empty sheet, once nothing is left that shows the old signs. */
  clear(): void {
    this.shelves = [];
    this.done.clear();
    this.p.fillStyle = '#fff';
    this.p.fillRect(0, 0, SIZE, SIZE);
  }

  paint(s: Sign): Rect {
    const key = JSON.stringify(s);
    const was = this.done.get(key);
    if (was) return was;
    // long boards are read from further away: fewer pixels for each metre of them
    let h = s.wide > 5 ? 126 : 190;
    let w = Math.round(h * s.wide);
    if (w > SIZE) [w, h] = [SIZE, Math.round(SIZE / s.wide)];
    let row = this.shelves.find((r) => r.h === h && r.x + w <= SIZE);
    if (!row) {
      const last = this.shelves[this.shelves.length - 1];
      this.shelves.push((row = { y: last ? last.y + last.h + 4 : 32, h, x: 0 }));
    }
    const [p, x, y] = [this.p, row.x, row.y];
    if (y + h > SIZE) throw new Error('event paint: the sheet for the signs is full');
    p.save();
    p.beginPath();
    p.rect(x, y, w, h);
    p.clip();
    p.fillStyle = s.ground;
    p.fillRect(x, y, w, h);
    // brush strokes
    for (let i = 0; i < 40; i++) {
      p.fillStyle = `rgba(${i % 2 ? '255,255,255' : '0,0,0'},${0.012 + ((i * 7) % 5) * 0.006})`;
      p.fillRect(x + ((i * 397) % w) - 60, y + ((i * 61) % h), 160 + ((i * 53) % 200), 5 + ((i * 11) % 14));
    }
    if (s.frame) {
      p.strokeStyle = s.frame;
      p.lineWidth = h * 0.05;
      p.strokeRect(x + h * 0.05, y + h * 0.05, w - h * 0.1, h * 0.9);
    }
    const lines = s.text.split('\n');
    const family = s.font ?? '900 1em "Arial Black", Arial, sans-serif';
    let size = (h * 0.8) / lines.length;
    const set = (px: number): void => void (p.font = family.replace('1em', `${px}px`));
    set(size);
    const widest = Math.max(...lines.map((l) => p.measureText(l).width));
    if (widest > w * 0.93) set((size *= (w * 0.93) / widest));
    p.textAlign = 'center';
    p.textBaseline = 'middle';
    lines.forEach((l, i) => {
      const at = y + h / 2 + (i - (lines.length - 1) / 2) * size * 1.02 + size * 0.04;
      if (s.edge) {
        p.lineJoin = 'round';
        p.strokeStyle = s.edge;
        p.lineWidth = size * 0.14;
        p.strokeText(l, x + w / 2, at);
      }
      p.fillStyle = s.ink;
      p.fillText(l, x + w / 2, at);
    });
    p.restore();
    const r: Rect = [(x + 1) / SIZE, 1 - (y + h - 1) / SIZE, (x + w - 1) / SIZE, 1 - (y + 1) / SIZE];
    row.x += w + 4;
    this.done.set(key, r);
    this.texture.needsUpdate = true;
    return r;
  }
}

const WHITE_AT = [0.004, 1 - 0.004] as const;

/** Collects shapes into one mesh. */
export class Workshop {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private uv: number[] = [];
  readonly at = new THREE.Matrix4();

  constructor(private letters: Lettering) {}

  /** Everything added from now on stands here. */
  place(x: number, y: number, z: number, heading = 0): this {
    this.at.makeRotationY(heading).setPosition(x, y, z);
    return this;
  }

  add(g: THREE.BufferGeometry, paint: string | ((x: number, y: number, z: number) => string), at: readonly number[] = [0, 0, 0], turn: readonly number[] = [0, 0, 0], size: readonly number[] = [1, 1, 1], rect?: Rect): this {
    const own = new THREE.Matrix4().compose(new THREE.Vector3(at[0], at[1], at[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(turn[0], turn[1], turn[2])), new THREE.Vector3(size[0], size[1], size[2]));
    const flat = g.index ? g.toNonIndexed() : g;
    const [p, n, t] = [flat.getAttribute('position'), flat.getAttribute('normal'), flat.getAttribute('uv')];
    const all = new THREE.Matrix4().multiplyMatrices(this.at, own);
    const turnN = new THREE.Matrix3().getNormalMatrix(all);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      let c = [1, 1, 1];
      if (typeof paint === 'string') c = toLinear(paint);
      else {
        // one colour per face, by its middle
        const mid = [0, 0, 0];
        for (let k = 0; k < 3; k++) v.fromBufferAttribute(p, i + k), (mid[0]! += v.x / 3), (mid[1]! += v.y / 3), (mid[2]! += v.z / 3);
        c = toLinear(paint(mid[0]!, mid[1]!, mid[2]!));
      }
      for (let k = i; k < i + 3; k++) {
        v.fromBufferAttribute(p, k).applyMatrix4(all);
        this.p.push(v.x, v.y, v.z);
        v.fromBufferAttribute(n, k).applyMatrix3(turnN).normalize();
        this.n.push(v.x, v.y, v.z);
        this.c.push(c[0]!, c[1]!, c[2]!);
        if (rect && t) this.uv.push(rect[0] + (rect[2] - rect[0]) * t.getX(k), rect[1] + (rect[3] - rect[1]) * t.getY(k));
        else this.uv.push(WHITE_AT[0], WHITE_AT[1]);
      }
    }
    return this;
  }

  box(w: number, h: number, d: number, paint: string, at: readonly number[], turn?: readonly number[]): this {
    return this.add(new THREE.BoxGeometry(w, h, d), paint, at, turn);
  }

  rod(a: readonly number[], b: readonly number[], r: number, paint: string, sides = 6): this {
    const [u, v] = [new THREE.Vector3(a[0], a[1], a[2]), new THREE.Vector3(b[0], b[1], b[2])];
    const d = v.clone().sub(u);
    const g = new THREE.CylinderGeometry(r, r, d.length(), sides).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    return this.add(g, paint, u.add(v).multiplyScalar(0.5).toArray());
  }

  /** A painted board, seen from +z before it is turned; `h` = its height. */
  sign(s: Sign, h: number, at: readonly number[], turn?: readonly number[]): this {
    return this.add(new THREE.PlaneGeometry(h * s.wide, h), '#ffffff', at, turn, undefined, this.letters.paint(s));
  }

  /** Letters laid round an upright cylinder, their middle towards +z before it is turned. */
  label(s: Sign, r: number, h: number, at: readonly number[], heading = 0): this {
    const angle = (h * s.wide) / r;
    return this.add(new THREE.CylinderGeometry(r, r, h, 28, 1, true, -angle / 2, angle), '#ffffff', at, [0, heading, 0], undefined, this.letters.paint(s));
  }

  /** A figure from sculpt.ts. */
  skin(s: Skin): this {
    const g = new THREE.Matrix3().getNormalMatrix(this.at);
    const v = new THREE.Vector3();
    for (const i of s.index) {
      v.fromArray(s.position, i * 3).applyMatrix4(this.at);
      this.p.push(v.x, v.y, v.z);
      v.fromArray(s.normal, i * 3).applyMatrix3(g).normalize();
      this.n.push(v.x, v.y, v.z);
      this.c.push(s.color[i * 3]!, s.color[i * 3 + 1]!, s.color[i * 3 + 2]!);
      this.uv.push(WHITE_AT[0], WHITE_AT[1]);
    }
    return this;
  }

  mesh(material: THREE.Material, name: string): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(this.n, (v) => Math.round(v * 127)), 3, true));
    g.setAttribute('color', new THREE.BufferAttribute(Uint16Array.from(this.c, (v) => Math.round(Math.min(1, v) * 65535)), 3, true));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.name = name;
    m.userData.shadow = 'both';
    return m;
  }
}

export function paintMaterial(letters: Lettering): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: letters.texture, vertexColors: true, roughness: 0.72, side: THREE.DoubleSide });
  m.name = 'event paint';
  return m;
}
