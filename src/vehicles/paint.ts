// How vehicles are painted: clear-coated paint with metal flake, window glass, lamp lenses, chrome and alloy.
// The bodies made in code take their materials from here, the ones from files are dressed when they are loaded.
//
// The scene's own reflection picture is only sky above plain land, which makes a car look like plastic. So every
// shiny material here puts a street between the two: a skyline that slides over the metal as the car moves,
// grey ground below, and lamps at night. It is worked out per pixel from the place of the car; nothing is rendered twice.
//
// Body paint is named `paint` and carries `userData.paint`: the paint shop, the workshop and the dents find it by that.
import * as THREE from 'three';
import { isOn } from '../core/switches';
import { cutLamps } from './file-lamps';
import { GRIME, grimeShader } from './grime';
import { isPlain } from './palette';
import { shadeFile } from './shade';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Share of the light the clear coat mirrors square on; plain varnish has 0.04. */
const COAT_F0 = 0.115;
/** 1 = medium and high, 0 = low: no clear coat, no flake. */
let full = true;
/** The same for the shaders: 0 = they show the plain reflection picture of the scene. */
const street = { value: 1 };
export function setPaintQuality(level: string): void {
  full = level !== 'low';
  street.value = full ? 1 : 0;
}

/** The real scene round the player's car, drawn by surroundings.ts: the last picture and the new one, how far it has faded over, and where it was taken. */
export const around = { from: { value: null as THREE.Texture | null }, to: { value: null as THREE.Texture | null }, blend: { value: 1 }, share: { value: 0 }, at: { value: new THREE.Vector3() } };
const REAL = isOn('carReflection');

/** How much brighter than the plain sky a mirror shows it: just above the roofs, and everywhere. */
const SKY_GLOW = 2.6;
const SKY_GAIN = 1;
/** The brightest the sun may stand in paint, chrome or glass, against the paper white of the picture (1). Lacquer this smooth mirrors
 *  it many thousand times as bright, and the bloom of the picture then lays a white cloud over half the car. */
const GLINT = 2.5;
const STREET = /* glsl */ `
// evenly less the brighter it is: a hard edge would show as a flat white patch
vec3 carGlint( vec3 light, float most ) { return light / ( 1.0 + max( max( light.r, light.g ), light.b ) / most ); }
uniform float uShine;
uniform float uStreet;
vec3 carP = vec3( 0.0 );
${REAL ? `uniform samplerCube uAroundA; uniform samplerCube uAroundB; uniform float uAroundFade; uniform float uAroundShare; uniform vec3 uAroundAt;
// near by, the real street takes the place of the invented one. Turned a little by where on the car, or how far from it, the point lies:
// else a flat door would mirror one single spot
vec3 carAround( vec3 r, float rough ) {
  vec3 q = r * 11.0 + ( carP - uAroundAt );
  float lod = 6.5 * pow( rough, 0.62 );
  return min( mix( textureLod( uAroundA, q, lod ).rgb, textureLod( uAroundB, q, lod ).rgb, uAroundFade ), vec3( 5.0 ) );
}` : ''}
float carHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
#ifdef USE_ENVMAP
vec3 carStreet( vec3 sky, vec3 r, float rough ) {
  float wide = length( r.xz );
  vec2 d = r.xz / max( wide, 1e-3 );
  float e = r.y / max( wide, 1e-3 ), soft = 0.02 + rough * 0.6, grey = dot( sky, vec3( 0.3, 0.5, 0.2 ) );
  // what makes metal look polished is contrast: a sky that glows above the roofs, dark fronts, darker road
  float clear = 1.0 - smoothstep( 0.06, 0.5, rough );
  // roofs and tree tops as one soft line; hard steps look like dents in the metal
  vec2 at = carP.xz + d * 13.0, cell = at / 8.0, id = floor( cell ), part = smoothstep( 0.0, 1.0, cell - id );
  float h = mix( mix( carHash( id ), carHash( id + vec2( 1.0, 0.0 ) ), part.x ), mix( carHash( id + vec2( 0.0, 1.0 ) ), carHash( id + 1.0 ), part.x ), part.y );
  float roof = 0.16 + 0.42 * h * h;
  float up = smoothstep( -0.03 - soft, 0.015 + soft, e );
  float wall = up * ( 1.0 - smoothstep( roof - soft, roof + soft, e ) );
  float glow = 1.0 + clear * ( ${SKY_GLOW.toFixed(2)} * exp( - max( e - roof, 0.0 ) * 1.1 ) + ${SKY_GAIN.toFixed(2)} );
  vec3 road = mix( vec3( 0.34, 0.335, 0.33 ), vec3( 0.3, 0.32, 0.35 ), clear ) * grey * mix( 1.0, 0.35 + 0.5 * smoothstep( 0.0, 1.6, - e ), clear );
  vec3 col = mix( road, mix( vec3( grey ), sky, 1.0 - 0.35 * clear ) * glow, up );
  vec3 front = mix( vec3( 0.2, 0.19, 0.185 ), vec3( 0.46, 0.45, 0.44 ), h ) * mix( 1.0, 0.45, clear );
  col = mix( col, grey * front, wall * 0.92 );
  col *= envMapIntensity;
  float night = 1.0 - smoothstep( 0.05, 0.16, envMapIntensity );
  if ( night > 0.0 ) {
    vec2 q = ( fract( at / 17.0 ) - 0.5 ) * 17.0;
    float s = 0.22 + rough * 14.0, y = ( e - 0.36 ) * 13.0;
    col += night * vec3( 1.0, 0.6, 0.27 ) * 2.6 * exp( - ( dot( q, q ) * 0.35 + y * y ) / s ) / ( 1.0 + rough * 26.0 );
  }
  ${REAL ? `float here = uAroundShare * ( 1.0 - smoothstep( 22.0, 40.0, distance( carP, uAroundAt ) ) );
  if ( here > 0.0 ) col = mix( col, carAround( r, rough ), here );` : ''}
  return col;
}
#endif
`;

/** Puts the street into what a material reflects; for any standard material, before the look takes it over. */
export function reflectStreet(s: Shader, shine: number): void {
  s.uniforms.uShine = { value: shine };
  s.uniforms.uStreet = street;
  if (REAL) Object.assign(s.uniforms, { uAroundA: around.from, uAroundB: around.to, uAroundFade: around.blend, uAroundShare: around.share, uAroundAt: around.at });
  s.fragmentShader = s.fragmentShader
    .replace('#include <envmap_physical_pars_fragment>', STREET + THREE.ShaderChunk.envmap_physical_pars_fragment.replace('return envMapColor.rgb * envMapIntensity;', 'return roughness > 0.7 || uStreet < 0.5 ? envMapColor.rgb * envMapIntensity : uShine * carStreet( envMapColor.rgb, reflectVec, roughness );'))
    .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  carP = cameraPosition - vViewPosition * mat3( viewMatrix );')
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.directSpecular = carGlint( reflectedLight.directSpecular, ${(GLINT * 0.5).toFixed(2)} );
  #ifdef USE_CLEARCOAT
  clearcoatSpecularDirect = carGlint( clearcoatSpecularDirect, ${GLINT.toFixed(2)} );
  #endif`);
}

// A graphics card compiles a program for every combination of settings, half a second each on its first day. So all paint
// has the same settings, and so have all glass, all lamps and all metal: whatever one of them lacks gets a neutral stand-in.
const pixel = (rgb: readonly [number, number, number], space: THREE.ColorSpace): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Uint8Array([...rgb, 255]), 1, 1);
  t.colorSpace = space;
  t.needsUpdate = true;
  return t;
};
const PLAIN = pixel([255, 255, 255], THREE.SRGBColorSpace);
const FLAT = pixel([128, 128, 255], THREE.NoColorSpace);
function sameForAll(m: THREE.MeshStandardMaterial, stand: Partial<Record<'map' | 'normalMap' | 'emissiveMap', THREE.Texture>> = {}): void {
  m.vertexColors = true; // needs white points where a shape has no colours: `whitePoints`
  m.side = THREE.DoubleSide;
  for (const [key, other] of Object.entries(stand)) {
    let own: THREE.Texture | null = null;
    Object.defineProperty(m, key, { enumerable: true, configurable: true, get: () => own ?? other, set: (t: THREE.Texture | null) => void (own = t) });
  }
}
/** Colours for every point, white where there are none, always four numbers each. */
export function whitePoints(g: THREE.BufferGeometry): void {
  const was = g.getAttribute('color');
  if (was?.itemSize === 4) return;
  const n = g.getAttribute('position').count;
  const c = new THREE.BufferAttribute(new Uint8Array(n * 4).fill(255), 4, true);
  if (was) for (let i = 0; i < n; i++) c.setXYZ(i, was.getX(i), was.getY(i), was.getZ(i));
  g.setAttribute('color', c);
}

/** Metres in the vehicle's own frame, whatever the scale of the file. */
function ownPlace(s: Shader): void {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCar;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = position * length( modelMatrix[ 0 ].xyz );');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCar;');
}

/** Colour of one car out of many that are drawn at once; whether its paint is plain rides along: red is 8 too high. */
export function colourOfOne(hex: string): THREE.Color {
  const c = new THREE.Color(hex);
  if (isPlain(hex)) c.r += 8;
  return c;
}
function oneOfMany(s: Shader): void {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vPlain;').replace('#include <color_vertex>', `vPlain = 0.0;
  #ifdef USE_INSTANCING_COLOR
  vPlain = step( 4.0, instanceColor.r );
  #endif
  ${THREE.ShaderChunk.color_vertex.replace('instanceColor.rgb', 'vec3( instanceColor.r - 8.0 * vPlain, instanceColor.gb )')}`);
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPlain;').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - vPlain;');
}

const num = (m: THREE.Material, key: string, other: number): number => (typeof m.userData[key] === 'number' ? (m.userData[key] as number) : other);

/** A film of road dust: thick along the sill and behind the wheels, gone at the windows; how much is `userData.dirt` (0..1), among
 *  many cars drawn at once it follows from the colour, so that no two neighbours are equally clean. */
const DUSTY = isOn('carDirt');
const DUST = 0.3;
function dust(s: Shader, own: number): void {
  s.uniforms.uDirt = { value: own };
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uDirt;\nvarying float vDirt;').replace('#include <begin_vertex>', `#include <begin_vertex>
  vDirt = uDirt;
  #ifdef USE_INSTANCING_COLOR
  { float d = fract( sin( dot( instanceColor.rgb, vec3( 12.99, 78.23, 37.72 ) ) ) * 437.58 ); vDirt = 0.1 + 0.9 * d * d; }
  #endif`);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>
varying float vDirt;
float dustCell( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5 ); }
float dustNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f *= f * ( 3.0 - 2.0 * f ); return mix( mix( dustCell( i ), dustCell( i + vec2( 1.0, 0.0 ) ), f.x ), mix( dustCell( i + vec2( 0.0, 1.0 ) ), dustCell( i + 1.0 ), f.x ), f.y ); }`)
    .replace('#include <roughnessmap_fragment>', `float carDust = 0.0;
    if ( vDirt > 0.0 ) {
      vec2 at = vec2( vCar.z + vCar.x, vCar.y );
      float cloud = 0.6 * dustNoise( at * vec2( 2.6, 5.0 ) ) + 0.4 * dustNoise( at * vec2( 9.0, 19.0 ) );
      float low = 1.0 - smoothstep( 0.16, 0.5 + 0.35 * vDirt, vCar.y + 0.22 * cloud );
      carDust = vDirt * ( 0.85 * low + 0.12 * cloud );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.15, 0.132, 0.108 ), carDust );
    }
    #include <roughnessmap_fragment>
    roughnessFactor = mix( roughnessFactor, 0.95, carDust );`)
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - carDust;')
    .replace('if ( ! gl_FrontFacing ) { material.clearcoat', 'material.clearcoat *= 1.0 - carDust;\n      if ( ! gl_FrontFacing ) { material.clearcoat');
}

function paintHook(this: THREE.Material, s: Shader): void {
  reflectStreet(s, num(this, 'shine', 1));
  ownPlace(s);
  oneOfMany(s);
  s.uniforms.uFlake = { value: num(this, 'flake', 0) };
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uFlake;\nvec3 carHash3( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.xxy + p.yxx ) * p.zyx ); }')
    // from inside one sees the lining of doors and posts, not the paint
    .replace('#include <roughnessmap_fragment>', `if ( ! gl_FrontFacing ) diffuseColor.rgb = vec3( ${isOn('carInteriors') ? '0.17, 0.168, 0.16' : '0.05, 0.052, 0.055'} );\n#include <roughnessmap_fragment>`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef USE_CLEARCOAT
      if ( uFlake > 0.0 && vPlain < 0.5 ) {
        // flakes of aluminium in the base coat: as fine as the picture can show, gone before they flicker
        vec3 wide3 = fwidth( vCar );
        float wide = max( wide3.x, max( wide3.y, wide3.z ) );
        float grain = clamp( exp2( floor( log2( 0.7 / max( wide, 1e-5 ) ) ) ), 480.0, 1024.0 );
        vec3 tilt = carHash3( floor( vCar * grain ) ) - 0.5;
        normal = normalize( normal + tilt * uFlake * ( 1.0 - smoothstep( 0.5, 2.0, wide * grain ) ) );
        // seen square on, metallic paint is lighter than at a slant
        float facing = saturate( dot( normal, normalize( vViewPosition ) ) );
        diffuseColor.rgb *= mix( 0.6, 1.15, facing );
      }
      #endif`)
    .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT
      // on dark paint every reflection shows by itself; as much shine as on a light colour would turn black into grey
      // and a rich red or blue into something milky
      float carBright = dot( diffuseColor.rgb, vec3( 0.3, 0.5, 0.2 ) ), deepDark = 1.0 - smoothstep( 0.005, 0.09, carBright );
      material.clearcoatF0 = vec3( mix( ${COAT_F0.toFixed(3)}, 0.045, 1.0 - smoothstep( 0.005, 0.35, carBright ) ) );
      material.specularColor *= 1.0 - 0.8 * deepDark;
      material.specularColorBlended *= 1.0 - 0.6 * deepDark;
      material.specularF90 *= 1.0 - 0.85 * deepDark; // along the flank a low sun would lay a brown haze over it; the lacquer above mirrors enough
      if ( ! gl_FrontFacing ) { material.clearcoat = 0.0; material.roughness = 0.9; }\n#endif`);
  if (DUSTY) dust(s, num(this, 'dirt', DUST));
  if (GRIME) grimeShader(s, false);
}

/** Clear-coated body paint. */
export class CarPaint extends THREE.MeshPhysicalMaterial {
  constructor(p?: THREE.MeshPhysicalMaterialParameters) {
    super();
    this.onBeforeCompile = paintHook;
    sameForAll(this, { map: PLAIN, normalMap: FLAT });
    this.onBeforeRender = function (this: CarPaint): void {
      layers(this);
    };
    if (p) this.setValues(p);
  }
}
/** Clear coat or not, by picture quality and by what the paint is for. */
function layers(m: CarPaint): void {
  const coat = full ? num(m, 'coat', 1) : 0;
  if (m.clearcoat === coat) return;
  m.clearcoat = coat; // three.js makes the cheaper program by itself
  if (coat) {
    if (typeof m.userData['under'] === 'number') m.roughness = m.userData['under'] as number;
    m.ior = 1.5;
  } else {
    // one layer has to do the work of two: the colour itself shines
    m.userData['under'] = m.roughness;
    m.roughness = 0.2;
    m.ior = 1.9;
  }
}

const shineHook = function (this: THREE.Material, s: Shader): void {
  reflectStreet(s, num(this, 'shine', 1));
  if (GRIME) {
    ownPlace(s);
    grimeShader(s, true);
  }
};
/** Makes a paint the cheap one, a single shiny layer: for traffic, of which many cars are in the picture. The few near ones (`near`) keep the player's. */
export function forTraffic(m: THREE.Material, near = false): boolean {
  if (!(m instanceof CarPaint)) return false;
  if (near && isOn('trafficCoat')) return true;
  m.userData['coat'] = 0;
  layers(m);
  return true;
}

/** Bare or polished metal, gloss black: everything shiny that is neither paint nor glass. */
export class CarMetal extends THREE.MeshStandardMaterial {
  constructor(p?: THREE.MeshStandardMaterialParameters) {
    super();
    this.onBeforeCompile = shineHook;
    sameForAll(this);
    if (p) this.setValues(p);
  }
}

/** Tinted glass takes light away and throws hardly any back of its own: with a bright film on it a window is grey instead of dark and clear. */
const CLEAR = isOn('carGlass');
const glassHook = function (this: THREE.Material, s: Shader): void {
  reflectStreet(s, num(this, 'shine', CLEAR ? 1.35 : 1));
  // the mirror image does not get thinner with the tint: glass one looks through still reflects in full
  s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
    {
      ${CLEAR ? 'totalDiffuse *= vec3( 0.2, 0.34, 0.3 );' : ''}
      float slant = pow( 1.0 - saturate( abs( dot( normal, normalize( vViewPosition ) ) ) ), 5.0 );
      float cover = clamp( diffuseColor.a + ( 1.0 - diffuseColor.a ) * ( 0.05 + 0.95 * slant ), 0.06, 1.0 );
      outgoingLight = ( totalDiffuse * diffuseColor.a + totalSpecular ) / cover + totalEmissiveRadiance;
      diffuseColor.a = cover;
    }
    #include <opaque_fragment>`);
};
export class CarGlass extends THREE.MeshStandardMaterial {
  constructor(p?: THREE.MeshStandardMaterialParameters) {
    super();
    this.onBeforeCompile = glassHook;
    sameForAll(this);
    this.transparent = true;
    this.forceSinglePass = true; // else three.js switches it between two programs in every picture
    if (p) this.setValues(p);
  }
}

const lensHook = function (this: THREE.Material, s: Shader): void {
  reflectStreet(s, num(this, 'shine', 1));
  ownPlace(s);
  // behind the clear glass: the bowl of the reflector with a few fine flutes, four centimetres deep, so that it moves against the edge
  s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `
    {
      vec3 look = normalize( - vViewPosition ) * mat3( viewMatrix );
      vec3 deep = vCar + look * 0.04;
      float near = 1.0 - smoothstep( 0.004, 0.014, max( fwidth( vCar.x ), fwidth( vCar.y ) ) );
      float rib = 0.5 + 0.5 * cos( ( deep.x + deep.z ) * 420.0 );
      float bowl = 0.5 + 0.5 * saturate( dot( normal, normalize( vViewPosition ) ) );
      diffuseColor.rgb *= ( 0.95 + near * ( 0.14 * rib - 0.07 ) ) * bowl;
    }
    #include <emissivemap_fragment>`);
};
/** Glass of a lamp; `emissiveIntensity` lights it. */
export class CarLens extends THREE.MeshStandardMaterial {
  constructor(p?: THREE.MeshStandardMaterialParameters) {
    super();
    this.onBeforeCompile = lensHook;
    sameForAll(this, { map: PLAIN, emissiveMap: PLAIN });
    if (p) this.setValues(p);
  }
}

/** What makes a paint metallic or plain; the colour is free. */
const coatOf = (metallic: boolean): THREE.MeshPhysicalMaterialParameters => ({ roughness: metallic ? 0.36 : 0.5, metalness: metallic ? 0.62 : 0, clearcoat: 1, clearcoatRoughness: 0.035 });

/** Body paint for the shapes made in code; both sides, for one sees the inside of the doors through the windows. */
export function carPaint(color: THREE.ColorRepresentation, metallic: boolean): CarPaint {
  const m = new CarPaint({ ...coatOf(metallic), color });
  m.name = 'paint';
  m.userData = { paint: true, flake: metallic ? 0.09 : 0 };
  return m;
}

// ------------------------------------------------------------------ models from files

const shared = (m: THREE.Material): boolean => m instanceof CarPaint || m instanceof CarMetal || m instanceof CarGlass || m instanceof CarLens;

/** How much of the film of dirt is left: a car somebody is proud of, not one from a building site. */
const DIRT = 0.22;

function copyOf(m: THREE.MeshStandardMaterial): THREE.Material | null {
  const take = <T extends THREE.MeshStandardMaterial>(to: T, p: THREE.MeshPhysicalMaterialParameters, data: Record<string, unknown> = {}): T => {
    THREE.MeshStandardMaterial.prototype.copy.call(to, m);
    if ((to as unknown as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) to.defines = { STANDARD: '', PHYSICAL: '' };
    if (shared(to)) to.setValues({ vertexColors: true, side: THREE.DoubleSide, transparent: to instanceof CarGlass, forceSinglePass: to instanceof CarGlass, roughnessMap: null, metalnessMap: null } as never);
    to.setValues(p);
    to.userData = { ...m.userData, ...data };
    return to;
  };
  if (m.userData.night) return /^light_/.test(m.name) ? take(new CarLens(), { roughness: 0.06 }) : null;
  switch (m.name) {
    case 'paint': {
      const metallic = m.metalness > 0.2;
      return take(new CarPaint(), coatOf(metallic), { paint: true, flake: metallic ? 0.09 : 0 });
    }
    case 'livery': return take(new CarPaint(), coatOf(false));
    case 'glass_far': case 'screen': return take(new CarMetal(), { roughness: 0.03, metalness: 0 });
    case 'glass': case 'glass_dark': case 'lamp_glass': return take(new CarGlass(), { roughness: 0.03, metalness: 0 });
    case 'chrome': return take(new CarMetal(), { roughness: 0.1 });
    case 'rim': return take(new CarMetal(), { roughness: 0.26, metalness: 0.9 });
    case 'tyre': return take(new THREE.MeshStandardMaterial(), { roughness: 0.82 });
    case 'dirt': return take(new THREE.MeshStandardMaterial(), { opacity: m.opacity * DIRT });
    default: return null;
  }
}

/** Gives the file of a vehicle these materials, once, when it has arrived. */
export function dressVehicle(path: string, file: GLTF): GLTF {
  if (!path.startsWith('vehicles/')) return file;
  const known = new Map<THREE.Material, THREE.Material>();
  const far = path.includes('.far.');
  file.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const was = mesh.material as THREE.MeshStandardMaterial;
    if (!was.isMeshStandardMaterial) return;
    let now = known.get(was);
    if (!now) {
      // far away: the cheap shine is enough
      now = !far || was.name === 'paint' || was.name === 'livery' ? (copyOf(was) ?? was) : was;
      if (far) forTraffic(now);
      known.set(was, now);
    }
    if (shared(now)) whitePoints(mesh.geometry);
    mesh.material = now;
  });
  shadeFile(path, file.scene);
  if (path.includes('car_player.near')) cutLamps(file.scene);
  else if (path.includes('car_estate_a.near')) cutLamps(file.scene, -0.02);
  return file;
}
