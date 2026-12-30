// A soft dark patch under every figure, so that it stands on the ground also in the shade, under
// trees and with the low quality. All patches of a picture are one drawing.
import * as THREE from 'three';
import type { GroundAt } from '../core/types';
import { isOn } from '../core/switches';
import { wx } from '../world/weather/uniforms';

const MOST = 256;
/** A floor farther than this from the terrain is a deck or a stair: the patch lies level. */
const DECK = 0.3;
/** Wet ground is dark by itself and shines: as deep a black under somebody reads as a hole (switch `wetWalkers`). */
const ON_WET = isOn('wetWalkers') ? 0.3 : 1;

export class SoftShadows {
  readonly mesh: THREE.InstancedMesh;
  private strength: THREE.InstancedBufferAttribute;
  private n = 0;
  private share = 1;
  private m = new THREE.Matrix4();
  private x = new THREE.Vector3();
  private y = new THREE.Vector3();
  private z = new THREE.Vector3();

  constructor() {
    const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.strength = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
    plane.setAttribute('strength', this.strength);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -8,
      polygonOffsetUnits: -60, // over the bumps of paving and road, like the shadows of the cars
      vertexShader: `attribute float strength; varying vec2 vP; varying float vS;
        void main() { vP = position.xz; vS = strength; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vP; varying float vS;
        void main() { float r = 1.0 - min(1.0, length(vP)); gl_FragColor = vec4(0.0, 0.0, 0.0, vS * r * r * (3.0 - 2.0 * r)); }`,
    });
    this.mesh = new THREE.InstancedMesh(plane, material, MOST);
    this.mesh.name = 'soft shadows of people';
    this.mesh.frustumCulled = false;
    this.mesh.userData.shadow = 'none';
    this.mesh.count = 0;
    this.mesh.renderOrder = 1;
  }

  begin(scene: THREE.Scene): void {
    if (this.mesh.parent !== scene) scene.add(this.mesh);
    this.n = 0;
    const { x: wet, w: shows } = wx.wxGround.value;
    this.share = shows > 0 ? 1 + (ON_WET - 1) * Math.min(1, wet * 1.5) : 1;
  }

  add(x: number, y: number, z: number, radius: number, strength: number, groundAt: GroundAt | null): void {
    if (this.n >= MOST) return;
    let sx = 0;
    let sz = 0;
    if (groundAt) {
      const d = 0.3;
      const w = groundAt(x - d, z) ?? y;
      const e = groundAt(x + d, z) ?? y;
      const n = groundAt(x, z - d) ?? y;
      const s = groundAt(x, z + d) ?? y;
      // only a slope: at a kerb the patch stays level
      if (Math.abs(w - y) < DECK && Math.abs(e - y) < DECK && Math.abs((w + e) / 2 - y) < 0.04) sx = (e - w) / (2 * d);
      if (Math.abs(n - y) < DECK && Math.abs(s - y) < DECK && Math.abs((n + s) / 2 - y) < 0.04) sz = (s - n) / (2 * d);
    }
    this.x.set(radius, sx * radius, 0);
    this.z.set(0, sz * radius, radius);
    this.y.set(0, 1, 0);
    this.m.makeBasis(this.x, this.y, this.z).setPosition(x, y + 0.012, z);
    this.mesh.setMatrixAt(this.n, this.m);
    this.strength.setX(this.n, strength * this.share);
    this.n++;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.strength.needsUpdate = true;
  }
}
