// Draws the signs of the stops: post, frame or box, timetable case, and a sheet with name and lines. All sheets lie in one stack of
// pictures; the nearest stops get theirs written, one per picture at most, those far away show the first one, without words.
// The timetables in the cases (switch `stopTimetables`) lie in a second, finer stack for the few stops one can stand in front of.
import * as THREE from 'three';
import type { InstanceLayer, LayerItem, LayerModel } from '../dressing/layer';
import type { Placed } from '../dressing/catalogue';
import { BOARD, boardFor, departures, type BoardSheet, type TimetableFile } from './board';
import { paintAged, paintFilm, wearOf } from './film';
import type { Case } from './reach';
import { CASE_LEVELS } from './case-look';
import { BIN, FIELDS, isShelter, shelterFit, shelterSheet } from '../dressing/shelter-fit';
import { deal, SHEET, sheetOf, stopSign, type StopSign } from './plan';

/** Stops with a sheet of their own, and the metres within which they get it. */
const SHEETS = 24;
const READ = 75;
/** Stops with a readable timetable, and the metres within which they get it. */
const BOARDS = 4;
const STAND = 12;
const FONT = "600 100px 'Barlow Semi Condensed', sans-serif";

type RGB = readonly [number, number, number];
const YELLOW: RGB = [0.75, 0.5, 0.02];
const ZINC: RGB = [0.3, 0.31, 0.32];
const ALU: RGB = [0.48, 0.48, 0.47];
const DARK: RGB = [0.1, 0.105, 0.11];
const PAPER: RGB = [0.72, 0.72, 0.68];
const ORANGE: RGB = [0.62, 0.17, 0.015];
const INK: RGB = [0.16, 0.16, 0.17];

/** Boxes, tubes and sheets in one geometry: colour per corner, `aSheet` 1 = flag, 2 = lit box, 3 = timetable, 0 = no picture. */
class Shape {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private u: number[] = [];
  private s: number[] = [];

  private corner(p: readonly number[], n: readonly number[], c: RGB, uv: readonly number[], sheet: number): void {
    this.p.push(...p);
    this.n.push(...n);
    this.c.push(...c);
    this.u.push(...uv);
    this.s.push(sheet);
  }
  /** Corners anticlockwise from the front, from the lower left. */
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], n: readonly number[], colour: RGB, sheet = 0): this {
    const q = [a, b, c, d];
    const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
    for (const i of [0, 1, 2, 0, 2, 3]) this.corner(q[i]!, n, colour, uv[i]!, sheet);
    return this;
  }
  /** An upright rectangle that looks along (nx, nz), `out` metres from the middle. */
  panel(nx: number, nz: number, out: number, wide: number, y0: number, y1: number, colour: RGB, sheet = 0): this {
    const [rx, rz] = [nz, -nx]; // to the right for whoever looks at it
    const at = (s: number, y: number): number[] => [nx * out + rx * s * wide * 0.5, y, nz * out + rz * s * wide * 0.5];
    return this.quad(at(-1, y0), at(1, y0), at(1, y1), at(-1, y1), [nx, 0, nz], colour, sheet);
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, colour: RGB): this {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], colour);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], colour);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], colour);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], colour);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], colour);
    return this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], colour);
  }
  tube(r: number, y0: number, y1: number, sides: number, colour: RGB): this {
    for (let i = 0; i < sides; i++) {
      const [a, b] = [(i / sides) * 2 * Math.PI, ((i + 1) / sides) * 2 * Math.PI];
      const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
      const [A, B, C, D] = [[ca * r, y0, sa * r], [ca * r, y1, sa * r], [cb * r, y1, sb * r], [cb * r, y0, sb * r]];
      for (const [q, x, z] of [[A, ca, sa], [B, ca, sa], [C, cb, sb], [A, ca, sa], [C, cb, sb], [D, cb, sb]] as const) this.corner(q, [x, 0, z], colour, [0, 0], 0);
    }
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const [name, a, k] of [['position', this.p, 3], ['normal', this.n, 3], ['color', this.c, 3], ['uv', this.u, 2], ['aSheet', this.s, 1]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, k));
    g.computeBoundingSphere();
    return g;
  }
}

/** How far the sheet lies before the post in the modelled case: SHEET in tools/assets/props/stop_case.py. */
const CASE_SHEET = 0.062;

/** The timetable in its case at the height of the eyes, on the front of the post; `real` = a picture, else grey bars. `cased`: the case is
 *  modelled (case-look.ts) and drawn up to where the far shape begins; near by there is only the sheet. */
function timetable(s: Shape, out: number, back: RGB, near: boolean, real: boolean, cased: boolean): Shape {
  if (cased && near) return s.panel(0, -1, out + CASE_SHEET, 0.29, 1.28, 1.72, PAPER, 3);
  s.box(0, 1.5, -out - 0.02, 0.34, 0.5, 0.04, back);
  if (real) return s.panel(0, -1, out + 0.042, 0.29, 1.28, 1.72, PAPER, 3);
  s.panel(0, -1, out + 0.042, 0.29, 1.28, 1.72, PAPER);
  if (near) for (let i = 0; i < 9; i++) s.panel(0, -1, out + 0.044, i ? 0.24 : 0.16, 1.655 - i * 0.043, 1.655 - i * 0.043 + (i ? 0.014 : 0.026), INK);
  return s;
}

export function flagShape(near: boolean, real = false, cased = false): THREE.BufferGeometry {
  const [y0, y1, w, d] = [2.3, 3.37, 0.535, 0.036];
  const s = new Shape().tube(0.03, -0.1, y0, near ? 10 : 5, ZINC).tube(0.038, y0 - 0.2, y0, near ? 10 : 5, YELLOW);
  for (const x of [-1, 1]) s.box(x * (w / 2 + 0.0225), (y0 + y1) / 2, 0, 0.045, y1 - y0, 0.055, YELLOW);
  s.box(0, y0 - 0.0225, 0, w + 0.09, 0.045, 0.055, YELLOW).box(0, y1 + 0.004, 0, w, 0.008, d, ALU);
  for (const nz of [-1, 1]) s.panel(0, nz, d / 2, w, y0, y1, PAPER, 1);
  return timetable(s, 0.032, ORANGE, near, real, cased).build();
}

export function boxShape(near: boolean, real = false, cased = false): THREE.BufferGeometry {
  const [y0, y1, w] = [2.35, 3.55, 0.66];
  const s = new Shape().tube(0.055, -0.1, y0, near ? 12 : 6, DARK).box(0, y0 - 0.02, 0, w, 0.04, w, DARK).box(0, y1 + 0.02, 0, w, 0.04, w, ALU);
  for (const x of [-1, 1]) for (const z of [-1, 1]) s.box(x * (w / 2 - 0.02), (y0 + y1) / 2, z * (w / 2 - 0.02), 0.04, y1 - y0, 0.04, ALU);
  for (const [nx, nz] of [[0, -1], [0, 1], [1, 0], [-1, 0]] as const) s.panel(nx, nz, w / 2 - 0.008, w - 0.08, y0, y1, PAPER, 2);
  return timetable(s, 0.057, DARK, near, real, cased).build();
}

/** Only the timetable, both sides, for the case of a modelled post (CASE in ../dressing/stop-look.ts). */
export function caseShape(): THREE.BufferGeometry {
  const s = new Shape();
  for (const nz of [-1, 1]) s.panel(0, nz, 0.0185, 0.3, 1.46 - 0.2585, 1.46 + 0.2585, PAPER, 3);
  return s.build().translate(-0.218, 0, 0);
}

/** Only the sheet on the timetable's board inside a modelled shelter. */
function panelShape([x, y, z, w, h]: readonly number[]): THREE.BufferGeometry {
  return new Shape().panel(0, -1, 0, w!, y! - h! / 2, y! + h! / 2, PAPER, 3).build().translate(x!, 0, z!);
}

function material(sheets: THREE.DataArrayTexture, boards: THREE.DataArrayTexture | null, night: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05 });
  m.name = 'stop sign';
  m.onBeforeCompile = (s) => {
    s.uniforms.uSheets = { value: sheets };
    s.uniforms.uNight = night;
    if (boards) s.uniforms.uBoards = { value: boards };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSheet; attribute vec4 iSheet; varying vec3 vSheet; varying float vSort;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSheet = vec3(uv, aSheet > 2.5 ? iSheet.y : iSheet.x); vSort = aSheet;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform highp sampler2DArray uSheets;${boards ? ' uniform highp sampler2DArray uBoards;' : ''} uniform float uNight; varying vec3 vSheet; varying float vSort;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${boards ? 'if (vSort > 2.5) diffuseColor.rgb = texture(uBoards, vec3(vSheet.xy, floor(vSheet.z + .5))).rgb * .82; else ' : ''}if (vSort > .5) diffuseColor.rgb = texture(uSheets, vec3(vSheet.xy, floor(vSheet.z + .5))).rgb * .82;`)
      // the film over a timetable shines more than the sheet; the picture's fourth channel says where, 1 = as without a film
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${boards ? 'if (vSort > 2.5) roughnessFactor *= texture(uBoards, vec3(vSheet.xy, floor(vSheet.z + .5))).a;' : ''}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vSort > .5) totalEmissiveRadiance += diffuseColor.rgb * uNight * (vSort > 1.5 && vSort < 2.5 ? .5 : .04);');
  };
  m.customProgramCacheKey = () => (boards ? 'stop-sign-boards' : 'stop-sign');
  return m;
}

/** Writes one sheet. */
export function paint(c: OffscreenCanvasRenderingContext2D, s: StopSign | null): void {
  const { w, h } = SHEET;
  const sheet = sheetOf(s ?? { name: '', platform: '', kind: 'flag', lines: [] });
  c.fillStyle = '#f1f0ea';
  c.fillRect(0, 0, w, h);
  if (sheet.band) {
    c.fillStyle = '#6cb52d';
    c.fillRect(0, h - sheet.band, w, sheet.band);
  }
  c.fillStyle = '#8b8d8c';
  for (const y of sheet.joints) c.fillRect(0, y, w, 1.5);
  // traffic sign 224: green ring and letter on yellow
  const { x, y, r } = sheet.h;
  for (const [k, colour] of [[1, '#f5c400'], [0.96, '#1a8a4c'], [0.74, '#f5c400']] as const) {
    c.fillStyle = colour;
    c.beginPath();
    c.arc(x, y, r * k, 0, 2 * Math.PI);
    c.fill();
  }
  c.fillStyle = '#1a8a4c';
  for (const sx of [-1, 1]) c.fillRect(x + sx * r * 0.29 - r * 0.095, y - r * 0.46, r * 0.19, r * 0.92);
  c.fillRect(x - r * 0.29, y - r * 0.09, r * 0.58, r * 0.18);
  c.fillStyle = '#1b1c1e';
  if (!s) {
    // from afar: grey where words would be
    c.fillStyle = '#77797a';
    c.fillRect(30, 176, w - 60, 20);
    for (let i = 0; i < 3; i++) c.fillRect(10, 238 + i * 56, 40, 18), c.fillRect(68, 241 + i * 56, 130, 12);
    return;
  }
  c.textBaseline = 'middle';
  for (const t of sheet.texts) {
    if (!t.text) continue;
    // letters 1.35 times their cap height; too long ones are pressed together
    c.font = FONT.replace('100px', `${Math.round(t.size * 1.18)}px`);
    c.textAlign = t.align;
    c.fillText(t.text, t.x, t.y, t.room);
  }
}

/** Writes one timetable; null = grey columns, for all stops further off. */
export function paintBoard(c: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, b: BoardSheet | null): void {
  const { w, h } = b ?? BOARD;
  c.fillStyle = '#f4f3ee';
  c.fillRect(0, 0, w, h);
  if (!b) {
    c.fillStyle = '#77797a';
    c.fillRect(12, 18, 260, 26);
    for (let k = 0; k < 3; k++) {
      const y = 66 + k * 228;
      c.fillStyle = '#dfe3e4';
      c.fillRect(12, y, w - 24, 26);
      c.fillStyle = '#9a9d9f';
      for (let i = 0; i < 3; i++) for (let j = 0; j < 8; j++) c.fillRect(16 + i * 163, y + 40 + j * 21, j % 3 ? 118 : 142, 9);
    }
    return;
  }
  for (const [x, y, wide, tall, colour] of b.fills) {
    c.fillStyle = colour;
    c.fillRect(x, y, wide, tall);
  }
  c.textBaseline = 'middle';
  for (const t of b.texts) {
    c.fillStyle = t.colour;
    c.font = FONT.replace('100px', `${(t.size * 1.18).toFixed(1)}px`);
    c.textAlign = t.align;
    c.fillText(t.text, t.x, t.y, t.room);
  }
}

/** A stack of pictures, one more than stops that may have their own: the first is for all others. */
function stackOf(size: { w: number; h: number }, own: number, anisotropy: number): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(new Uint8Array(size.w * size.h * 4 * (own + 1)), size.w, size.h, own + 1);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  return t;
}
const penOf = (size: { w: number; h: number }): OffscreenCanvasRenderingContext2D => new OffscreenCanvas(size.w, size.h).getContext('2d', { willReadFrequently: true })!;
function lay(stack: THREE.DataArrayTexture, pen: OffscreenCanvasRenderingContext2D, layer: number, { w, h }: { w: number; h: number }, alpha: OffscreenCanvasRenderingContext2D | null = null): void {
  const { data } = pen.getImageData(0, 0, w, h);
  if (alpha) {
    const a = alpha.getImageData(0, 0, w, h).data;
    for (let i = 0; i < a.length; i += 4) data[i + 3] = a[i]!;
  }
  stack.image.data!.set(data, layer * w * h * 4);
  stack.addLayerUpdate(layer);
  stack.needsUpdate = true;
}

/** The stop a shelter belongs to: the nearest within 14 m. */
export function stopOf(shelter: Placed, objects: readonly Placed[]): Placed | null {
  let best: [number, Placed] | null = null;
  for (const o of objects) {
    const d = o.stop ? Math.hypot(o.x - shelter.x, o.z - shelter.z) : Infinity;
    if (d < 14 && (!best || d < best[0])) best = [d, o];
  }
  return best && best[1];
}

export class StopSigns {
  readonly models: Map<string, LayerModel>;
  private stack: THREE.DataArrayTexture;
  private pen: OffscreenCanvasRenderingContext2D;
  /** Per copy: the number of its sheet and of its timetable, 0 = without words. The list of copies reads the same arrays. */
  private data = new Map<string, number[]>();
  private held = new Map<string, number>();
  /** Copies that show only the timetable. */
  private bare = new Set<string>();
  /** Boards in shelters: the copy of the stop whose timetable they show, and where the board stands in the shelter. */
  private panels = new Map<string, { stop: string; at: readonly number[] }>();
  private wait = 0;
  private boards: { stack: THREE.DataArrayTexture; pen: OffscreenCanvasRenderingContext2D; gloss: OffscreenCanvasRenderingContext2D | null; held: Map<string, number> } | null = null;

  /** `times`: the departures for the cases; null = grey bars in them. `film`: a worn plastic film over those one can read (film.ts).
   *  `cased`: the cases are modelled (case-look.ts); `sheltered`: so are the shelters, and their boards get the timetable of the stop too. */
  constructor(night: { value: number }, anisotropy: number, readonly times: TimetableFile | null = null, film = false, cased = false, private sheltered = false) {
    this.pen = penOf(SHEET);
    this.stack = stackOf(SHEET, SHEETS, anisotropy);
    for (let i = 0; i <= SHEETS; i++) this.write(i, null);
    this.stack.clearLayerUpdates();
    if (times) {
      this.boards = { stack: stackOf(BOARD, BOARDS, anisotropy), pen: penOf(BOARD), gloss: film ? penOf(BOARD) : null, held: new Map() };
      for (let i = 0; i <= BOARDS; i++) this.writeBoard(i, null);
      this.boards.stack.clearLayerUpdates();
    }
    const real = times !== null;
    const m = material(this.stack, this.boards?.stack ?? null, night);
    const model = (shape: (near: boolean, real: boolean, cased: boolean) => THREE.BufferGeometry): LayerModel => {
      const far = shape(false, real, false);
      return { levels: [{ parts: [{ geometry: shape(true, real, cased && real), material: m }], to: CASE_LEVELS.mid, shadow: 'both' }, { parts: [{ geometry: far, material: m }], to: 190, shadow: 'receive' }], caster: far, radius: 3.7 };
    };
    this.models = new Map([['flag', model(flagShape)], ['box', model(boxShape)]]);
    if (real) this.models.set('case', { levels: [{ parts: [{ geometry: caseShape(), material: m }], to: 60, shadow: 'receive' }], radius: 2 });
    if (real && sheltered) for (const f of FIELDS) this.models.set(`panel-${f}`, { levels: [{ parts: [{ geometry: panelShape(shelterSheet(f)), material: m }], to: 22, shadow: 'receive' }], radius: 4 });
  }

  private write(layer: number, s: StopSign | null): void {
    paint(this.pen, s);
    lay(this.stack, this.pen, layer, SHEET);
  }
  private writeBoard(layer: number, id: string | null): void {
    const { stack, pen, gloss } = this.boards!;
    const sheet = id === null ? null : boardFor(this.times!, id);
    paintBoard(pen, sheet);
    if (gloss && sheet) paintFilm(pen, gloss, sheet, wearOf(id!, sheet));
    else if (gloss) paintAged(pen, BOARD);
    lay(stack, pen, layer, BOARD, sheet && gloss);
  }

  /** `cased`: stops whose post and board are modelled elsewhere; they get only the timetable. */
  *items(objects: readonly Placed[], matrixOf: (o: Placed) => THREE.Matrix4, cased: (o: Placed) => boolean = () => false): Generator<LayerItem> {
    for (const o of objects) {
      if (!o.stop) continue;
      const id = `${o.id}#stop`;
      const bare = cased(o);
      if (bare && !this.boards) continue;
      if (bare) this.bare.add(id);
      else this.bare.delete(id);
      const data = [this.held.get(id) ?? 0, this.boards?.held.get(id) ?? 0, 0, 0];
      this.data.set(id, data);
      yield { id, model: bare ? 'case' : stopSign(o.id).kind, matrix: matrixOf(bare ? { ...o, scaleX: 1 } : o), data };
    }
    if (!this.sheltered || !this.times) return;
    for (const o of objects) {
      if (!isShelter(o.model) || o.model === BIN) continue;
      const stop = stopOf(o, objects);
      if (!stop || !departures(this.times, stop.id).length) continue; // the shelter's own bars stay
      const { model, scale } = shelterFit(o.scaleX);
      const [id, of] = [`${o.id}#stop`, `${stop.id}#stop`];
      const data = [0, this.boards?.held.get(of) ?? 0, 0, 0];
      this.data.set(id, data);
      this.panels.set(id, { stop: of, at: shelterSheet(model as (typeof FIELDS)[number]) });
      yield { id, model: `panel-${model}`, matrix: matrixOf({ ...o, scaleX: scale }), data };
    }
  }

  /** Cases within `r` metres: place, the way the sheet faces, and whether it has one on the back too. */
  cases(layer: InstanceLayer, x: number, z: number, r: number): Case[] {
    return layer.near(x, z, r + (this.sheltered ? 3 : 0.3)).map((id) => {
      const e = layer.matrixOf(id)!.elements;
      const panel = this.panels.get(id);
      const both = this.bare.has(id);
      const [ax, az] = panel ? [panel.at[0]!, panel.at[2]!] : [both ? -0.218 : 0, 0];
      return { id: (panel?.stop ?? id).replace(/#stop$/, ''), x: e[12]! + e[0]! * ax + e[8]! * az, z: e[14]! + e[2]! * ax + e[10]! * az, nx: -e[8]!, nz: -e[10]!, both };
    });
  }

  /** Once per picture: every quarter of a second at most one sheet is written. */
  update(layer: InstanceLayer, camera: THREE.Camera): void {
    if (++this.wait % 15) return;
    const e = camera.matrixWorld.elements;
    const near = layer.near(e[12]!, e[14]!, READ).map((id) => {
      const at = layer.matrixOf(id)!.elements;
      return { id, d: Math.hypot(at[12]! - e[12]!, at[14]! - e[14]!) };
    });
    for (const id of this.data.keys()) if (!layer.has(id)) this.data.delete(id), this.held.delete(id), this.boards?.held.delete(id), this.bare.delete(id), this.panels.delete(id);
    if (this.boards && this.renew(this.readable(near), this.boards.held, 1, BOARDS, (n, id) => this.writeBoard(n, id))) return layer.touch();
    if (this.renew(near.filter((s) => !this.bare.has(s.id) && !this.panels.has(s.id)), this.held, 0, SHEETS, (n, id) => this.write(n, stopSign(id)))) layer.touch();
  }

  /** The stops whose timetable one can stand in front of, at the post or in a shelter; each once. */
  private readable(near: readonly { id: string; d: number }[]): { id: string; d: number }[] {
    const out = new Map<string, number>();
    for (const { id, d } of near) {
      const stop = this.panels.get(id)?.stop ?? id;
      if (d < STAND && d < (out.get(stop) ?? Infinity)) out.set(stop, d);
    }
    return [...out].map(([id, d]) => ({ id, d })).sort((a, b) => a.d - b.d);
  }

  /** Gives the nearest stop without a picture one of the `own` places, `slot` in the data of its copy; false when nobody waits. */
  private renew(near: { id: string; d: number }[], held: Map<string, number>, slot: 0 | 1, own: number, write: (layer: number, id: string) => void): boolean {
    const give = (id: string, n: number): void => {
      if (n) held.set(id, n);
      else held.delete(id);
      const d = this.data.get(id);
      if (d) d[slot] = n;
      if (slot) for (const [panel, p] of this.panels) if (p.stop === id) this.data.get(panel)![1] = n;
    };
    const { drop, next } = deal(near, held, own);
    for (const id of drop) give(id, 0);
    if (next === null || held.size >= own) return false;
    const used = new Set(held.values());
    let free = 1;
    while (used.has(free)) free++;
    write(free, next.replace(/#stop$/, ''));
    give(next, free);
    return true;
  }
}
