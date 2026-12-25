// Lamps, signs and signals that were hit too slowly to fall stand askew afterwards. Only the picture leans: the solid
// stays upright, and the thing stands straight again when its tile comes back.
import * as THREE from 'three';
import type { ObjectCollision } from '../core/types';
import type { What } from './rules';

/** Radians a post leans at most: a lamp little, its light stays where it was. */
const MOST: Partial<Record<What, number>> = { lamp: 0.07, signal: 0.07, sign: 0.24 };
/** m/s from which it gives. */
const FROM = 3;

/** Radians more that a blow of this strength bends it. */
export function leanOf(what: What, strength: number): number {
  const most = MOST[what];
  return !most || strength < FROM ? 0 : most * Math.min(1, 0.3 + (strength - FROM) / 9);
}

const UP = new THREE.Vector3(0, 1, 0);
/** Turned about its foot by `lean`, away along `way` (level, length 1). */
export const askew = (rotation: number, way: { x: number; z: number }, lean: number): THREE.Quaternion =>
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(way.z, 0, -way.x), lean).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rotation));

interface Post {
  o: ObjectCollision;
  way: { x: number; z: number };
  lean: number;
  speed: number;
  to: number;
}

export class Leaning {
  private posts = new Map<string, Post>();
  constructor(private move: (id: string, at: { x: number; y: number; z: number }, turn: THREE.Quaternion) => void) {}

  hit(o: ObjectCollision, what: What, strength: number, way: { x: number; z: number }): void {
    const more = leanOf(what, strength);
    if (!more) return;
    const was = this.posts.get(o.id);
    this.posts.set(o.id, { o, way, lean: was?.lean ?? 0, speed: 0, to: Math.min(MOST[what]!, (was?.to ?? 0) + more) });
  }

  /** It came out of the ground after all. */
  gone(id: string): void {
    this.posts.delete(id);
  }

  update(dt: number): void {
    for (const p of this.posts.values()) {
      if (Math.abs(p.to - p.lean) < 1e-4 && Math.abs(p.speed) < 1e-3) continue;
      // it swings past and settles
      p.speed += ((p.to - p.lean) * 260 - p.speed * 9) * Math.min(dt, 1 / 30);
      p.lean += p.speed * Math.min(dt, 1 / 30);
      this.move(p.o.id, p.o, askew(p.o.rotation, p.way, p.lean));
    }
  }
}
