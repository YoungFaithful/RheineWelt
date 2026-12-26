// The cloths of the stage and the pictures on the two screens. The singer on the screens is drawn from a figure in few flat
// colours, as if a camera stood in the pit.
import * as THREE from 'three';
import type { FigureLibrary } from '../../../people/library';
import { PLAYERS, strike } from './band';
import { bake, type Baked } from './bake';
import { fit, loadMarks } from './cloth-art';
import { random } from './plan';
import { BACKDROP, WALL } from './stage';

export const texture = (canvas: HTMLCanvasElement): THREE.CanvasTexture => {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
const page = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  return [canvas, canvas.getContext('2d')!];
};

/** Folds of hanging cloth. */
function folds(ctx: CanvasRenderingContext2D, w: number, h: number, deep: number): void {
  for (let x = 0; x < w; x += 4) {
    const fold = 0.5 + 0.5 * Math.sin(x * 0.024 + 1.6 * Math.sin(x * 0.0051));
    ctx.fillStyle = `rgba(0,0,0,${(deep * fold).toFixed(3)})`;
    ctx.fillRect(x, 0, 4, h);
  }
}

/** The black cloth behind the band, with a wall of lamps on it (what shines of them: show.ts). */
export async function backdrop(): Promise<THREE.CanvasTexture> {
  const [w, h] = [2560, 865];
  const [canvas, ctx] = page(w, h);
  const m = await loadMarks();
  ctx.fillStyle = '#0c0b0c';
  ctx.fillRect(0, 0, w, h);
  // the lamps from below colour the cloth to both sides
  for (const x of [0.12, 0.3, 0.7, 0.88]) {
    const g = ctx.createRadialGradient(w * x, h * 1.05, 10, w * x, h * 1.05, h * 1.15);
    g.addColorStop(0, 'rgba(140,10,6,.4)');
    g.addColorStop(1, 'rgba(60,4,3,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  if (m) fit(ctx, m.skull, 0, 6, w, h - 12);
  else lamps(ctx, w, h);
  const next = random(77);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = 'rgba(12,10,10,.22)';
    const r = 1 + next() ** 3 * 7;
    ctx.fillRect(next() * w, next() * h, r * 1.4, r);
  }
  folds(ctx, w, h, 0.2);
  return texture(canvas);
}

/** The lamps of the wall: a steel ring, a bright glass, and the bars they hang on. */
function lamps(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const k = w / (BACKDROP.half * 2);
  for (const l of WALL) {
    const [x, y, r] = [w / 2 + l.x * k, h / 2 - (l.y - BACKDROP.y) * k, 0.52 * k];
    ctx.fillStyle = '#1d1a1a';
    ctx.fillRect(x - r * 2.4, y - 2, r * 4.8, 4);
    ctx.beginPath();
    ctx.arc(x, y, r * 1.18, 0, 7);
    ctx.fill();
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, '#fff3dc');
    g.addColorStop(0.5, '#ffd9a0');
    g.addColorStop(1, '#a8501c');
    ctx.globalAlpha = 0.35 + 0.65 * l.bright;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

/** The cloth over the front edge of the stage; only a private build with the drawings has one. */
export async function header(): Promise<THREE.CanvasTexture | null> {
  const [w, h] = [2048, 192];
  const [canvas, ctx] = page(w, h);
  const m = await loadMarks();
  if (!m) return null;
  ctx.fillStyle = '#0a090a';
  ctx.fillRect(0, 0, w, h);
  fit(ctx, m.word, 20, 14, w - 40, h - 28);
  folds(ctx, w, h, 0.12);
  return texture(canvas);
}

const TONES = ['#0b0203', '#34070a', '#86120f', '#dc3a20', '#ffb98a', '#fff4e4'];

/** The singer from his chest up in six tones: triangles from back to front, no lamp and no second picture of the scene. */
function portrait(ctx: CanvasRenderingContext2D, b: Baked, turn: number, w: number, h: number): void {
  const back = ctx.createRadialGradient(w * 0.66, h * 0.3, 10, w * 0.66, h * 0.3, w * 0.8);
  back.addColorStop(0, '#a8150e');
  back.addColorStop(0.45, '#3f0608');
  back.addColorStop(1, '#070102');
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, w, h);
  const n = b.position.length / 3;
  const [px, py, pz] = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const k = h / 0.6; // a close-up: head, shoulders, the hand with the microphone
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [b.position[i * 3]!, b.position[i * 3 + 1]!, b.position[i * 3 + 2]!];
    const depth = -(z * c - x * s);
    const near = 1 + depth * 0.25;
    px[i] = w * 0.47 - (x * c + z * s) * k * near;
    py[i] = h * 0.46 - (y - 1.65) * k * near;
    pz[i] = depth;
  }
  const order = Array.from({ length: b.index.length / 3 }, (_, i) => i).sort((p, q) => pz[b.index[p * 3]!]! - pz[b.index[q * 3]!]!);
  for (const t of order) {
    const [i, j, l] = [b.index[t * 3]!, b.index[t * 3 + 1]!, b.index[t * 3 + 2]!];
    if (py[i]! > h + 40 && py[j]! > h + 40) continue;
    if ((px[j]! - px[i]!) * (py[l]! - py[i]!) - (py[j]! - py[i]!) * (px[l]! - px[i]!) >= 0) continue; // looks away
    let [light, own] = [0, 0];
    for (const v of [i, j, l]) {
      const [nx, ny, nz] = [b.normal[v * 3]!, b.normal[v * 3 + 1]!, b.normal[v * 3 + 2]!];
      light += (0.16 + 1.0 * Math.max(0, -nz * 0.5 + ny * 0.45 - nx * 0.72)) / 3;
      own += (0.3 * b.colour[v * 3]! + 0.59 * b.colour[v * 3 + 1]! + 0.11 * b.colour[v * 3 + 2]!) / 3;
    }
    const tone = Math.min(TONES.length - 1, Math.floor((own ** 0.4 * light * 1.8) ** 0.8 * TONES.length));
    ctx.fillStyle = ctx.strokeStyle = TONES[Math.max(0, tone)]!;
    ctx.beginPath();
    ctx.moveTo(px[i]!, py[i]!);
    ctx.lineTo(px[j]!, py[j]!);
    ctx.lineTo(px[l]!, py[l]!);
    ctx.fill();
    ctx.stroke();
  }
}

const lines = (ctx: CanvasRenderingContext2D, w: number, h: number): void => {
  ctx.fillStyle = 'rgba(0,0,0,.13)';
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);
};

/** A few moments of the singer; the screens go through them. */
export async function pictures(library: FigureLibrary, moments = 4): Promise<THREE.CanvasTexture[]> {
  const out: THREE.CanvasTexture[] = [];
  const [w, h] = [900, 600];
  for (let i = 0; i < moments; i++) {
    const b = await bake(library, PLAYERS[0]!.look, 'near', 'idle', 1 + i, (root) => strike(root, 'singer', i * 0.9));
    if (!b) break;
    const [canvas, ctx] = page(w, h);
    portrait(ctx, b, 0.45 + i * 0.12, w, h);
    lines(ctx, w, h);
    out.push(texture(canvas));
  }
  const [canvas, ctx] = page(w, h);
  const m = await loadMarks();
  if (!m) return out;
  ctx.fillStyle = '#8f100c';
  ctx.fillRect(0, 0, w, h);
  fit(ctx, m.eagle, 0, 30, w, h * 0.72), fit(ctx, m.word, w * 0.12, h * 0.8, w * 0.76, h * 0.14);
  lines(ctx, w, h);
  out.push(texture(canvas));
  return out;
}
