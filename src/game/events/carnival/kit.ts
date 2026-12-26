// What the opening and the parade have in common: the material, the crowd, places in the frame of a thing, and people
// packed on a square. Building is done in steps (generators), a few milliseconds of it per picture.
import * as THREE from 'three';
import { compassToHeading } from '../../../core/coords';
import type { BoxCollision } from '../../../core/types';
import type { World } from '../../../world/world';
import type { Player } from '../../../player/player';
import { confetti, confettiMaterial } from '../shared/confetti';
import { somebody, type Crowds, type Lot, type Reveller } from '../shared/crowd';
import { clock } from '../shared/crowd/material';
import type { MoveName } from '../shared/crowd/moves';
import { Lettering, paintMaterial, Workshop } from '../shared/paint';
import { garland } from './stands';

/** Numbers by chance that are the same every time. */
export function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export interface Place { x: number; z: number; to: number }
export interface Packed { from: number[]; to: number[]; pitch: number; share: number }
/** Ground nobody of the crowd stands on. */
export type Taken = (x: number, z: number) => boolean;
export type Steps = Generator<void, void>;
/** [x, z, r]: nobody stands there, a picture is taken from it. */
export type Keep = readonly [number, number, number];

/** A place in the frame of something that looks towards `heading` (−z) … in the world. */
export function out(at: { x: number; z: number }, heading: number, x: number, z: number): { x: number; z: number } {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  return { x: at.x + x * c + z * s, z: at.z - x * s + z * c };
}

/** A piece of ground in the frame of a place. */
export function patch(at: Place, x: readonly [number, number], z: readonly [number, number]): Taken {
  const h = compassToHeading(at.to);
  const [c, s] = [Math.cos(h), Math.sin(h)];
  return (a, b) => {
    const [dx, dz] = [a - at.x, b - at.z];
    const [u, v] = [dx * c - dz * s, dx * s + dz * c];
    return u > x[0] && u < x[1] && v > z[0] && v < z[1];
  };
}

/** Places looked at before the next pause: each asks the walls. */
const PAUSE = 60;

export class Kit {
  readonly group = new THREE.Group();
  readonly letters = new Lettering();
  readonly paint = paintMaterial(this.letters);
  readonly paper = confettiMaterial(clock);
  private lots: Lot[] = [];
  private boxes: BoxCollision[] = [];

  constructor(readonly crowds: Crowds, private world: World, private player: Pick<Player, 'addObstacles'>, private free: (x: number, z: number, y: number) => boolean) {
    this.group.name = 'carnival';
  }

  clear(): void {
    for (const l of this.lots) l.drop();
    this.lots = [];
    for (const o of [...this.group.children]) {
      o.removeFromParent();
      (o as THREE.Mesh).geometry?.dispose();
    }
    this.boxes = [];
    this.letters.clear();
    this.player.addObstacles('carnival', []);
  }

  ground(x: number, z: number): number {
    return this.world.standAt(x, z) ?? 0;
  }

  /** Height of the floor where somebody has room to stand, else null. */
  readonly room = (x: number, z: number): number | null => {
    const y = this.world.standAt(x, z);
    return y !== null && this.free(x, z, y) ? y : null;
  };

  lot(name: string, list: Reveller[]): Lot {
    const l = this.crowds.lot(name, list);
    this.lots.push(l);
    this.group.add(l.root);
    return l;
  }

  workshop(): Workshop {
    return new Workshop(this.letters);
  }

  mesh(w: Workshop, name: string, at: THREE.Vector3, heading = 0): THREE.Mesh {
    const m = w.mesh(this.paint, name);
    m.position.copy(at);
    m.rotation.y = heading;
    this.group.add(m);
    return m;
  }

  /** `at` = the middle of its front edge or its middle, by x and z in its frame. */
  solid(at: Place, x: readonly [number, number], z: readonly [number, number], high: number): void {
    const h = compassToHeading(at.to);
    const y = this.ground(at.x, at.z);
    this.boxes.push({ ...out(at, h, (x[0] + x[1]) / 2, (z[0] + z[1]) / 2), y0: y - 0.5, y1: y + high, hx: (x[1] - x[0]) / 2, hz: (z[1] - z[0]) / 2, rotation: h });
  }
  /** After the crowd has its places: from now on one walks round the things. */
  harden(): void {
    this.player.addObstacles('carnival', this.boxes);
  }

  /** People shoulder to shoulder over a square, everybody looking where `eye` says. */
  *pack(list: Reveller[], random: () => number, { from, to, pitch, share }: Packed, taken: readonly Taken[], keep: readonly Keep[], eye: (x: number, z: number) => number, moves: readonly MoveName[]): Steps {
    let [row, n] = [0, 0];
    for (let z = from[1]!; z < to[1]!; z += pitch * 0.9, row++) {
      for (let x = from[0]! + (row % 2) * pitch * 0.5; x < to[0]!; x += pitch) {
        if (++n % PAUSE === 0) yield;
        const chance = random();
        const at = { x: x + (random() - 0.5) * 0.24, z: z + (random() - 0.5) * 0.24 };
        if (chance > share || taken.some((t) => t(at.x, at.z)) || keep.some(([a, b, r]) => Math.hypot(a - at.x, b - at.z) < r)) continue;
        const y = this.room(at.x, at.z);
        if (y !== null) list.push(somebody(random, { ...at, y, heading: eye(at.x, at.z) + (random() - 0.5) * 0.6 }, moves));
      }
    }
  }

  garlands(list: readonly (readonly (readonly number[])[])[], base: THREE.Vector3): void {
    const w = this.workshop();
    list.forEach(([a, b], i) => garland(w, [a![0]! - base.x, a![1]!, a![2]! - base.z], [b![0]! - base.x, b![1]!, b![2]! - base.z], 1.1, i));
    this.mesh(w, 'garlands', base).userData.shadow = 'none';
  }

  scraps(count: number, box: readonly [number, number, number], at: THREE.Vector3, random: () => number): void {
    const m = confetti(this.paper, count, box, random);
    m.position.copy(at);
    this.group.add(m);
  }
}
