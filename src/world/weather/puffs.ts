// Small soft clouds that live a second or two: breath in the cold, spray behind wheels, tyre smoke and dust.
// One pool, one draw call; the oldest makes room for the newest.
import * as THREE from 'three';
import { wx } from './uniforms';

const VERTEX = /* glsl */ `
attribute vec4 born; // xyz place, w time of birth
attribute vec4 way;  // xyz speed, w life
attribute vec4 look; // x first size, y last size, z strength (below 0: it lies on the ground it was born on), w turn
uniform float time; uniform vec2 clear; varying float vA; varying vec2 vQ; varying float vS; varying float vH;
void main() {
  float age = ( time - born.w ) / way.w;
  vec3 slow = way.xyz * way.w * ( 1.0 - exp( - age * 2.4 ) ) / 2.4;
  vec3 p = born.xyz + slow;
  float size = mix( look.x, look.y, sqrt( clamp( age, 0.0, 1.0 ) ) );
  vec3 right = vec3( viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x ), up = vec3( viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y );
  float near = smoothstep( clear.x, clear.y, distance( p, cameraPosition ) );
  // on the ground: it swells upwards, and fades towards the road instead of being cut off by it
  bool lies = look.z < 0.0;
  if ( lies ) p.y += size * 0.3;
  vec3 corner = p + ( right * position.x + up * position.y ) * size;
  vH = lies ? ( corner.y - born.y + 0.1 ) / ( 0.3 * size + 0.1 ) : 1.0;
  vA = abs( look.z ) * smoothstep( 0.0, 0.12, age ) * ( 1.0 - age ) * ( 1.0 - age ) * near;
  vQ = position.xy * 2.0; vS = look.w;
  gl_Position = age < 0.0 || age >= 1.0 || near <= 0.0 ? vec4( 0.0, 0.0, 2.0, 1.0 ) : projectionMatrix * viewMatrix * vec4( corner, 1.0 );
}`;
const FRAGMENT = /* glsl */ `
varying float vA; varying vec2 vQ; varying float vS; varying float vH; uniform vec3 wxLit; uniform vec3 tint; uniform sampler2D wxNoise;
void main() {
  float r = length( vQ );
  if ( r > 1.0 || vH <= 0.0 ) discard;
  float n = texture2D( wxNoise, vQ * 0.09 + vS ).r;
  gl_FragColor = vec4( wxLit * tint, vA * smoothstep( 0.0, 1.0, vH ) * smoothstep( 1.0, 0.1, r + ( n - 0.5 ) * 0.9 ) );
}`;

export class Puffs {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private attributes: THREE.InstancedBufferAttribute[] = [];
  private next = 0;
  private lastDeath = -1;

  /** `clear`: metres from the eye at which a cloud is gone … whole, so that none fills the picture. */
  constructor(private most: number, tint: THREE.ColorRepresentation = new THREE.Color(1.2, 1.2, 1.2), clear: [number, number] = [0.3, 1.2]) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    for (const name of ['born', 'way', 'look']) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(most * 4).fill(-1), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      g.setAttribute(name, a);
      this.attributes.push(a);
    }
    g.instanceCount = most;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { time: { value: 0 }, tint: { value: new THREE.Color(tint) }, clear: { value: new THREE.Vector2(...clear) }, wxLit: wx.wxLit, wxNoise: wx.wxNoise }, transparent: true, depthWrite: false, toneMapped: false }));
    this.mesh.name = 'puffs';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 21;
    this.mesh.userData.shadow = 'none';
    this.mesh.visible = false;
  }

  /** `lies`: born on the road, `at` a hand's breadth above it. */
  add(at: { x: number; y: number; z: number }, speed: [number, number, number], life: number, from: number, to: number, strength: number, lies = false): void {
    const i = this.next;
    this.next = (this.next + 1) % this.most;
    const now = this.mesh.material.uniforms.time!.value as number;
    this.attributes[0]!.setXYZW(i, at.x, at.y, at.z, now);
    this.attributes[1]!.setXYZW(i, ...speed, life);
    this.attributes[2]!.setXYZW(i, from, to, lies ? -strength : strength, Math.random());
    for (const a of this.attributes) {
      a.addUpdateRange(i * 4, 4);
      a.needsUpdate = true;
    }
    this.lastDeath = Math.max(this.lastDeath, now + life);
  }

  update(dt: number): void {
    const t = this.mesh.material.uniforms.time!;
    t.value += dt;
    this.mesh.visible = t.value < this.lastDeath;
  }
}
