// What rain and snow do to surfaces: one block of shader code that is added to every lit material
// when look.ts takes it over, so that no material has to know about the weather. Wet ground turns
// darker and smoother, water stands in the hollows of the real terrain and at the kerbs, snow
// settles on whatever faces the sky — and nothing of it happens under a roof.
//
// In clear weather the block is one comparison per pixel.
import * as THREE from 'three';
import { FULL_DEPTH } from './hollows';
import { CELL_GLSL, POOL } from './pools';
import { isOn } from '../../core/switches';
import { dropsShader } from './drops';
import { LAST_PICTURE, SHELTER_GLSL, wx } from './uniforms';

type Shader = THREE.WebGLProgramParametersWithUniforms;

interface Kind {
  /** How much darker a soaked surface gets (1 = asphalt, stone; 0 = glass, paint). */
  porous: number;
  /** Strength of the shine of a wet film. */
  film: number;
  /** Water can stand on it. */
  puddles: boolean;
  /** Snow holds on it: 1 at once, less = later (roads are warm and driven on). */
  snow: number;
  /** Shows the last picture in standing water. */
  mirror: boolean;
}

const KINDS: Record<'ground' | 'street' | 'paint' | 'roof' | 'plant' | 'grass' | 'thing' | 'glass', Kind> = {
  ground: { porous: 1, film: 1, puddles: true, snow: 1, mirror: true },
  street: { porous: 1, film: 1, puddles: true, snow: 0.62, mirror: true },
  paint: { porous: 0.35, film: 1, puddles: false, snow: 0.62, mirror: false },
  roof: { porous: 0.8, film: 0.8, puddles: false, snow: 1, mirror: false },
  plant: { porous: 0.45, film: 0, puddles: false, snow: 0.9, mirror: false },
  // as wet and as white as the ground it stands on
  grass: { porous: 1, film: 0, puddles: false, snow: 1, mirror: false },
  thing: { porous: 0.3, film: 0.8, puddles: false, snow: 1, mirror: false },
  glass: { porous: 0, film: 0, puddles: false, snow: 1, mirror: false },
};

/** Which kind a material is; null = weather leaves it alone. */
export function kindOf(m: THREE.Material, skinned: boolean): keyof typeof KINDS | null {
  if (m.userData.weather === 'none' || skinned) return null;
  const n = m.name;
  if (n === 'ground-photo' || n === 'land') return 'ground';
  if (n === 'street-solid' || n === 'street-edge') return 'street';
  if (n === 'street-mark') return 'paint';
  if (n === 'landmark-glass') return 'glass';
  if (n === 'grass') return 'grass';
  if ((m as THREE.MeshLambertMaterial).isMeshLambertMaterial) return 'plant';
  if ((m as THREE.MeshStandardMaterial).metalness > 0.3 || (m as THREE.MeshStandardMaterial).roughness < 0.6) return 'thing';
  return 'roof';
}

const PARS = /* glsl */ `
uniform vec4 wxGround; uniform vec4 wxAir; uniform sampler2D wxNoise;
${SHELTER_GLSL}`;

const MIRROR_PARS = /* glsl */ `
uniform sampler2D wxHollow; uniform vec3 wxHollowAt;
${LAST_PICTURE} uniform float wxMirror;
float wxHash( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 45758.5 ); }
// rings of drops on water: one drop per cell and beat; returns the slope
vec2 wxRings( vec2 p, float t ) {
  vec2 id = floor( p ), f = fract( p ) - 0.5;
  float h = wxHash( id ), beat = t * 1.35 + h, n = floor( beat ), age = fract( beat );
  vec2 at = ( vec2( wxHash( id + n * 0.37 ), wxHash( id - n * 0.73 ) ) - 0.5 ) * 0.5;
  vec2 d = f - at;
  float r = length( d ), front = age * 0.42;
  float wave = sin( ( r - front ) * 62.0 ) * smoothstep( 0.075, 0.0, abs( r - front ) ) * ( 1.0 - age );
  return d / max( r, 0.02 ) * wave;
}
// What a ray leaving the water meets: it is followed over the map of roofs and crowns, and the
// point it hits is looked up in the last picture. a = 0: it meets the sky.
vec4 wxMirrored( vec3 from, vec3 dir ) {
  float t = 0.6; vec3 p = from;
  float hit = 0.0;
  for ( int i = 0; i < 12; i ++ ) {
    p = from + dir * t;
    vec2 h = wxAbove( p.xz );
    if ( max( h.x, h.y ) > p.y + 0.12 ) { hit = 1.0; break; }
    t *= 1.42;
  }
  if ( hit < 0.5 ) return vec4( 0.0 );
  vec4 c = wxPictureMatrix * vec4( p, 1.0 );
  if ( c.w <= 0.0 ) return vec4( 0.0 );
  vec2 uv = c.xy / c.w * 0.5 + 0.5;
  vec2 edge = smoothstep( vec2( 0.0 ), vec2( 0.09 ), uv ) * smoothstep( vec2( 1.0 ), vec2( 0.94 ), uv );
  return vec4( min( textureLod( wxPicture, clamp( uv, 0.002, 0.998 ), 0.0 ).rgb, vec3( 6.0 ) ), edge.x * edge.y );
}`;

/** Puddles on level ground too, in patches some metres across with a clean edge, and none that glares from afar (switch `flatPuddles`). */
const FLAT = isOn('flatPuddles');
/** The car asks where they are (pools.ts): then their pattern hangs on whole numbers, which come out alike everywhere (switch `puddleSpray`). */
const HASH = isOn('puddleSpray') ? 'wxCell' : 'wxHash';
const FLAT_PARS = /* glsl */ `${HASH === 'wxCell' ? CELL_GLSL : ''}
float wxValue( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f *= f * ( 3.0 - 2.0 * f ); return mix( mix( ${HASH}( i ), ${HASH}( i + vec2( 1.0, 0.0 ) ), f.x ), mix( ${HASH}( i + vec2( 0.0, 1.0 ) ), ${HASH}( i + 1.0 ), f.x ), f.y ); }
float wxSunk( vec2 p ) { return ( wxValue( p ) * 4.0 + wxValue( p * 2.13 + 7.7 ) * 2.0 + wxValue( p * 4.37 + 3.1 ) ) / 7.0; }`;
/** Water at kerbs and in ruts, worked out for the car as well (switch `streetWater`, street-water.ts). It thins out to a film: a hard edge reads as a slot in the road. */
const LAID = isOn('streetWater');
const laidPool = (): string => /* glsl */ `
      float laid = wxRoad * step( 0.004, there.g ) * ( there.g * ${f(FULL_DEPTH)} - ${f(POOL.runsOff)} * ( 1.0 - min( 1.0, wxGround.y ) ) + ( n1.r - 0.5 ) * ${f(POOL.edge)} );
      wxPool = max( wxPool, smoothstep( 0.0, 0.014, laid ) * smoothstep( 0.965, 0.992, wxN.y ) * smoothstep( 0.25, 0.6, open ) * ( 1.0 - 0.6 * smoothstep( 25.0, 70.0, d ) ) );`;
/** `less`: how much rarer they are; open ground lets water in. In steady rain a tenth of a level road is under water. */
const flatPool = (less: number): string => /* glsl */ `
      float sunk = mix( ${f(POOL.sunk[0])}, ${f(POOL.sunk[1])}, wxGround.y ) + ${f(less)};
      wxPool = max( wxPool, smoothstep( sunk, sunk + 0.045, wxSunk( wxP.xz * ${f(POOL.scale)} + ${f(POOL.shift)} ) + ( n1.r - 0.5 ) * ${f(POOL.ragged)} ) * smoothstep( 0.994, 0.9985, wxN.y ) * ( 1.0 - veg ) * smoothstep( 0.25, 0.6, open ) );
      // what stands round it is mirrored near by only (wxMirrored): farther off a puddle would show nothing but bright sky, like snow
      wxPool *= 1.0 - 0.8 * smoothstep( 20.0, 55.0, d );`;
/** The sky itself, without the trees and houses before it, is brighter than what a puddle shows at that slant. */
const FLAT_SHINE = 'reflectedLight.indirectSpecular *= 1.0 - 0.5 * wxPool;';

const f = (n: number): string => n.toFixed(3);

function block(k: Kind, standard: boolean, shine: string | null, street: boolean, laid = false): string {
  return /* glsl */ `
  float wxFilm = 0.0, wxPool = 0.0, wxWet = 0.0;
  vec3 wxP = vec3( 0.0 );
  if ( wxGround.w > 0.0 ) {
    mat3 wxV = mat3( viewMatrix );
    wxP = cameraPosition - vViewPosition * wxV;
    vec3 wxN = normalize( nonPerturbedNormal * wxV );
    // a wall stands under its own eaves: ask a step in front of it
    vec4 n1 = texture2D( wxNoise, wxP.xz * 0.19 ), n2 = texture2D( wxNoise, wxP.xz * 0.031 );
    // a ragged edge below a roof: wind carries some of it in
    vec2 blown = ( vec2( n1.r, n1.a ) - 0.5 ) * 1.6 * smoothstep( 0.55, 0.92, wxN.y );
    float open = wxOpen( wxP + vec3( wxN.x * 0.7 + blown.x, 0.0, wxN.z * 0.7 + blown.y ) );
    wxWet = smoothstep( 0.05, 0.6, wxGround.x ) * open;
    float uneven = n1.r * 0.45 + n2.r * 0.55;
    float level = smoothstep( 0.55, 0.92, wxN.y );
    float veg = smoothstep( 0.0, 0.03, diffuseColor.g - max( diffuseColor.r, diffuseColor.b ) * 1.03 );

    // ---- wet: patches dry one after the other, not all at once
    float wet = smoothstep( uneven * 0.55, uneven * 0.55 + 0.4, wxGround.x ) * open;
    float soak = wet * mix( 0.4, 1.0, smoothstep( -0.1, 0.6, wxN.y ) ) * ${f(k.porous)};
    diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 0.47, 0.48, 0.51 ), vec3( 0.68, 0.72, 0.66 ), veg ), soak );
    wxFilm = wet * mix( 0.35, 1.0, level ) * ( 1.0 - 0.85 * veg ) * ${f(k.film)};
    ${k.puddles ? /* glsl */ `
    if ( wxGround.y > 0.01 ) {
      float d = length( vViewPosition );
      vec2 hu = ( wxP.xz - wxHollowAt.xy ) * wxHollowAt.z;
      vec2 there = all( greaterThan( hu, vec2( 0.0 ) ) ) && all( lessThan( hu, vec2( 1.0 ) ) ) ? texture2D( wxHollow, hu ).rg : vec2( 0.0 );
      float deep = there.r;
      deep = deep * ${f(POOL.hollow)} + ( n1.r - 0.5 ) * ${f(POOL.fine)} + ( n2.a - 0.5 ) * ${f(POOL.broad)} ${street && !laid ? `+ vMask.x * ${f(POOL.gutter)}` : ''};
      float line = mix( ${f(POOL.line[0])}, ${f(POOL.line[1])}, wxGround.y );
      wxPool = smoothstep( line, line + 0.09, deep ) * smoothstep( 0.965, 0.992, wxN.y ) * ( 1.0 - 0.75 * veg ) * smoothstep( 0.25, 0.6, open );
      ${FLAT ? flatPool(street ? (laid ? POOL.rarer : 0) : POOL.ground) : ''}
      ${laid ? laidPool() : ''}
      diffuseColor.rgb *= 1.0 - 0.35 * wxPool;
      if ( wxPool > 0.02 || wxFilm > 0.5 ) {
        vec3 calm = wxV * vec3( 0.0, 1.0, 0.0 );
        normal = normalize( mix( normal, calm, wxPool * 0.97 + ( 1.0 - wxPool ) * 0.3 * wxFilm ) );
        if ( wxAir.x > 0.02 && d < 22.0 ) {
          vec2 ring = wxRings( wxP.xz * 5.0, wxAir.z ) + wxRings( wxP.zx * 3.7 + 17.0, wxAir.z * 1.13 );
          ring *= wxPool * min( 1.0, wxAir.x * 1.8 ) * ( 1.0 - smoothstep( 12.0, 22.0, d ) );
          normal = normalize( normal + wxV * vec3( ring.x, 0.0, ring.y ) * 0.22 );
        }
      }
    }` : ''}

    // ---- snow: what faces the sky, in patches first
    if ( wxGround.z > 0.0 ) {
      float lie = smoothstep( 0.32, 0.72, wxN.y );
      float need = ( uneven * 0.6 + n1.a * 0.4 ) * 0.62 + ${f((1 - k.snow) * 0.75)};
      ${street ? /* glsl */ `// tyres drag it off the carriageway in long streaks
      if ( vKind < 6 ) need += 0.42 * smoothstep( 0.35, 0.75, sn( vec2( vUvM.x * 1.25, vUvM.y * 0.035 ) ) );` : ''}
      float white = smoothstep( need, need + 0.2, wxGround.z * 1.12 ) * lie * open;
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.74, 0.78, 0.84 ) * ( 0.9 + 0.2 * n1.a ), white );
      normal = normalize( mix( normal, nonPerturbedNormal, white * 0.75 ) );
      wxFilm *= 1.0 - white; wxPool *= 1.0 - white;
      ${standard ? 'roughnessFactor = mix( roughnessFactor, 0.85, white ); metalnessFactor *= 1.0 - white;' : ''}
      ${shine ? `${shine} = mix( ${shine}, 0.3, white );` : ''}
    }
    ${standard ? /* glsl */ `
    roughnessFactor = mix( mix( roughnessFactor, min( roughnessFactor, 0.42 ), wxFilm ), 0.05, wxPool );` : ''}
    ${shine ? `${shine} = mix( ${shine}, 1.0, max( wxFilm * 0.8, wxPool ) );` : ''}
  }
`;
}

/** Fog of the weather: the same everywhere in look.ts's formula, plus ground fog that lies low. */
export const FOG_FRAGMENT = (sunX: string, sunZ: string, ratio: string): string => /* glsl */ `
	#ifdef WX_FOG
		float wxLen = length( vFogDir ), wxRise = vFogDir.y * wxHaze.w;
		float wxOptical = wxHaze.x * wxLen;
		if ( wxHaze.y > 0.0 ) wxOptical += wxHaze.y * wxLen * exp( - max( cameraPosition.y - wxHaze.z, 0.0 ) * wxHaze.w ) * ( abs( wxRise ) > 0.001 ? ( 1.0 - exp( - clamp( wxRise, -20.0, 20.0 ) ) ) / wxRise : 1.0 );
		float fogFactor = 1.0 - exp( - wxOptical );
		float hazeToSun = max( dot( normalize( vFogDir.xz + vec2( 1e-4 ) ), vec2( ${sunX}, ${sunZ} ) ), 0.0 ) ;
		vec3 hazeColor = fogColor * mix( vec3( 1.0 ), vec3( ${ratio} ), hazeToSun * hazeToSun * hazeToSun * wxHazeSun );
		gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor, fogFactor );
	#else`;

/** Part of the program's name: the block is the same for all materials of a kind. */
export const shadingKey = (m: THREE.Material, skinned: boolean): string => `wx:${kindOf(m, skinned) ?? 'fog'}`;

/** Adds the weather to a lit material's shader. Runs after the material's own changes. */
export function weatherShader(m: THREE.Material, skinned: boolean, shader: Shader): void {
  Object.assign(shader.uniforms, { wxHaze: wx.wxHaze, wxHazeSun: wx.wxHazeSun });
  const fog = '#define WX_FOG\nuniform vec4 wxHaze; uniform float wxHazeSun;\n';
  const kind = kindOf(m, skinned);
  let s = shader.fragmentShader;
  if (kind === null) {
    shader.fragmentShader = fog + s;
    return;
  }
  const k = KINDS[kind];
  const standard = (m as THREE.MeshStandardMaterial).isMeshStandardMaterial;
  // materials that damp their own shine keep the factor in a variable of main()
  const shine = s.includes('float groundShine') ? 'groundShine' : /\bsShine =/.test(s) ? 'sShine' : null;
  const street = kind === 'street';
  Object.assign(shader.uniforms, { wxGround: wx.wxGround, wxAir: wx.wxAir, wxNoise: wx.wxNoise, wxShelter: wx.wxShelter, wxShelterAt: wx.wxShelterAt });
  const mirror = k.mirror && standard;
  if (mirror) Object.assign(shader.uniforms, { wxHollow: wx.wxHollow, wxHollowAt: wx.wxHollowAt, wxPicture: wx.wxPicture, wxPictureMatrix: wx.wxPictureMatrix, wxMirror: wx.wxMirror });
  if (mirror) s = s.replace(LAST_PICTURE, '');
  s = s
    .replace('#include <common>', `#include <common>\n${PARS}\n${mirror ? MIRROR_PARS + (FLAT ? FLAT_PARS : '') : ''}`)
    .replace('#include <emissivemap_fragment>', `${block({ ...k, puddles: k.puddles && standard }, standard, shine, street, LAID && s.includes('float wxRoad'))}\n#include <emissivemap_fragment>`);
  if (standard) {
    // dusty surfaces have their mirror turned down; a film of water brings it back
    s = s.replace('#include <lights_fragment_begin>', `
      if ( wxFilm > 0.0 ) { float back = max( wxFilm * 0.7, wxPool ); material.specularColor = mix( material.specularColor, max( material.specularColor, vec3( 0.03 ) ), back ); material.specularColorBlended = mix( material.specularColorBlended, max( material.specularColorBlended, vec3( 0.03 ) ), back ); material.specularF90 = mix( material.specularF90, 1.0, back ); }
      #include <lights_fragment_begin>`);
  }
  s = dropsShader(s);
  if (mirror) {
    s = s.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      ${FLAT ? FLAT_SHINE : ''}
      if ( wxMirror > 0.0 && wxGround.w > 0.0 ) {
        float share = max( wxPool, wxFilm * 0.55 * smoothstep( 0.5, 1.0, wxGround.x ) ) * ( 1.0 - smoothstep( 45.0, 70.0, length( vViewPosition ) ) );
        if ( share > 0.04 ) {
          mat3 wxV = mat3( viewMatrix );
          vec3 eye = normalize( wxP - cameraPosition ), n = normalize( normal * wxV );
          // on a mere film the picture is torn into upright streaks
          vec2 torn = ( textureLod( wxNoise, wxP.xz * 2.3, clamp( log2( length( vViewPosition ) * 0.4 ), 0.0, 7.0 ) ).gb - 0.5 ) * 0.16 * ( 1.0 - wxPool );
          vec3 r = reflect( eye, normalize( vec3( n.x + torn.x, max( n.y, 0.2 ), n.z + torn.y ) ) );
          if ( r.y > 0.01 ) {
            vec4 seen = wxMirrored( wxP, r );
            float fresnel = 0.02 + 0.98 * pow( 1.0 - clamp( dot( - eye, n ), 0.0, 1.0 ), 5.0 );
            reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, seen.rgb * fresnel * mix( 0.6, 1.0, wxPool ), seen.a * share * wxMirror );
          }
        }
      }`);
  }
  shader.fragmentShader = fog + s;
}
