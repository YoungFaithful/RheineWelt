// What is printed and sewn: one sheet with the motifs of all flags and banners. The band is named nowhere: plain shapes
// and names of districts, in block letters of our own.
// Only a private build (VITE_NAMES=real) on a machine that has the drawings shows the band's own marks in their place:
// `private/concert/` of the region, kept out of git. Without the folder, and in every other build, it is the shapes.
import hall from '@region/content/concert/hall.json';
import { clubName } from './names';
import { random } from './plan';
import { dataUrl } from '../../../core/base';

export interface Marks {
  skull: HTMLImageElement;
  eagle: HTMLImageElement;
  word: HTMLImageElement;
}

// the test is written out so that no other build contains the files
const FILES: Record<string, string> = import.meta.env.VITE_NAMES === 'real' ? import.meta.glob<string>('@region/private/concert/*.svg', { query: '?raw', import: 'default', eager: true }) : {};
const file = (name: string): string | undefined => Object.entries(FILES).find(([path]) => path.endsWith(`/${name}.svg`))?.[1];

const picture = async (svg: string, colour?: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(colour ? svg.replaceAll('#fff', colour) : svg)}`;
  await image.decode();
  return image;
};
async function open(): Promise<Marks | null> {
  const [skull, eagle, word] = ['skull', 'eagle', 'word'].map(file);
  if (!skull || !eagle || !word) return null;
  const [s, e, w] = await Promise.all([picture(skull), picture(eagle, '#f2ede2'), picture(word, '#f2ede2')]);
  return { skull: s, eagle: e, word: w };
}
let marks: Promise<Marks | null> | null = null;
export const loadMarks = (): Promise<Marks | null> => (marks ??= open());

/** An image as large as fits into a box, in its middle. */
export function fit(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number): void {
  const k = Math.min(w / image.width, h / image.height);
  ctx.drawImage(image, x + (w - image.width * k) / 2, y + (h - image.height * k) / 2, image.width * k, image.height * k);
}

/** The typeface of the interface, fetched here under a name of its own: the page may not have declared it yet at this point. */
const FACE = 'Concert Cloth';
let face: Promise<void> | null = null;
export const loadFace = (): Promise<void> =>
  (face ??= new FontFace(FACE, `url(${dataUrl('/fonts/barlow-semi-condensed-latin-600-normal.woff2')}) format('woff2')`, { weight: '600 900' }).load().then((f) => void document.fonts.add(f), (e) => console.warn('concert: typeface', e)));

export function letters(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, colour: string): void {
  let size = h * 1.25;
  const set = (): void => void (ctx.font = `900 ${size}px '${FACE}', 'Arial Narrow', sans-serif`);
  set();
  size *= Math.min(1, w / ctx.measureText(text).width);
  set();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = ctx.strokeStyle = colour;
  ctx.lineWidth = size * 0.035;
  ctx.fillText(text, x + w / 2, y + h / 2 + size * 0.355);
  ctx.strokeText(text, x + w / 2, y + h / 2 + size * 0.355);
}

const [BLACK, RED, WHITE] = ['#100f10', '#b3130f', '#ece6da'];
const [COLUMNS, ROWS, WIDE, HIGH] = [4, 4, 768, 512];
/** So many bands from corner to corner. */
function slant(ctx: CanvasRenderingContext2D, colour: string, bands: number): void {
  const wide = bands > 1 ? 130 : 230;
  ctx.fillStyle = colour;
  for (let i = 0; i < bands; i++) {
    const x = WIDE / 2 + (i - (bands - 1) / 2) * wide * 2.1;
    ctx.beginPath();
    for (const [px, py] of [[x + HIGH / 2 - wide / 2, 0], [x + HIGH / 2 + wide / 2, 0], [x - HIGH / 2 + wide / 2, HIGH], [x - HIGH / 2 - wide / 2, HIGH]] as const) ctx.lineTo(px, py);
    ctx.fill();
  }
}
function checks(ctx: CanvasRenderingContext2D): void {
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = (i + Math.floor(i / 6)) % 2 ? WHITE : RED;
    ctx.fillRect((i % 6) * (WIDE / 6), Math.floor(i / 6) * (HIGH / 4), WIDE / 6 + 1, HIGH / 4 + 1);
  }
}
export const MOTIFS = ['band-1', 'band-2', 'band-3', 'band-4', 'town', 'club', 'stripes', 'halves', 'fans-0', 'fans-1', 'fans-2', 'fans-3', 'fans-4', 'fans-5', 'plain-red', 'plain-black'] as const;

/** Where a motif lies on the sheet: u, v of its upper left corner, and its size. */
export function place(motif: string): [number, number, number, number] {
  const i = Math.max(0, MOTIFS.indexOf(motif as (typeof MOTIFS)[number]));
  const [ex, ey] = [3 / (COLUMNS * WIDE), 3 / (ROWS * HIGH)];
  return [(i % COLUMNS) / COLUMNS + ex, Math.floor(i / COLUMNS) / ROWS + ey, 1 / COLUMNS - 2 * ex, 1 / ROWS - 2 * ey];
}

export async function sheet(): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [COLUMNS * WIDE, ROWS * HIGH];
  const ctx = canvas.getContext('2d')!;
  const [m] = await Promise.all([loadMarks(), loadFace()]);
  const next = random(31);
  const [w, h] = [WIDE, HIGH];
  const fill = (c: string, x = 0, y = 0, dx = w, dy = h): void => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, dx, dy);
  };
  MOTIFS.forEach((motif, i) => {
    ctx.save();
    ctx.translate((i % COLUMNS) * w, Math.floor(i / COLUMNS) * h);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    if (motif === 'band-1') fill(BLACK), m ? fit(ctx, m.skull, 60, 22, w - 120, h - 44) : letters(ctx, hall.fans[3]!, 50, 60, w - 100, h - 120, WHITE);
    else if (motif === 'band-2') fill(RED), m ? fit(ctx, m.eagle, 60, 28, w - 120, h - 56) : slant(ctx, WHITE, 3);
    else if (motif === 'band-3') fill(BLACK), m ? fit(ctx, m.eagle, 60, 28, w - 120, h - 56) : slant(ctx, '#d3241e', 1);
    else if (motif === 'band-4') m ? (fill(BLACK), fill(RED, 0, h / 2), fit(ctx, m.word, 36, h * 0.3, w - 72, h * 0.4)) : checks(ctx);
    else if (motif === 'town' && !m) fill(WHITE), fill(RED, 0, 0, w, h * 0.16), fill(RED, 0, h * 0.84, w, h * 0.16), letters(ctx, hall.fans[4]!, 44, h * 0.25, w - 88, h * 0.5, RED);
    else if (motif === 'town') fill(WHITE), fill(RED, 0, h / 2), letters(ctx, 'DÜSSELDORF', 40, 40, w - 80, h / 2 - 70, RED), letters(ctx, 'AM RHEIN', 40, h / 2 + 30, w - 80, h / 2 - 70, WHITE);
    else if (motif === 'club') fill(RED), fill(WHITE, 0, h * 0.28, w, h * 0.44), letters(ctx, clubName(), 40, h * 0.31, w - 80, h * 0.38, RED);
    else if (motif === 'stripes') for (let k = 0; k < 7; k++) fill(k % 2 ? WHITE : RED, 0, (k * h) / 7, w, h / 7 + 1);
    else if (motif === 'halves') fill(RED), fill(WHITE, 0, h / 2);
    else if (motif.startsWith('fans')) {
      const k = Number(motif.slice(5));
      const [ground, ink] = [[BLACK, WHITE], [RED, WHITE], [WHITE, RED], [BLACK, '#d3241e'], [WHITE, BLACK], [RED, BLACK]][k]!;
      fill(ground!);
      if (k % 2 && m) fit(ctx, m.eagle, 0, 34, w, h * 0.5), letters(ctx, hall.fans[k]!, 40, h * 0.62, w - 80, h * 0.3, ink!);
      else letters(ctx, hall.fans[k]!, 34, h * 0.12, w - 68, h * 0.76, ink!);
    } else fill(motif === 'plain-red' ? RED : BLACK);
    // weave, seams and creases from being folded
    ctx.globalAlpha = 0.1;
    for (let y = 0; y < h; y += 3) fill('#000', 0, y, w, 1);
    ctx.globalAlpha = 0.13;
    for (const x of [w * 0.25, w * 0.5, w * 0.75]) fill('#000', x, 0, 3, h), fill('#fff', x + 3, 0, 2, h);
    for (const y of [h / 3, (h * 2) / 3]) fill('#000', 0, y, w, 3), fill('#fff', 0, y + 3, w, 2);
    ctx.globalAlpha = 0.35;
    fill('#000', 0, 0, w, 5), fill('#000', 0, h - 5, w, 5), fill('#000', w - 6, 0, 6, h);
    ctx.globalAlpha = 0.05;
    for (let k = 0; k < 60; k++) fill('#000', next() * w, next() * h, 20 + next() * 90, 10 + next() * 50);
    ctx.restore();
  });
  return canvas;
}
