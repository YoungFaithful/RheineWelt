// Pictures and materials of the boulevard, all painted here: stones, cloth, fur, goods, painted backdrops, and letters.
// No light sources: what shines, shines by itself. Two shader programs, made while the game loads: things that stand, and
// things that move by themselves (form.ts, `swing` and `round`).
import * as THREE from 'three';
import { cells, clamp, cloud, courses, mix, noise, rnd, type Pixel } from '../riverside/look';
import type { Paint, Rgb } from '../riverside/shape';
import { rgb } from '../riverside/shape';

const N = 512;
const LAYERS = ['plain', 'limestone', 'travertine', 'granite', 'marble', 'brick', 'stucco', 'rustic', 'wood', 'brushed', 'fur', 'snow', 'rock', 'leaf', 'drape', 'panes', 'books', 'shelves', 'scenes', 'sweets', 'parquet', 'planks', 'signs'] as const;
export type LayerName = (typeof LAYERS)[number];
/** Metres one repeat of a picture covers. */
const SIZE: Record<LayerName, number> = {
  plain: 1, limestone: 2.4, travertine: 2, granite: 1, marble: 1.6, brick: 1.5, stucco: 3, rustic: 2, wood: 1, brushed: 0.5, fur: 0.16, snow: 1.2, rock: 0.9, leaf: 0.5, drape: 1, panes: 1, books: 1, shelves: 1, scenes: 1, sweets: 0.5, parquet: 1.2, planks: 1, signs: 1,
};
/** A picture under a colour. */
export const paint = (name: LayerName, colour: string | Rgb = '#ffffff', size = SIZE[name]): Paint => ({ layer: LAYERS.indexOf(name), size, colour: typeof colour === 'string' ? rgb(colour) : colour });
/** Own light below nought: polished. */
export const POLISHED = -0.8;
/** One of the four pictures of a layer that holds two by two. */
export const quarter = (i: number): number[] => {
  const [x, y] = [(i % 2) / 2, 0.5 - Math.floor((i % 4) / 2) / 2];
  return [x + 0.004, y + 0.004, x + 0.496, y + 0.496];
};

const FIELD: Partial<Record<LayerName, (x: number, y: number) => Pixel>> = {
  plain: (x, y) => {
    const n = 244 + (cloud(x, y, 8) - 0.5) * 18;
    return [n, n, n, 0.5];
  },
  limestone: (x, y) => {
    const [t, own] = courses(x, y, 2, 4, 0.018);
    const v = mix(142, 214 + own * 22 + (cloud(x, y, 40) - 0.5) * 26, t) - 20 * clamp(cloud(x, y, 4, 7) - 0.45);
    return [v, v * 0.97, v * 0.9, 0.35 + 0.3 * t + (noise(x, y, 90) - 0.5) * 0.1];
  },
  travertine: (x, y) => {
    const [t, own] = courses(x, y, 2, 3, 0.012);
    const band = noise(x * 0.5, y, 30, 3) * 0.6 + noise(x, y, 64, 5) * 0.4;
    const pit = noise(x * 0.5, y, 80, 9) > 0.8 ? 0.72 : 1;
    const v = mix(130, (196 + own * 20 + (band - 0.5) * 46) * pit, t);
    return [v * 1.02, v * 0.95, v * 0.83, pit * 0.5 * t + 0.2];
  },
  granite: (x, y) => {
    const g = rnd(Math.floor(x * 256), Math.floor(y * 256));
    const [t] = courses(x, y, 1, 1, 0.004);
    const v = (168 + (cloud(x, y, 48) - 0.5) * 90 + (g > 0.86 ? 60 : g < 0.12 ? -70 : 0)) * (0.7 + 0.3 * t);
    return [v, v, v, 0.5];
  },
  marble: (x, y) => {
    const w = cloud(x, y, 4, 1) * 0.5 + cloud(x, y, 10, 4) * 0.2;
    const vein = Math.min(Math.abs(noise(x, y, 3, 8) + w - 0.8), Math.abs(noise(x, y, 5, 6) + w * 0.8 - 0.72) * 1.6);
    const v = 222 - 38 * clamp(1 - vein / 0.03) - 14 * clamp(1 - vein / 0.2) + (cloud(x, y, 6) - 0.5) * 26;
    return [v, v, v, 0.5];
  },
  brick: (x, y) => {
    const [t, own] = courses(x, y, 6, 20, 0.11);
    const v = mix(168, 150 + own * 70 + (noise(x, y, 80) - 0.5) * 40, t);
    return t > 0.5 ? [v, v * 0.92, v * 0.88, 0.7] : [v, v * 0.98, v * 0.93, 0.3];
  },
  stucco: (x, y) => {
    const v = 226 + (cloud(x, y, 6) - 0.5) * 30 + (noise(x, y, 120) - 0.5) * 14;
    return [v, v * 0.985, v * 0.95, 0.5 + (noise(x, y, 100) - 0.5) * 0.25];
  },
  rustic: (x, y) => {
    const [t, own] = courses(x, y, 2, 4, 0.07);
    const r = cloud(x, y, 22, 2);
    const v = mix(92, 176 + own * 36 + (r - 0.5) * 70, t);
    return [v, v * 0.95, v * 0.85, t * 0.6 + r * 0.4];
  },
  wood: (x, y) => {
    const i = Math.floor(x * 5);
    const g = noise(x * 1, y * 0.5 + rnd(i, 0) * 7, 96, i) * 0.6 + noise(x, y * 0.25, 200, i) * 0.4;
    const v = 176 + rnd(i, 2) * 30 + (g - 0.5) * 80;
    return [v, v * 0.97, v * 0.94, 0.4 + g * 0.2];
  },
  brushed: (x, y) => {
    const v = 214 + (noise(x * 0.02, y, 256) - 0.5) * 40 + (noise(x, y * 0.1, 60, 3) - 0.5) * 12;
    return [v, v, v, 0.5];
  },
  // pile of soft cloth: short strands that lie a little to one side, darker between them
  fur: (x, y) => {
    const bend = cloud(x, y, 5, 3) * 0.12;
    const strand = noise(x + bend, y * 0.25, 128, 1) * 0.5 + noise(x - bend, y * 0.5, 64, 2) * 0.3 + noise(x, y, 170, 5) * 0.2;
    const v = 150 + strand * 150;
    return [v, v, v, clamp(strand * 1.5 - 0.2)];
  },
  snow: (x, y) => {
    const s = cloud(x, y, 20, 2);
    const v = 226 + (s - 0.5) * 34 + (rnd(Math.floor(x * N), Math.floor(y * N), 3) > 0.985 ? 26 : 0);
    return [v * 0.985, v * 0.995, v * 1.02, s];
  },
  rock: (x, y) => {
    const [seam, own] = cells(x, y, 5, 6, 1);
    const r = cloud(x, y, 18, 2);
    const v = (120 + own * 50 + (r - 0.5) * 110) * (0.6 + 0.4 * clamp(seam / 0.12));
    return [v, v * 0.98, v * 0.94, r * 0.8 + 0.2 * clamp(seam / 0.2)];
  },
  leaf: (x, y) => {
    const n = noise(x, y, 40) * 0.6 + noise(x, y, 90, 2) * 0.4;
    const v = clamp((110 + (n - 0.45) * 330) / 255) * 255;
    return [v, v, v * 0.9, n];
  },
  drape: (x, y) => {
    const f = 0.5 + 0.5 * Math.sin(x * 2 * Math.PI * 9 + 1.3 * Math.sin(x * 2 * Math.PI * 2));
    const v = 120 + f * 118 + (noise(x, y, 128) - 0.5) * 12;
    return [v, v, v, f];
  },
  parquet: (x, y) => {
    const [t, own] = courses(y, x, 3, 9, 0.03);
    const g = noise(x, y * 0.3, 90, 4);
    const v = mix(90, 170 + own * 50 + (g - 0.5) * 40, t);
    return [v, v * 0.94, v * 0.86, 0.5];
  },
  // boards of a deck in the open, upright in the picture: seven to a metre, grooved, a dark gap between them
  planks: (x, y) => {
    const i = Math.floor(x * 7);
    const across = x * 7 - i;
    const gap = clamp(Math.min(across, 1 - across) / 0.05);
    const groove = 0.5 + 0.5 * Math.cos(across * 2 * Math.PI * 6);
    const g = noise(x, y * 0.25, 160, i) * 0.5 + cloud(x, y * 0.5, 5, i) * 0.5;
    const v = mix(48, 190 + rnd(i, 4) * 34 + (g - 0.5) * 60 - groove * 16, gap);
    return [v, v * 0.985, v * 0.97, gap * (0.75 - groove * 0.12)];
  },
};

type Pen = CanvasRenderingContext2D;
const box = (p: Pen, colour: string, x: number, y: number, w: number, h: number): void => ((p.fillStyle = colour), p.fillRect(x, y, w, h));
const disc = (p: Pen, colour: string, x: number, y: number, r: number, squash = 1): void => ((p.fillStyle = colour), p.beginPath(), p.ellipse(x, y, r, r * squash, 0, 0, 7), p.fill());
const shade = (p: Pen, stops: readonly (readonly [number, string])[], x: number, y: number, w: number, h: number): void => {
  const g = p.createLinearGradient(0, y, 0, y + h);
  for (const [t, c] of stops) g.addColorStop(t, c);
  p.fillStyle = g;
  p.fillRect(x, y, w, h);
};
const pick = <T,>(list: readonly T[], i: number, j: number, k = 0): T => list[Math.floor(rnd(i, j, k) * list.length)]!;
const fir = (p: Pen, x: number, y: number, h: number, green: string, snow: string | null): void => {
  for (let k = 0; k < 6; k++) {
    const [top, wide] = [y - h + (k * h) / 6.5, (h * 0.075) * (k + 1.4)];
    for (const [c, up] of [[green, 0], ...(snow ? [[snow, h * 0.035]] : [])] as [string, number][]) {
      p.fillStyle = c;
      p.beginPath();
      p.moveTo(x, top - up);
      p.lineTo(x + wide * (up ? 0.8 : 1), top + h * 0.25 - up * 2);
      p.lineTo(x, top + h * 0.2 - up * 2.4);
      p.lineTo(x - wide * (up ? 0.8 : 1), top + h * 0.25 - up * 2);
      p.fill();
      if (up) (p.fillStyle = green), p.beginPath(), p.moveTo(x, top), p.lineTo(x + wide, top + h * 0.26), p.lineTo(x - wide, top + h * 0.26), p.fill();
    }
  }
};

const DRAWN: Partial<Record<LayerName, (p: Pen) => void>> = {
  /** Behind the windows of the upper floors: office with blind, drapes, net curtain, dark room. */
  panes: (p) => {
    for (let i = 0; i < 4; i++) {
      const [x, y] = [(i % 2) * 256, Math.floor(i / 2) * 256];
      shade(p, [[0, '#59646c'], [0.45, '#39424a'], [1, '#1d2226']], x, y, 256, 256);
      box(p, 'rgba(190,205,214,.22)', x, y, 256, 70 + i * 14);
      if (i === 0) for (let k = 0; k < 13; k++) box(p, k % 2 ? '#c9c6bb' : '#a9a69c', x + 6, y + 6 + k * 9, 244, 7);
      if (i === 1) for (const s of [0, 176]) for (let k = 0; k < 10; k++) box(p, k % 2 ? '#d9d0bd' : '#b9ae98', x + s + k * 8, y, 8, 256);
      if (i === 2) for (let k = 0; k < 32; k++) box(p, `rgba(236,234,226,${0.45 + 0.25 * Math.sin(k * 1.7)})`, x + k * 8, y, 8, 256);
      if (i === 3) box(p, '#6d7478', x + 40, y + 24, 150, 8), box(p, '#22282c', x + 30, y + 150, 90, 106), box(p, '#31383d', x + 150, y + 120, 60, 136);
    }
  },
  books: (p) => {
    box(p, '#3b2a1c', 0, 0, N, N);
    for (let r = 0; r < 5; r++) {
      const foot = 96 + r * 102;
      for (let x = 6, i = 0; x < N - 10; i++) {
        const [w, h] = [8 + rnd(i, r) * 13, 58 + rnd(i, r, 1) * 26];
        box(p, pick(['#8d2a22', '#25405f', '#d9cdb0', '#2d5a41', '#c98a2b', '#5b3458', '#20201f', '#e9e4d6', '#a34a2a', '#3c6f86'], i, r, 2), x, foot - h, w, h);
        box(p, 'rgba(255,240,200,.75)', x + 2, foot - h * 0.8, w - 4, 3);
        box(p, 'rgba(0,0,0,.3)', x + w - 1.5, foot - h, 1.5, h);
        x += w + (rnd(i, r, 3) > 0.93 ? 16 : 0.5);
      }
      box(p, '#6b4a2e', 0, foot, N, 9);
      box(p, 'rgba(0,0,0,.35)', 0, foot + 9, N, 8);
    }
  },
  /** Lit niches with single boxes, bottles and folded things, seen at the back of a sales floor. */
  shelves: (p) => {
    shade(p, [[0, '#e8dcc6'], [1, '#c4b498']], 0, 0, N, N);
    for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) {
      const [x, y] = [i * 128 + 8, r * 128 + 8];
      shade(p, [[0, '#fff3d8'], [0.5, '#d9c6a4'], [1, '#8f7c60']], x, y, 112, 104);
      const kind = Math.floor(rnd(i, r) * 4);
      const c = pick(['#7b2f2a', '#23262c', '#c9a15a', '#e9e2d2', '#54402f', '#6f7f8f', '#a5593a'], i, r, 1);
      if (kind === 0) for (let k = 0; k < 5; k++) box(p, k % 2 ? c : '#efe8da', x + 20, y + 92 - k * 11, 72, 10);
      if (kind === 1) for (let k = 0; k < 4; k++) box(p, c, x + 14 + k * 24, y + 54, 14, 48), box(p, '#d8b566', x + 17 + k * 24, y + 42, 8, 12);
      if (kind === 2) box(p, c, x + 28, y + 52, 58, 50), (p.strokeStyle = c), (p.lineWidth = 5), p.beginPath(), p.arc(x + 57, y + 52, 18, Math.PI, 0), p.stroke();
      if (kind === 3) box(p, c, x + 18, y + 66, 44, 36), box(p, '#efe8da', x + 56, y + 76, 38, 26), box(p, '#d8b566', x + 37, y + 66, 5, 36);
      box(p, '#a08a66', x - 4, y + 104, 120, 6);
    }
  },
  /** Painted backdrops: winter hills, a small town at night, a concert hall, a bakery's wall. */
  scenes: (p) => {
    const at = (i: number, what: () => void): void => {
      p.save();
      p.translate((i % 2) * 256, Math.floor(i / 2) * 256);
      p.beginPath();
      p.rect(0, 0, 256, 256);
      p.clip();
      what();
      p.restore();
    };
    at(0, () => {
      shade(p, [[0, '#29467a'], [0.55, '#7fa6d6'], [1, '#e7d8d6']], 0, 0, 256, 256);
      for (let i = 0; i < 60; i++) disc(p, 'rgba(255,255,255,.8)', rnd(i, 1) * 256, rnd(i, 2) * 120, 0.6 + rnd(i, 3));
      for (const [y, c, a] of [[150, '#b9cbe6', 22], [178, '#d6e0f0', 16], [205, '#f1f4fa', 12]] as const) {
        p.fillStyle = c;
        p.beginPath();
        p.moveTo(0, 256);
        for (let x = 0; x <= 256; x += 8) p.lineTo(x, y - a * Math.sin(x * 0.024 + y) - a * 0.4 * Math.sin(x * 0.07));
        p.lineTo(256, 256);
        p.fill();
      }
      for (let i = 0; i < 15; i++) fir(p, 6 + i * 18 + rnd(i, 4) * 8, 212 + rnd(i, 5) * 30, 44 + rnd(i, 6) * 46, pick(['#234a3a', '#2f5a48', '#1f3f38'], i, 7), '#f3f6fb');
    });
    at(1, () => {
      shade(p, [[0, '#0e1a3c'], [0.7, '#2d3f78'], [1, '#6a5a86']], 0, 0, 256, 256);
      for (let i = 0; i < 90; i++) disc(p, 'rgba(255,250,220,.9)', rnd(i, 8) * 256, rnd(i, 9) * 150, 0.5 + rnd(i, 10) * 1.1);
      disc(p, '#fdf3cf', 196, 46, 17);
      disc(p, '#14234b', 188, 41, 15);
      for (let i = 0; i < 9; i++) {
        const [x, w, h] = [i * 30 - 4, 32, 66 + rnd(i, 11) * 54];
        box(p, pick(['#7b4a3a', '#a8753f', '#54627c', '#8a5a5a', '#c08f58'], i, 12), x, 236 - h, w, h);
        p.fillStyle = '#eef2fa';
        p.beginPath(), p.moveTo(x - 3, 237 - h), p.lineTo(x + w / 2, 208 - h), p.lineTo(x + w + 3, 237 - h), p.fill();
        for (let k = 0; k < Math.floor(h / 24); k++) for (const s of [6, 19]) box(p, rnd(i, k, s) > 0.25 ? '#ffd985' : '#3a3340', x + s, 246 - h + k * 24, 7, 11);
      }
      box(p, '#f3f6fc', 0, 232, 256, 24);
    });
    at(2, () => {
      shade(p, [[0, '#5a1420'], [1, '#8f2430']], 0, 0, 256, 256);
      for (let i = 0; i < 26; i++) box(p, `rgba(20,0,6,${0.12 + 0.3 * Math.abs(Math.sin(i * 1.3))})`, i * 10, 0, 6, 256);
      p.fillStyle = '#d9a94a';
      for (let i = 0; i < 6; i++) p.beginPath(), p.arc(21 + i * 43, 20, 23, 0, Math.PI), p.fill();
      p.fillStyle = '#7a1c28';
      for (let i = 0; i < 6; i++) p.beginPath(), p.arc(21 + i * 43, 14, 21, 0, Math.PI), p.fill();
    });
    at(3, () => {
      shade(p, [[0, '#f0d9ae'], [1, '#e3bf8a']], 0, 0, 256, 256);
      for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) if ((i + j) % 2) box(p, 'rgba(255,255,255,.35)', i * 29, 142 + j * 13, 29, 13);
      for (const y of [48, 96]) {
        for (let i = 0; i < 9; i++) disc(p, pick(['#b5702c', '#8f4f1e', '#d39a50', '#6b3a18'], i, y), 18 + i * 27, y - 9, 12, 0.7), box(p, 'rgba(255,240,210,.6)', 11 + i * 27, y - 15, 13, 2.5);
        box(p, '#8a5a30', 0, y, 256, 7);
        box(p, 'rgba(60,30,10,.3)', 0, y + 7, 256, 5);
      }
      box(p, '#8a5a30', 0, 138, 256, 5);
    });
  },
  /** Trays from above: pralines, tarts, biscuits. */
  sweets: (p) => {
    box(p, '#f4ead8', 0, 0, N, N);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const [x, y] = [32 + i * 64, 32 + j * 64];
      const row = Math.floor(j / 2);
      disc(p, 'rgba(80,50,20,.35)', x + 3, y + 5, 25);
      disc(p, ['#4a2412', '#d9a04a', '#7a3a1c', '#e9d3b0'][row]!, x, y, 24);
      disc(p, ['#6b3a20', '#b3262c', '#f3e6d0', '#c98a4a'][row]!, x - 1, y - 2, 15);
      disc(p, pick(['#f6efe0', '#d43a40', '#8fae4a', '#3a1a0c'], i, j), x - 1, y - 3, 6);
      p.strokeStyle = 'rgba(255,255,255,.4)';
      p.lineWidth = 2;
      p.beginPath(), p.arc(x, y, 20, 3.6, 5), p.stroke();
    }
  },
};

function pictures(): THREE.DataArrayTexture {
  const data = new Uint8Array(N * N * 4 * LAYERS.length);
  LAYERS.forEach((name, l) => {
    const f = FIELD[name];
    const from = l * N * N * 4;
    if (f) {
      for (let j = 0, o = from; j < N; j++) for (let i = 0; i < N; i++, o += 4) {
        const c = f((i + 0.5) / N, (j + 0.5) / N);
        for (let k = 0; k < 3; k++) data[o + k] = Math.min(255, Math.max(0, c[k]!));
        data[o + 3] = clamp(c[3]) * 255;
      }
    } else if (DRAWN[name]) {
      const c = document.createElement('canvas');
      c.width = c.height = N;
      const p = c.getContext('2d', { willReadFrequently: true })!;
      DRAWN[name]!(p);
      const px = p.getImageData(0, 0, N, N).data;
      for (let j = 0, o = from; j < N; j++) for (let i = 0; i < N; i++, o += 4) {
        const q = ((N - 1 - j) * N + i) * 4;
        data[o] = px[q]!, data[o + 1] = px[q + 1]!, data[o + 2] = px[q + 2]!, data[o + 3] = 128;
      }
    } else data.fill(255, from, from + N * N * 4);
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

// ---------------------------------------------------------------- letters
const SIGN = { w: 512, h: 64, across: 4, rows: 40 };
/** Plain lettering in a few common faces, never a house's own. */
const FACES = ['400 40px Georgia, "Times New Roman", serif', '600 36px "Helvetica Neue", Arial, sans-serif', 'italic 400 42px Georgia, serif', '300 38px "Helvetica Neue", Arial, sans-serif', '700 38px "Palatino Linotype", Palatino, serif'];
const words: string[] = [];
/** Place of a word in the picture of letters, and its width against its height. All words must be asked for before the material is made. */
export function word(text: string): { rect: number[]; wide: number } {
  let i = words.indexOf(text);
  if (i < 0) i = words.push(text) - 1;
  const [x, y] = [i % SIGN.across, Math.floor(i / SIGN.across)];
  const half = Math.min(0.5, Math.max(0.12, (text.length * 27 + 26) / 2 / SIGN.w));
  return { rect: [(x + 0.5 - half) / SIGN.across, 1 - (y + 0.97) / SIGN.rows, (x + 0.5 + half) / SIGN.across, 1 - (y + 0.03) / SIGN.rows], wide: (half * 2 * SIGN.w) / SIGN.h };
}
function letters(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = SIGN.w * SIGN.across;
  c.height = SIGN.h * SIGN.rows;
  const p = c.getContext('2d')!;
  p.fillStyle = '#000';
  p.fillRect(0, 0, c.width, c.height);
  p.fillStyle = '#fff';
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  words.forEach((text, i) => {
    p.font = FACES[i % FACES.length]!;
    p.fillText(text, (i % SIGN.across + 0.5) * SIGN.w, (Math.floor(i / SIGN.across) + 0.52) * SIGN.h, Math.min(SIGN.w - 12, text.length * 27 + 14));
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

/** Seconds since the start, for what moves. */
export const clock = { value: 0 };

export interface Looks {
  /** Things that stand. */
  still: THREE.MeshStandardMaterial;
  /** Things built with `swing` or `round`. */
  moving: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  /** Jets, sheets and foam of the fountain (fountain.ts, `buildWater`). */
  water: THREE.MeshStandardMaterial;
  /** As `still`, with another picture of letters; the same shader program. */
  lettered: (picture: THREE.Texture) => THREE.MeshStandardMaterial;
}
let made: Looks | null = null;

/** `night`: 0 = day … 1 = night, the world's own value. Call it when every word is known. */
export function looks(night: { value: number }): Looks {
  if (made) return made;
  const all = { uNight: night, uClock: clock, uPictures: { value: pictures() }, uLetters: { value: letters() as THREE.Texture } };
  const make = (moves: boolean, own = all): THREE.MeshStandardMaterial => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    m.name = moves ? 'boulevard moving' : 'boulevard';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, own);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 aAt; attribute float aGlow; varying vec3 vAt; varying float vGlow;
${moves ? `attribute vec4 aPivot; attribute vec4 aSwing; attribute vec4 aRound; uniform float uClock;
vec3 turnBy(vec3 v, vec3 axis, float a) { float c = cos(a); return v * c + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1. - c); }` : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvAt = aAt; vGlow = aGlow;${moves ? `
{ float a = length(aSwing.xyz);
  if (a > 0.) transformed = aPivot.xyz + turnBy(transformed - aPivot.xyz, aSwing.xyz / a, a * sin(uClock * aPivot.w + aSwing.w));
  float t = uClock * aRound.z + floor(aRound.w / 4.) / 64. * 6.2831853, bob = mod(aRound.w, 4.);
  if (aRound.z != 0.) { vec3 mid = vec3(aRound.x, 0., aRound.y); transformed = mid + turnBy(transformed - mid, vec3(0., 1., 0.), uClock * aRound.z); }
  transformed.y += bob * sin(t * 3. + aRound.w); }` : ''}`);
      if (moves) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
{ float a = length(aSwing.xyz); if (a > 0.) objectNormal = turnBy(objectNormal, aSwing.xyz / a, a * sin(uClock * aPivot.w + aSwing.w));
  if (aRound.z != 0.) objectNormal = turnBy(objectNormal, vec3(0., 1., 0.), uClock * aRound.z); }`);
      const [fur, sign] = [LAYERS.indexOf('fur'), LAYERS.indexOf('signs')];
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray uPictures; uniform sampler2D uLetters; uniform float uNight; varying vec3 vAt; varying float vGlow;')
        .replace('#include <map_fragment>', `float layer = floor(vAt.z + .5); vec4 stone = texture(uPictures, vec3(vAt.xy, layer));
bool isFur = layer == ${fur}.; if (layer == ${sign}.) { if (texture2D(uLetters, vAt.xy).r < .42) discard; stone = vec4(1., 1., 1., .5); }
diffuseColor.rgb *= stone.rgb;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec3 r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1);
  vec3 lean = sign(det) * (dFdx(stone.a) * r1 + dFdy(stone.a) * r2) * (isFur ? .012 : .02);
  normal = normalize(abs(det) * normal - lean); }
// pile catches the light at its edge
if (isFur) diffuseColor.rgb *= 1. + .9 * pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.2);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .12, clamp(-vGlow, 0., 1.));')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1., .8, .56) * max(vGlow, 0.) * (.24 + .76 * uNight);');
    };
    m.customProgramCacheKey = () => (moves ? 'boulevard moving' : 'boulevard');
    return m;
  };
  const glass = new THREE.MeshStandardMaterial({ color: 0x0c1416, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.13, depthWrite: false });
  glass.name = 'boulevard glass';
  const water = new THREE.MeshStandardMaterial({ color: 0xeaf4fa, roughness: 0.25, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  water.name = 'boulevard water';
  water.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uClock: clock, uNight: night });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aAt; attribute float aGlow; varying vec3 vAt; varying float vThick;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = aAt; vThick = aGlow;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform float uClock; uniform float uNight; varying vec3 vAt; varying float vThick;
float hash2(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash2(i), hash2(i + vec2(1., 0.)), f.x), mix(hash2(i + vec2(0., 1.)), hash2(i + vec2(1., 1.)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `float u = vAt.x, kind = floor(vAt.z + .5), a;
if (kind < .5) { // a jet: strands at first, drops at the end
  float t = sqrt(u) * 9. - uClock * 5.5;
  float strand = soft(vec2(vAt.y * 46., t * .7)), drop = soft(vec2(vAt.y * 74., t * 3.4));
  a = mix(smoothstep(.2, .75, strand), smoothstep(.5, .78, drop), smoothstep(.12, .8, u)); a *= 1. - .35 * u; }
else if (kind < 1.5) { // foam, thinner outwards
  float n = soft(vec2(vAt.y * 2.2, u * 7. - uClock * 1.6)) * .6 + soft(vec2(vAt.y * 6., u * 19. - uClock * 2.6)) * .4;
  a = smoothstep(.3 + .4 * u, .75 + .2 * u, n) * (1. - smoothstep(.72, 1., u)); }
else a = smoothstep(.3, .85, soft(vec2(vAt.y * 9., u * 2.6 - uClock * 2.4)) * .7 + soft(vec2(vAt.y * 26., u * 7. - uClock * 5.)) * .45);
diffuseColor.a = a * vThick;`)
      // the lamps in the basin at night
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1., .86, .62) * .5 * uNight;');
  };
  water.customProgramCacheKey = () => 'boulevard water';
  return (made = { still: make(false), moving: make(true), glass, water, lettered: (picture) => make(false, { ...all, uLetters: { value: picture } }) });
}
