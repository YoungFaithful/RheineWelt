// Corrections laid over a published landmark model when it is loaded: other colours for single materials, and small extra
// models beside it. The world folder stays as it is. What to correct is content of the region: content/landmarks/finish.json.
// Switch `palaceLook`. No material and no shader of its own: only vertex colours change.
import type * as THREE from 'three';
import data from '@region/content/landmarks/finish.json';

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
export interface Finish {
  /** Files in public/models/landmarks/, in the frame of the landmark. */
  extra?: string[];
  /** The rules colour the steps: landmarks.ts leaves them alone. */
  keepSteps?: boolean;
  colours: ColourRule[];
}

/** Two colours of the same hue may differ this much, as a share, after being stored in bytes. */
const HUE = 0.035;
const FULL = 0.996;

export const finishOf = (name: string): Finish | null => (data as unknown as Record<string, Finish | undefined>)[name] ?? null;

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
