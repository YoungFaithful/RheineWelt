// The run-up of a jump place in the world: a mark where it begins and arrows on the ground up to the take-off.
// One place at a time, made when the player comes near; at most ARROWS arrows in one draw call.
import * as THREE from 'three';
import type { GroundAt } from '../../../core/types';
import { unlit } from '../../../world/night/unlit';
import { Mark } from '../view';
import type { Place } from './rules';

export const JUMP_COLOUR = 0x5ce1ff;
const ARROWS = 16;

export class Lane {
  private arrows: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private mark: Mark | null = null;
  private place: Place | null = null;
  private colour = new THREE.Color(JUMP_COLOUR);

  constructor(private scene: THREE.Scene, private standAt: GroundAt) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d')!;
    g.strokeStyle = '#fff';
    g.lineWidth = 22;
    g.lineJoin = 'miter';
    for (const y of [70, 112]) {
      g.beginPath();
      g.moveTo(16, y);
      g.lineTo(64, y - 48);
      g.lineTo(112, y);
      g.stroke();
    }
    const flat = new THREE.PlaneGeometry(2.6, 2.6);
    flat.rotateX(-Math.PI / 2); // on the ground, its point towards −z
    this.arrows = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), color: JUMP_COLOUR, transparent: true, opacity: 0.85, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), ARROWS);
    this.arrows.name = 'stunt-lane';
    this.arrows.count = 0;
    this.arrows.frustumCulled = false;
    this.arrows.renderOrder = 4;
    this.arrows.userData.shadow = 'none';
    scene.add(this.arrows);
  }

  /** Where the run-up of a place begins. */
  static start(p: Place): { x: number; z: number } {
    return { x: p.x + Math.sin(p.heading) * p.run, z: p.z + Math.cos(p.heading) * p.run };
  }

  show(p: Place | null): void {
    if (p === this.place) return;
    this.mark?.dispose();
    this.mark = null;
    this.arrows.count = 0;
    this.place = p;
    if (!p) return;
    const s = Lane.start(p);
    this.mark = new Mark(this.scene, s.x, this.standAt(s.x, s.z) ?? 0, s.z, JUMP_COLOUR, 4);
    const [fx, fz] = [-Math.sin(p.heading), -Math.cos(p.heading)];
    const m = new THREE.Matrix4();
    const [ahead, up, right, at] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const n = Math.min(ARROWS, Math.floor(p.run / 8));
    for (let i = 0; i < n; i++) {
      const d = p.run - 6 - (i * (p.run - 10)) / Math.max(1, n - 1);
      const y = (k: number, side = 0): number => this.standAt(p.x - fx * (d - k) - fz * side, p.z - fz * (d - k) + fx * side) ?? 0;
      // lies on the slope along the way and across it
      ahead.set(fx * 2.6, y(1.3) - y(-1.3), fz * 2.6).normalize();
      right.set(-fz * 2.6, y(0, 1.3) - y(0, -1.3), fx * 2.6).normalize();
      up.crossVectors(right, ahead).normalize();
      right.crossVectors(ahead, up);
      at.set(p.x - fx * d, y(0) + 0.07, p.z - fz * d);
      m.makeBasis(right, up, ahead.negate()).setPosition(at);
      this.arrows.setMatrixAt(i, m);
    }
    this.arrows.count = n;
    this.arrows.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, eye: { x: number; z: number }, shown: boolean): void {
    this.mark?.update(dt, eye, shown);
    this.arrows.visible = shown && this.arrows.count > 0;
    if (this.arrows.visible) unlit(this.arrows.material.color, this.colour);
  }
}
