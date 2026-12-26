// The driver's place in finer shapes (switch `cabinLook`): a hood that arches over sunk dials, a steering wheel with a sewn rim,
// spokes that flow into the hub, hands with knuckles and a cuff, small warning lamps. cockpit.ts puts them in their place.
// No emblem on the hub, no lettering.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { sheet } from '../../vehicles/cabin';
import { dressed, type Stuff } from '../../vehicles/cabin-look/surface';
import { even } from '../../vehicles/shell';
import { Sketch, type V3 } from '../../vehicles/sketch';
import { canvas, type Dial } from './dials';
import type { Style } from './styles';

const std = (color: number, roughness: number, stuff: Stuff, metalness = 0): THREE.MeshStandardMaterial => dressed(new THREE.MeshStandardMaterial({ color, roughness, metalness }), stuff);
export const FINE = {
  hide: std(0x202124, 0.52, 'leather'),
  shell: std(0x26272a, 0.72, 'plastic'),
  deep: std(0x060708, 0.6, 'plain'),
  satin: std(0x6d7074, 0.38, 'plain', 0.7),
  thread: std(0x8b8c8e, 0.8, 'plain'),
  cuff: std(0xaeb2b8, 0.9, 'weave'),
} as const;

const cloth = new Map<string, THREE.MeshStandardMaterial>();
/** Skin, gloves, sleeves. */
export function fineCloth(color: number, stuff: Stuff): THREE.MeshStandardMaterial {
  const key = `${color}${stuff}`;
  let m = cloth.get(key);
  if (!m) cloth.set(key, (m = std(color, stuff === 'plain' ? 0.62 : 0.85, stuff)));
  return m;
}

const pow = (v: number, e: number): number => Math.sign(v) * Math.abs(v) ** e;
/** From the left foot over the top to the right one: a box with round shoulders. */
function arch(w: number, h: number, low: number): [number, number][] {
  const over = even(Math.PI, 0, 26).map((a): [number, number] => [w * pow(Math.cos(a), 0.5), h * pow(Math.max(0, Math.sin(a)), 0.5)]);
  return [[-w, -low], [-w, -low * 0.5], ...over, [w, -low * 0.5], [w, -low]];
}

/** Metres; the face of the instruments is the plane z = 0, seen from +z. */
export function fineHood(wide: number, high: number, dials: readonly Dial[], field: readonly [number, number, number, number], switches: boolean): THREE.Group {
  const [w, h, low] = [wide / 2 + 0.012, high / 2 + 0.012, high / 2 + 0.006];
  const s = new Sketch();
  // [depth, how much larger than the opening]
  const rows = ([[-0.11, 0.024], [-0.05, 0.02], [0.03, 0.014], [0.052, 0.009], [0.058, 0.004], [0.056, -0.0005], [0.03, -0.002], [0.0, -0.003]] as const).map(([z, more]) =>
    arch(w + more, h + more, low).map(([x, y]): V3 => [x, y, z > 0 ? z * (0.3 + 0.7 * Math.max(0, y / h)) : z]));
  s.add(FINE.hide, sheet(rows, true));
  // the plate before the dials, with a sunk ring for each of them
  const plate = new THREE.Shape(arch(w, h, low).map(([x, y]) => new THREE.Vector2(x, y)));
  const [fx, fy, fw, fh] = field;
  const hole = new THREE.Path();
  hole.moveTo(fx - fw / 2, fy - fh / 2).lineTo(fx - fw / 2, fy + fh / 2 + LAMPS.high + 0.005).lineTo(fx + fw / 2, fy + fh / 2 + LAMPS.high + 0.005).lineTo(fx + fw / 2, fy - fh / 2).closePath();
  plate.holes.push(hole);
  for (const d of dials) plate.holes.push(new THREE.Path().absarc(d.x, d.y, d.r * 1.07, 0, Math.PI * 2, true));
  s.add(FINE.shell, new THREE.ExtrudeGeometry(plate, { depth: 0.003, bevelEnabled: false, curveSegments: 30 }), [0, 0, 0.009]);
  for (const d of dials) {
    s.add(FINE.deep, new THREE.CylinderGeometry(d.r * 1.07, d.r * 1.03, 0.012, 48, 1, true).rotateX(Math.PI / 2).scale(-1, 1, 1), [d.x, d.y, 0.006]);
    s.add(FINE.satin, new THREE.TorusGeometry(d.r * 1.075, 0.0011, 8, 56), [d.x, d.y, 0.0122]);
  }
  s.box(FINE.shell, [wide + 0.05, 0.016, 0.07], [0, -low - 0.004, -0.024], undefined, 0.007, 3);
  if (switches) for (let i = 0; i < 4; i++) s.box(FINE.shell, [0.026, 0.034, 0.014], [wide / 2 + 0.056 + (i % 2) * 0.034, 0.02 - Math.floor(i / 2) * 0.045, -0.002], undefined, 0.004);
  return s.build('hood');
}

const hill = (v: number, half: number, edge: number): number => 1 - THREE.MathUtils.smoothstep(Math.abs(v), half, half + edge);

export function fineWheel({ wheel: { r, rim, spokes, pad, flat }, gloves }: Style): THREE.Group {
  const s = new Sketch();
  /** A point round the middle of the rim: a = round the wheel, b = round the rim, 0 = outwards, a quarter = towards the driver. */
  const thick = (a: number): number => rim * (1 + 0.17 * (hill(a - 0.62, 0.16, 0.2) + hill(a - Math.PI + 0.62, 0.16, 0.2)));
  const point = (a: number, b: number, off = 0): V3 => {
    const q = r + Math.cos(b) * (thick(a) + off);
    let y = Math.sin(a) * q;
    if (flat && y < -r * 0.72) y = -r * 0.72 + (y + r * 0.72) * 0.3;
    return [Math.cos(a) * q, y, Math.sin(b) * (thick(a) + off) * 1.08];
  };
  const ring = new THREE.TorusGeometry(r, rim, 14, 72);
  const at = ring.getAttribute('position');
  for (let i = 0; i <= 14; i++) for (let j = 0; j <= 72; j++) at.setXYZ(i * 73 + j, ...point(((j % 72) / 72) * Math.PI * 2, ((i % 14) / 14) * Math.PI * 2));
  ring.computeVertexNormals();
  // the seam of the ring itself must not show
  const up = ring.getAttribute('normal');
  for (let j = 0; j <= 72; j++) up.setXYZ(14 * 73 + j, up.getX(j), up.getY(j), up.getZ(j));
  for (let i = 0; i <= 14; i++) up.setXYZ(i * 73 + 72, up.getX(i * 73), up.getY(i * 73), up.getZ(i * 73));
  s.add(FINE.hide, ring);
  // the seam inside, sewn crosswise
  const n = Math.round((r * Math.PI * 2) / 0.0085);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const p = point(a, Math.PI * 0.8, 0.0002);
    s.add(FINE.thread, new THREE.BoxGeometry(0.0052, 0.0009, 0.0009).rotateZ(a + Math.PI / 2 + (i % 2 ? 0.5 : -0.5)), p);
  }
  // spokes: broad at both ends, their face curved
  for (const a of spokes) {
    const [from, to] = [Math.min(...pad) * 0.3, r - rim * 0.55];
    const face = (wide: number, lift: number): V3[][] => even(0, 1, 9).map((q) => {
      const w = wide * (0.62 + 0.75 * (2 * q - 1) ** 2);
      return even(-1, 1, 8).map((v): V3 => [from + (to - from) * q, v * w, lift - 0.004 - 0.012 * (Math.abs(v) > 0.99 ? 1 : v * v * 0.35) - 0.006 * Math.sin(q * Math.PI)]);
    });
    const down = Math.abs(Math.sin(a)) > 0.6;
    s.add(FINE.hide, sheet(face(down ? 0.017 : 0.024, 0), true).rotateZ(a));
    s.add(FINE.satin, sheet(face(down ? 0.0045 : 0.007, 0.0016), true).rotateZ(a));
    if (!down) for (const v of [-1, 1]) s.add(FINE.shell, new RoundedBoxGeometry(0.017, 0.011, 0.006, 2, 0.0025).translate(from + (to - from) * 0.52, v * 0.0135, -0.006).rotateZ(a));
  }
  // the pad over the hub: a low cushion with a seam
  const cushion = (k: number, lift: number): V3[][] => even(-1, 1, 16).map((v) => even(-1, 1, 18).map((u): V3 => [
    (pad[0] / 2) * k * u * Math.sqrt(1 - 0.3 * v * v), (pad[1] / 2) * k * v * Math.sqrt(1 - 0.3 * u * u), lift - 0.016 + 0.03 * Math.sqrt(Math.max(0, (1 - u ** 6) * (1 - v ** 6)))]));
  s.add(FINE.hide, sheet(cushion(1, 0)));
  const seam = even(-0.93, 0.93, 14).map((u): V3 => [(pad[0] / 2) * u * 0.985, -pad[1] * 0.2, -0.0155 + 0.03 * Math.sqrt(1 - u ** 6)]);
  s.pipe(FINE.deep, seam, 0.0008, 5);
  if (gloves < 0x303030) s.box(FINE.satin, [pad[0] * 0.3, 0.003, 0.002], [0, -pad[1] * 0.34, 0.0135], undefined, 0.0008);
  return s.build('steering wheel');
}

/** A hand round the rim: origin on the rim, +x outwards from the wheel's middle, +z towards the driver. */
export function fineHand({ gloves, wheel: { rim } }: Style, side: number): THREE.Group {
  const bare = gloves > 0x303030;
  const skin = fineCloth(gloves, bare ? 'plain' : 'leather');
  const s = new Sketch();
  const q = rim + 0.0075;
  // the back of the hand, flat and a little hollow behind the knuckles
  const back = new THREE.SphereGeometry(1, 20, 14);
  const at = back.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    at.setXYZ(i, pow(x, 0.8) * 0.037, pow(y, 0.75) * (0.041 - 0.006 * x), pow(z, 0.9) * 0.0155);
  }
  back.computeVertexNormals();
  s.add(skin, back, [0.03, -side * 0.002, rim + 0.013], [0, 0.42, 0]);
  for (let i = 0; i < 4; i++) {
    const y = -0.0285 + i * 0.0187;
    const long = [0.95, 1, 0.98, 0.86][side > 0 ? i : 3 - i]!;
    const [a, b, c, d]: V3[] = [[0.017, y, q + 0.0085], [-0.004 * long, y * 0.985, q + 0.0075], [-q * 0.93, y * 0.97, q * 0.42], [-q * 0.9, y * 0.95, -q * 0.6]] as V3[];
    s.tube(skin, a!, b!, 0.0106, 12, 0.0101).tube(skin, b!, c!, 0.0101, 12, 0.0095).tube(skin, c!, d!, 0.0095, 12, 0.0086);
    s.ball(skin, [0.0122, 0.0109, 0.0112], a!, undefined, 12).ball(skin, [0.0106, 0.0103, 0.0106], b!, undefined, 12).ball(skin, [0.0098, 0.0096, 0.0098], c!, undefined, 12).ball(skin, [0.0086, 0.0086, 0.0086], d!, undefined, 10);
  }
  // the thumb lies along the rim
  const [t0, t1, t2]: V3[] = [[0.028, side * 0.03, rim + 0.014], [0.0, side * 0.052, rim + 0.012], [-0.011, side * 0.077, rim * 0.85]] as V3[];
  s.tube(skin, t0!, t1!, 0.0135, 12, 0.0108).tube(skin, t1!, t2!, 0.0108, 12, 0.0092).ball(skin, [0.0145, 0.0145, 0.0135], t0!, undefined, 12).ball(skin, [0.0112, 0.0112, 0.0112], t1!, undefined, 12).ball(skin, [0.0094, 0.0105, 0.0088], t2!, undefined, 12);
  // the wrist goes down into the cuff
  s.ball(skin, [0.027, 0.026, 0.034], [0.036, -side * 0.02, rim + 0.03], undefined, 14).tube(skin, [0.036, -side * 0.02, rim + 0.028], [0.034, -side * 0.034, 0.088], 0.0265, 14, 0.0255);
  return s.build('hand');
}

/** The forearm, one metre long towards +z, stretched to its length; its cuff at the wrist. */
export function fineArm(style: Style): THREE.Mesh {
  const outline = [[0.0335, 0.012], [0.0375, 0.017], [0.0385, 0.035], [0.038, 0.055], [0.0405, 0.08], [0.039, 0.16], [0.0435, 0.24], [0.043, 0.38], [0.048, 0.5], [0.052, 1]] as const;
  const arm = new THREE.Mesh(new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), 20).rotateX(Math.PI / 2), fineCloth(style.sleeve, 'weave'));
  if (style.gloves > 0x303030) arm.add(new THREE.Mesh(new THREE.LatheGeometry([[0.03, -0.012], [0.0352, -0.007], [0.0365, 0.02], [0.036, 0.06]].map(([r, y]) => new THREE.Vector2(r, y)), 20).rotateX(Math.PI / 2), FINE.cuff));
  return arm;
}

/** Metres, all six together. */
export const LAMPS = { wide: 0.034, high: 0.022 };
const SIGNS = ['brake', 'battery', 'oil', 'engine', 'beam', 'belt'] as const;
export type Sign = (typeof SIGNS)[number];
const COLOURS: Record<Sign, string> = { brake: '#ff3b2a', battery: '#ff3b2a', oil: '#ff3b2a', engine: '#ffa31a', beam: '#3fd46a', belt: '#ff3b2a' };

/** The small warning lamps: all of them light for a moment after getting in, then those that mean something. */
export class Lamps {
  readonly mesh: THREE.Mesh;
  private g = canvas(LAMPS.wide, LAMPS.high);
  private map: THREE.CanvasTexture | null = null;
  private shown = '-';

  constructor() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, name: 'dials' });
    if (this.g) {
      this.map = new THREE.CanvasTexture(this.g.canvas);
      this.map.colorSpace = THREE.SRGBColorSpace;
      mat.map = this.map;
    } else mat.color.set(0x0a0b0c);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(LAMPS.wide, LAMPS.high), mat);
    this.mesh.userData['shadow'] = 'none';
    this.show([]);
  }

  /** Drawn again only when something changed. */
  show(lit: readonly Sign[]): void {
    const key = lit.join();
    const { g } = this;
    if (key === this.shown || !g) return;
    this.shown = key;
    const { width: w, height: h } = g.canvas;
    g.fillStyle = '#08090a';
    g.fillRect(0, 0, w, h);
    const u = Math.min(w / 3, h / 2);
    SIGNS.forEach((sign, i) => {
      g.save();
      g.translate((w * ((i % 3) + 0.5)) / 3, (h * (Math.floor(i / 3) + 0.5)) / 2);
      g.scale(u * 0.36, u * 0.36);
      g.strokeStyle = g.fillStyle = lit.includes(sign) ? COLOURS[sign] : '#17191b';
      g.lineWidth = 0.2;
      draw(g, sign);
      g.restore();
    });
    this.map!.needsUpdate = true;
  }
}

/** Each sign within −1 … 1, y down. */
function draw(g: CanvasRenderingContext2D, sign: Sign): void {
  const line = (...p: [number, number][]): void => {
    g.beginPath();
    p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  g.beginPath();
  if (sign === 'brake') {
    g.arc(0, 0, 0.62, 0, Math.PI * 2);
    g.stroke();
    line([0, -0.34], [0, 0.12]);
    g.fillRect(-0.1, 0.24, 0.2, 0.18);
    for (const x of [-1, 1]) {
      g.beginPath();
      g.arc(0, 0, 0.95, x > 0 ? -0.7 : Math.PI - 0.7, x > 0 ? 0.7 : Math.PI + 0.7);
      g.stroke();
    }
  } else if (sign === 'battery') {
    g.strokeRect(-0.85, -0.4, 1.7, 1);
    g.fillRect(-0.62, -0.68, 0.36, 0.24);
    g.fillRect(0.26, -0.68, 0.36, 0.24);
    line([-0.6, 0.1], [-0.2, 0.1]);
    line([0.2, 0.1], [0.6, 0.1]);
    line([0.4, -0.1], [0.4, 0.3]);
  } else if (sign === 'oil') {
    line([-0.55, -0.15], [0.25, -0.15], [0.95, -0.45], [0.35, 0.5], [-0.55, 0.5], [-0.55, -0.15], [-0.95, -0.3]);
    line([-0.15, -0.15], [-0.15, -0.45]);
    line([-0.4, -0.45], [0.1, -0.45]);
  } else if (sign === 'engine') {
    line([-0.6, -0.35], [0.35, -0.35], [0.55, -0.05], [0.9, -0.05], [0.9, 0.5], [0.4, 0.6], [-0.3, 0.6], [-0.6, 0.3], [-0.6, -0.35]);
    line([-0.1, -0.35], [-0.1, -0.65]);
    line([-0.4, -0.65], [0.2, -0.65]);
    line([-0.6, 0], [-0.95, 0]);
  } else if (sign === 'beam') {
    g.arc(0.1, 0, 0.6, -Math.PI / 2, Math.PI / 2);
    g.closePath();
    g.stroke();
    for (const y of [-0.45, 0, 0.45]) line([-0.1, y], [-0.95, y + 0.25]);
  } else {
    g.arc(0, -0.65, 0.24, 0, Math.PI * 2);
    g.fill();
    line([-0.55, 0.8], [-0.4, -0.2], [0.4, -0.2], [0.55, 0.8]);
    line([0.5, -0.3], [-0.5, 0.75]);
  }
}
