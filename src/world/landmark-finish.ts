// Corrections laid over a published landmark model when it is loaded: other colours for single materials, parts cut out, a round tower's width, and
// small extra models beside it or in the place of what was cut, or a newer model instead of it. The world folder stays as it is. What to correct is content of the region: content/landmarks/finish.json.
// Every landmark's corrections have a switch of their own (`palaceLook`, `castleTower`; the town hall has two, `janWellem` and `townHall`); `palaceTones` adds the block `tones`. No material and no shader of its own: only what the corners carry and the triangles change.
import * as THREE from 'three';
import data from '@region/content/landmarks/finish.json';
import { isOn, type SwitchName } from '../core/switches';

type Three = [number, number, number];
export interface ColourRule {
  /** Building parts (the model's groups); none = all. */
  parts?: string[];
  material: string;
  /** A baked colour, linear: every shade of it is multiplied by `to` / `like`. */
  like?: Three;
  /** Or baked colours as bytes: replaced by `to`. */
  exact?: Three[];
  faces?: 'up' | 'side';
  to: Three;
  /**
   * Metres by which the height in the texture coordinates goes up. The house material (houses.ts, `weather`) takes it for the
   * height above the street and dirties the lowest metre; these models count it from their floor, so that all below it was dirt.
   */
  raise?: number;
}
/** Everything of the published model inside this box goes; in the frame of the landmark's files (world place minus anchor). */
export interface Cut {
  min: Three;
  max: Three;
}
/** A round tower made wider or slimmer about the upright axis through the origin of its files. Heights are metres above `foot`. */
export interface Girth {
  foot: number;
  /** The published model is this wide (`radius`) at most between these heights: one that is not has been built anew and stays as it is. */
  was: { from: number; to: number; radius: number };
  /** For corners nearer to the axis than `inside` (none = all): factors by height, straight between them. The first that covers a corner counts. */
  rules: { what: string; inside?: number; rows: [height: number, factor: number][] }[];
}
export interface Finish {
  switch: SwitchName;
  cut?: Cut[];
  girth?: Girth;
  /** The model brings its own railing, corners [x, z] in the world (barriers/own-railing.ts). */
  railing?: [number, number][];
  /** Files in public/models/landmarks/, in the frame of the landmark. */
  extra?: string[];
  /** The same for near by only, each with a switch of its own. */
  near?: { file: string; switch: SwitchName }[];
  /** The same, detailed: loaded with the detailed level; a part of the same name in `extra` stands in for it far away. */
  extraNear?: string[];
  /** A clock with hands of its own, in the frame of the landmark: its middle and the way it looks. The parts `clock_hour` and
   *  `clock_minute` of the extra models point to twelve and are turned to the game's time. */
  clock?: { at: Three; out: Three };
  /** The rules colour the steps: landmarks.ts leaves them alone. */
  keepSteps?: boolean;
  /** Files in public/models/landmarks/ that take the place of the world's own two levels. Same anchor and materials. */
  files?: { near: string[]; far: string[] };
  /** A part of the baked solid shape that the newer model has elsewhere: turned round the landmark's upright axis. */
  solids?: TurnedSolid;
  colours: ColourRule[];
  /** Materials without rain streaks under the eaves. */
  dry?: string[];
  /** With the switch `palaceTones`: `colours` go before the ones above. */
  tones?: { colours: ColourRule[]; dry: string[] };
}

/** Texture coordinates are stored in 1/256 m. */
const UV = 256;
export interface TurnedSolid {
  tile: string;
  centre: [number, number];
  /** Corners this far from the axis belong to the part … */
  radius: [number, number];
  /** … but not those of the round wall it leans on. */
  except: [number, number];
  /** … at these heights … */
  y: [number, number];
  /** … and in these directions, before it is turned: degrees, 0 = east, 90 = south. */
  sector: [number, number];
  /** Degrees, clockwise seen from above. */
  turn: number;
  /** The front corners (beyond the round wall) go out by this factor, when the newer part is deeper. */
  reach?: number;
}

/** Two colours of the same hue may differ this much, as a share, after being stored in bytes. */
const HUE = 0.035;
const FULL = 0.996;

const all = data as unknown as Record<string, Finish | Finish[] | undefined>;
/** Every set of corrections of a landmark, switched on or not. */
export const finishesOf = (name: string): Finish[] => [all[name] ?? []].flat().map((f) => (f.tones && isOn('palaceTones') ? { ...f, colours: [...f.tones.colours, ...f.colours], dry: f.tones.dry } : f));
/** The first of them. */
export const finishOf = (name: string): Finish | null => finishesOf(name)[0] ?? null;

/** No rain streaks: the colour's alpha is metres below the eaves / 20, and full means far below any. */
export function keepDry(geometry: THREE.BufferGeometry): void {
  const c = geometry.getAttribute('color');
  if (!c || c.itemSize < 4) return;
  for (let i = 0; i < c.count; i++) c.setW(i, 1);
  c.needsUpdate = true;
}

/** The corrections that are switched on, as one; null = the landmark stays as published. */
export function finishInUse(name: string): Omit<Finish, 'switch'> | null {
  const on = finishesOf(name).filter((f) => isOn(f.switch));
  if (!on.length) return null;
  const join = <T>(pick: (f: Finish) => T[] | undefined): T[] => on.flatMap((f) => pick(f) ?? []);
  return {
    cut: join((f) => f.cut), extra: join((f) => f.extra), extraNear: join((f) => f.extraNear), near: join((f) => f.near), colours: join((f) => f.colours), dry: join((f) => f.dry),
    keepSteps: on.some((f) => f.keepSteps), clock: on.find((f) => f.clock)?.clock, girth: on.find((f) => f.girth)?.girth, files: on.find((f) => f.files)?.files, solids: on.find((f) => f.solids)?.solids,
  };
}
/** Turns a hand that points to twelve in its file (`file` = its matrix there) to the minute of the day. */
export function turnHand(hand: THREE.Object3D, file: THREE.Matrix4, clock: NonNullable<Finish['clock']>, minute: number): void {
  const round = hand.name.startsWith('clock_hour') ? 720 : 60;
  const [at, out] = [new THREE.Vector3(...clock.at), new THREE.Vector3(...clock.out).normalize()];
  hand.matrixAutoUpdate = false;
  // clockwise for whoever stands before it
  hand.matrix.makeTranslation(at).multiply(new THREE.Matrix4().makeRotationAxis(out, (-2 * Math.PI * (minute % round)) / round));
  hand.matrix.multiply(new THREE.Matrix4().makeTranslation(at.negate())).multiply(file);
  hand.updateMatrixWorld(true);
}

/** Takes out the triangles that lie inside a box; `matrix` = place of the mesh in the landmark's frame. Returns how many went. */
export function cutOut(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, cuts: readonly Cut[]): number {
  const index = geometry.index;
  const at = geometry.getAttribute('position');
  if (!index) return 0;
  const boxes = cuts.map((c) => new THREE.Box3(new THREE.Vector3(...c.min), new THREE.Vector3(...c.max)));
  const p = new THREE.Vector3();
  const inside = new Int8Array(at.count).fill(-1); // number of the box a corner lies in
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i).applyMatrix4(matrix);
    inside[i] = boxes.findIndex((b) => b.containsPoint(p));
  }
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (inside[a]! < 0 || inside[a] !== inside[b] || inside[a] !== inside[c]) kept.push(a, b, c);
  }
  const gone = (index.count - kept.length) / 3;
  if (gone) geometry.setIndex(at.count > 65535 ? new THREE.BufferAttribute(new Uint32Array(kept), 1) : new THREE.BufferAttribute(new Uint16Array(kept), 1));
  return gone;
}

/** Largest distance from the axis between the heights that `was` names; 0 = this mesh has nothing there. */
export function girthOf(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, { foot, was }: Girth): number {
  const at = geometry.getAttribute('position');
  const p = new THREE.Vector3();
  let most = 0;
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i).applyMatrix4(matrix);
    if (p.y - foot >= was.from && p.y - foot <= was.to) most = Math.max(most, Math.hypot(p.x, p.z));
  }
  return most;
}

/** Moves every corner out from the axis, or in, by the rules; returns how many moved. */
export function widen(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, { foot, rules }: Girth): number {
  const at = geometry.getAttribute('position');
  const back = matrix.clone().invert();
  const p = new THREE.Vector3();
  let moved = 0;
  for (let i = 0; i < at.count; i++) {
    p.fromBufferAttribute(at, i).applyMatrix4(matrix);
    const h = p.y - foot;
    const r = Math.hypot(p.x, p.z);
    const rule = rules.find(({ inside, rows }) => r < (inside ?? Infinity) && h >= rows[0]![0] && h <= rows.at(-1)![0]);
    if (!rule) continue;
    const k = Math.max(1, rule.rows.findIndex(([y]) => y >= h));
    const [a, b] = [rule.rows[k - 1]!, rule.rows[k]!];
    const f = a[1] + ((b[1] - a[1]) * (h - a[0])) / (b[0] - a[0]);
    if (Math.abs(f - 1) < 1e-4) continue;
    p.set(p.x * f, p.y, p.z * f).applyMatrix4(back);
    at.setXYZ(i, p.x, p.y, p.z);
    moved++;
  }
  if (moved) at.needsUpdate = true;
  return moved;
}

/** Turns the corners of one part of a solid shape in place; returns how many moved. */
export function turnSolid(vertices: Float32Array, s: TurnedSolid): number {
  const [c, n] = [Math.cos((s.turn * Math.PI) / 180), Math.sin((s.turn * Math.PI) / 180)];
  const within = (v: number, [a, b]: [number, number]): boolean => v >= a && v <= b;
  let moved = 0;
  for (let i = 0; i < vertices.length; i += 3) {
    const [x, z] = [vertices[i]! - s.centre[0], vertices[i + 2]! - s.centre[1]];
    const r = Math.hypot(x, z);
    if (!within(r, s.radius) || within(r, s.except) || !within(vertices[i + 1]!, s.y) || !within(((Math.atan2(z, x) * 180) / Math.PI + 360) % 360, s.sector)) continue;
    const k = r > s.except[1] ? (s.reach ?? 1) : 1;
    vertices[i] = s.centre[0] + (x * c - z * n) * k;
    vertices[i + 2] = s.centre[1] + (x * n + z * c) * k;
    moved++;
  }
  return moved;
}

/** Fits the baked solids of a tile to the newer models that stand in it. Once per file read. */
export function fitSolids(tile: string, vertices: Float32Array): void {
  for (const name of Object.keys(data)) {
    const s = finishInUse(name)?.solids;
    if (s?.tile === tile) turnSolid(vertices, s);
  }
}

/** Applies the first fitting rule to every corner; returns how many corners changed. */
export function recolour(geometry: THREE.BufferGeometry, part: string, material: string, rules: ColourRule[]): number {
  const mine = rules.filter((r) => r.material === material && (!r.parts || r.parts.includes(part)));
  const c = geometry.getAttribute('color');
  const n = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  let raised = false;
  if (!mine.length || !c) return 0;
  let changed = 0;
  for (let i = 0; i < c.count; i++) {
    const r = c.getX(i);
    const g = c.getY(i);
    const b = c.getZ(i);
    const up = n ? n.getY(i) > 0.7 : false;
    for (const rule of mine) {
      if (rule.faces && (rule.faces === 'up') !== up) continue;
      const [x, y, z] = rule.to;
      if (rule.exact) {
        if (!rule.exact.some(([p, q, s]) => Math.round(r * 255) === p && Math.round(g * 255) === q && Math.round(b * 255) === s)) continue;
        c.setXYZ(i, x, y, z);
      } else if (rule.like) {
        const [p, q, s] = rule.like;
        // the shade is read from the darkest channel: a highlight may be cut off at 1 in the others
        const k = Math.max(b / s, ...[r / p, g / q].filter((_, at) => [r, g][at]! < FULL));
        // dark corners are stored coarsely: one byte step is allowed on top
        const fits = (is: number, like: number): boolean => is >= FULL || Math.abs(is / like - k) <= HUE * k + 0.004 / like;
        if (!fits(r, p) || !fits(g, q) || !fits(b, s)) continue;
        c.setXYZ(i, Math.min(1, k * x), Math.min(1, k * y), Math.min(1, k * z));
      } else continue;
      if (rule.raise && uv) {
        uv.setY(i, uv.getY(i) + rule.raise * UV);
        raised = true;
      }
      changed++;
      break;
    }
  }
  if (changed) c.needsUpdate = true;
  if (raised) uv!.needsUpdate = true;
  return changed;
}
