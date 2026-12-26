// Thin grey smoke out of a bonnet: a handful of soft points that rise and start again.
import * as THREE from 'three';

const PUFFS = 26;
const LIFE = 2.6;

function soft(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,.8)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class Smoke {
  private points: THREE.Points;
  private material: THREE.PointsMaterial;
  private at: { x: number; y: number; z: number; age: number }[] = Array.from({ length: PUFFS }, (_, i) => ({ x: 0, y: -999, z: 0, age: (i / PUFFS) * LIFE }));
  private strength = 0;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.PointsMaterial({ size: 0.8, map: soft(), color: 0x8d8f92, transparent: true, opacity: 0, depthWrite: false });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.userData.shadow = 'none';
    scene.add(this.points);
  }

  /** As in burst.ts. */
  twin(): THREE.Points {
    return new THREE.Points(this.points.geometry, this.material);
  }

  /** `from` = where it rises, or null; `thick` 0..1. */
  update(dt: number, from: THREE.Vector3 | null, thick: number): void {
    this.strength += ((from ? thick : 0) - this.strength) * Math.min(1, dt * 1.5);
    this.points.visible = this.strength > 0.02;
    if (!this.points.visible) return;
    this.material.opacity = 0.38 * this.strength;
    const a = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.at.forEach((p, i) => {
      p.age += dt;
      if (p.age > LIFE) {
        p.age %= LIFE;
        if (from) Object.assign(p, { x: from.x + (Math.random() - 0.5) * 0.7, y: from.y, z: from.z + (Math.random() - 0.5) * 0.7 });
        else p.y = -999;
      }
      p.y += dt * (0.55 + 0.02 * i);
      p.x += dt * 0.18 * Math.sin(i);
      p.z += dt * 0.18 * Math.cos(i * 1.7);
      a.setXYZ(i, p.x, p.y, p.z);
    });
    a.needsUpdate = true;
  }
}
