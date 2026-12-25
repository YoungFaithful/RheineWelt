// Small things lying about (deposit bottles): which spots are filled, picking up, refilling
// out of the player's sight. The rules are pure; PickupView only draws them.
import * as THREE from 'three';
import { apart, latLonToWorld, nearest, type XZ } from '../core/coords';
import { builder } from '../core/shapes';
import type { GroundAt, PickupDef } from '../core/types';

/** The player picks a thing up from this near, metres. */
const PICK_UP_REACH = 2.5;

export class PickupField {
  readonly spots: XZ[];
  private filled = new Set<number>();
  private timer = 0;
  private spot = (i: number): XZ => this.spots[i]!;

  constructor(
    readonly def: PickupDef,
    private random: () => number = Math.random,
  ) {
    this.spots = def.spots.map(([lat, lon]) => latLonToWorld(lat, lon));
    this.fill();
  }

  active(): number[] {
    return [...this.filled].sort((a, b) => a - b);
  }

  /** Nearest filled spot within reach. */
  inReach(pos: XZ): number | null {
    return nearest(this.filled, this.spot, pos, PICK_UP_REACH);
  }

  take(i: number): boolean {
    return this.filled.delete(i);
  }

  /** One spot is refilled per `refillSeconds`, only far from the player. True when something changed. */
  update(dt: number, pos: XZ): boolean {
    if (this.filled.size >= this.max()) {
      this.timer = 0;
      return false;
    }
    this.timer += dt;
    if (this.timer < this.def.refillSeconds) return false;
    const free = this.free().filter((i) => apart(this.spot(i), pos) > this.def.refillDistance);
    if (!free.length) return false; // as soon as the player has walked on
    this.timer = 0;
    this.filled.add(this.any(free));
    return true;
  }

  /** Reads saved spots; without a save it starts filled. */
  restore(saved: unknown): void {
    this.timer = 0;
    this.filled.clear();
    if (!Array.isArray(saved)) return this.fill();
    for (const i of saved) if (Number.isInteger(i) && this.spots[i as number] && this.filled.size < this.max()) this.filled.add(i as number);
  }

  private fill(): void {
    while (this.filled.size < this.max()) this.filled.add(this.any(this.free()));
  }

  private max(): number {
    return Math.min(this.def.maxActive, this.spots.length);
  }

  private free(): number[] {
    return this.spots.map((_, i) => i).filter((i) => !this.filled.has(i));
  }

  private any(list: number[]): number {
    return list[Math.min(list.length - 1, Math.floor(this.random() * list.length))]!;
  }
}

/** Metres; the glinting ring is about 5 pixels wide there. */
const BOTTLE_SIGHT = 90;

/** Draws the filled spots as bottles that glint a little. */
export class PickupView {
  private bottles: THREE.Group[];
  private glint = new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  private time = 0;

  constructor(
    scene: THREE.Scene,
    private field: PickupField,
    groundAt: GroundAt,
  ) {
    const glass = new THREE.MeshStandardMaterial({ color: 0x1f6b35, roughness: 0.15, metalness: 0 });
    const label = new THREE.MeshStandardMaterial({ color: 0xe8e0c8, roughness: 0.8 });
    const profile = [[0, 0], [0.042, 0], [0.042, 0.17], [0.036, 0.2], [0.015, 0.25], [0.015, 0.31], [0, 0.31]].map(([x, y]) => new THREE.Vector2(x, y));
    const body = new THREE.LatheGeometry(profile, 12);
    const band = new THREE.CylinderGeometry(0.0435, 0.0435, 0.07, 12, 1, true);
    const ring = new THREE.RingGeometry(0.2, 0.26, 24).rotateX(-Math.PI / 2);
    this.bottles = field.spots.map((s, i) => {
      const g = new THREE.Group();
      g.name = `bottle ${i}`;
      const { add } = builder(g);
      add(body, glass);
      add(band, label, 0, 0.11);
      add(ring, this.glint, 0, 0.04);
      g.position.set(s.x, groundAt(s.x, s.z) ?? 0, s.z);
      g.rotation.y = i * 1.7;
      g.visible = false;
      scene.add(g);
      return g;
    });
  }

  /** `eye`: who looks for them; a bottle is 31 cm high, beyond `BOTTLE_SIGHT` it is less than a few pixels. */
  update(dt: number, eye: XZ): void {
    this.time += dt;
    this.glint.opacity = 0.35 + 0.25 * Math.sin(this.time * 3);
    const on = new Set(this.field.active());
    this.bottles.forEach((b, i) => (b.visible = on.has(i) && apart(b.position, eye) < BOTTLE_SIGHT));
  }
}
