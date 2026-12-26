// The people before a brewery: waiters in blue aprons with a round tray, guests with a glass. Figures of the people pack;
// what they wear and hold is laid onto the joints after each pose.
import * as THREE from 'three';
import type { Models } from '../../../core/models';
import type { PlayerApi, Vec3, WorldApi } from '../../../core/types';
import type { Figure } from '../../../people/figure';
import { aimJoint, softenArms } from '../../../people/arms';
import { rgb, Shape } from '../../../world/market/shape';
import { FootMover, type Free } from '../../blaulicht/movers';
import { PICTURE } from './look';

const APRON = rgb(0x2450a8);
const SEAM = rgb(0x1b3f88);
const STEEL = rgb(0xb9bec2);
const BEER = rgb(0x5a1f0c);
const FOAM = rgb(0xf4ead2);

type Thing = 'apron' | 'tray' | 'glass';
const shapes = new Map<Thing, THREE.BufferGeometry>();
function shapeOf(t: Thing): THREE.BufferGeometry {
  let g = shapes.get(t);
  if (g) return g;
  const s = new Shape(PICTURE.white);
  const beer = (x: number, y: number, z: number): void => {
    s.turned(x, z, [[0, y], [0.027, y], [0.029, y + 0.1]], 8, BEER, 0.12);
    s.turned(x, z, [[0.029, y + 0.1], [0.03, y + 0.125], [0, y + 0.125]], 8, FOAM, 0.1);
  };
  if (t === 'apron') {
    // from the waist to below the knee, open behind; the figure faces −z, y = 0 at the hip
    const [n, open] = [14, 0.75];
    const rings = [[0.17, 0.1], [0.185, -0.1], [0.2, -0.34], [0.215, -0.58]] as const;
    const at = (i: number, k: number, out: number): [number, number, number] => {
      const a = Math.PI + open + ((2 * Math.PI - 2 * open) * k) / n - Math.PI;
      const [r, y] = rings[i]!;
      return [Math.sin(a) * (r + out), y, Math.cos(a) * (r + out) * 0.82];
    };
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < n; k++) {
      const c = k % 7 === 3 ? SEAM : APRON;
      s.quad(at(i + 1, k, 0), at(i + 1, k + 1, 0), at(i, k + 1, 0), at(i, k, 0), c);
      s.quad(at(i + 1, k + 1, -0.004), at(i + 1, k, -0.004), at(i, k, -0.004), at(i, k + 1, -0.004), SEAM);
    }
    // the leather purse in front
    s.box(0.05, -0.02, -0.17, 0.16, 0.13, 0.05, rgb(0x3b2415));
  } else if (t === 'tray') {
    s.turned(0, 0, [[0, 0], [0.2, 0], [0.205, 0.025]], 18, STEEL);
    s.turned(0, 0, [[0.198, 0.012], [0, 0.012]], 18, STEEL);
    for (let i = 0; i < 9; i++) {
      const [a, r] = [i * 0.785, i === 8 ? 0 : 0.135];
      beer(Math.sin(a) * r, 0.012, Math.cos(a) * r);
    }
  } else beer(0, -0.055, 0);
  shapes.set(t, (g = s.geometry()));
  return g;
}

const [a, b, dir] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/** One person before a house. */
export class Patron {
  readonly root: THREE.Group;
  private things: Partial<Record<Thing, THREE.Mesh>> = {};
  /** Right arm: what it does with the thing in its hand; `fist` shakes before the ribs. Never a stretched arm (arms.ts). */
  arm: 'rest' | 'hold' | 'drink' | 'tray' | 'fist' = 'rest';
  private t = Math.random() * 10;

  constructor(readonly figure: Figure, material: THREE.Material, wear: readonly Thing[]) {
    this.root = figure.root;
    for (const w of wear) {
      const m = new THREE.Mesh(shapeOf(w), material);
      m.name = `pub ${w}`;
      m.userData.shadow = 'both';
      m.visible = false;
      this.root.add(m);
      this.things[w] = m;
    }
    figure.over = () => this.pose();
  }

  static make(models: Models, id: string, variant: number, material: THREE.Material, wear: readonly Thing[], size = 1): Patron | null {
    const f = models.figures.make(id, { variant, size });
    return f && new Patron(f, material, wear);
  }

  show(what: Thing, on: boolean): void {
    if (this.things[what]) this.shown.set(what, on);
  }
  private shown = new Map<Thing, boolean>();

  /** The clips turn the joints first; then the arm goes where the tray or the glass is. */
  private pose(): void {
    const bone = (n: string): THREE.Object3D | undefined => this.root.getObjectByName(n);
    const [upper, fore, hand, hip] = [bone('R_UpperArm'), bone('R_Forearm'), bone('R_Hand'), bone('Pelvis')];
    if (!upper || !fore || !hand || !hip) return;
    if (this.arm !== 'rest') {
      const lift = this.arm === 'drink' ? Math.max(0, Math.sin(this.t * 0.9)) ** 0.6 : 0;
      if (this.arm === 'tray') {
        this.aim(upper, fore, 0.55, -0.55, -0.5);
        this.aim(fore, hand, 0.1, 0.96, -0.25);
      } else if (this.arm === 'fist') {
        const shake = Math.sin(this.t * 17);
        this.aim(upper, fore, 0.2, -0.95, 0.12);
        this.aim(fore, hand, -0.18, 0.72 + 0.16 * shake, -0.62 + 0.1 * shake);
      } else {
        this.aim(upper, fore, 0.24 + 0.1 * lift, -0.93 + 0.35 * lift, -0.24 - 0.3 * lift);
        this.aim(fore, hand, -0.3, 0.3 + 0.8 * lift, -0.85 + 0.35 * lift);
      }
    }
    // last of all, whatever the clip or the blending between two clips did: no stiff raised arm
    softenArms(this.root);
    this.root.updateWorldMatrix(true, false);
    hand.updateWorldMatrix(true, false);
    hip.updateWorldMatrix(true, false);
    const { apron, tray, glass } = this.things;
    if (apron) {
      this.root.worldToLocal(a.setFromMatrixPosition(hip.matrixWorld));
      apron.position.set(a.x, a.y, a.z);
      apron.visible = true;
    }
    this.root.worldToLocal(a.setFromMatrixPosition(fore.matrixWorld));
    this.root.worldToLocal(b.setFromMatrixPosition(hand.matrixWorld));
    dir.copy(b).sub(a).normalize();
    if (tray) {
      tray.visible = this.shown.get('tray') !== false;
      tray.position.copy(b).addScaledVector(dir, 0.1);
    }
    if (glass) {
      glass.visible = this.shown.get('glass') !== false;
      glass.position.copy(b).addScaledVector(dir, 0.08);
    }
  }

  private aim(joint: THREE.Object3D, next: THREE.Object3D, x: number, y: number, z: number): void {
    aimJoint(this.root, joint, next, x, y, z);
  }

  place(x: number, y: number, z: number, heading: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.y = heading;
  }
  get head(): Vec3 {
    const p = this.root.position;
    return { x: p.x, y: p.y + 1.95, z: p.z };
  }
  gesture(clip: string, rate = 1, then?: () => void): void {
    if (this.figure.has(clip)) this.figure.play(clip, { rate, ...(then && { then }) });
    else then?.();
  }
  update(dt: number): void {
    this.t += dt;
    this.figure.update(dt);
  }
  dispose(models: Models): void {
    for (const m of Object.values(this.things)) m.removeFromParent();
    models.figures.remove(this.figure);
  }
}

/** Somebody who walks: the same mover the officers on foot use. */
export class Legs {
  readonly mover: FootMover;
  private y: number;
  constructor(private who: Patron, private c: { player: PlayerApi; world: WorldApi }, at: Vec3, heading: number) {
    this.mover = new FootMover(at.x, at.z, heading, 'young');
    this.y = at.y;
    who.place(at.x, at.y, at.z, heading);
  }
  private free: Free = (ax, az, bx, bz) => {
    const { body } = this.c.player;
    if (Math.hypot(bx - ax, bz - az) > 60) return false;
    const y1 = body.floorAt(bx, bz, this.y + 0.5);
    return y1 !== null && Math.abs(y1 - this.y) < Math.max(1.1, Math.hypot(bx - ax, bz - az) * 0.6) && body.walks({ x: ax, y: this.y + 0.9, z: az }, { x: bx, y: y1 + 0.9, z: bz });
  };
  /** Towards a goal at this speed until `near`; null = stands. */
  go(dt: number, goal: { x: number; z: number } | null, speed: number, near: number): void {
    const m = this.mover;
    m.update(dt, goal, speed, near, this.free, (p, q) => this.c.world.route(p, q, { for: 'foot' })?.points ?? null);
    this.y += ((this.c.player.body.floorAt(m.x, m.z, this.y + 0.5) ?? this.y) - this.y) * Math.min(1, dt * 12);
    this.who.place(m.x, this.y, m.z, m.heading);
    this.who.figure.move(m.speed < 0.15 ? 0 : m.speed);
  }
}

export const glassShape = (): THREE.BufferGeometry => shapeOf('glass');

/** The stars round the head of somebody who sits on the pavement: drawn here, on the same kind of sprite as the lines in the air. */
export function starSprites(n: number): THREE.Sprite[] {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffd23e';
  g.strokeStyle = '#7a4a00';
  g.lineWidth = 3;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const [r, a] = [i % 2 ? 11 : 27, (i / 10) * 2 * Math.PI - Math.PI / 2];
    g.lineTo(32 + Math.cos(a) * r, 33 + Math.sin(a) * r);
  }
  (g.closePath(), g.fill(), g.stroke());
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false });
  return Array.from({ length: n }, () => {
    const s = new THREE.Sprite(m);
    s.scale.setScalar(0.028);
    s.renderOrder = 19;
    return s;
  });
}
