// The pictures of the graffiti, drawn here with a few strokes per letter: made-up words, the local club and slogans
// (graffiti-words.ts). One picture for all, with two channels (how much paint; outline or fill), so the colours come from each copy (place-graffiti.ts).
import * as THREE from 'three';
import type { LayerItem, LayerModel } from './layer';
import { words } from './graffiti-words';
import { BIG, CELLS, CLUB, CLUB_TAGS, ROLLER, SHEET, SLOGANS, STACKED, STICKERS, TAGS as TAG_CELLS, type Graffito } from './place-graffiti';

type Stroke = readonly number[];
/** Letters as strokes in a box 1 wide and 1 high, y down. */
const LETTERS: Readonly<Record<string, readonly Stroke[]>> = {
  A: [[0.05, 1, 0.45, 0, 0.9, 1], [0.2, 0.65, 0.78, 0.62]], B: [[0.1, 0, 0.1, 1], [0.1, 0.03, 0.75, 0.2, 0.15, 0.48, 0.9, 0.75, 0.1, 0.98]],
  D: [[0.1, 0, 0.12, 1], [0.1, 0.02, 0.95, 0.45, 0.12, 0.98]], E: [[0.85, 0.05, 0.12, 0.02, 0.12, 0.98, 0.9, 0.95], [0.12, 0.5, 0.72, 0.46]],
  F: [[0.9, 0.04, 0.12, 0.02, 0.14, 1], [0.12, 0.48, 0.7, 0.44]], G: [[0.88, 0.18, 0.5, 0, 0.06, 0.5, 0.5, 1, 0.9, 0.8, 0.88, 0.55, 0.55, 0.55]],
  I: [[0.5, 0, 0.45, 1]], K: [[0.12, 0, 0.12, 1], [0.88, 0, 0.14, 0.55, 0.92, 1]], L: [[0.15, 0, 0.12, 0.96, 0.88, 0.98]],
  M: [[0.03, 1, 0.14, 0, 0.5, 0.6, 0.86, 0, 0.97, 1]], N: [[0.08, 1, 0.1, 0.02, 0.85, 0.97, 0.9, 0]], O: [[0.5, 0, 0.05, 0.5, 0.5, 1, 0.95, 0.5, 0.5, 0]],
  P: [[0.12, 1, 0.12, 0.02, 0.95, 0.25, 0.14, 0.55]], Q: [[0.5, 0, 0.05, 0.5, 0.5, 1, 0.95, 0.5, 0.5, 0], [0.55, 0.65, 0.98, 1.08]], R: [[0.12, 1, 0.12, 0.02, 0.92, 0.25, 0.16, 0.52, 0.92, 1]],
  S: [[0.88, 0.14, 0.45, 0, 0.1, 0.27, 0.85, 0.7, 0.5, 1, 0.08, 0.84]], T: [[0.02, 0.05, 0.98, 0.02], [0.5, 0.04, 0.48, 1]], U: [[0.08, 0, 0.12, 0.75, 0.5, 1, 0.88, 0.75, 0.92, 0]],
  W: [[0.02, 0, 0.24, 1, 0.5, 0.35, 0.76, 1, 0.98, 0]], X: [[0.06, 0, 0.92, 1], [0.9, 0, 0.08, 1]], Z: [[0.08, 0.04, 0.9, 0.04, 0.1, 0.96, 0.95, 0.96]],
  C: [[0.9, 0.16, 0.5, 0, 0.06, 0.5, 0.5, 1, 0.92, 0.84]], H: [[0.1, 0, 0.12, 1], [0.88, 0, 0.86, 1], [0.12, 0.52, 0.86, 0.48]],
  1: [[0.25, 0.25, 0.55, 0, 0.52, 1]], 5: [[0.85, 0.03, 0.2, 0.02, 0.15, 0.45, 0.9, 0.5, 0.75, 1, 0.08, 0.92]],
  8: [[0.5, 0.48, 0.05, 0.25, 0.5, 0, 0.95, 0.25, 0.5, 0.48, 0.02, 0.75, 0.5, 1, 0.98, 0.75, 0.5, 0.48]], 9: [[0.86, 0.3, 0.45, 0.58, 0.08, 0.28, 0.45, 0, 0.88, 0.25, 0.8, 0.7, 0.45, 1]],
  '!': [[0.5, 0, 0.46, 0.68], [0.45, 0.93, 0.46, 0.98]], ' ': [],
};
/** Can this be written with the letters there are? */
export const canWrite = (text: string): boolean => [...text].every((c) => c === '/' || c === 'Ö' || c in LETTERS);
const THROWS = ['BLUBB', 'MÖPS', 'MOPED', 'QUARX'];
const TAGS = ['ZWIBL', 'SOFA', 'NUDEL', 'PUDL', 'BRÖSL', 'KRAPF', 'TOAST', 'SENF', 'DÖSI', 'WOMBL', 'KLOPS', 'PFUI'];

/** A list of numbers 0..1, always the same. */
function dice(seed: number): () => number {
  let s = seed * 7919 + 13;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

type Pen = CanvasRenderingContext2D;
/** Paint red = there is paint, green = it is fill. */
const FILL = '#ffff00';
const LINE = '#ff0000';

/** One stroke through its points; `round` bends the corners as a quick hand does. */
function stroke(g: Pen, s: Stroke, at: (u: number, v: number) => [number, number], round: boolean): void {
  const p: [number, number][] = [];
  for (let i = 0; i < s.length; i += 2) p.push(at(s[i]!, s[i + 1]!));
  g.beginPath();
  g.moveTo(...p[0]!);
  if (!round || p.length < 3) for (const q of p.slice(1)) g.lineTo(...q);
  else {
    for (let i = 1; i + 1 < p.length; i++) {
      const last = i + 2 === p.length;
      const [a, b] = [p[i]!, p[i + 1]!];
      g.quadraticCurveTo(a[0], a[1], last ? b[0] : (a[0] + b[0]) / 2, last ? b[1] : (a[1] + b[1]) / 2);
    }
  }
  g.stroke();
}

interface Glyph {
  strokes: readonly Stroke[];
  dots: boolean;
  at(u: number, v: number): [number, number];
}
function glyphs(word: string, [x, y, w, h]: readonly number[], pad: number, r: () => number, lap: number): Glyph[] {
  const n = word.length;
  const step = (w! - 2 * pad) / n;
  return [...word].map((c, i) => {
    const [turn, up, tall] = [(r() - 0.5) * 0.22, (r() - 0.5) * h! * 0.08, h! - 2 * pad - (c === 'Ö' ? h! * 0.1 : 0)];
    const [cx, cy] = [x! + pad + step * (i + 0.5), y! + h! / 2 + up + (c === 'Ö' ? h! * 0.05 : 0)];
    return {
      strokes: LETTERS[c === 'Ö' ? 'O' : c]!, dots: c === 'Ö',
      at: (u, v) => {
        const [a, b] = [(u - 0.5) * step * lap, (v - 0.5) * tall];
        return [cx + a * Math.cos(turn) - b * Math.sin(turn) - b * 0.1, cy + a * Math.sin(turn) + b * Math.cos(turn)];
      },
    };
  });
}

/** The lines of a text, one box below the other. */
function lines(text: string, [x, y, w, h]: readonly number[]): [string, number[]][] {
  const list = text.split('/');
  return list.map((t, i) => [t, [x!, y! + (h! / list.length) * i, w!, h! / list.length]]);
}

/** Fat round letters: outline, fill, a few lights. `fat` = 1 for one line of large letters. */
function throwUp(g: Pen, text: string, box: readonly number[], seed: number, fat = 1): void {
  const r = dice(seed);
  const list = lines(text, box).flatMap(([word, at]) => glyphs(word, at, 44 * fat, r, 0.72));
  const pass = (l: Glyph, colour: string, width: number): void => {
    g.strokeStyle = g.fillStyle = colour;
    g.lineWidth = width * fat;
    for (const s of l.strokes) stroke(g, s, l.at, true);
    if (l.dots) for (const u of [0.2, 0.8]) { g.beginPath(); g.arc(...l.at(u, -0.2), width * 0.3, 0, 7); g.fill(); }
  };
  for (const l of list) pass(l, LINE, 60);
  // every letter lies over the one before it
  for (const l of list) {
    pass(l, LINE, 54);
    pass(l, FILL, 38);
    g.strokeStyle = LINE;
    g.lineWidth = 3;
    const [a, b] = [l.at(0.1 + 0.2 * r(), 0.12), l.at(0.5, 0.04)];
    g.beginPath();
    g.moveTo(...a);
    g.lineTo(...b);
    g.stroke();
  }
  drips(g, box, r, 5);
}

/** One line, quickly, with a dash under it. */
function tag(g: Pen, word: string, box: readonly number[], seed: number): void {
  const r = dice(seed);
  const [x, y, w, h] = box as [number, number, number, number];
  g.strokeStyle = g.fillStyle = FILL;
  g.lineWidth = 6 + 3 * r();
  for (const l of glyphs(word, [x, y - 6, w, h], 24, r, 0.98)) {
    for (const s of l.strokes) stroke(g, s, l.at, r() < 0.6);
    if (l.dots) for (const u of [0.3, 0.7]) { g.beginPath(); g.arc(...l.at(u, -0.24), 5, 0, 7); g.fill(); }
  }
  const under = r();
  g.lineWidth *= 0.8;
  if (under < 0.7) {
    g.beginPath();
    g.moveTo(x + 26, y + h - 14 - 6 * r());
    g.quadraticCurveTo(x + w / 2, y + h - 22, x + w - 22 - 30 * r(), y + h - 13);
    if (under < 0.35) g.lineTo(x + w - 60, y + h - 6);
    g.stroke();
  } else for (const k of [0, 1, 2]) { g.beginPath(); g.arc(x + w - 24, y + 28 + k * 16, 3.5, 0, 7); g.fill(); }
  drips(g, box, r, 2);
}

/** How somebody writes: width of the line in pixels, share of round corners, how far the letters lean, a line under it. */
interface Hand {
  pen: number;
  round: number;
  lean: number;
  under?: boolean;
}
const HANDS: readonly Hand[] = [{ pen: 11, round: 0.25, lean: 0 }, { pen: 7, round: 0.9, lean: 0.25, under: true }, { pen: 15, round: 0, lean: -0.06 }, { pen: 9, round: 0.55, lean: 0.1 }];

/** Words to be read: plain letters, one can, one go. */
function slogan(g: Pen, text: string, box: readonly number[], seed: number, hand: Hand): void {
  const r = dice(seed);
  const [x, y, w, h] = box as [number, number, number, number];
  g.strokeStyle = g.fillStyle = FILL;
  g.lineWidth = hand.pen;
  for (const [word, at] of lines(text, [x, y + 4, w, h - (hand.under ? 22 : 8)])) {
    const mid = at[1]! + at[3]! / 2;
    for (const l of glyphs(word, at, 14, r, 0.8)) for (const s of l.strokes) stroke(g, s, (u, v) => { const [a, b] = l.at(u, v); return [a - (b - mid) * hand.lean, b]; }, r() < hand.round);
  }
  if (hand.under) { g.beginPath(); g.moveTo(x + 24, y + h - 14); g.quadraticCurveTo(x + w / 2, y + h - 22, x + w - 30, y + h - 12); g.stroke(); }
  drips(g, box, r, 3);
}

/** Paint that ran down from where there was too much. */
function drips(g: Pen, [x, y, w, h]: readonly number[], r: () => number, n: number): void {
  g.strokeStyle = LINE;
  g.lineWidth = 3;
  for (let i = 0; i < n; i++) {
    const [px, py] = [x! + w! * (0.18 + 0.64 * r()), y! + h! * (0.62 + 0.12 * r())];
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(px + 1, Math.min(y! + h! - 4, py + h! * (0.12 + 0.2 * r())));
    g.stroke();
  }
}

function roller(g: Pen, [x, y, w, h]: readonly number[]): void {
  const r = dice(5);
  g.fillStyle = FILL;
  for (let i = 0; i < 6; i++) g.fillRect(x! + 5 + 9 * r(), y! + 6 + ((h! - 34) * i) / 5, w! - 24 + 9 * r(), 23);
}

function sticker(g: Pen, [x, y, w, h]: readonly number[], n: number): void {
  const [cx, cy] = [x! + w! / 2, y! + h! / 2];
  g.fillStyle = FILL;
  g.beginPath();
  if (n % 2) g.arc(cx, cy, 54, 0, 7);
  else g.roundRect(x! + 8, y! + 20, w! - 16, h! - 40, 8);
  g.fill();
  g.strokeStyle = g.fillStyle = LINE;
  g.lineWidth = 7;
  if (n === 0) for (const l of glyphs('UFF', [x! + 12, y! + 26, w! - 24, h! - 52], 10, dice(3), 0.8)) for (const s of l.strokes) stroke(g, s, l.at, false);
  else if (n === 1) { // a grumpy face
    for (const s of [-1, 1]) { g.beginPath(); g.arc(cx + s * 19, cy - 12, 6, 0, 7); g.fill(); }
    g.beginPath();
    g.arc(cx, cy + 34, 22, 3.6, 5.8);
    g.stroke();
  } else if (n === 2) for (const l of glyphs('NÖ', [x! + 12, y! + 26, w! - 24, h! - 52], 12, dice(8), 0.75)) {
    for (const s of l.strokes) stroke(g, s, l.at, false);
    if (l.dots) for (const u of [0.25, 0.75]) { g.beginPath(); g.arc(...l.at(u, -0.24), 4, 0, 7); g.fill(); }
  } else for (const k of [0, 1, 2]) { g.beginPath(); g.moveTo(cx - 28, cy - 18 + k * 18); g.lineTo(cx + 28, cy - 24 + k * 18); g.stroke(); }
}

export function graffitiSheet(anisotropy: number): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  const [W, H] = SHEET;
  [canvas.width, canvas.height] = SHEET;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.lineCap = g.lineJoin = 'round';
  const say = words();
  const wide = [say.plain[0]!, say.named, say.plain[1]!];
  const two = [say.plain[2]!, say.stacked];
  for (const [i, box] of CELLS.entries()) {
    g.save();
    g.beginPath();
    g.rect(box[0] + 2, box[1] + 2, box[2] - 4, box[3] - 4);
    g.clip();
    if (i >= STACKED) slogan(g, two[i - STACKED]!, box, i + 60, HANDS[i - STACKED + 2]!);
    else if (i >= SLOGANS) slogan(g, wide[i - SLOGANS]!, box, i + 60, HANDS[i - SLOGANS]!);
    else if (i >= CLUB_TAGS) slogan(g, i === CLUB_TAGS + 3 ? say.long : say.short, box, i + 60, HANDS[i - CLUB_TAGS]!);
    else if (i >= CLUB) i === CLUB ? throwUp(g, say.short, box, i) : throwUp(g, say.long, box, i, 0.5);
    else if (i >= STICKERS) sticker(g, box, i - STICKERS);
    else if (i === ROLLER) roller(g, box);
    else if (i >= TAG_CELLS) tag(g, TAGS[i - TAG_CELLS]!, box, i + 20);
    else throwUp(g, THROWS[i - BIG]!, box, i + 1);
    g.restore();
  }
  const rgba = g.getImageData(0, 0, W, H).data;
  const data = new Uint8Array(W * H * 2);
  for (let i = 0; i < W * H; i++) {
    data[i * 2] = rgba[i * 4 + 3]!;
    data[i * 2 + 1] = rgba[i * 4 + 1]!;
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGFormat, THREE.UnsignedByteType);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

function material(sheet: THREE.Texture): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  m.name = 'graffiti';
  m.onBeforeCompile = (s) => {
    s.uniforms.uSheet = { value: sheet };
    s.uniforms.uCells = { value: CELLS.map(([x, y, w, h]) => new THREE.Vector4((x + 1) / SHEET[0], (y + 1) / SHEET[1], (w - 2) / SHEET[0], (h - 2) / SHEET[1])) };
    s.vertexShader = s.vertexShader.replace('#include <common>', /* glsl */ `#include <common>
      attribute vec4 iPaint; uniform vec4 uCells[${CELLS.length}]; varying vec2 vSheet; varying vec2 vOn; varying vec3 vFill; varying vec3 vLine; varying float vWorn;
      vec3 paintOf(float c) { vec3 v = vec3(floor(c / 65536.), mod(floor(c / 256.), 256.), mod(c, 256.)) / 255.; return pow(v, vec3(2.2)); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vOn = position.xy + .5; vec4 cell = uCells[int(iPaint.x + .5)]; vSheet = cell.xy + cell.zw * vec2(vOn.x, 1. - vOn.y); vFill = paintOf(iPaint.y); vLine = paintOf(iPaint.z); vWorn = iPaint.w;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uSheet; varying vec2 vSheet; varying vec2 vOn; varying vec3 vFill; varying vec3 vLine; varying float vWorn;')
      .replace('#include <map_fragment>', /* glsl */ `
      vec2 paint = texture2D(uSheet, vSheet).rg;
      // thin spots of the spray, and what rain and sun took
      float grain = fract(sin(dot(floor(vOn * vec2(170., 85.)), vec2(12.9898, 78.233))) * 43758.5453);
      float cloud = .5 + .5 * sin(vOn.x * 17. + 3. * sin(vOn.y * 9. + vWorn * 40.)) * sin(vOn.y * 13. + 2. * sin(vOn.x * 7.));
      diffuseColor.rgb = mix(vLine, vFill, clamp(paint.g / max(paint.r, .01), 0., 1.));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))) + .03, .45 * vWorn);
      diffuseColor.a = paint.r * (.93 - .12 * grain) * (1. - vWorn * (.35 + .45 * cloud));
      if (diffuseColor.a < .02) discard;`);
  };
  m.customProgramCacheKey = () => 'graffiti';
  return m;
}

export function graffitiModels(sheet: THREE.Texture): Map<string, LayerModel> {
  const [geometry, m] = [new THREE.PlaneGeometry(1, 1), material(sheet)];
  geometry.computeBoundingSphere();
  const model = (to: number): LayerModel => ({ levels: [{ parts: [{ geometry, material: m }], to, shadow: 'receive' }], radius: 0.71 });
  return new Map([['big', model(170)], ['tag', model(70)], ['small', model(18)]]);
}
/** Per copy: cell of the sheet, fill, outline, wear. */
export function* graffitiItems(list: readonly Graffito[]): Generator<LayerItem> {
  const [at, turn, size, up] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  for (const o of list) {
    yield {
      id: o.id, model: o.w > 1.8 ? 'big' : o.w < 0.3 ? 'small' : 'tag',
      matrix: new THREE.Matrix4().compose(at.set(o.x, o.y, o.z), turn.setFromAxisAngle(up, o.r), size.set(o.w, o.h, 1)),
      data: [o.cell, o.a, o.b, o.worn],
    };
  }
}
