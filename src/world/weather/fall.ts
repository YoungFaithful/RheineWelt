// What falls: streaks of rain and flakes of snow in a box that goes with the camera, a curtain
// further out, and splashes where drops land. Everything moves in the vertex shader; the
// processor only adds up how far the air has carried it. A drop below a roof, a bridge or a
// crown is not drawn: each one asks the map of shelter.ts.
import * as THREE from 'three';
import { SHELTER_GLSL, wx } from './uniforms';

/** Box round the camera, metres. */
const BOX = new THREE.Vector3(26, 15, 26);
const RAIN_SPEED = 8.5;
const SNOW_SPEED = 1.15;

export interface FallBudget {
  rain: number;
  snow: number;
  splashes: number;
  /** Curtains further out. */
  sheets: number;
}

const PLACE = /* glsl */ `
uniform float clear;
attribute vec4 seed; uniform vec3 box; uniform vec3 carried; uniform vec3 middle; uniform float share;
${SHELTER_GLSL}
// where this drop is now: the box repeats, so a drop that leaves it comes in on the other side
vec3 dropAt( float own ) {
  vec3 p = seed.xyz * box + carried * own;
  return mod( p - middle, box ) - 0.5 * box + middle;
}
float dropShown( vec3 p ) {
  vec2 h = wxAbove( p.xz );
  if ( h.x > p.y || fract( seed.w * 91.7 ) > share ) return 0.0;
  return h.y > p.y && fract( seed.w * 37.3 ) < 0.72 ? 0.0 : 1.0;
}`;

const RAIN_VERTEX = /* glsl */ `
${PLACE}
uniform vec3 fall; uniform vec3 ridden; uniform float pixel;
varying float vA; varying vec2 vQ;
void main() {
  float own = 0.85 + 0.3 * fract( seed.w * 17.1 );
  vec3 p = dropAt( own );
  vec3 v = fall * own - ridden;               // as the eye sees it, riding along
  vec3 to = p - cameraPosition; float dist = length( to );
  float len = clamp( length( v ) * 0.026, 0.12, 0.75 ) * ( 0.7 + 0.6 * fract( seed.w * 7.7 ) );
  vec3 along = normalize( v ), side = normalize( cross( along, to ) );
  float wide = max( 0.0028, dist * pixel * 0.62 );
  vec3 at = p + along * ( position.y * len ) + side * ( position.x * wide );
  // thinner than a pixel is drawn a pixel wide, but fainter
  float faint = 0.0028 / wide;
  vec3 e = abs( p - middle ) / ( 0.5 * box );
  vA = dropShown( p ) * mix( 0.42, 1.0, faint ) * smoothstep( 0.7 + clear, 1.8 + clear, dist ) * ( 1.0 - smoothstep( 0.75, 1.0, max( e.x, e.z ) ) );
  vQ = vec2( position.x, position.y );
  gl_Position = vA > 0.0 ? projectionMatrix * viewMatrix * vec4( at, 1.0 ) : vec4( 0.0, 0.0, 2.0, 1.0 );
}`;
const RAIN_FRAGMENT = /* glsl */ `
varying float vA; varying vec2 vQ; uniform vec3 wxLit; uniform float strength;
void main() {
  float a = vA * strength * ( 1.0 - abs( vQ.x ) ) * smoothstep( 0.5, 0.1, abs( vQ.y ) );
  gl_FragColor = vec4( wxLit * 1.12, a );
}`;

const SNOW_VERTEX = /* glsl */ `
${PLACE}
uniform float time; uniform float pixel; varying float vA; varying vec2 vQ;
void main() {
  float own = 0.75 + 0.5 * fract( seed.w * 17.1 );
  vec3 p = dropAt( own );
  float ph = seed.w * 251.0;
  p += vec3( sin( time * 1.1 + ph ), 0.35 * sin( time * 1.9 + ph * 1.7 ), cos( time * 0.9 + ph * 1.3 ) ) * 0.24;
  float dist = distance( p, cameraPosition );
  float real = 0.007 + 0.011 * fract( seed.w * 7.7 ) * fract( seed.w * 3.3 );
  float size = max( real, dist * pixel * 0.8 );
  vec3 right = vec3( viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x ), up = vec3( viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y );
  vec3 e = abs( p - middle ) / ( 0.5 * box );
  vA = dropShown( p ) * min( 1.0, 0.35 + real / size ) * smoothstep( 0.35 + clear, 1.1 + clear, dist ) * ( 1.0 - smoothstep( 0.75, 1.0, max( e.x, e.z ) ) );
  vQ = position.xy * 2.0;
  gl_Position = vA > 0.0 ? projectionMatrix * viewMatrix * vec4( p + ( right * position.x + up * position.y ) * size * 2.0, 1.0 ) : vec4( 0.0, 0.0, 2.0, 1.0 );
}`;
const SNOW_FRAGMENT = /* glsl */ `
varying float vA; varying vec2 vQ; uniform vec3 wxLit; uniform float strength;
void main() {
  float a = vA * strength * smoothstep( 1.0, 0.25, length( vQ ) );
  gl_FragColor = vec4( wxLit * 1.35, a );
}`;

const SPLASH_VERTEX = /* glsl */ `
uniform float clear;
attribute vec4 seed; uniform vec3 middle; uniform float time; uniform float share; uniform float reach;
${SHELTER_GLSL}
varying vec2 vQ; varying float vAge; varying float vA;
float h1( float x ) { return fract( sin( x * 127.1 ) * 43758.5 ); }
void main() {
  float beat = time * ( 2.3 + 1.6 * seed.w ) + seed.z * 13.0, n = floor( beat );
  vAge = fract( beat );
  // a new place with every drop
  vec2 r = vec2( h1( seed.x + n * 0.113 ), h1( seed.y - n * 0.171 ) );
  float a = r.x * 6.2832, d = reach * sqrt( r.y );
  vec2 xz = middle.xz + vec2( cos( a ), sin( a ) ) * d;
  vec2 h = wxAbove( xz );
  bool dry = h.x < -1000.0 || h.x < wxShelterAt.w - 50.0 || fract( seed.w * 91.7 ) > share || ( h.y > h.x + 1.0 && fract( seed.w * 37.3 + n * 0.31 ) < 0.72 );
  vec3 p = vec3( xz.x, h.x + 0.015, xz.y );
  float dist = distance( p, cameraPosition );
  float size = 0.035 + 0.035 * seed.w;
  vec3 right = vec3( viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x );
  vQ = vec2( position.x * 2.0, position.y + 0.5 );
  vA = ( 1.0 - smoothstep( reach * 0.6, reach, d ) ) * smoothstep( 0.8 + clear, 1.6 + clear, dist );
  gl_Position = dry ? vec4( 0.0, 0.0, 2.0, 1.0 ) : projectionMatrix * viewMatrix * vec4( p + right * position.x * size * 2.0 + vec3( 0.0, ( position.y + 0.5 ) * size * 1.5, 0.0 ), 1.0 );
}`;
const SPLASH_FRAGMENT = /* glsl */ `
varying vec2 vQ; varying float vAge; varying float vA; uniform vec3 wxLit; uniform float strength;
void main() {
  // a small crown: a fan of fine drops thrown up from a ring that widens
  float open = 0.2 + 0.75 * vAge, rise = 0.15 + 3.2 * vAge * ( 1.0 - vAge ), x = abs( vQ.x );
  float fan = smoothstep( 1.0, 0.55, x / ( open * ( 0.35 + 0.65 * vQ.y ) + 0.02 ) ) * smoothstep( rise, rise * 0.2, vQ.y );
  fan *= 0.45 + 0.55 * sin( vQ.x * 26.0 + vAge * 9.0 ) * sin( vQ.y * 17.0 );
  float foot = smoothstep( 0.16, 0.0, vQ.y ) * smoothstep( open + 0.05, open - 0.35, x );
  float a = max( fan * 0.7, foot * 0.8 ) * ( 1.0 - vAge ) * vA * strength;
  gl_FragColor = vec4( wxLit * 1.25, a );
}`;

// The curtain: a cylinder round the camera on which streaks (or flakes) run down
const SHEET_VERTEX = /* glsl */ `
varying vec3 vW; varying vec2 vC; uniform float radius;
void main() {
  vec3 p = position * vec3( radius, 34.0, radius ); vC = uv;
  vW = ( modelMatrix * vec4( p, 1.0 ) ).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4( vW, 1.0 );
}`;
const SHEET_FRAGMENT = /* glsl */ `
${SHELTER_GLSL}
varying vec3 vW; varying vec2 vC; uniform vec3 wxLit; uniform float strength; uniform float flakes; uniform float run; uniform float lean; uniform float around; uniform float time; uniform float radius;
float h2( vec2 p ) { return fract( sin( dot( p, vec2( 12.99, 78.23 ) ) ) * 43758.5 ); }
float streaks( vec2 q ) {
  float col = floor( q.x ), x = fract( q.x );
  float h = h2( vec2( col, 1.7 ) );
  float y = q.y * ( 0.8 + 0.4 * h ) + h * 19.0, row = floor( y ), k = h2( vec2( col, row ) );
  float len = 0.25 + 0.4 * k;
  float at = fract( y );
  return smoothstep( 0.16, 0.05, abs( x - 0.2 - 0.6 * k ) ) * step( 0.45, k ) * smoothstep( 0.0, 0.1, at ) * smoothstep( len, len - 0.15, at );
}
float dots( vec2 q ) {
  vec2 id = floor( q ), f = fract( q );
  float k = h2( id );
  vec2 c = vec2( 0.25 + 0.5 * k + 0.14 * sin( time + k * 40.0 ), 0.25 + 0.5 * fract( k * 7.3 ) );
  return smoothstep( 0.05 + 0.05 * k, 0.02, length( f - c ) ) * step( 0.35, k );
}
void main() {
  vec2 h = wxAbove( vW.xz );
  if ( max( h.x, h.y ) > vW.y ) discard;
  float x = vC.x * around + vW.y * lean;
  // flakes a few centimetres wide, half a metre apart
  float m = vC.x * 6.2832 * 20.0, up = vW.y * 20.0 / radius;
  float a = flakes > 0.5
    ? dots( vec2( m * 2.0, up * 2.0 + run ) ) + dots( vec2( m * 3.1 + 9.0, up * 3.1 + run * 1.3 ) ) * 0.7
    : streaks( vec2( x, vW.y * 0.42 + run ) ) + streaks( vec2( x * 1.6 + 7.0, vW.y * 0.5 + run * 1.25 ) ) * 0.7;
  a *= smoothstep( 0.98, 0.7, abs( vC.y * 2.0 - 1.0 ) );
  gl_FragColor = vec4( wxLit * ( flakes > 0.5 ? 1.25 : 1.05 ), a * strength );
}`;

function seeds(n: number): THREE.InstancedBufferAttribute {
  const a = new Float32Array(n * 4);
  for (let i = 0; i < a.length; i++) a[i] = Math.random();
  return new THREE.InstancedBufferAttribute(a, 4);
}

function flying(n: number, vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, name: string): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.getAttribute('position'));
  g.setAttribute('seed', seeds(n));
  g.instanceCount = n;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  m.name = name;
  m.frustumCulled = false;
  m.renderOrder = 20;
  m.userData.shadow = 'none';
  m.visible = false;
  return m;
}

export class Falling {
  readonly group = new THREE.Group();
  private middle = { value: new THREE.Vector3() };
  private pixel = { value: 0.001 };
  private time = { value: 0 };
  /** Metres round the eye that stay free of drops besides the usual: the cabin. */
  readonly clear = { value: 0 };
  private rain;
  private snow;
  private splash;
  private sheets: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private rainCarried = new THREE.Vector3();
  private snowCarried = new THREE.Vector3();
  private lastEye = new THREE.Vector3();
  private ridden = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private budget: FallBudget;

  constructor(most: FallBudget) {
    this.group.name = 'weather fall';
    this.budget = most;
    const maps = { wxShelter: wx.wxShelter, wxShelterAt: wx.wxShelterAt, wxLit: wx.wxLit };
    const common = (): Record<string, THREE.IUniform> => ({ ...maps, box: { value: BOX }, middle: this.middle, pixel: this.pixel, time: this.time, clear: this.clear, share: { value: 1 }, strength: { value: 0 } });
    this.rain = flying(most.rain, RAIN_VERTEX, RAIN_FRAGMENT, { ...common(), carried: { value: this.rainCarried }, fall: { value: new THREE.Vector3() }, ridden: { value: this.ridden } }, 'rain');
    this.snow = flying(most.snow, SNOW_VERTEX, SNOW_FRAGMENT, { ...common(), carried: { value: this.snowCarried } }, 'snowflakes');
    this.splash = flying(most.splashes, SPLASH_VERTEX, SPLASH_FRAGMENT, { ...common(), reach: { value: 13 } }, 'splashes');
    this.group.add(this.rain, this.snow, this.splash);
    for (const [radius, around] of [[20, 300], [42, 460]] as const) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 40, 1, true),
        new THREE.ShaderMaterial({
          vertexShader: SHEET_VERTEX, fragmentShader: SHEET_FRAGMENT, transparent: true, depthWrite: false, side: THREE.BackSide, toneMapped: false,
          uniforms: { ...maps, radius: { value: radius }, around: { value: around }, strength: { value: 0 }, flakes: { value: 0 }, run: { value: 0 }, lean: { value: 0 }, time: this.time },
        }),
      );
      m.name = 'curtain';
      m.frustumCulled = false;
      m.renderOrder = 19;
      m.userData.shadow = 'none';
      m.visible = false;
      this.sheets.push(m);
      this.group.add(m);
    }
  }

  setBudget(b: FallBudget): void {
    this.budget = b;
  }

  /** `wind`: m/s towards +x, +z. `pixelAngle`: size of one pixel, radians. */
  update(camera: THREE.PerspectiveCamera, rain: number, snow: number, wind: { x: number; z: number }, dt: number, pixelAngle: number): void {
    const eye = camera.position;
    // speed of the eye; a jump (teleport, cut) is no speed
    const moved = this.dir.copy(eye).sub(this.lastEye);
    this.lastEye.copy(eye);
    const jump = moved.length() > Math.max(3, dt * 90);
    if (dt > 0) this.ridden.lerp(jump ? moved.set(0, 0, 0) : moved.divideScalar(dt), Math.min(1, dt * 8));
    this.time.value = (this.time.value + dt) % 3600;
    this.pixel.value = pixelAngle;
    camera.getWorldDirection(this.dir);
    // most of the box lies in front, where one looks
    this.middle.value.set(eye.x + this.dir.x * 8, eye.y + this.dir.y * 4 + 1, eye.z + this.dir.z * 8);

    const wet = rain > 0.01;
    this.rain.visible = wet;
    this.splash.visible = wet && this.budget.splashes > 0;
    if (wet) {
      const u = this.rain.material.uniforms;
      const speed = RAIN_SPEED * (0.6 + 0.4 * Math.min(1, rain * 1.6)); // drizzle is finer and slower
      (u.fall!.value as THREE.Vector3).set(wind.x * 0.75, -speed, wind.z * 0.75);
      this.rainCarried.addScaledVector(u.fall!.value as THREE.Vector3, dt);
      const share = Math.min(1, 0.25 + rain * 0.95);
      this.rain.geometry.instanceCount = Math.ceil(this.budget.rain * share);
      u.strength!.value = 0.2 + 0.24 * rain;
      this.splash.geometry.instanceCount = Math.ceil(this.budget.splashes * Math.min(1, rain * 1.5));
      this.splash.material.uniforms.strength!.value = 0.55;
    } else this.rainCarried.set(0, 0, 0);

    const white = snow > 0.01;
    this.snow.visible = white;
    if (white) {
      this.snowCarried.x += wind.x * 0.8 * dt;
      this.snowCarried.y -= SNOW_SPEED * dt;
      this.snowCarried.z += wind.z * 0.8 * dt;
      this.snow.geometry.instanceCount = Math.ceil(this.budget.snow * Math.min(1, snow * 1.35));
      this.snow.material.uniforms.strength!.value = 0.95;
    } else this.snowCarried.set(0, 0, 0);

    this.sheets.forEach((m, i) => {
      m.visible = i < this.budget.sheets && (rain > 0.12 || white);
      if (!m.visible) return;
      m.position.copy(eye);
      m.updateMatrix();
      const u = m.material.uniforms;
      const flakes = snow > rain;
      u.flakes!.value = flakes ? 1 : 0;
      u.run!.value += dt * (flakes ? 2.3 : 3.4) * (1 - i * 0.2);
      u.lean!.value = flakes ? 0 : Math.hypot(wind.x, wind.z) * 0.05;
      u.strength!.value = (flakes ? 0.62 * Math.min(1, snow * 1.3) : 0.03 + 0.17 * rain) * (1 - i * 0.25);
    });
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
  }
}
