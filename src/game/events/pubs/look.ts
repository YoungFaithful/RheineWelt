// The one picture and the one material of everything that stands before the pubs: boards with plain lettering, chalk
// boards, beer mats, wood. Painted here once. No light sources: what shines, shines by itself (`aGlow`).
import * as THREE from 'three';
import { GLOW_MOST, type Rect } from '../../../world/market/shape';
import { drinkOf, nameOf, PLACES } from './plan';

const SIZE = 1024;
/** The right half of the picture is for the windows. */
const WIDE = 2048;
const rect = (x: number, y: number, w: number, h: number): Rect => [(x + 1) / WIDE, 1 - (y + h - 1) / SIZE, (x + w - 1) / WIDE, 1 - (y + 1) / SIZE];
const ROW = 96;
const HATCHES = 4 * ROW;
const CHALK = HATCHES + 2 * 80;
const WOOD = CHALK + 230;
const WORDS = WOOD + 132;

export const PICTURE = {
  white: rect(980, WOOD + 8, 36, 36),
  /** The part with the letters: 640 × 96. */
  sign: (i: number): Rect => rect(192, i * ROW, 640, ROW),
  /** A room behind bottle glass, three of them; and the door. */
  window: (i: number): Rect => rect(SIZE + (i % 3) * 340, 0, 336, 420),
  door: rect(SIZE, 430, 300, 560),
  /** Upright wall boards with a rail. */
  panel: rect(SIZE + 310, 430, 512, 256),
  /** Name of the window, and the drink on its pane. */
  hatch: (i: number): Rect => rect(0, HATCHES + i * 80, 560, 80),
  drink: (i: number): Rect => rect(572, HATCHES + i * 80, 440, 80),
  chalk: (i: number): Rect => rect(i * 170, CHALK, 160, 224),
  boards: rect(0, WOOD, 512, 128),
  staves: rect(520, WOOD, 256, 128),
  mat: rect(784, WOOD, 96, 96),
  /** Lettering of a small pub: a word on dark ground, four to a row. */
  word: (i: number): Rect => rect((i % 4) * 256, WORDS + Math.floor(i / 4) * 58, 256, 56),
};

/** A pub room as one sees it from the lane at night: lamps, panelled wall, casks on a shelf, heads; small round panes on top. */
function room(p: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rnd: () => number): void {
  p.save();
  (p.beginPath(), p.rect(x, y, w, h), p.clip());
  const back = p.createLinearGradient(0, y, 0, y + h);
  for (const [at, c] of [[0, '#c98a3a'], [0.35, '#f0b657'], [0.6, '#a35f26'], [1, '#4a260f']] as const) back.addColorStop(at, c);
  p.fillStyle = back;
  p.fillRect(x, y, w, h);
  // panelling up to a rail, with a shelf of casks and glasses over it
  p.fillStyle = 'rgba(74,34,12,.8)';
  p.fillRect(x, y + 235, w, h);
  p.fillStyle = 'rgba(30,12,4,.6)';
  for (let k = 0; k < 9; k++) p.fillRect(x + k * 40 + 8, y + 240, 3, h);
  p.fillRect(x, y + 230, w, 7);
  for (let k = 0; k < 6; k++) {
    const cx = x + 30 + k * 56 + rnd() * 12;
    p.fillStyle = k % 3 === 1 ? '#6b3514' : '#8a4a1c';
    (p.beginPath(), p.ellipse(cx, y + 212, 19, 18, 0, 0, 7), p.fill());
    p.strokeStyle = '#2d1406';
    p.lineWidth = 3;
    p.stroke();
  }
  // lamps with a warm glow
  for (const lx of [0.22, 0.72]) {
    const [cx, cy] = [x + w * lx, y + 150 + rnd() * 14];
    const g = p.createRadialGradient(cx, cy, 2, cx, cy, 105);
    (g.addColorStop(0, 'rgba(255,248,214,1)'), g.addColorStop(0.16, 'rgba(255,226,140,.85)'), g.addColorStop(1, 'rgba(255,190,80,0)'));
    p.fillStyle = g;
    p.fillRect(x, y, w, h);
    p.fillStyle = '#3a1c0a';
    (p.beginPath(), p.moveTo(cx - 22, cy - 6), p.lineTo(cx + 22, cy - 6), p.lineTo(cx + 9, cy - 24), p.lineTo(cx - 9, cy - 24), p.fill());
    p.fillRect(cx - 1.5, y, 3, cy - y - 20);
  }
  // heads and shoulders, two rows, the nearer one darker
  for (const [n, base, dark] of [[6, 300, 0.55], [4, 345, 0.85]] as const) for (let k = 0; k < n; k++) {
    const cx = x + ((k + 0.2 + rnd() * 0.6) * w) / n;
    const cy = y + base + rnd() * 24;
    p.fillStyle = `rgba(${40 + rnd() * 30},${18 + rnd() * 12},8,${dark})`;
    (p.beginPath(), p.ellipse(cx, cy, 16, 21, 0, 0, 7), p.fill());
    (p.beginPath(), p.ellipse(cx, cy + 75, 40, 56, 0, 0, 7), p.fill());
  }
  // the upper third is bottle glass: round panes in lead
  p.lineWidth = 3;
  for (let r = 0; r < 4; r++) for (let k = 0; k < 10; k++) {
    const [cx, cy] = [x + 16 + k * 34, y + 16 + r * 31];
    p.fillStyle = `rgba(${150 + rnd() * 90},${115 + rnd() * 60},${30 + rnd() * 30},.72)`;
    (p.beginPath(), p.arc(cx, cy, 15, 0, 7), p.fill());
    p.strokeStyle = 'rgba(45,28,10,.9)';
    p.stroke();
    p.fillStyle = 'rgba(255,244,190,.5)';
    (p.beginPath(), p.arc(cx - 3, cy - 3, 5, 0, 7), p.fill());
  }
  // the bars of the window
  p.fillStyle = '#1f110a';
  p.fillRect(x, y + 124, w, 11);
  p.fillRect(x + w / 2 - 5, y, 10, h);
  p.fillRect(x, y + 285, w, 6);
  p.restore();
}

function paint(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  [c.width, c.height] = [WIDE, SIZE];
  const p = c.getContext('2d')!;
  let seed = 11;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  p.fillStyle = '#fff';
  p.fillRect(0, 0, WIDE, SIZE);
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  PLACES.breweries.forEach((b, i) => {
    p.fillStyle = b.look.board;
    p.fillRect(0, i * ROW, SIZE, ROW);
    p.fillStyle = b.look.letters;
    p.font = '700 78px Georgia, "Times New Roman", serif';
    p.fillText(nameOf(b), SIZE / 2, i * ROW + ROW / 2 - 1, 610);
  });
  PLACES.hatches.forEach((h, i) => {
    const y = HATCHES + i * 80;
    p.fillStyle = '#17110d';
    p.fillRect(0, y, SIZE, 80);
    p.fillStyle = h.letters;
    p.font = 'italic 700 50px Georgia, serif';
    p.fillText(nameOf(h), 280, y + 41, 530);
    p.font = '700 44px Georgia, serif';
    p.fillText(drinkOf(h), 792, y + 41, 410);
  });
  [...PLACES.breweries.map((b) => b.chalk), PLACES.round.chalk].forEach((words, i) => {
    const x = i * 170;
    p.fillStyle = '#6b4524';
    p.fillRect(x, CHALK, 160, 224);
    p.fillStyle = '#1b211e';
    p.fillRect(x + 9, CHALK + 9, 142, 206);
    for (let k = 0; k < 60; k++) (p.fillStyle = `rgba(230,235,228,${rnd() * 0.05})`), p.fillRect(x + 9 + rnd() * 120, CHALK + 9 + rnd() * 196, 20, 5);
    words.forEach((line, k) => {
      p.fillStyle = k === 0 ? '#f2d58c' : '#eef0ea';
      p.font = `${k === 0 ? 700 : 500} ${k === 0 ? 23 : 20}px "Comic Sans MS", "Chalkboard SE", cursive`;
      p.fillText(line, x + 80, CHALK + 42 + k * 45, 130);
    });
  });
  // planks, lying; the colour comes from what they are used for
  for (let i = 0; i < 6; i++) {
    const v = 205 + rnd() * 45;
    p.fillStyle = `rgb(${v},${v},${v})`;
    p.fillRect(0, WOOD + i * 21.4, 512, 20);
    for (let k = 0; k < 22; k++) (p.fillStyle = `rgba(50,32,18,${0.05 + rnd() * 0.12})`), p.fillRect(rnd() * 420, WOOD + i * 21.4 + rnd() * 18, 40 + rnd() * 90, 1.2);
    p.fillStyle = 'rgba(24,14,8,.7)';
    p.fillRect(0, WOOD + i * 21.4 + 20, 512, 1.6);
  }
  // staves of a barrel, upright
  for (let i = 0; i < 12; i++) {
    const v = 190 + rnd() * 55;
    p.fillStyle = `rgb(${v},${v},${v})`;
    p.fillRect(520 + i * 21.3, WOOD, 20, 128);
    p.fillStyle = 'rgba(24,14,8,.7)';
    p.fillRect(520 + i * 21.3 + 20, WOOD, 1.5, 128);
  }
  p.fillStyle = '#efe7d2';
  p.fillRect(784, WOOD, 96, 96);
  p.strokeStyle = '#8c1f1a';
  p.lineWidth = 5;
  (p.beginPath(), p.arc(832, WOOD + 48, 38, 0, 7), p.stroke());
  for (let i = 0; i < 3; i++) room(p, SIZE + i * 340, 0, 336, 420, rnd);
  {
    // the door: dark leaves with a lit pane each, light over it
    const [x, y, w, h] = [SIZE, 430, 300, 560];
    p.fillStyle = '#26150c';
    p.fillRect(x, y, w, h);
    const lit = p.createLinearGradient(0, y, 0, y + 330);
    (lit.addColorStop(0, '#ffd98c'), lit.addColorStop(1, '#a8662a'));
    p.fillStyle = lit;
    p.fillRect(x + 22, y + 20, w - 44, 74);
    for (const k of [0, 1]) {
      p.fillStyle = lit;
      p.fillRect(x + 30 + k * 130, y + 125, 110, 190);
      p.fillStyle = '#3c2314';
      p.fillRect(x + 30 + k * 130, y + 345, 110, 180);
      p.fillStyle = '#26150c';
      for (const q of [1, 2]) p.fillRect(x + 30 + k * 130, y + 125 + q * 63, 110, 6);
      p.fillRect(x + 82 + k * 130, y + 125, 6, 190);
    }
    p.fillStyle = '#d0a040';
    p.fillRect(x + 142, y + 320, 7, 34);
  }
  for (let i = 0; i < 16; i++) {
    const [x, v] = [SIZE + 310 + i * 32, 195 + rnd() * 55];
    p.fillStyle = `rgb(${v},${v},${v})`;
    p.fillRect(x, 430, 32, 256);
    p.fillStyle = 'rgba(20,10,4,.75)';
    p.fillRect(x + 30, 430, 2, 256);
    p.fillStyle = 'rgba(20,10,4,.35)';
    p.fillRect(x + 5, 456, 21, 3);
    p.fillRect(x + 5, 660, 21, 3);
  }
  PLACES.words.forEach((word, i) => {
    const [x, y] = [(i % 4) * 256, WORDS + Math.floor(i / 4) * 58];
    p.fillStyle = ['#2a1512', '#12241c', '#141a2c', '#2b1d10'][(i * 3) % 4]!;
    p.fillRect(x, y, 256, 56);
    p.fillStyle = ['#ffdc9a', '#ffe9c9', '#ffc46b'][i % 3]!;
    p.font = i % 2 ? '700 36px Georgia, serif' : '600 35px "Arial Narrow", Arial, sans-serif';
    p.fillText(word, x + 128, y + 29, 236);
  });
  p.fillStyle = '#fff';
  p.fillRect(972, WOOD, 52, 52);
  return c;
}

let shared: THREE.MeshStandardMaterial | null = null;
/** `night` 0 = day … 1 = night, the world's own value. */
export function pubMaterial(night: { value: number }, anisotropy: number): THREE.MeshStandardMaterial {
  if (shared) return shared;
  const map = new THREE.CanvasTexture(paint());
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.8 });
  m.name = 'pubs';
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvGlow = aGlow * ${GLOW_MOST.toFixed(1)};`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow; uniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1., .72, .42) * vGlow * (.04 + .96 * uNight);');
  };
  m.customProgramCacheKey = () => 'pubs';
  return (shared = m);
}
