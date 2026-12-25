// The goal in the world: a column of light, a ring on the ground, and the item to pick up.
import * as THREE from 'three';
import { apart } from '../core/coords';
import { builder, triangles } from '../core/shapes';
import type { GroundAt, Vec3 } from '../core/types';
import { unlit } from '../world/night/unlit';

const HEIGHT = 220;
const COLOR = 0xff7a1a;
const RING_SEGMENTS = 64;

export class Beacon {
  private column: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  /** A dark rim round the column: against a low sun the light alone drowns in the haze. */
  private rim: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial> | null = null;
  private item: THREE.Group;
  private time = 0;
  private color: THREE.Color;
  target: Vec3 | null = null;

  constructor(
    scene: THREE.Scene,
    private groundAt: GroundAt,
    color = COLOR,
    rimmed = false,
  ) {
    this.color = new THREE.Color(color);
    const geo = new THREE.CylinderGeometry(1, 1, HEIGHT, 24, 1, true);
    geo.translate(0, HEIGHT / 2, 0);
    // strong at the foot, fading out towards the top
    const y = geo.getAttribute('position');
    const colors = new Float32Array(y.count * 4).fill(1);
    for (let i = 0; i < y.count; i++) colors[i * 4 + 3] = y.getY(i) > 1 ? 0 : 1;
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    const glow = { color, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false } as const;
    this.column = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ ...glow, vertexColors: true }));
    this.ring = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ ...glow, opacity: 0.75 }));
    this.column.renderOrder = this.ring.renderOrder = 5;
    if (rimmed) {
      this.rim = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ ...glow, color: 0x2a1c00, vertexColors: true }));
      this.rim.renderOrder = 4;
      this.rim.scale.set(1.45, 1, 1.45);
      this.column.add(this.rim);
    }
    this.item = makeBasket();
    this.column.visible = this.ring.visible = this.item.visible = false;
    scene.add(this.column, this.ring, this.item);
  }

  /** Moves the beacon; `radius` is the size of the ring, `withItem` lays the item there. `across`: a gate over a motorway in place of the ring, `radius` to each side of the way it is driven through. */
  set(target: Vec3 | null, radius = 2, withItem = false, across: { ux: number; uz: number } | null = null): void {
    this.target = target;
    this.column.visible = this.ring.visible = target !== null;
    this.item.visible = target !== null && withItem;
    if (!target) return;
    this.column.position.set(target.x, target.y, target.z);
    this.item.position.set(target.x, target.y, target.z);
    this.ring.geometry.dispose();
    this.ring.geometry = across ? this.portal(target, radius, across) : this.ringOnGround(target, radius);
  }

  update(dt: number, player: Vec3): void {
    if (!this.target) return;
    this.time += dt;
    const d = apart(player, this.target);
    // stays wide enough to see from far away, and gets out of the way close up
    const r = Math.max(0.9, d / 130);
    this.column.scale.set(r, 1, r);
    unlit(this.column.material.color, this.color);
    unlit(this.ring.material.color, this.color);
    this.column.material.opacity = 0.08 + (this.rim ? 0.72 : 0.5) * Math.min(1, d / 60);
    if (this.rim) this.rim.material.opacity = 0.35 * Math.min(1, d / 60);
    this.ring.material.opacity = 0.6 + 0.2 * Math.sin(this.time * 3);
    this.item.rotation.y = this.time * 0.8;
  }

  /** Two posts, a beam above the lorries and a stripe on the road, flat, facing the one who comes: seen from far off and gone past in a blink. */
  private portal(c: Vec3, half: number, { ux, uz }: { ux: number; uz: number }): THREE.BufferGeometry {
    const pos: number[] = [];
    const index: number[] = [];
    /** Four corners: metres right of the middle, up, and along the way. */
    const quad = (...corners: [number, number, number][]): void => {
      const k = pos.length / 3;
      for (const [side, up, on] of corners) pos.push(c.x - uz * side + ux * on, c.y + up, c.z + ux * side + uz * on);
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    const [top, thick] = [7.2, 0.45];
    for (const s of [-half, half - thick]) quad([s, 0, 0], [s + thick, 0, 0], [s + thick, top, 0], [s, top, 0]);
    quad([-half, top, 0], [half, top, 0], [half, top + 0.8, 0], [-half, top + 0.8, 0]);
    quad([-half, 0.1, -0.6], [half, 0.1, -0.6], [half, 0.1, 0.6], [-half, 0.1, 0.6]);
    return triangles(pos, index);
  }

  /** Every point of the ring sits on the terrain, so slopes do not swallow it. */
  private ringOnGround(c: Vec3, radius: number): THREE.BufferGeometry {
    const pos: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= RING_SEGMENTS; i++) {
      const a = (i / RING_SEGMENTS) * Math.PI * 2;
      for (const r of [radius - 0.35, radius]) {
        const x = c.x + Math.cos(a) * r;
        const z = c.z + Math.sin(a) * r;
        pos.push(x, (this.groundAt(x, z) ?? c.y) + 0.08, z);
      }
      if (i < RING_SEGMENTS) {
        const k = i * 2;
        index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    return triangles(pos, index);
  }
}

/** Placeholder for every item: a small basket with a cloth and a handle. */
function makeBasket(): THREE.Group {
  const g = new THREE.Group();
  const wicker = new THREE.MeshLambertMaterial({ color: 0xa8703a });
  const cloth = new THREE.MeshLambertMaterial({ color: 0xd8433b });
  const { add, box } = builder(g);
  box(0.55, 0.28, 0.36, 0, 0.14, 0, wicker);
  box(0.5, 0.05, 0.31, 0, 0.3, 0, cloth);
  add(new THREE.TorusGeometry(0.2, 0.022, 8, 20, Math.PI), wicker, 0, 0.28);
  return g;
}
