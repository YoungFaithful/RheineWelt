// Corrections laid over a published landmark model when it is loaded: other colours for single materials, parts cut out, and
// small extra models beside it or in the place of what was cut, or a newer model instead of it. The world folder stays as it is. What to correct is content of the region: content/landmarks/finish.json.
// Every landmark's corrections have a switch of their own (`palaceLook`, `janWellem`, `castleTower`). No material and no shader of its own: only vertex colours and triangles change.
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
}
/** Everything of the published model inside this box goes; in the frame of the landmark's files (world place minus anchor). */
export interface Cut {
  min: Three;
  max: Three;
}
export interface Finish {
  switch: SwitchName;
  cut?: Cut[];
  /** The model brings its own railing, corners [x, z] in the world (barriers/own-railing.ts). */
  railing?: [number, number][];
  /** Files in public/models/landmarks/, in the frame of the landmark. */
  extra?: string[];
  /** The same, detailed: loaded with the detailed level; a part of the same name in `extra` stands in for it far away. */
  extraNear?: string[];
  /** The rules colour the steps: landmarks.ts leaves them alone. */
  keepSteps?: boolean;
  /** Files in public/models/landmarks/ that take the place of the world's own two levels. Same anchor and materials. */
  files?: { near: string[]; far: string[] };
  /** A part of the baked solid shape that the newer model has elsewhere: turned round the landmark's upright axis. */
  solids?: TurnedSolid;
  colours: ColourRule[];
}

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

const all = data as unknown as Record<string, Finish | undefined>;
export const finishOf = (name: string): Finish | null => all[name] ?? null;
/** The corrections that are switched on. */
export function finishInUse(name: string): Finish | null {
  const f = finishOf(name);
  return f && isOn(f.switch) ? f : null;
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
  for (const name of Object.keys(all)) {
    const s = all[name]?.solids;
    if (s?.tile === tile && finishInUse(name)) turnSolid(vertices, s);
  }
}

/** Applies the first fitting rule to every corner; returns how many corners changed. */
export function recolour(geometry: THREE.BufferGeometry, part: string, material: string, rules: ColourRule[]): number {
  const mine = rules.filter((r) => r.material === material && (!r.parts || r.parts.includes(part)));
  const c = geometry.getAttribute('color');
  const n = geometry.getAttribute('normal');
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
      changed++;
      break;
    }
  }
  if (changed) c.needsUpdate = true;
  return changed;
}
