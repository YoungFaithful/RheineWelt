// The faces of the instruments: drawn once per kind of vehicle on a small canvas, lit from behind at night; the needles
// are shapes of their own and move. No maker's name, no emblem: numbers, ticks and units only.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import { dark, lampOn } from '../../world/night/dark';

export interface DialLook {
  /** Colour of numbers by day and of their light at night, and of the needles; CSS. */
  ink: string;
  night: string;
  needle: number;
  face: string;
}

/** Radians: from lower left over the top to lower right. */
export const FROM = (Math.PI * 5) / 4;
export const SWEEP = (Math.PI * 3) / 2;
export const angleAt = (share: number): number => FROM - SWEEP * Math.max(0, Math.min(1.03, share));

export interface Dial {
  /** Middle and radius on the panel, metres; x to the right, y up. */
  x: number;
  y: number;
  r: number;
  /** Largest number, distance of the numbers, how many ticks lie between two of them. */
  most: number;
  step: number;
  fine: number;
  /** From here on the edge is red. */
  red?: number;
  unit: string;
  /** The number at the lower left, if not 0. */
  least?: number;
  /** Words all round instead of numbers, the first on top, clockwise. */
  words?: readonly string[];
}

/** Numbers on a speed dial for this full scale, not more than ten or so. */
export const speedStep = (scale: number): number => (scale > 260 ? 40 : scale > 90 ? 20 : 10);

/** Points per metre. */
const FINE = 3000;

export function canvas(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null; // a test without a page
  const c = document.createElement('canvas');
  c.width = Math.round(w * FINE);
  c.height = Math.round(h * FINE);
  return c.getContext('2d');
}

const FONT = '600 %px "Barlow Semi Condensed", "Arial Narrow", Arial, sans-serif';

/** Unlit by the scene, so it reads in every light: bright as the day outside lets it be, or lit from behind. */
export class Panel {
  readonly mesh: THREE.Mesh;
  private day: THREE.MeshBasicMaterial;

  constructor(wide: number, high: number, dials: readonly Dial[], look: DialLook, extra?: (g: CanvasRenderingContext2D, at: (x: number, y: number) => [number, number]) => void) {
    this.day = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.day.name = 'dials';
    const g = canvas(wide, high);
    if (g) {
      const at = (x: number, y: number): [number, number] => [(x + wide / 2) * FINE, (high / 2 - y) * FINE];
      g.fillStyle = look.face;
      g.fillRect(0, 0, g.canvas.width, g.canvas.height);
      for (const d of dials) face(g, at, d, look);
      extra?.(g, at);
      const map = new THREE.CanvasTexture(g.canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      this.day.map = map;
    } else this.day.color.set(0x111214);
    this.night.set(look.night);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), this.day);
    this.mesh.userData['shadow'] = 'none';
  }

  private night = new THREE.Color();

  /** Every picture: by day the light that falls in, at night the lamps behind the numbers. */
  light(): THREE.Color {
    const on = lampOn(0.2);
    return shade(this.day.color, this.night, on);
  }
}

const WHITE = new THREE.Color(1, 1, 1);
function shade(to: THREE.Color, night: THREE.Color, on: number): THREE.Color {
  // the picture is exposed longer at night: the same lamp must not blind
  const day = 0.75 * (1 - 0.8 * dark.value);
  return to.copy(WHITE).multiplyScalar(day).lerp(night.clone().multiplyScalar(0.62), on);
}

function face(g: CanvasRenderingContext2D, at: (x: number, y: number) => [number, number], d: Dial, look: DialLook): void {
  const [cx, cy] = at(d.x, d.y);
  const r = d.r * FINE;
  const on = (a: number, k: number): [number, number] => [cx + Math.cos(a) * r * k, cy - Math.sin(a) * r * k];
  const line = (a: number, k0: number, k1: number, w: number): void => {
    g.lineWidth = w * r;
    g.beginPath();
    g.moveTo(...on(a, k0));
    g.lineTo(...on(a, k1));
    g.stroke();
  };
  const deep = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.05);
  deep.addColorStop(0, '#15171a');
  deep.addColorStop(1, '#08090a');
  g.fillStyle = deep;
  g.beginPath();
  g.arc(cx, cy, r * 1.04, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#5d6266';
  g.lineWidth = r * 0.035;
  g.stroke();
  if (d.red !== undefined) {
    g.strokeStyle = '#d02a1c';
    g.lineWidth = r * 0.06;
    g.beginPath();
    g.arc(cx, cy, r * 0.95, -angleAt(d.red / d.most), -angleAt(1));
    g.stroke();
  }
  g.strokeStyle = look.ink;
  g.fillStyle = look.ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = FONT.replace('%', String(Math.round(r * (d.most / d.step > 9 ? 0.2 : 0.24))));
  if (d.words) {
    d.words.forEach((w, i) => {
      const part = (Math.PI * 2) / d.words!.length;
      const a = Math.PI / 2 - i * part;
      line(a, 0.84, 0.97, 0.035);
      g.fillText(w, ...on(a, 0.64));
      for (let k = 1; k < d.fine; k++) line(a - (k / d.fine) * part, 0.9, 0.97, 0.016);
    });
    return;
  }
  const least = d.least ?? 0;
  const n = Math.round((d.most - least) / d.step);
  for (let i = 0; i <= n; i++) {
    const a = angleAt(i / n);
    line(a, 0.84, 0.97, 0.035);
    g.fillText(String(least + i * d.step), ...on(a, 0.66));
    if (i < n) for (let k = 1; k < d.fine; k++) line(angleAt((i + k / d.fine) / n), 0.9, 0.97, 0.016);
  }
  g.font = FONT.replace('%', String(Math.round(r * 0.15)));
  g.globalAlpha = 0.8;
  g.fillText(d.unit, cx, cy - r * 0.3);
  g.globalAlpha = 1;
}

/** The artificial horizon: sky and ground on one round picture that turns with the roll and slides with the pitch. */
export class Horizon {
  readonly mesh = new THREE.Group();
  private ball: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private map: THREE.CanvasTexture | null = null;

  constructor(r: number) {
    this.ball = new THREE.Mesh(new THREE.CircleGeometry(r * 0.96, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, name: 'dials' }));
    const g = canvas(0.08, 0.24);
    if (g) {
      const { width: w, height: h } = g.canvas;
      g.fillStyle = '#3c7fb8';
      g.fillRect(0, 0, w, h / 2);
      g.fillStyle = '#7a5230';
      g.fillRect(0, h / 2, w, h / 2);
      g.fillStyle = '#ffffff';
      g.fillRect(0, h / 2 - 2, w, 4);
      for (const i of [-2, -1, 1, 2]) g.fillRect(w * 0.35, h / 2 + (i * h) / 18 - 1, w * 0.3, 3); // every 10 degrees
      this.map = new THREE.CanvasTexture(g.canvas);
      this.map.colorSpace = THREE.SRGBColorSpace;
      this.map.repeat.set(1, 1 / 3);
      this.ball.material.map = this.map;
    }
    const mark = new THREE.MeshBasicMaterial({ color: 0xffb020, name: 'dials' });
    const wing = (x: number): THREE.Mesh => new THREE.Mesh(new THREE.BoxGeometry(r * 0.45, r * 0.06, 0.001).translate(x * r * 0.5, 0, 0.002), mark);
    this.mesh.add(this.ball, wing(-1), wing(1));
    for (const o of this.mesh.children) o.userData['shadow'] = 'none';
    this.set(0, 0);
  }

  /** Radians: nose up, left wing down. */
  set(pitch: number, roll: number): void {
    this.ball.rotation.z = -roll;
    // a third of the picture shows; 10 degrees are an eighteenth of it
    if (this.map) this.map.offset.y = 1 / 3 + Math.max(-0.3, Math.min(0.3, (pitch * 18) / Math.PI / 18));
  }

  light(c: THREE.Color): void {
    this.ball.material.color.copy(c);
  }
}

/** A small field with a few letters that change now and then: the gear, the handbrake. */
export class Field {
  readonly mesh: THREE.Mesh;
  private g: CanvasRenderingContext2D | null;
  private map: THREE.CanvasTexture | null = null;
  private mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private shown = '';

  constructor(wide: number, high: number, private ink: string) {
    this.g = canvas(wide, high);
    if (this.g) {
      this.map = new THREE.CanvasTexture(this.g.canvas);
      this.map.colorSpace = THREE.SRGBColorSpace;
      this.mat.map = this.map;
    } else this.mat.color.set(0x0a0b0c);
    this.mat.name = 'dials';
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, high), this.mat);
    this.mesh.userData['shadow'] = 'none';
  }

  /** `warn` = red. Drawn again only when something changed. */
  show(text: string, warn = false): void {
    const key = `${text}${warn}`;
    const { g } = this;
    if (key === this.shown || !g) return;
    this.shown = key;
    const { width: w, height: h } = g.canvas;
    g.fillStyle = '#0b0d0e';
    g.fillRect(0, 0, w, h);
    g.fillStyle = warn ? '#ff4a35' : this.ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = FONT.replace('%', String(Math.round(Math.min(h * 0.86, (w * 1.75) / Math.max(1, text.length)))));
    g.fillText(text, w / 2, h * 0.54);
    this.map!.needsUpdate = true;
  }

  light(): void {
    this.mat.color.setScalar(0.85 - 0.3 * dark.value);
  }
}

/** A needle on the panel; turn its `rotation.z` to `angleAt(share)`. */
export function needle(r: number, colour: number): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: colour });
  mat.name = 'dials';
  const blade = new THREE.BoxGeometry(r * 0.86, r * 0.05, 0.0015).translate(r * 0.41, 0, 0.004);
  const cap = new THREE.CircleGeometry(r * 0.09, 16).translate(0, 0, 0.0056);
  g.add(new THREE.Mesh(blade, mat), new THREE.Mesh(cap, CAP));
  // its shade on the face
  if (isOn('cabinLook')) g.add(new THREE.Mesh(new THREE.PlaneGeometry(r * 0.88, r * 0.085).translate(r * 0.41, 0, 0.0012), SHADE));
  for (const o of g.children) o.userData['shadow'] = 'none';
  return g;
}
const SHADE = new THREE.MeshBasicMaterial({ color: 0x030304, name: 'dials' });
const CAP = new THREE.MeshBasicMaterial({ color: 0x24272a, name: 'dials' });
