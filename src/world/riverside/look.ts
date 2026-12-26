// Pictures and the one material of the river wall. All of it is painted here, in layers of one picture that repeat over
// the walls: basalt, dressed stone, setts, asphalt, slabs, boards. No light sources: what shines, shines by itself.
import * as THREE from 'three';
import { businessName } from '../../core/names';
import MARKET from '@region/content/fishmarket/market.json';
import SQUARE from '@region/content/riverside/castle-square.json';
import { PLACES } from './bank';

const BARS = PLACES.flatMap((p) => p.bars);

const N = 512;
const LAYERS = ['plain', 'basalt', 'ashlar', 'setts', 'asphalt', 'slabs', 'wood', 'sandstone', 'plaster', 'leaf', 'shelves', 'signs', 'faces', 'fans', 'posters', 'ice', 'market'] as const;
export type LayerName = (typeof LAYERS)[number];
export const layer = (name: LayerName): number => LAYERS.indexOf(name);

/** Rows of the sign picture: the bars in their order, then these. */
export const SIGN = { tickets: 5, ship: 6, promenade: 7 };
export const signRect = (row: number): number[] => [0.004, 1 - (row + 0.97) / 8, 0.996, 1 - (row + 0.03) / 8];
/** Parts of the picture `faces`. */
export const FACE = { dial: [0.002, 0.502, 0.498, 0.998], menu: [0.502, 0.502, 0.748, 0.998], porthole: [0.752, 0.752, 0.998, 0.998], ring: [0.752, 0.502, 0.998, 0.748], window: [0.002, 0.252, 0.498, 0.498] };

type Pixel = [number, number, number, number];
const fract = (v: number): number => v - Math.floor(v);
const rnd = (i: number, j: number, k = 0): number => fract(Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453);
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const clamp = (v: number): number => Math.min(1, Math.max(0, v));

/** Soft noise that repeats after `n` cells. */
function noise(x: number, y: number, n: number, k = 0): number {
  const [i, j] = [Math.floor(x * n), Math.floor(y * n)];
  const [a, b] = [x * n - i, y * n - j];
  const [u, v] = [a * a * (3 - 2 * a), b * b * (3 - 2 * b)];
  const at = (p: number, q: number): number => rnd(mod(p, n), mod(q, n), k + n);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}
const cloud = (x: number, y: number, n: number, k = 0): number => noise(x, y, n, k) * 0.5 + noise(x, y, n * 2, k) * 0.28 + noise(x, y, n * 4, k) * 0.22;

/** Stones of any outline: distance to the seam, and the stone's own number. */
function cells(x: number, y: number, nx: number, ny: number, wild: number): [seam: number, own: number] {
  const [px, py] = [x * nx, y * ny];
  const [ci, cj] = [Math.floor(px), Math.floor(py)];
  let [d1, d2, own] = [9, 9, 0];
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const [a, b] = [mod(ci + i, nx), mod(cj + j, ny)];
    const shift = (mod(cj + j, 2) * 0.5);
    const dx = ci + i + 0.5 + shift - 0.25 + (rnd(a, b, 3) - 0.5) * wild - px;
    const dy = cj + j + 0.5 + (rnd(a, b, 5) - 0.5) * wild - py;
    const d = Math.hypot(dx, dy);
    if (d < d1) [d2, d1, own] = [d1, d, rnd(a, b, 9)];
    else if (d < d2) d2 = d;
  }
  return [d2 - d1, own];
}

/** Courses of blocks: distance to the joint in parts of a course, and the block's own number. */
function courses(x: number, y: number, nx: number, ny: number, seam: number): [number, number] {
  const j = Math.floor(y * ny);
  const px = x * nx + (j % 2) * 0.5;
  const i = Math.floor(px);
  const [u, v] = [px - i, y * ny - j];
  const near = Math.min((Math.min(u, 1 - u) * ny) / nx, Math.min(v, 1 - v));
  return [clamp(near / seam), rnd(mod(i, nx), j, 1)];
}
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Colour 0–255 and height 0–1 of a point (x, y in repeats, y upwards). */
const PAINT: Partial<Record<LayerName, (x: number, y: number) => Pixel>> = {
  plain: (x, y) => {
    const n = 235 + (cloud(x, y, 8) - 0.5) * 34;
    return [n, n, n, 0.5];
  },
  basalt: (x, y) => {
    const [seam, own] = cells(x, y, 9, 10, 0.75);
    const t = clamp((seam - 0.05) / 0.1);
    const rough = cloud(x, y, 24, own * 9);
    const base = 52 + own * 34 + (rough - 0.5) * 44 + (own > 0.86 ? 22 : 0);
    const mortar = 126 + (rough - 0.5) * 40;
    return [mix(mortar, base * 1.02, t), mix(mortar * 0.97, base, t), mix(mortar * 0.9, base * 1.0, t), clamp(t * (0.55 + 0.35 * Math.sqrt(clamp(seam))) + (rough - 0.5) * 0.25)];
  },
  ashlar: (x, y) => {
    const [t, own] = courses(x, y, 3, 5, 0.035);
    const grain = cloud(x, y, 48);
    const v = mix(74, 112 + own * 26 + (grain - 0.5) * 46, t) - 14 * cloud(x, y, 4, 7);
    return [v * 1.0, v * 0.985, v * 0.95, 0.35 * t + 0.35 + (grain - 0.5) * 0.35];
  },
  setts: (x, y) => {
    const [t, own] = courses(x + 0.01 * Math.sin(y * 25.13), y + 0.006 * Math.sin(x * 37.7), 12, 16, 0.13);
    const grain = noise(x, y, 96);
    const moss = clamp((cloud(x, y, 5, 2) - 0.5) * 4) * (1 - t);
    const v = mix(62, 112 + own * 48 + (grain - 0.5) * 30, t);
    return [v * (1 - moss * 0.25), v * 0.985 + moss * 14, v * 0.94 * (1 - moss * 0.4), t * 0.6 + 0.2 + grain * 0.1];
  },
  // small setts laid in fans, as the paviours do it on squares
  fans: (x, y) => {
    const column = Math.floor(x * 2);
    const u = fract(x * 2) * 2 - 1;
    const rise = 0.2 * (1 - u * u) + 0.004 * Math.sin(x * 50.3);
    const row = Math.floor((y - rise) * 34);
    const v = fract((y - rise) * 34);
    const along = (x * 2 + 0.012 * noise(x, y, 24)) * 17 + (mod(row, 2) * 0.5) + rnd(mod(row, 34), column, 2) * 0.3;
    const w = fract(along);
    const t = clamp(Math.min(v, 1 - v, w, 1 - w) / 0.16);
    const own = rnd(mod(Math.floor(along), 997), mod(row, 34), column + 3);
    const grain = noise(x, y, 128);
    const worn = cloud(x, y, 3, 7);
    const g = mix(58, 104 + own * 46 + (own > 0.9 ? 18 : 0) + (grain - 0.5) * 26 + (worn - 0.5) * 34, t);
    return [g, g * 0.985, g * 0.95, t * 0.6 + 0.2 + grain * 0.1];
  },
  asphalt: (x, y) => {
    const grain = rnd(Math.floor(x * N), Math.floor(y * N));
    const v = 104 + (grain - 0.5) * 40 + (cloud(x, y, 4) - 0.5) * 26 + (grain > 0.94 ? 22 : 0);
    const crack = Math.abs(fract(x + 0.03 * noise(x, y, 6) - 0.4 + 0.012 * noise(x, y, 40)) - 0.5) < 0.0014 ? 0.62 : 1;
    return [v * 1.03 * crack, v * 0.99 * crack, v * 0.93 * crack, 0.4 + grain * 0.3 * crack];
  },
  // the promenade: grey slabs in long waves, every third darker and bluer, narrow seams
  slabs: (x, y) => {
    const wave = (y + 0.03 * Math.sin(x * 2 * Math.PI) + 0.01 * Math.sin(x * 4 * Math.PI + 1)) * 9;
    const row = mod(Math.floor(wave), 9);
    const [band, along] = [fract(wave), fract(x * 7 + row * 0.37)];
    const joint = clamp(Math.min(band, 1 - band) / 0.05) * clamp(Math.min(along, 1 - along) / 0.03);
    const grain = cloud(x, y, 32);
    const own = rnd(mod(Math.floor(x * 7 + row * 0.37), 7), row, 4);
    const blue = row % 3 === 1;
    const v = mix(58, (blue ? 88 : 122) + own * 14 + (grain - 0.5) * 34, joint) - 12 * clamp((cloud(x, y, 4, 5) - 0.5) * 3);
    return blue ? [v * 0.93, v * 0.98, v * 1.05, joint * 0.4 + 0.3] : [v * 1.02, v, v * 0.96, joint * 0.4 + 0.3];
  },
  wood: (x, y) => {
    const i = Math.floor(x * 6);
    const u = fract(x * 6);
    const t = clamp(Math.min(u, 1 - u) / 0.05);
    const g = noise(x * 1, y * 0.5 + rnd(i, 0) * 7, 96, i) * 0.5 + Math.sin((u + 0.4 * noise(x, y, 4, i)) * 40 + rnd(i, 1) * 6) * 0.14;
    const v = mix(70, 190 + rnd(i, 2) * 40 + (g - 0.25) * 70, t);
    return [v, v, v, 0.3 + t * 0.4 + g * 0.15];
  },
  sandstone: (x, y) => {
    const [t, own] = courses(x, y, 2, 4, 0.03);
    const grain = cloud(x, y, 40);
    const band = noise(x * 0.5, y, 24, 3);
    const v = mix(120, 186 + own * 30 + (grain - 0.5) * 34 + (band - 0.5) * 16, t) - 26 * clamp(cloud(x, y, 5, 8) - 0.45) * 2;
    return [v, v * 0.9, v * 0.73, t * 0.4 + 0.3 + (grain - 0.5) * 0.3];
  },
  plaster: (x, y) => {
    const v = 214 + (cloud(x, y, 6) - 0.5) * 46;
    return [v, v * 0.96, v * 0.86, 0.5 + (noise(x, y, 60) - 0.5) * 0.3];
  },
  // crushed ice: small bright lumps with blue between them
  ice: (x, y) => {
    const [seam, own] = cells(x, y, 26, 26, 0.9);
    const t = clamp(seam / 0.3);
    return [mix(168, 222 + own * 33, t), mix(192, 232 + own * 23, t), mix(208, 240 + own * 15, t), 0.15 + 0.6 * t + own * 0.25];
  },
  leaf: (x, y) => {
    const n = noise(x, y, 40) * 0.6 + noise(x, y, 90, 2) * 0.4;
    const v = 110 + (n - 0.45) * 330;
    return [clamp(v / 255) * 255, clamp(v / 255) * 255, clamp(v / 255) * 230, n];
  },
};

function drawn(paint: (p: CanvasRenderingContext2D) => void): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const p = c.getContext('2d', { willReadFrequently: true })!;
  paint(p);
  return p.getImageData(0, 0, N, N).data;
}

const CANVAS: Partial<Record<LayerName, (p: CanvasRenderingContext2D) => void>> = {
  /** Behind the counter: three shelves of bottles and glasses, over the whole picture. */
  shelves: (p) => {
    p.fillStyle = '#7d4d2a';
    p.fillRect(0, 0, N, N);
    for (let i = 0; i < 16; i++) (p.fillStyle = `rgba(30,14,6,${0.08 + rnd(i, 1) * 0.2})`), p.fillRect(i * 32, 0, 30, N);
    const colours = ['#3d1d12', '#1f4a2c', '#8a4a16', '#c98a2c', '#5a1420', '#d9d2bd', '#284a78', '#a8b9b0', '#e0a93a'];
    for (let r = 0; r < 4; r++) {
      const y = 118 + r * 124;
      let x = 6;
      for (let i = 0; x < N - 14; i++) {
        const t = rnd(i, r, 2);
        const glass = t > 0.62;
        const [w, h] = glass ? [15, 26 + rnd(i, r) * 8] : [12 + rnd(i, r) * 6, 58 + rnd(i, r, 7) * 30];
        p.fillStyle = glass ? 'rgba(235,240,235,.5)' : colours[Math.floor(rnd(i, r, 5) * colours.length)]!;
        p.fillRect(x, y - h, w, h);
        if (!glass) {
          p.fillRect(x + w / 2 - 2.5, y - h - 18, 5, 18);
          p.fillStyle = rnd(i, r, 8) > 0.5 ? '#efe6cf' : '#c9a24a';
          p.fillRect(x, y - h * 0.62, w, h * 0.3);
        }
        p.fillStyle = 'rgba(255,255,255,.4)';
        p.fillRect(x + 2, y - h + 3, 2, h - 6);
        x += w + 4 + rnd(i, r, 6) * 8;
      }
      p.fillStyle = '#2f1b0f';
      p.fillRect(0, y, N, 9);
      p.fillStyle = '#ffdf9c';
      p.fillRect(0, y + 9, N, 3);
    }
  },
  // two by two; seen narrower than drawn (0.5 m by 1.38 m)
  posters: (p) => SQUARE.posters.forEach((o, i) => {
    p.save();
    p.translate((i % 2) * 256, Math.floor(i / 2) * 256);
    p.scale(1, 256 / 706);
    p.fillStyle = o.back;
    p.fillRect(0, 0, 256, 706);
    p.fillStyle = o.ink;
    p.fillRect(12, 12, 232, 5), p.fillRect(12, 689, 232, 5);
    // rings, waves or stripes instead of a picture
    p.globalAlpha = 0.85;
    p.strokeStyle = o.ink;
    p.lineWidth = 12;
    for (let k = 0; k < 6; k++) {
      p.beginPath();
      if (i % 3 === 0) p.arc(128, 400, 14 + k * 20, 0, 2 * Math.PI);
      else for (let x = 14; x <= 242; x += 4) p.lineTo(x, 300 + k * 36 + (i % 3 === 1 ? 16 * Math.sin(x / 19 + k) : (x - 128) * 0.3));
      p.stroke();
    }
    p.globalAlpha = 1;
    p.textAlign = 'center';
    p.textBaseline = 'middle';
    p.font = '700 40px "Trebuchet MS", sans-serif';
    o.title.split('|').forEach((t, k) => p.fillText(t, 128, 70 + k * 50, 226));
    p.font = '700 26px "Trebuchet MS", sans-serif';
    o.text.split('|').forEach((t, k) => p.fillText(t, 128, 590 + k * 36, 226));
    p.restore();
  }),
  /** The fish market: a banner, eight signs, eight chalk boards; the words are the region's. */
  market: (p) => {
    p.textAlign = 'center';
    p.textBaseline = 'middle';
    const { banner, signs, boards } = MARKET.text;
    p.fillStyle = '#1f4f94';
    p.fillRect(0, 0, N, 64);
    p.fillStyle = '#ffffff';
    p.font = '700 46px "Trebuchet MS", sans-serif';
    p.fillText(banner.toUpperCase(), N / 2, 35, N - 40);
    signs.forEach((t, i) => {
      const [x, y] = [(i % 2) * 256, 64 * (1 + Math.floor(i / 2))];
      const [back, ink] = [['#f3efe2', '#1f4f94'], ['#5a2f1a', '#f6dfae'], ['#b5271e', '#fff6e4'], ['#e8b53a', '#4a2a10'], ['#2f6b45', '#fbf6e2'], ['#f3efe2', '#a3241c'], ['#3c7a3a', '#fff7d8'], ['#1f4f94', '#ffffff']][i % 8]!;
      p.fillStyle = back!;
      p.fillRect(x, y, 256, 64);
      p.fillStyle = ink!;
      p.fillRect(x + 6, y + 6, 244, 2), p.fillRect(x + 6, y + 56, 244, 2);
      p.font = `${i % 3 ? '' : 'italic '}700 30px Georgia, serif`;
      p.fillText(t, x + 128, y + 33, 232);
    });
    boards.forEach((t, i) => {
      const [x, y] = [(i % 4) * 128, 320 + 96 * Math.floor(i / 4)];
      p.fillStyle = '#20282a';
      p.fillRect(x, y, 128, 96);
      // chalk that was wiped
      for (let k = 0; k < 14; k++) (p.fillStyle = `rgba(220,226,222,${0.02 + rnd(k, i) * 0.04})`), p.fillRect(x + rnd(k, i, 1) * 90, y + rnd(k, i, 2) * 84, 20 + rnd(k, i, 3) * 30, 8);
      p.save();
      p.translate(x + 64, y + 48);
      p.rotate((rnd(i, 5) - 0.5) * 0.07);
      p.fillStyle = '#f4f2e6';
      p.font = 'italic 700 24px "Comic Sans MS", "Chalkboard", cursive';
      const [name, price] = t.split('|') as [string, string];
      p.fillText(name, 0, -20, 116);
      p.fillStyle = '#ffe27a';
      p.font = '700 27px "Comic Sans MS", "Chalkboard", cursive';
      p.fillText(price, 0, 18, 116);
      p.restore();
    });
  },
  signs: (p) => {
    p.textAlign = 'center';
    p.textBaseline = 'middle';
    const row = (i: number, text: string, back: string, ink: string, font: string): void => {
      p.fillStyle = back;
      p.fillRect(0, i * 64, N, 64);
      p.fillStyle = ink;
      p.globalAlpha = 0.8;
      p.fillRect(8, i * 64 + 5, N - 16, 2);
      p.fillRect(8, i * 64 + 57, N - 16, 2);
      p.globalAlpha = 1;
      p.font = font;
      p.fillText(text, N / 2, i * 64 + 33, N - 60);
    };
    const fonts = ['italic 700 38px Georgia, serif', '700 38px Georgia, serif', '700 36px "Trebuchet MS", sans-serif', 'italic 700 38px Georgia, serif', '700 38px Georgia, serif'];
    BARS.forEach((b, i) => row(i, businessName({ ...(b.map && { id: b.map }), type: 'bar', invented: b.name, ...(b.real && { name: b.real }) }), b.sign[0]!, b.sign[1]!, fonts[i % 5]!));
    row(SIGN.tickets, 'Rundfahrten  ·  Fahrkarten', '#17417a', '#ffffff', '700 32px Helvetica, Arial, sans-serif');
    row(SIGN.ship, PLACES.flatMap((p) => p.ships)[0]?.name ?? '', '#f3f3ee', '#17417a', '700 40px Helvetica, Arial, sans-serif');
    row(SIGN.promenade, 'Kasematten', '#2a2320', '#ffe2a6', 'italic 700 40px Georgia, serif');
  },
  faces: (p) => {
    p.fillStyle = '#8f7b5c';
    p.fillRect(0, 0, N, N);
    // the gauge: one hand, nought at the top, metres round the rim
    p.fillStyle = '#26241f';
    p.beginPath(), p.arc(128, 128, 126, 0, 7), p.fill();
    p.fillStyle = '#f7f4e8';
    p.beginPath(), p.arc(128, 128, 116, 0, 7), p.fill();
    p.fillStyle = p.strokeStyle = '#1b1a18';
    p.textAlign = 'center';
    p.textBaseline = 'middle';
    p.font = '700 26px Helvetica, Arial, sans-serif';
    for (let i = 0; i < 50; i++) {
      const t = (i / 50) * 2 * Math.PI;
      p.lineWidth = i % 5 ? 2 : 5;
      p.beginPath();
      p.moveTo(128 + Math.sin(t) * 112, 128 - Math.cos(t) * 112);
      p.lineTo(128 + Math.sin(t) * (i % 5 ? 105 : 100), 128 - Math.cos(t) * (i % 5 ? 105 : 100));
      p.stroke();
      if (i % 5 === 0) p.fillText(String(i / 5), 128 + Math.sin(t) * 82, 128 - Math.cos(t) * 82);
    }
    p.font = '700 20px Helvetica, Arial, sans-serif';
    p.fillText('Pegel', 128, 176);
    p.lineWidth = 9;
    p.lineCap = 'round';
    p.beginPath(), p.moveTo(108, 111), p.lineTo(199, 188), p.stroke();
    p.beginPath(), p.arc(128, 128, 10, 0, 7), p.fill();
    // chalk board
    p.fillStyle = '#5a3218';
    p.fillRect(256, 0, 128, 256);
    p.fillStyle = '#1e2422';
    p.fillRect(264, 8, 112, 240);
    p.fillStyle = '#f0ede2';
    p.font = 'italic 700 20px Georgia, serif';
    p.fillText('Heute', 320, 30);
    p.font = 'italic 15px Georgia, serif';
    ['Flönz mit Musik', 'Halver Hahn', 'Reibekuchen', 'Backfisch', 'Rote Grütze', 'Altbier 0,2 l'].forEach((t, i) => p.fillText(t, 320, 64 + i * 31, 104));
    // porthole
    p.fillStyle = '#5b2a1c';
    p.fillRect(384, 0, 128, 128);
    for (const [r, c] of [[56, '#6e4d14'], [53, '#d8ab48'], [40, '#6e4d14'], [37, '#20313a']] as const) (p.fillStyle = c), p.beginPath(), p.arc(448, 64, r, 0, 7), p.fill();
    p.fillStyle = 'rgba(255,255,255,.35)';
    p.beginPath(), p.arc(436, 52, 12, 0, 7), p.fill();
    // life ring
    p.fillStyle = '#e9e6dc';
    p.fillRect(384, 128, 128, 128);
    for (let i = 0; i < 8; i++) (p.strokeStyle = i % 2 ? '#fbfaf5' : '#c8271e'), (p.lineCap = 'butt'), (p.lineWidth = 26), p.beginPath(), p.arc(448, 192, 42, (i * Math.PI) / 4, ((i + 1.03) * Math.PI) / 4), p.stroke();
    // a saloon window of the ship with its curtains
    p.fillStyle = '#e6e6df';
    p.fillRect(0, 256, 256, 128);
    p.fillStyle = '#ffe3a8';
    p.fillRect(10, 268, 236, 100);
    for (const x of [10, 206]) (p.fillStyle = '#c98f6a'), p.fillRect(x, 268, 40, 100);
    p.fillStyle = '#7d5433';
    p.fillRect(50, 338, 156, 30);
    p.fillStyle = '#e6e6df';
    p.fillRect(124, 268, 8, 100);
  },
};

function picture(): THREE.DataArrayTexture {
  const data = new Uint8Array(N * N * 4 * LAYERS.length);
  LAYERS.forEach((name, l) => {
    const f = PAINT[name];
    const px = f ? null : drawn(CANVAS[name]!);
    let o = l * N * N * 4;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++, o += 4) {
      if (f) {
        const [r, g, b, h] = f((i + 0.5) / N, (j + 0.5) / N);
        data[o] = Math.min(255, Math.max(0, r));
        data[o + 1] = Math.min(255, Math.max(0, g));
        data[o + 2] = Math.min(255, Math.max(0, b));
        data[o + 3] = clamp(h) * 255;
      } else {
        const q = ((N - 1 - j) * N + i) * 4;
        data[o] = px![q]!;
        data[o + 1] = px![q + 1]!;
        data[o + 2] = px![q + 2]!;
        data[o + 3] = 128;
      }
    }
  });
  const t = new THREE.DataArrayTexture(data, N, N, LAYERS.length);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

let shared: THREE.MeshStandardMaterial | null = null;

/** `night` 0 = day … 1 = night, the world's own value. */
export function bankMaterial(night: { value: number }): THREE.MeshStandardMaterial {
  if (shared) return shared;
  const pictures = { value: picture() };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, side: THREE.DoubleSide });
  m.name = 'riverside';
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.uniforms.uPictures = pictures;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aAt; attribute float aGlow; varying vec3 vAt; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = aAt; vGlow = aGlow;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray uPictures; uniform float uNight; varying vec3 vAt; varying float vGlow;')
      .replace('#include <map_fragment>', 'vec4 stone = texture(uPictures, vec3(vAt.xy, floor(vAt.z + .5))); diffuseColor.rgb *= stone.rgb;')
      // height in the fourth channel: tilts the surface where it changes
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1);
  vec3 lean = sign(det) * (dFdx(stone.a) * r1 + dFdy(stone.a) * r2) * .035;
  normal = normalize(abs(det) * normal - lean); }`)
      // own light below nought: wet, it mirrors the sky
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .1, clamp(-vGlow, 0., 1.));')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1., .74, .43) * max(vGlow, 0.) * (.04 + .96 * uNight);');
  };
  m.customProgramCacheKey = () => 'riverside';
  return (shared = m);
}
