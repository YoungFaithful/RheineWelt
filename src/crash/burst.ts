// What flies off where metal meets something hard: sparks, chips of paint and crumbs of glass, and a puff of dust.
// One pool and one draw call for all that flies (`FLYING_MOST`; the newest takes the place of the oldest), a second one
// for the dust (`DUST_MOST`). The graphics card moves them: a piece costs nothing after it was thrown.
import * as THREE from 'three';
import { Puffs } from '../world/weather/puffs';
import { wx } from '../world/weather/uniforms';
import type { What } from './rules';

export const FLYING_MOST = 220;
export const DUST_MOST = 24;

const METAL: ReadonlySet<What> = new Set<What>(['house', 'wall', 'rail', 'block', 'car', 'lamp', 'signal', 'sign', 'fence', 'bin', 'bicycle', 'ground']);
const DUSTY: ReadonlySet<What> = new Set<What>(['house', 'wall', 'block', 'ground', 'tree']);
/** Hedges, wood and trees strike no sparks. */
export const strikes = (what: What): boolean => METAL.has(what);

/** How many pieces a blow of this strength (m/s) throws. */
export function piecesOf(strength: number, what: What): { sparks: number; chips: number; glass: number; dust: number } {
  const upTo = (most: number, from: number, full: number): number => Math.round(most * Math.max(0, Math.min(1, (strength - from) / (full - from))));
  return {
    sparks: strikes(what) && strength > 1 ? 4 + upTo(22, 1, 12) : 0,
    chips: what === 'hedge' ? 0 : upTo(16, 2.5, 12),
    glass: what === 'hedge' ? 0 : upTo(12, 7, 14),
    dust: DUSTY.has(what) ? upTo(7, 3, 14) : 0,
  };
}
/** Sparks per second while metal slides along something hard at this speed. */
export const streamOf = (speed: number, what: What): number => (strikes(what) ? Math.min(70, Math.max(0, speed - 2.5) * 5) : 0);

const VERTEX = /* glsl */ `
attribute vec4 born; // xyz place, w time of birth
attribute vec4 way;  // xyz speed, w life
attribute vec4 look; // x size, y height of the ground, z 0 spark 1 piece, w turn
attribute vec3 tone;
uniform float time; uniform vec3 wxLit; varying vec4 vC; varying vec2 vQ; varying float vSpark;
const float G = 9.81;
void main() {
  float t = time - born.w, age = t / way.w;
  float fall = max( born.y - look.y, 0.0 );
  float hit = ( way.y + sqrt( way.y * way.y + 2.0 * G * fall ) ) / G; // when it meets the ground
  float air = min( t, hit ), after = max( t - hit, 0.0 );
  vec3 p = born.xyz + vec3( way.x, way.y - 0.5 * G * air, way.z ) * air;
  vec3 v = vec3( way.x, way.y - G * air, way.z );
  if ( after > 0.0 ) {
    float up = 0.3 * ( G * hit - way.y );
    p.xz += way.xz * 0.35 * ( 1.0 - exp( - after * 3.0 ) ) / 3.0;
    p.y = look.y + max( 0.0, up * after - 0.5 * G * after * after );
    v = vec3( way.xz * 0.35 * exp( - after * 3.0 ), up - G * after ).xzy;
  }
  bool spark = look.z < 0.5;
  vec4 a = viewMatrix * vec4( p, 1.0 );
  if ( spark ) {
    vec3 b = ( viewMatrix * vec4( p - v * 0.022, 1.0 ) ).xyz;
    vec2 d = b.xy - a.xy; float l = max( length( d ), 1e-4 ); d /= l;
    float wide = look.x * max( 1.0, - a.z * 0.12 ); // from afar still a line
    a.xyz = mix( a.xyz, b, position.y + 0.5 ) + vec3( vec2( - d.y, d.x ) * position.x * wide + d * position.y * wide, 0.0 );
    float glow = 1.0 - age;
    vC = vec4( tone * glow * glow * vec3( 1.0, 0.35 + 0.65 * glow, 0.2 + 0.8 * glow ), 0.25 * glow );
  } else {
    float turn = look.w * ( 1.0 + 9.0 * min( t, hit + 0.2 ) );
    vec2 q = position.xy * look.x * ( 1.0 - smoothstep( 0.8, 1.0, age ) );
    q.y *= 0.35 + 0.65 * abs( cos( turn * 1.7 ) );
    a.xy += mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) ) * q;
    a.y += look.x * 0.3;
    vC = vec4( tone * wxLit, 1.0 );
  }
  vQ = position.xy * 2.0; vSpark = spark ? 1.0 : 0.0;
  gl_Position = age < 0.0 || age >= 1.0 ? vec4( 0.0, 0.0, 2.0, 1.0 ) : projectionMatrix * a;
}`;
const FRAGMENT = /* glsl */ `
varying vec4 vC; varying vec2 vQ; varying float vSpark;
void main() {
  if ( vSpark < 0.5 && abs( vQ.x ) + abs( vQ.y ) * 0.6 > 1.0 ) discard; // a splinter, not a square
  gl_FragColor = vSpark > 0.5 ? vC * max( 0.0, 1.0 - vQ.x * vQ.x ) : vC; // thinner than a pixel, vQ runs past the edge
}`;

export interface Place {
  x: number;
  y: number;
  z: number;
}

export class Burst {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private dust = new Puffs(DUST_MOST, 0xb3a894, [1, 3]);
  private data: THREE.InstancedBufferAttribute[] = [];
  private next = 0;
  private lastDeath = -1;
  private due = 0;
  /** Pieces thrown so far, for tests and the debug view. */
  thrown = 0;

  constructor(scene: THREE.Scene, private random: () => number = Math.random) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    for (const [name, size] of [['born', 4], ['way', 4], ['look', 4], ['tone', 3]] as const) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(FLYING_MOST * size).fill(-1), size).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
      g.setAttribute(name, a);
      this.data.push(a);
    }
    g.instanceCount = FLYING_MOST;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { time: { value: 0 }, wxLit: wx.wxLit }, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      // sparks add their light, pieces cover: both in one call
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.name = 'crash pieces';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.userData.shadow = 'none';
    this.mesh.visible = false;
    this.dust.mesh.name = 'crash dust';
    scene.add(this.mesh, this.dust.mesh);
  }

  private throw(at: Place, v: Place, life: number, size: number, floor: number, piece: boolean, r: number, g: number, b: number): void {
    const i = this.next;
    this.next = (this.next + 1) % FLYING_MOST;
    const now = this.mesh.material.uniforms.time!.value as number;
    const [born, way, look, tone] = this.data as [THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute];
    born.setXYZW(i, at.x, at.y, at.z, now);
    way.setXYZW(i, v.x, v.y, v.z, life);
    look.setXYZW(i, size, floor + 0.015, piece ? 1 : 0, this.random() * 6.28);
    tone.setXYZ(i, r, g, b);
    for (const a of this.data) {
      a.addUpdateRange(i * a.itemSize, a.itemSize);
      a.needsUpdate = true;
    }
    this.lastDeath = Math.max(this.lastDeath, now + life);
    this.thrown++;
  }

  private spark(at: Place, out: { x: number; z: number }, drive: { x: number; z: number }, fast: number, floor: number): void {
    const r = (): number => this.random() * 2 - 1;
    const v = fast * (0.4 + 0.9 * this.random());
    // away from what was hit, and on along the way the car goes
    this.throw(at, { x: (out.x * 0.7 + r() * 0.8) * v + drive.x * 0.45, y: (0.15 + 0.75 * this.random()) * v, z: (out.z * 0.7 + r() * 0.8) * v + drive.z * 0.45 }, 0.25 + 0.5 * this.random(), 0.02, floor, false, 4.2, 2, 0.6);
  }

  /** `out` = away from what was hit, level, length 1; `drive` = m/s of the car after the blow; `paint` = its colour. */
  blow(at: Place, out: { x: number; z: number }, drive: { x: number; z: number }, strength: number, what: What, floor: number, paint: THREE.Color): void {
    const n = piecesOf(strength, what);
    const r = (): number => this.random() * 2 - 1;
    const near = (spread: number): Place => ({ x: at.x - out.z * r() * spread, y: Math.max(floor + 0.05, at.y + r() * 0.2), z: at.z + out.x * r() * spread });
    for (let i = 0; i < n.sparks; i++) this.spark(near(0.25), out, drive, 3 + Math.min(6, strength * 0.5), floor);
    const fly = (from: number): Place => {
      const v = from + this.random() * Math.min(4, 0.5 + strength * 0.25);
      return { x: (out.x * 0.6 + r()) * v + drive.x * 0.3, y: 0.6 + this.random() * v, z: (out.z * 0.6 + r()) * v + drive.z * 0.3 };
    };
    for (let i = 0; i < n.chips; i++) {
      const dark = i % 3 === 0; // plastic
      const k = 0.7 + 0.3 * this.random();
      this.throw(near(0.5), fly(0.8), 5 + 4 * this.random(), 0.025 + 0.035 * this.random(), floor, true, dark ? 0.03 : paint.r * k, dark ? 0.03 : paint.g * k, dark ? 0.035 : paint.b * k);
    }
    for (let i = 0; i < n.glass; i++) this.throw(near(0.6), fly(0.6), 6 + 5 * this.random(), 0.015 + 0.015 * this.random(), floor, true, 0.75, 0.88, 0.85);
    for (let i = 0; i < n.dust; i++) this.dust.add(near(0.5), [out.x * 0.8 + r() * 0.7, 0.4 + 0.5 * this.random(), out.z * 0.8 + r() * 0.7], 1.1 + this.random() * 0.8, 0.25, 1.3 + this.random(), 0.3);
  }

  /** Metal slides along something: a stream of sparks. */
  scrape(dt: number, at: Place, out: { x: number; z: number }, drive: { x: number; z: number }, speed: number, what: What, floor: number): void {
    this.due += dt * streamOf(speed, what);
    for (; this.due >= 1; this.due--) this.spark(at, out, drive, 2.2, floor);
  }

  update(dt: number): void {
    const t = this.mesh.material.uniforms.time!;
    t.value += dt;
    this.mesh.visible = t.value < this.lastDeath;
    this.dust.update(dt);
  }

  /** Unseen twins of both, to be drawn once while the game loads: their shaders would hold up the picture of the first blow. */
  twins(): THREE.Mesh[] {
    return [this.mesh, this.dust.mesh].map((m) => new THREE.Mesh(m.geometry, m.material));
  }

  get flying(): boolean {
    return this.mesh.visible;
  }
}
