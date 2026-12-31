// Dirt on buses and trams as a thin layer in the shader of their paint and windows (src/vehicles/paint.ts): no drawing more and
// no program more. Switch `vehicleGrime`; how much there is follows the weather (state.ts).
//
// Where it lies is worked out: low on the flanks, in plumes behind the wheels, all over the back, a wiped fan on the windscreen.
// The picture (tools/assets/vehicles/grime_mask.py) only breaks it up. A mesh takes part by the attribute `aGrime`; one without
// it reads zeros and stays as it is.
import * as THREE from 'three';
import { dataUrl } from '../../core/base';
import { isOn } from '../../core/switches';
import type { Grime } from './state';

export const GRIME = isOn('vehicleGrime') && isOn('weather');

/** x mud, y dry, z drips, w dust. */
const uGrime = { value: new THREE.Vector4(0, 1, 0, 0) };
export const showGrime = (g: Grime): void => void uGrime.value.set(g.mud, g.dry, g.drips, g.dust);

const mask = { value: null as THREE.Texture | null };
if (GRIME && typeof document !== 'undefined') {
  const t = new THREE.TextureLoader().load(dataUrl('/textures/vehicles/grime.png'));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  mask.value = t;
}

/** Room for `most` vehicles of one shape: 2 + own share (0..1), -1 where the body is drawn back to front, and the axles (`NO_AXLE`: on rails). */
export function grimeRoom(g: THREE.BufferGeometry, most: number): void {
  if (g.getAttribute('aGrime')) return;
  g.setAttribute('aGrime', new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage));
}
export const NO_AXLE = -99;
/** In the place of the second axle: a car of the U lines, whose windscreen stands higher. */
export const HIGH_SCREEN = -98;
export function setGrime(g: THREE.BufferGeometry, i: number, vehicle: number, back: boolean, axles: readonly number[]): void {
  const a = g.getAttribute('aGrime') as THREE.InstancedBufferAttribute;
  a.setXYZW(i, 2 + ((vehicle * 0.618034) % 1), back ? -1 : 1, axles[0] ?? NO_AXLE, axles[1] ?? axles[0] ?? NO_AXLE);
  a.needsUpdate = true;
}

/** The same for a vehicle that is drawn by itself: every point carries the numbers. */
export function grimeOne(body: THREE.Object3D, vehicle: number, axles: readonly [number, number]): void {
  if (!GRIME) return;
  body.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || !/^(paint|livery|glass)$/.test(mesh.material.name) || mesh.geometry.getAttribute('aGrime')) return;
    const own = [2 + ((vehicle * 0.618034) % 1), 1, axles[0], axles[1]];
    const all = new Float32Array(mesh.geometry.getAttribute('position').count * 4);
    for (let i = 0; i < all.length; i++) all[i] = own[i % 4]!;
    mesh.geometry.setAttribute('aGrime', new THREE.BufferAttribute(all, 4));
  });
}

const PARS = /* glsl */ `
uniform sampler2D uGrimeMask; uniform vec4 uGrimeNow;
varying vec4 vGrime; varying vec3 vGrimeN;
float grimeCell( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5 ); }
float grimeCloud( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f *= f * ( 3.0 - 2.0 * f ); return mix( mix( grimeCell( i ), grimeCell( i + vec2( 1.0, 0.0 ) ), f.x ), mix( grimeCell( i + vec2( 0.0, 1.0 ) ), grimeCell( i + 1.0 ), f.x ), f.y ); }
// what a wheel throws up behind itself: rays from the hub, longest a little above the level
float grimePlume( vec2 d, float seed ) {
  float r = length( d ), a = atan( d.y, d.x );
  float ray = texture2D( uGrimeMask, vec2( a * 0.9 + seed, r * 0.06 + seed * 3.0 ) ).a;
  return smoothstep( - 1.0, 0.0, a ) * ( 1.0 - smoothstep( 0.6, 1.8, a ) ) * exp( - max( r - 0.6, 0.0 ) * ( 0.8 + 1.1 * ( 1.0 - ray ) ) ) * ( 1.0 - 0.75 * smoothstep( 0.6, 1.5, d.y ) );
}
// share of the layer, its colour, and how dull it is
float grimeLayer( vec3 under, bool pane, out vec3 soil, out float dull ) {
  float seed = vGrime.x - 2.0, mudNow = uGrimeNow.x, dry = uGrimeNow.y;
  // no two alike, and one in six has just been through the wash
  float share = mix( 0.55, 1.15, fract( seed * 7.31 ) ) * ( fract( seed * 23.7 ) < 0.16 ? 0.3 : 1.0 );
  float mud = min( mudNow * share, 1.0 ), y = vCar.y;
  vec3 n = normalize( vGrimeN );
  float along = vCar.z * vGrime.y, behind = smoothstep( 0.45, 0.75, n.z * vGrime.y ), ahead = smoothstep( 0.45, 0.75, - n.z * vGrime.y ), top = smoothstep( 0.5, 0.85, n.y );
  // flat on the flank or on the ends; the step from one to the other must not blur the picture
  bool flank = abs( n.x ) > 0.7;
  vec3 px = dFdx( vCar ), py = dFdy( vCar );
  vec2 at = vec2( flank ? vCar.z * sign( n.x ) : vCar.x + 31.0, y ) + seed * vec2( 17.0, 0.0 );
  vec2 dx = vec2( flank ? px.z : px.x, px.y ), dy = vec2( flank ? py.z : py.x, py.y );
  vec4 fine = textureGrad( uGrimeMask, at / 1.7, dx / 1.7, dy / 1.7 );
  vec4 wide = textureGrad( uGrimeMask, at / 4.3 + 0.37, dx / 4.3, dy / 4.3 );
  // goes round the corners of the body without a step
  vec2 about = vec2( vCar.z + 0.9 * vCar.x + seed * 17.0, y );
  float cloud = 0.6 * grimeCloud( about * vec2( 0.55, 1.1 ) ) + 0.4 * grimeCloud( about * vec2( 1.7, 2.9 ) + 9.0 );
  float grain = 0.6 * fine.r + 0.4 * wide.a;

  float edge = 0.62 + 0.62 * mud + 0.7 * ( cloud - 0.5 );
  float low = 1.0 - smoothstep( edge - 0.5, edge + 0.45, y );
  float lay = low * ( 0.6 + 0.4 * mud );
  if ( vGrime.z > -90.0 ) {
    float p = grimePlume( vec2( along - vGrime.z * vGrime.y, y - 0.45 ), seed );
    if ( vGrime.w != vGrime.z ) p = max( p, grimePlume( vec2( along - vGrime.w * vGrime.y, y - 0.45 ), seed + 0.4 ) );
    lay = max( lay, p * 1.05 * ( 1.0 - behind ) );
    // the road wipes the tyres
    lay *= 0.45 + 0.55 * smoothstep( 0.44, 0.52, min( length( vec2( vCar.z - vGrime.z, y - 0.48 ) ), length( vec2( vCar.z - vGrime.w, y - 0.48 ) ) ) );
  } else lay *= 0.7;
  // the air whirls it up the back
  lay = mix( lay, 1.0 - 0.45 * smoothstep( 1.0, 2.9, y ), behind );
  lay = mix( lay, lay * 0.6, ahead );
  lay *= sqrt( mud ) * ( 1.0 - top ) * ( 0.72 + 0.5 * cloud + 1.0 * ( grain - 0.5 ) );
  // rain runs lines through it while it is wet; dried they stay as pale rims, longest under the windows and the edge of the roof
  float line = max( wide.b, 0.7 * fine.b ) * ( 1.0 - top ) * smoothstep( 0.35, 0.9, y );
  lay *= 1.0 - 0.45 * line * ( 1.0 - dry );
  float film = uGrimeNow.w * share * ( 0.1 + 0.2 * wide.g + 0.12 * cloud ) * ( 1.0 + 0.8 * top );
  float runs = line * uGrimeNow.z * share * dry * ( pane ? 0.3 : 0.42 );
  float a = 1.0 - ( 1.0 - clamp( lay, 0.0, 1.0 ) ) * ( 1.0 - film ) * ( 1.0 - runs );

  soil = mix( vec3( 0.062, 0.053, 0.042 ), vec3( 0.185, 0.155, 0.118 ), dry ) * ( 0.75 + 0.5 * cloud );
  float soot = behind * mud * exp( - 2.2 * dot( vec2( vCar.x * vGrime.y + 0.75, y - 0.7 ) * vec2( 1.0, 0.8 ), vec2( vCar.x * vGrime.y + 0.75, y - 0.7 ) * vec2( 1.0, 0.8 ) ) ) * ( 0.4 + wide.a );
  soil = mix( soil, vec3( 0.022, 0.021, 0.02 ), min( soot, 0.8 ) );
  // a thin pale film greys dark paint like a veil: there only the thick of it shows
  a *= mix( 0.35 + 0.55 * a, 1.0, smoothstep( 0.0, 0.2, dot( under, vec2( 0.4, 0.2 ).xxy ) ) );
  // the wipers keep their two fans of the windscreen clean
  float screen = ahead * smoothstep( 1.1, 1.2, y ) * ( 1.0 - smoothstep( 2.4, 2.46, y ) );
  float fan = min( length( vec2( vCar.x - 0.62, y - 1.12 ) ), length( vec2( vCar.x + 0.42, y - 1.12 ) ) );
  if ( abs( vGrime.w + 98.0 ) < 0.5 ) {
    // the high floor of the U cars: its wipers turn in the lower corners of a pane that begins at 1.9 m
    screen = ahead * smoothstep( 1.88, 1.9, y );
    fan = min( length( vec2( abs( vCar.x ) - 0.86, y - 1.79 ) ), 9.0 );
    a = min( 1.0, a * mix( 1.0, 1.9, screen ) );
  }
  a *= mix( 1.0, 0.08 + 0.92 * smoothstep( 0.98, 1.04, fan ), screen );
  a *= pane ? 0.62 : 0.94;
  dull = mix( 0.5, 0.95, dry );
  return a;
}`;

/** Adds the layer to a paint or to window glass; `vCar` (metres in the vehicle's own frame) must be there. */
export function grimeShader(s: THREE.WebGLProgramParametersWithUniforms, pane: boolean): void {
  Object.assign(s.uniforms, { uGrimeMask: mask, uGrimeNow: uGrime });
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aGrime;\nvarying vec4 vGrime; varying vec3 vGrimeN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrime = aGrime; vGrimeN = normal;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${PARS}`)
    .replace('#include <roughnessmap_fragment>', `float grime = 0.0;
    vec3 grimeSoil; float grimeDull = 1.0;
    if ( vGrime.x > 1.5 ) {
      grime = grimeLayer( diffuseColor.rgb, ${pane}, grimeSoil, grimeDull );
      diffuseColor.rgb = mix( diffuseColor.rgb, grimeSoil, grime );
    }
    #include <roughnessmap_fragment>
    roughnessFactor = mix( roughnessFactor, grimeDull, min( 1.0, grime * ${pane ? '0.8' : '1.3'} ) );`)
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - grime;');
}
