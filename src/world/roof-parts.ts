// What stands on the roofs of the baked houses: dormers, stair and lift heads, large plant (switch `roofParts`,
// docs/dev/roof-parts.md). Places and sizes come from tools/roofs/parts.py, one small file per square. Simple shapes for now.
// All of it hangs in the chunks of the houses (houses.ts) and is drawn by their materials: no further shader program, and the
// photo of `photoRoofs` lies on it as on the roof round it.
import * as THREE from 'three';
import { LAYER_DETAIL } from './look';
import { atOnce, type Steps } from './tiles/pace';
import { fit, lookOf, openings, paintOf, piecesIn, plantOf, type Fitted, type Kit } from './roof-kit';

const FILES = import.meta.glob<string>('@region/content/roof-parts/*.bin', { eager: true, query: '?url', import: 'default' });
const URLS = new Map(Object.entries(FILES).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -4), url]));

export type Kind = 'gable' | 'shed' | 'flat' | 'unit' | 'head';
const KINDS: readonly Kind[] = ['gable', 'shed', 'flat', 'unit', 'head'];
const ROOFS = ['tiles', 'slate', 'bitumen', 'gravel', 'concrete'];

export interface RoofPart {
  kind: Kind;
  /** The chunk of its house, as in the names of the baked meshes. */
  chunk: string;
  /** Dormer: middle of its front, on the roof. Plant: middle of its foot. */
  x: number;
  y: number;
  z: number;
  /** Turn round the vertical; 0 looks south (+z). */
  yaw: number;
  w: number;
  /** Height of the front up to its eaves, or of the box. */
  h: number;
  deep: number;
  /** Rise of the roof it stands on, metres a metre. */
  rise: number;
  /** Gable: how much higher its ridge is than its eaves. Shed: rise of its top, metres a metre. */
  more: number;
  /** Colour of the roof round it, linear, as baked. */
  colour: [number, number, number];
  /** What that roof is covered with. */
  roof: string;
  /** 0 to 1, the same for one house. */
  own: number;
}

const HEAD = 8;
const BYTES = 20;
const MARGIN = 75;
export function readParts(buffer: ArrayBuffer, x0: number, z0: number): RoofPart[] {
  const v = new DataView(buffer);
  if (v.getUint32(0, true) !== 0x464f4f52 || v.getUint16(4, true) !== 1) throw new Error('roof parts: not a file of this version');
  return Array.from({ length: v.getUint16(6, true) }, (_, i) => {
    const o = HEAD + i * BYTES;
    const u = (k: number): number => v.getUint8(o + k);
    return {
      kind: KINDS[u(0)]!, chunk: `${u(1) >> 4}${u(1) & 15}`,
      x: x0 - MARGIN + v.getUint16(o + 2, true) / 100, z: z0 - MARGIN + v.getUint16(o + 4, true) / 100, y: v.getUint16(o + 6, true) / 100 - 100,
      yaw: v.getInt16(o + 8, true) / 10000, w: u(10) / 20, h: u(11) / 50, deep: u(12) / 20, rise: Math.tan((u(13) / 360) * Math.PI), more: u(14) / 100,
      colour: [u(15) / 255, u(16) / 255, u(17) / 255], roof: ROOFS[u(18)] ?? 'tiles', own: u(19) / 255,
    };
  });
}

/** The parts of a square; null = nobody has looked at its roofs. */
export async function fetchParts(id: string, tile: number, signal?: AbortSignal): Promise<RoofPart[] | null> {
  const url = URLS.get(id);
  if (!url) return null;
  const [ix, iz] = id.split('_').map(Number) as [number, number];
  const r = await fetch(url, signal && { signal });
  if (!r.ok) throw new Error(`roof parts ${id}: ${r.status}`);
  return readParts(await r.arrayBuffer(), ix * tile, iz * tile);
}

type P3 = readonly [number, number, number];
type Rgb = readonly [number, number, number];
const UV = 256; // texture coordinates of the houses are stored in 1/256 m

/** Quads in the world, each with one colour. `window`: share of width and height, middle of the height; then `cells` windows side by side. */
export class Sheet {
  private position: number[] = [];
  private normal: number[] = [];
  private colour: number[] = [];
  private uv: number[] = [];
  private win: number[] = [];
  private index: number[] = [];
  constructor(private at: P3) {}

  /** Corners go round; the face looks to the side `out` points to. */
  face(corners: readonly P3[], out: P3, c: Rgb, window?: readonly [number, number, number], cells = 1): void {
    const [a, b, d] = [corners[0]!, corners[1]!, corners[corners.length - 1]!];
    const s = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const n = s.clone().cross(new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2])).normalize();
    const turned = n.x * out[0] + n.y * out[1] + n.z * out[2] < 0;
    if (turned) n.negate();
    s.normalize();
    const up = n.clone().cross(s);
    if (up.y < 0) up.negate();
    const first = this.position.length / 3;
    corners.forEach((p, i) => {
      const [x, y, z] = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
      this.position.push(p[0] - this.at[0], p[1] - this.at[1], p[2] - this.at[2]);
      this.normal.push(n.x, n.y, n.z);
      this.colour.push(...c, 1);
      if (window) this.uv.push(i === 1 || i === 2 ? cells * UV : 0, i > 1 ? UV : 0);
      else this.uv.push((x * s.x + y * s.y + z * s.z) * UV, (x * up.x + y * up.y + z * up.z) * UV);
      this.win.push(...(window ?? [0, 0, 0]), 0);
    });
    for (let i = 2; i < corners.length; i++) this.index.push(first, ...(turned ? [first + i, first + i - 1] : [first + i - 1, first + i]));
  }

  private fitted: Fitted[] = [];
  /** Triangles of the kit, made relative to the same origin. */
  add(f: Fitted): void {
    this.fitted.push(f);
  }

  /** Both kinds of points in one piece. */
  private joined(name: 'position' | 'normal' | 'colour' | 'uv', own: number[]): Float32Array {
    const out = new Float32Array(own.length + this.fitted.reduce((n, f) => n + f[name].length, 0));
    out.set(own);
    let at = own.length;
    for (const f of this.fitted) out.set(f[name], at), (at += f[name].length);
    return out;
  }

  private joinedIndex(): Uint32Array {
    const out = new Uint32Array(this.index.length + this.fitted.reduce((n, f) => n + f.index.length, 0));
    out.set(this.index);
    let [at, first] = [this.index.length, this.position.length / 3];
    for (const f of this.fitted) {
      for (let i = 0; i < f.index.length; i++) out[at++] = f.index[i]! + first;
      first += f.position.length / 3;
    }
    return out;
  }

  /** `far`: for the material of the simple houses, which looks for its windows in attributes of its own. */
  mesh(material: THREE.Material | undefined, far = false): THREE.Mesh | null {
    if (!(this.index.length || this.fitted.length) || !material) return null;
    const g = new THREE.BufferGeometry();
    const put = (name: string, list: Float32Array, size: number): void => void g.setAttribute(name, new THREE.BufferAttribute(list, size));
    put('position', this.joined('position', this.position), 3);
    put('normal', this.joined('normal', this.normal), 3);
    put('color', this.joined('colour', this.colour), 4);
    put(far ? 'uv0' : 'uv', this.joined('uv', this.uv), 2);
    if (far) put('_win', new Float32Array(this.win), 4);
    g.setIndex(new THREE.BufferAttribute(this.joinedIndex(), 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.position.set(...this.at);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    return m;
  }
}

/** Takes no faces: for the near shapes that the kit stands in for. */
class NoSheet extends Sheet {
  override face(): void {}
}
const NOTHING = new NoSheet([0, 0, 0]);
/** Only the far form of a part. */
const farOf = (s: Sheets): Sheets => ({ body: NOTHING, tops: new Map([...ROOFS, 'trim'].map((n) => [n, NOTHING])), panes: [], far: s.far });

/** A window of the houses' kit in the front of a dormer. */
export interface Pane {
  part: 'win1' | 'win2' | 'win3';
  at: P3;
  yaw: number;
  w: number;
  h: number;
  wall: Rgb;
  frame: Rgb;
  own: number;
}

const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const [WHITE, CREAM, ZINC, SLATE, STEEL]: Rgb[] = [[0.68, 0.68, 0.66], [0.6, 0.56, 0.48], [0.3, 0.32, 0.33], [0.06, 0.065, 0.07], [0.42, 0.43, 0.43]] as [Rgb, Rgb, Rgb, Rgb, Rgb];
/** Metres of front round and between windows, below them and above. */
const [POST, SILL, LINTEL] = [0.16, 0.22, 0.14];
/** Metres a dormer's top reaches out, and its thickness. */
const [LIP, THICK] = [0.12, 0.13];
/** A front goes on so far under the roof: the baked roof is a few centimetres off here and there. */
const SUNK = 0.2;

/** How many windows stand side by side in a front this wide. */
export const windowsIn = (w: number): number => Math.max(1, Math.round((w - 0.3) / 1.55));

interface Sheets {
  /** Fronts, sides, edges, plant. */
  body: Sheet;
  /** Tops by what they are covered with. */
  tops: Map<string, Sheet>;
  far: Sheet;
  panes: Pane[];
}

/** From metres to the right, up and out of its front to the world. */
const placer = (p: RoofPart): { at: (r: number, u: number, o: number) => P3; way: (r: number, u: number, o: number) => P3 } => {
  const [s, c] = [Math.sin(p.yaw), Math.cos(p.yaw)];
  const way = (r: number, u: number, o: number): P3 => [c * r + s * o, u, -s * r + c * o];
  return { way, at: (r, u, o) => { const d = way(r, u, o); return [p.x + d[0], p.y + d[1], p.z + d[2]]; } };
};

/** Near: a unit or a head of the kit. Far: the simple box. */
function plantFromKit(p: RoofPart, s: Sheets, at: P3, kit: Kit): void {
  const look = plantOf(p.kind as 'unit', p, p.own), cover = { trim: '', top: 'bitumen', clad: 'slate', brick: 'brick', wall: 'render' };
  for (const f of fit(kit.get(look)!, { ...p, rise: 0 }, piecesIn(look, p.w), paintOf(look, p.colour, p.own), at)) {
    const name = cover[f.surface];
    (name ? (s.tops.get(name) ?? s.tops.set(name, new Sheet(at)).get(name)!) : s.body).add(f);
  }
  plant(p, farOf(s), at);
}

/** Near: a dormer of the kit (roof-kit.ts). Far: the simple one. */
function fromKit(p: RoofPart, s: Sheets, at: P3, kit: Kit, tight: boolean): void {
  const chosen = lookOf(p.kind as 'gable', p, p.colour, p.own), look = tight && chosen === 'flat-c' ? 'flat-b' : chosen, paint = paintOf(look, p.colour, p.own), n = windowsIn(p.w);
  const sheet = (cover: string): Sheet => s.tops.get(cover) ?? s.tops.set(cover, new Sheet(at)).get(cover)!;
  for (const f of fit(kit.get(look)!, p, n, paint, at)) {
    (f.surface === 'trim' ? s.body : sheet(f.surface === 'clad' ? 'slate' : p.kind === 'flat' ? 'bitumen' : p.roof)).add(f);
  }
  const P = placer(p).at;
  openings(p, n).forEach((o, i) => s.panes.push({
    part: o.w > 1.9 ? 'win3' : o.w > 1.15 ? 'win2' : 'win1', at: P(o.x, o.y, 0), yaw: p.yaw, w: o.w, h: o.h, wall: look.endsWith('-a') ? paint.side : look === 'gable-c' || look === 'shed-c' ? paint.edge : paint.front, frame: paint.frame,
    own: (p.own * 7.3 + i * 0.37 + Math.abs(p.x) * 0.13) % 1,
  }));
  dormer(p, farOf(s), at);
}

function dormer(p: RoofPart, s: Sheets, at: P3, kit?: Kit, tight = false): void {
  if (kit) return fromKit(p, s, at, kit, tight);
  const { at: P, way } = placer(p);
  const l = p.w / 2, gable = p.kind === 'gable', lean = p.kind === 'shed' ? p.more : 0;
  const back = p.h / Math.max(p.rise - lean, 0.1); // where its eaves meet the roof
  const backTop = p.h + lean * back;
  const light = p.own < 0.45 ? WHITE : p.own < 0.6 ? CREAM : p.own < 0.85 ? ZINC : SLATE;
  const front = gable ? (p.own < 0.6 ? WHITE : CREAM) : light;
  const cheek = gable || p.own > 0.5 ? mix(p.colour, SLATE, 0.45) : mix(front, ZINC, 0.4);
  const edge = gable ? front : mix(ZINC, SLATE, 0.3);
  const frame: Rgb = p.own > 0.7 && !gable ? [0.12, 0.125, 0.13] : [0.8, 0.8, 0.78];
  const top = gable ? p.colour : mix(p.colour, ZINC, 0.3);
  const cover = gable ? p.roof : 'bitumen';
  const tops = s.tops.get(cover) ?? s.tops.set(cover, new Sheet(at)).get(cover)!;
  const [out, right, up] = [way(0, 0, 1), way(1, 0, 0), [0, 1, 0] as P3];

  // the front with holes for the windows
  const n = windowsIn(p.w), y1 = p.h - LINTEL, y0 = Math.min(SILL, y1 - 0.4), field = p.w / n;
  const wall = (a: number, b: number, c: number, d: number): void => s.body.face([P(a, c, 0), P(b, c, 0), P(b, d, 0), P(a, d, 0)], out, front);
  wall(-l, l, -SUNK, y0);
  wall(-l, l, y1, p.h);
  for (let i = 0; i < n; i++) {
    const [a, b] = [-l + i * field, -l + (i + 1) * field];
    wall(a, a + POST, y0, y1);
    wall(b - POST, b, y0, y1);
    const w = field - 2 * POST;
    s.panes.push({ part: w > 1.9 ? 'win3' : w > 1.15 ? 'win2' : 'win1', at: P((a + b) / 2, y0, 0), yaw: p.yaw, w, h: y1 - y0, wall: front, frame, own: (p.own * 7.3 + i * 0.37 + Math.abs(p.x) * 0.13) % 1 });
  }
  const ridge = p.h + p.more;
  if (gable) s.body.face([P(-l, p.h, 0), P(l, p.h, 0), P(0, ridge, 0)], out, front);
  for (const k of [-1, 1]) {
    const side = [P(k * l, -SUNK, 0), P(k * l, p.h, 0), P(k * l, backTop, -back)];
    s.body.face(side, way(k, 0, 0), cheek);
    s.far.face(side, way(k, 0, 0), cheek);
  }
  s.far.face([P(-l, -SUNK, 0), P(l, -SUNK, 0), P(l, p.h, 0), P(-l, p.h, 0)], out, front, [(field - 2 * POST) / field, (y1 - y0) / (p.h + SUNK), (SUNK + (y0 + y1) / 2) / (p.h + SUNK)], n);
  if (gable) s.far.face([P(-l, p.h, 0), P(l, p.h, 0), P(0, ridge, 0)], out, front);

  if (gable) {
    const drop = (LIP * p.more) / l, wide = l + LIP, low = p.h - drop + THICK, high = ridge + THICK;
    for (const k of [-1, 1]) {
      const slope = [P(k * wide, low, LIP), P(0, high, LIP), P(0, high, -high / p.rise), P(k * wide, low, -low / p.rise)];
      tops.face(slope, up, top);
      s.far.face(slope, up, top);
      s.body.face([P(k * wide, low - THICK, LIP), P(0, high - THICK, LIP), P(0, high, LIP), P(k * wide, low, LIP)], out, edge);
      s.body.face([P(k * wide, low - THICK, LIP), P(k * wide, low, LIP), P(k * wide, low, -low / p.rise), P(k * wide, low - THICK, -(low - THICK) / p.rise)], way(k, 0, 0), edge);
      // from below: the whole slope before the front, beside the cheek only what reaches out
      s.body.face([P(k * wide, low - THICK, LIP), P(0, ridge, LIP), P(0, ridge, 0), P(k * wide, low - THICK, 0)], [0, -1, 0], edge);
      s.body.face([P(k * l, p.h, 0), P(k * wide, low - THICK, 0), P(k * wide, low - THICK, -back), P(k * l, p.h, -back)], [0, -1, 0], edge);
    }
    return;
  }
  const wide = l + LIP / 2, end = (p.h + THICK) / Math.max(p.rise - lean, 0.1), y = (o: number): number => p.h - lean * o;
  const plate = [P(-wide, y(LIP) + THICK, LIP), P(wide, y(LIP) + THICK, LIP), P(wide, y(-end) + THICK, -end), P(-wide, y(-end) + THICK, -end)];
  tops.face(plate, up, top);
  s.far.face(plate, up, top);
  s.body.face([P(-wide, y(LIP), LIP), P(wide, y(LIP), LIP), P(wide, y(LIP) + THICK, LIP), P(-wide, y(LIP) + THICK, LIP)], out, edge);
  s.body.face([P(-wide, y(LIP), LIP), P(wide, y(LIP), LIP), P(wide, y(0), 0), P(-wide, y(0), 0)], [0, -1, 0], edge);
  for (const k of [-1, 1]) {
    s.body.face([P(k * wide, y(LIP), LIP), P(k * wide, y(LIP) + THICK, LIP), P(k * wide, y(-end) + THICK, -end), P(k * wide, y(-end), -end)], [right[0] * k, 0, right[2] * k], edge);
    s.body.face([P(k * l, y(0), 0), P(k * wide, y(0), 0), P(k * wide, y(-end), -end), P(k * l, y(-end), -end)], [0, -1, 0], edge);
  }
}

function plant(p: RoofPart, s: Sheets, at: P3): void {
  const { at: P, way } = placer(p);
  const head = p.kind === 'head', [a, b] = [p.w / 2, p.deep / 2];
  const c: Rgb = head ? mix(p.own < 0.5 ? WHITE : CREAM, ZINC, 0.35) : mix(STEEL, WHITE, p.own * 0.5);
  const lid = head ? mix(p.colour, ZINC, 0.4) : mix(c, ZINC, 0.3);
  const tops = s.tops.get('bitumen') ?? s.tops.set('bitumen', new Sheet(at)).get('bitumen')!;
  const top = [P(-a, p.h, b), P(a, p.h, b), P(a, p.h, -b), P(-a, p.h, -b)];
  (head ? tops : s.body).face(top, [0, 1, 0], lid);
  s.far.face(top, [0, 1, 0], lid);
  const round: [number, number, number, number, P3][] = [[-a, b, a, b, way(0, 0, 1)], [a, b, a, -b, way(1, 0, 0)], [a, -b, -a, -b, way(0, 0, -1)], [-a, -b, -a, b, way(-1, 0, 0)]];
  for (const [i, [x0, z0, x1, z1, out]] of round.entries()) {
    const wall = (y0: number, y1: number, d: number, inset: number, col: Rgb, far = false): void => {
      const [l, m] = [Math.hypot(x1 - x0, z1 - z0), (t: number): [number, number] => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]];
      const [q, r] = [m(inset / l), m(1 - inset / l)];
      const o = placer({ ...p, x: p.x + out[0] * d, z: p.z + out[2] * d }).at;
      const f = [o(q[0], y0, q[1]), o(r[0], y0, r[1]), o(r[0], y1, r[1]), o(q[0], y1, q[1])];
      s.body.face(f, out, col);
      if (far) s.far.face(f, out, col);
    };
    wall(-SUNK, p.h, 0, 0, c, true);
    const long = Math.hypot(x1 - x0, z1 - z0);
    if (head && i === 0 && long > 1.6) wall(0.05, 2.05, 0.02, long / 2 - 0.45, ZINC); // its door
    // the grilles of a unit: dark strips
    if (!head && long > 0.7) for (let y = 0.3 * p.h; y < 0.85 * p.h; y += 0.14) wall(y, y + 0.08, 0.012, 0.1, mix(c, SLATE, 0.75));
  }
}

/** Metres from the eye beyond which they are not drawn: a dormer of 1.4 m is then under three pixels high in a picture of 1080 lines. */
export const LAST = 450;

/** Flat dormers side by side with less than 45 cm between them: wide lids would touch. Gives the numbers (`own`) of their houses, so a row stays alike. */
export function tightRows(parts: readonly RoofPart[]): Set<number> {
  const flat = parts.filter((p) => p.kind === 'flat');
  return new Set(flat.filter((p) => flat.some((q) => {
    if (q === p || q.own !== p.own || Math.cos(q.yaw - p.yaw) < 0.9) return false;
    const [dx, dz, s, c] = [q.x - p.x, q.z - p.z, Math.sin(p.yaw), Math.cos(p.yaw)];
    return Math.abs(c * dx - s * dz) - (p.w + q.w) / 2 < 0.45 && Math.abs(s * dx + c * dz) < Math.max(p.deep, q.deep);
  })).map((p) => p.own));
}

export interface Made {
  near: THREE.Object3D[];
  far: THREE.Mesh | null;
}

/** The meshes of one chunk. `windows` makes instances of the houses' own kit. `light`: the simple level only. */
export const buildParts = (...a: Parameters<typeof partsInSteps>): Made => atOnce(partsInSteps(...a));

/** The same in steps of well under a millisecond: a chunk is built while somebody plays. */
export function* partsInSteps(parts: readonly RoofPart[], mats: Readonly<Record<string, THREE.Material>>, windows: (part: string, panes: readonly Pane[]) => THREE.Object3D, light = false, kit?: Kit): Steps<Made> {
  const p0 = parts[0]!;
  const at: P3 = [Math.round(p0.x), Math.round(p0.y), Math.round(p0.z)];
  const s: Sheets = { body: new Sheet(at), tops: new Map(), far: new Sheet(at), panes: [] };
  const tight = kit && !light ? tightRows(parts) : null;
  for (const p of parts) {
    if (p.kind === 'unit' || p.kind === 'head') (kit && !light ? plantFromKit : plant)(p, s, at, kit!);
    else dormer(p, s, at, light ? undefined : kit, tight?.has(p.own));
    yield;
  }
  const far = s.far.mesh(mats.far, true);
  if (far) {
    far.name = 'roof parts far';
    far.userData.shadow = 'receive';
  }
  if (light) return { near: [], far };
  const near: THREE.Object3D[] = [];
  for (const [cover, sheet] of [['trim', s.body] as const, ...s.tops]) {
    yield;
    const m = sheet.mesh(mats[cover] ?? mats.tiles);
    if (m) near.push(m);
  }
  for (const m of near) {
    m.name = 'roof parts';
    m.userData.shadow = 'both';
    m.layers.set(LAYER_DETAIL);
  }
  for (const part of ['win1', 'win2', 'win3']) {
    yield;
    const own = s.panes.filter((q) => q.part === part);
    if (own.length) near.push(Object.assign(windows(part, own), { name: `roof parts ${part}` }));
  }
  return { near, far };
}

/** Does a point (a roof window by rule, a solar panel) lie under one of them? */
export function under(parts: readonly RoofPart[], x: number, z: number): boolean {
  return parts.some((p) => {
    const [dx, dz, s, c] = [x - p.x, z - p.z, Math.sin(p.yaw), Math.cos(p.yaw)];
    const [r, o] = [c * dx - s * dz, s * dx + c * dz];
    const [from, to] = p.kind === 'unit' || p.kind === 'head' ? [-p.deep / 2, p.deep / 2] : [-p.deep, 0];
    return Math.abs(r) < p.w / 2 + 0.6 && o > from - 0.8 && o < to + 0.8;
  });
}

/** Gives each part the colour its roof is drawn in now: rows of houses are repainted while a tile loads (house-families/). `roofs`: the meshes of a chunk. */
export const takeColours = (...a: Parameters<typeof coloursInSteps>): void => atOnce(coloursInSteps(...a));

export function* coloursInSteps(parts: readonly RoofPart[], roofs: readonly THREE.Mesh[]): Steps<void> {
  const left = new Set(parts);
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  for (const o of roofs) {
    const { position: P, normal: N, color: C } = o.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const all = o.geometry.index!;
    for (let i = 0; i < all.count && left.size; i += 3) {
      if (i % 384 === 0) yield;
      const first = all.getX(i);
      if (N!.getY(first) < 0.25) continue;
      v.forEach((p, k) => p.fromBufferAttribute(P!, all.getX(i + k)).applyMatrix4(o.matrix));
      const [a, b, c] = v, den = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      for (const p of left) {
        // a step up the slope: the foot of a dormer may stand on the very edge
        const x = p.x - Math.sin(p.yaw) * 0.3, z = p.z - Math.cos(p.yaw) * 0.3;
        const s = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / den, t = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / den;
        if (!(s >= 0 && t >= 0 && s + t <= 1) || Math.abs(s * a.y + t * b.y + (1 - s - t) * c.y - p.y) > 1.2) continue;
        p.colour = [C!.getX(first), C!.getY(first), C!.getZ(first)];
        left.delete(p);
      }
    }
  }
}
