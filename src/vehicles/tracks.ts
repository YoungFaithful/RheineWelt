// Tyre marks that stay on the ground: free roam and races (tyre-effects.ts).
import * as THREE from 'three';

/** Dark bands on the ground, one per wheel, kept until `clear`. The oldest go when the store is full. */
export class Tracks {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private tint: Float32Array;
  private next = 0;
  private used = 0;
  private last = new Map<number, { x: number; y: number; z: number; sx: number; sz: number }>();

  constructor(colour: THREE.ColorRepresentation, private width = 0.2, private max = 9000) {
    this.pos = new Float32Array(max * 12);
    this.tint = new Float32Array(max * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('strength', new THREE.BufferAttribute(this.tint, 1).setUsage(THREE.DynamicDrawUsage));
    const index = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) index.set([0, 2, 1, 1, 2, 3].map((k) => k + i * 4), i * 6);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setDrawRange(0, 0);
    const m = new THREE.MeshBasicMaterial({ color: colour, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('void main() {', 'attribute float strength;\nvarying float vStrength;\nvoid main() {\n\tvStrength = strength;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vStrength;\nvoid main() {').replace('#include <color_fragment>', 'diffuseColor.a *= vStrength;');
    };
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.userData.shadow = 'none';
    this.mesh.renderOrder = 2;
  }

  /** The wheel is here now; `strength` 0 lifts it. */
  put(wheel: number, x: number, y: number, z: number, strength: number): void {
    const was = this.last.get(wheel);
    if (strength <= 0.02) {
      this.last.delete(wheel);
      return;
    }
    const d = was ? Math.hypot(x - was.x, z - was.z) : 0;
    if (was && d < 0.14) return;
    if (!was || d > 2) {
      this.last.set(wheel, { x, y, z, sx: 0, sz: 0 });
      return;
    }
    const half = this.width / 2;
    const sx = ((z - was.z) / d) * half;
    const sz = (-(x - was.x) / d) * half;
    const [ox, oz] = was.sx || was.sz ? [was.sx, was.sz] : [sx, sz];
    const i = this.next;
    const up = 0.012;
    this.pos.set([was.x + ox, was.y + up, was.z + oz, was.x - ox, was.y + up, was.z - oz, x + sx, y + up, z + sz, x - sx, y + up, z - sz], i * 12);
    this.tint.set([strength, strength, strength, strength], i * 4);
    this.next = (i + 1) % this.max;
    this.used = Math.max(this.used, i + 1);
    this.last.set(wheel, { x, y, z, sx, sz });
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.used * 6);
    for (const [name, k] of [['position', 12], ['strength', 4]] as const) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      a.addUpdateRange(i * k, k);
      a.needsUpdate = true;
    }
  }

  get count(): number {
    return this.used;
  }

  clear(): void {
    this.next = this.used = 0;
    this.last.clear();
    this.mesh.geometry.setDrawRange(0, 0);
  }
}
