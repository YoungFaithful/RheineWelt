// The camp fire: three sheets of flame that turn to the eye, sparks, smoke, the light on everything round it and its crackle.
// Rain makes it small and smoky. One draw call each for flames, sparks, embers and smoke.
import * as THREE from 'three';
import type { Mixer } from '../../../audio/mixer';
import { dark, NIGHT_EXPOSURE } from '../../../world/night/dark';
import { fireLight } from '../../../world/night/fire-light';
import { Puffs } from '../../../world/weather/puffs';

const FLAME_V = /* glsl */ `
attribute vec4 leaf; // x, z beside the middle, y its height, w its own noise
varying vec2 vQ; varying float vSeed;
uniform float power;
void main() {
  vec3 mid = ( modelMatrix * vec4( leaf.x, 0.0, leaf.z, 1.0 ) ).xyz;
  vec3 right = normalize( vec3( viewMatrix[0].x, 0.0, viewMatrix[2].x ) );
  vQ = vec2( position.x * 2.0, position.y ); vSeed = leaf.w;
  vec3 p = mid + right * position.x * 0.95 * ( 0.7 + 0.3 * power ) + vec3( 0.0, position.y * leaf.y * power, 0.0 );
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}`;
const FLAME_F = /* glsl */ `
varying vec2 vQ; varying float vSeed; uniform float time; uniform float bright;
float h21( vec2 p ) { p = fract( p * vec2( 123.34, 345.45 ) ); p += dot( p, p + 34.345 ); return fract( p.x * p.y ); }
float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
void main() {
  float y = vQ.y, t = time * 1.9 + vSeed * 17.0;
  float n = vn( vec2( vQ.x * 2.2 + vSeed * 9.0, y * 2.6 - t ) ) * 0.65 + vn( vec2( vQ.x * 5.0 - vSeed * 5.0, y * 5.5 - t * 1.7 ) ) * 0.35;
  float x = vQ.x + ( n - 0.5 ) * 1.1 * y + 0.12 * sin( t * 0.7 + y * 3.0 ) * y;
  float wide = 0.62 * ( 1.0 - y ) * ( 0.55 + 0.45 * smoothstep( 0.0, 0.22, y ) ) + 0.02;
  float body = 1.0 - smoothstep( 0.25, 1.0, abs( x ) / ( wide * ( 0.55 + 0.9 * n ) ) );
  float a = body * smoothstep( 1.0, 0.45, y + ( 0.55 - n ) * 0.8 ) * smoothstep( 0.0, 0.06, y );
  if ( a < 0.01 ) discard;
  float heat = clamp( a * 1.25 - y * 0.55, 0.0, 1.0 );
  vec3 c = mix( vec3( 1.0, 0.16, 0.02 ), vec3( 1.0, 0.46, 0.08 ), smoothstep( 0.05, 0.5, heat ) );
  c = mix( c, vec3( 1.0, 0.78, 0.36 ), smoothstep( 0.5, 1.0, heat ) );
  gl_FragColor = vec4( c * bright * ( 0.35 + heat ), a );
}`;

const SPARKS = 14;

/** Embers glow in spots, less towards the stones. */
function emberBed(): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0.01, 0.4, 26, 7).rotateX(-Math.PI / 2);
  const at = g.getAttribute('position');
  const c = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const [x, z] = [at.getX(i), at.getZ(i)];
    const spot = 0.5 + 0.5 * Math.sin(x * 31 + Math.sin(z * 23) * 2) * Math.sin(z * 37 + x * 11);
    c.fill(Math.max(0, 1 - Math.hypot(x, z) / 0.4) * (0.15 + 1.1 * spot), i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** Six seconds of a small fire: a soft rumble and dry pops. Made here, no recording. */
function crackle(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.floor(rate * 6);
  const buffer = ctx.createBuffer(1, n, rate);
  const d = buffer.getChannelData(0);
  let low = 0;
  let lower = 0;
  for (let i = 0; i < n; i++) {
    const white = Math.random() * 2 - 1;
    low += (white - low) * 0.06;
    lower += (low - lower) * 0.02;
    // the seam: loud and quiet meet where it is quiet
    d[i] = (lower * 1.6 + (white - low) * 0.012) * (0.75 + 0.25 * Math.sin((i / n) * Math.PI * 6));
  }
  for (let k = 0; k < 95; k++) {
    const at = Math.floor(Math.random() * (n - rate * 0.05));
    const loud = 0.05 + 0.5 * Math.random() ** 4;
    const tone = 900 + Math.random() * 3800;
    const fall = 0.0015 + Math.random() * 0.006;
    for (let i = 0; i < rate * fall * 6; i++) d[at + i]! += loud * Math.exp(-i / (rate * fall)) * (0.5 * Math.sin((i / rate) * tone * 6.283) + 0.7 * (Math.random() * 2 - 1));
  }
  return buffer;
}

export class CampFire {
  readonly root = new THREE.Group();
  private flames: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private sparks: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private fly = Array.from({ length: SPARKS }, () => ({ x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, left: Math.random() * 3 }));
  private embers: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private smoke = new Puffs(26, new THREE.Color(0.75, 0.75, 0.78));
  private puff = 0;
  private time = Math.random() * 50;
  /** 0 = out, 1 = burns; it catches and dies down within a second or two. */
  private level = 0;
  private sound: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private at = new THREE.Vector3();
  burning = false;
  /** Fat has dripped into it: the flames leap up for a moment. */
  flare = false;
  private leap = 0;

  constructor(scene: THREE.Scene, private desk: () => Mixer | null) {
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('leaf', new THREE.InstancedBufferAttribute(new Float32Array([0, 1.05, 0, 0.13, 0.14, 0.74, 0.1, 0.57, -0.15, 0.66, -0.06, 0.83]), 4));
    g.instanceCount = 3;
    this.flames = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: FLAME_V, fragmentShader: FLAME_F, uniforms: { time: { value: 0 }, power: { value: 0 }, bright: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.flames.position.y = 0.08;
    this.flames.renderOrder = 22;
    this.embers = new THREE.Mesh(emberBed(), new THREE.MeshBasicMaterial({ color: 0xff5a12, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.embers.position.y = 0.06;
    const p = new THREE.BufferGeometry();
    p.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    this.sparks = new THREE.Points(p, new THREE.PointsMaterial({ color: 0xffa040, size: 0.022, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sparks.renderOrder = 23;
    for (const o of [this.flames, this.sparks, this.embers]) (o.frustumCulled = false), (o.userData.shadow = 'none'), this.root.add(o);
    this.root.name = 'camp fire';
    this.root.visible = false;
    scene.add(this.root, this.smoke.mesh);
  }

  light(x: number, y: number, z: number): void {
    this.at.set(x, y, z);
    this.root.position.copy(this.at);
    this.burning = true;
  }
  out(): void {
    this.burning = false;
  }

  /** `rain` 0..1, `ear` where the player is. */
  update(dt: number, rain: number, ear: { x: number; z: number }): void {
    if (!this.burning && this.level <= 0) return;
    const far = Math.hypot(ear.x - this.at.x, ear.z - this.at.z);
    const near = far < 160;
    this.level = Math.min(1, Math.max(0, this.level + (this.burning ? dt * 0.7 : -dt * 1.4)));
    this.time += dt;
    const t = this.time;
    const wet = Math.min(1, rain * 1.4);
    this.leap += ((this.flare ? 0.55 : 0) - this.leap) * Math.min(1, dt * 7);
    const power = this.level * (1 - 0.6 * wet) * (1 + this.leap);
    this.root.visible = near && this.level > 0;
    // two slow waves and a little unrest
    const flicker = 1 + 0.06 * Math.sin(t * 6.1) + 0.045 * Math.sin(t * 10.3 + 1.7) + 0.05 * Math.sin(t * 23.7 + 3 * Math.sin(t * 2.9));
    fireLight.set(this.at.x + 0.03 * Math.sin(t * 7.3), this.at.y + 0.62 + 0.04 * Math.sin(t * 5.1), this.at.z + 0.03 * Math.cos(t * 8.9), near ? power * flicker * (0.22 + 0.78 * dark.value) : 0);
    const shown = 1 / (1 + (NIGHT_EXPOSURE - 1) * dark.open);
    const u = this.flames.material.uniforms;
    u.time!.value = t % 1000;
    u.power!.value = power * (1 + 0.05 * Math.sin(t * 6.1));
    u.bright!.value = 2.3 * shown;
    this.embers.material.color.setRGB(1.1 * shown * power * flicker, 0.16 * shown * power, 0.015 * shown);
    this.sparks.material.color.setRGB(3 * shown, 1.3 * shown, 0.35 * shown);

    const pos = this.sparks.geometry.getAttribute('position');
    this.fly.forEach((s, i) => {
      if ((s.left -= dt) <= 0) {
        if (this.burning && wet < 0.6) Object.assign(s, { x: (Math.random() - 0.5) * 0.4, y: 0.35, z: (Math.random() - 0.5) * 0.4, vx: (Math.random() - 0.5) * 0.5, vy: 0.9 + Math.random() * 1.1, vz: (Math.random() - 0.5) * 0.5, left: 0.7 + Math.random() * 1.6 });
        else Object.assign(s, { y: -9, left: 0.5 });
      }
      s.x += (s.vx + 0.35 * Math.sin(t * 5 + i)) * dt;
      s.y += s.vy * dt;
      s.z += (s.vz + 0.35 * Math.cos(t * 4 + i * 2)) * dt;
      pos.setXYZ(i, s.x, s.y, s.z);
    });
    pos.needsUpdate = true;

    if (near && this.level > 0.3 && (this.puff -= dt) <= 0) {
      this.puff = 0.42 - 0.2 * wet;
      this.smoke.add({ x: this.at.x + (Math.random() - 0.5) * 0.2, y: this.at.y + 0.75 * (1 - 0.5 * wet) + 0.1, z: this.at.z + (Math.random() - 0.5) * 0.2 }, [0.25 + Math.random() * 0.2, 1.1, 0.1], 4.2, 0.3, 1.9, 0.07 + 0.2 * wet);
    }
    this.smoke.update(dt);
    this.hear(far < 45 ? (this.level * (1 - 0.4 * wet) * 0.5) / (1 + (far / 6) ** 2) : 0);
  }

  private hear(gain: number): void {
    if (gain > 0.002 && !this.sound) {
      const desk = this.desk();
      if (!desk) return;
      const source = desk.ctx.createBufferSource();
      source.buffer = crackle(desk.ctx);
      source.loop = true;
      const g = desk.ctx.createGain();
      g.gain.value = 0;
      source.connect(g).connect(desk.effects);
      source.start();
      this.sound = { source, gain: g };
    }
    if (!this.sound) return;
    const { gain: g } = this.sound;
    g.gain.setTargetAtTime(gain, g.context.currentTime, 0.15);
    if (gain <= 0.002) {
      this.sound.source.stop(g.context.currentTime + 0.8);
      this.sound = null;
    }
  }
}
