// Lightning one can see, and thunder one can hear. The sound pack has no thunder, so it is made
// here: noise that rolls in over a low-pass filter — sharp when near, only a rumble from afar.
import * as THREE from 'three';
import type { Strike } from './sim';

export class Bolt {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private left = 0;

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.4, 7), transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.name = 'lightning';
    this.mesh.frustumCulled = false;
    this.mesh.userData.shadow = 'none';
    this.mesh.visible = false;
  }

  strike(s: Strike, eye: THREE.Vector3): void {
    // drawn at 900 m at most (the picture ends behind that) and as much smaller as it is further
    const d = Math.min(900, s.distance);
    const k = d / s.distance;
    const a = (s.bearing * Math.PI) / 180;
    const side = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const foot = new THREE.Vector3(eye.x + Math.sin(a) * d, eye.y - 10, eye.z - Math.cos(a) * d);
    const pos: number[] = [];
    const branch = (x: number, y: number, steps: number, width: number, drift: number): void => {
      for (let i = 0; i < steps && y > 0; i++) {
        const nx = x + (Math.random() - 0.5 + drift) * 90;
        const ny = y - (45 + Math.random() * 55);
        const w = width * (1 - (0.6 * i) / steps);
        const p = (px: number, py: number): number[] => [foot.x + side.x * px * k, foot.y + py * k, foot.z + side.z * px * k];
        pos.push(...p(x - w, y), ...p(x + w, y), ...p(nx + w, ny), ...p(x - w, y), ...p(nx + w, ny), ...p(nx - w, ny));
        if (width > 2 && Math.random() < 0.3) branch(nx, ny, 5, width * 0.45, Math.random() < 0.5 ? -0.5 : 0.5);
        x = nx;
        y = ny;
      }
    };
    branch(0, 1100, 24, 3.2, 0);
    this.mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.left = 0.32;
  }

  update(dt: number, flash: number): void {
    this.left -= dt;
    this.mesh.visible = this.left > 0;
    this.mesh.material.opacity = Math.min(1, flash * 2.5);
  }
}

/** Plays one thunder into `out`; `distance` in metres. The delay is the caller's business. */
export function playThunder(ctx: BaseAudioContext, out: AudioNode, distance: number): void {
  const near = Math.max(0, 1 - distance / 5000);
  const length = 3.5 + (1 - near) * 4;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const d = buffer.getChannelData(0);
  const rolls = Array.from({ length: 5 }, (_, i) => ({ at: i === 0 ? 0 : Math.random() * length * 0.6, power: i === 0 ? 1 : 0.35 + Math.random() * 0.5 }));
  let brown = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / ctx.sampleRate;
    let e = 0;
    for (const r of rolls) if (t >= r.at) e += r.power * Math.min(1, (t - r.at) / (0.02 + 0.3 * (1 - near))) * Math.exp(-(t - r.at) * 1.5);
    brown = brown * 0.985 + (Math.random() * 2 - 1) * 0.12;
    d[i] = Math.max(-1, Math.min(1, (brown + (Math.random() * 2 - 1) * 0.25 * near * Math.exp(-t * 7)) * e * Math.min(1, (length - t) * 2)));
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 160 + 2600 * near * near;
  const gain = ctx.createGain();
  gain.gain.value = 0.25 + 0.75 * near;
  source.connect(low).connect(gain).connect(out);
  source.start();
}
