// Switch `plantVariety`: how plants of one kind differ, and how thin twigs reach the picture.
// Everything here follows from the place of a plant, so it looks the same on every visit.
import { isOn } from '../../core/switches';
import type { TreePlacement } from './forest';

export const varied = (): boolean => isOn('plantVariety');

/** 0 … 1, always the same for the same place. */
export function placeHash(x: number, z: number, k: number): number {
  let h = Math.imul(Math.round(x * 100) ^ Math.imul(k + 1, 0x9e3779b1), 0x85ebca6b) ^ Math.imul(Math.round(z * 100), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Trees that grew a little out of true: metres aside per metre of height, along x and z. Clipped trees and hedges stand straight. */
export function leanOf(p: TreePlacement): readonly [number, number] {
  if (p.species === 'hedge' || p.species === 'lime_box' || p.species.startsWith('shrub')) return [0, 0];
  const a = placeHash(p.x, p.z, 1) * 6.283;
  const much = 0.045 * placeHash(p.x, p.z, 2) ** 1.5;
  return [Math.cos(a) * much, Math.sin(a) * much];
}

/** How the twigs of a kind grow: reach of the side twigs, their angle, how crooked, how thick, how many steps between two, colour. */
export interface TwigStyle { reach: number; angle: number; crooked: number; thick: number; every: number; hang: number; colour: readonly [number, number, number] }
export const TWIGS: Record<'fine' | 'broad' | 'strong', TwigStyle> = {
  /** Birch and beech: long, thin, close together. */
  fine: { reach: 0.6, angle: 0.32, crooked: 0.16, thick: 5, every: 3, hang: 0.02, colour: [82, 70, 66] },
  /** Lime and fruit trees. */
  broad: { reach: 0.62, angle: 0.4, crooked: 0.2, thick: 6.5, every: 3, hang: 0.012, colour: [80, 73, 68] },
  /** Oak, plane and chestnut: fewer, thicker, crooked. */
  strong: { reach: 0.6, angle: 0.58, crooked: 0.36, thick: 8, every: 4, hang: 0.006, colour: [84, 77, 70] },
};
export const twigStyle = (species: string): keyof typeof TWIGS => (species === 'birch' || species === 'beech' ? 'fine' : species === 'oak' || species === 'plane' || species === 'chestnut' ? 'strong' : 'broad');

/** Bark photographed on wet or shaded trunks comes out near black against the sky: tone per kind, linear. */
const BARK_TONE: Record<string, readonly [number, number, number]> = { lime: [1.5, 1.58, 1.7], lime_box: [1.45, 1.52, 1.62], chestnut: [1.3, 1.3, 1.32], oak: [1.12, 1.12, 1.12], beech: [1.22, 1.24, 1.32], plane: [0.92, 0.9, 0.95], birch: [0.95, 0.95, 0.97], fruit: [1.1, 1.05, 1.02], pine: [1.1, 1.05, 1], spruce: [1.15, 1.1, 1.05] };
export const barkTone = (material: string): readonly [number, number, number] => BARK_TONE[material.replace(/_bark$/, '')] ?? [1, 1, 1];

const NOISE = /* glsl */ `
float plantHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float plantNoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( plantHash( i ), plantHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( plantHash( i + vec2( 0.0, 1.0 ) ), plantHash( i + vec2( 1.0 ) ), f.x ), f.y ); }`;

/** Vertex, before main: place on the bark, or a hedge's own shape. */
export const VARY_HEAD = /* glsl */ `
uniform float uHedge; uniform float uWave; varying vec4 vVary; varying vec3 vVaryN;
${NOISE}`;
/** Vertex, after the wind. `vVary`: xy how the plants of this spot differ, z metres above its foot, w a number of its own. */
export const VARY_VERTEX = /* glsl */ `
#ifdef USE_INSTANCING
{
  vec3 lot = origin + toWorld * position;
  vVary = vec4( plantNoise( lot.xz * 0.11 ), plantNoise( lot.xz * 0.9 + 7.0 ), lot.y - origin.y, plantHash( floor( origin.xz * 10.0 ) ) );
  vVaryN = toWorld * normal;
  if ( uHedge > 0.5 ) {
    // runs through from piece to piece, for it follows the place: slow swells, and shoots since the last cut
    float swell = plantNoise( lot.xz * 0.45 + 3.0 ) - 0.5, shoots = plantNoise( lot.xz * 2.6 ) - 0.5;
    transformed.y *= 1.0 + uWave * ( 0.16 * swell + 0.09 * shoots );
    transformed.z *= 1.0 + uWave * ( 0.24 * ( plantNoise( lot.xz * 0.6 + 19.0 ) - 0.5 ) + 0.16 * ( plantNoise( vec2( dot( lot.xz, vec2( 1.0, 0.7 ) ) * 1.9, lot.y * 2.1 ) ) - 0.5 ) );
  }
}
#else
vVary = vec4( 0.5, 0.5, position.y, 0.5 ); vVaryN = normal;
#endif`;
export const VARY_FRAG_HEAD = /* glsl */ `varying vec4 vVary; varying vec3 vVaryN; uniform vec3 uTone; uniform float uHedge; uniform float uBush; uniform float uMoss; ${NOISE}`;
/**
 * Leaves that stay on in winter are deeper and duller then; hedges and shrubs drift between yellowish, deep and dark.
 * With `clippedHedges` a hedge or shrub (uBush) takes the hue of the lawn whatever its picture or its own number says, differs from
 * its neighbour by a little brightness only, and keeps light at its foot. A brown beech hedge stays brown.
 */
export const VARY_LEAF = /* glsl */ `
{
  float spot = uHedge > 0.5 ? vVary.x * 0.7 + vVary.y * 0.3 : vVary.w;
  float l = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  if ( uBush > 0.5 && uTurns < 0.5 ) {
    float green = clamp( ( diffuseColor.g - diffuseColor.r ) / max( diffuseColor.g, 0.001 ) * 5.0, 0.0, 1.0 );
    float deep = clamp( vColor.g, 0.2, 1.0 );
    float lift = mix( 0.72, 1.0, smoothstep( 0.3, 0.95, deep ) ) / deep; // the model darkens what lies inside; this much of it is enough
    if ( vLeaf < -1.5 ) { // a hornbeam hedge in winter: dry brown leaves, not the orange that ../autumn.ts turns to under a low sun
      lift = mix( 1.0, lift, green );
      diffuseColor.rgb = mix( diffuseColor.rgb, l * vec3( 0.66, 0.54, 0.46 ), 1.0 - green );
    }
    vec3 olive = l * mix( vec3( 0.78, 1.1, 0.5 ), vec3( 0.84, 1.08, 0.5 ), uWinter ) * ( uHedge > 0.5 ? 0.86 : 0.66 ); // a little deeper and greener than the lawn
    diffuseColor.rgb = mix( diffuseColor.rgb, olive, green ) * lift * mix( 0.88, 1.12, smoothstep( 0.15, 0.85, spot ) );
  } else if ( uTurns < 0.5 && vLeaf > -1.5 ) { // hornbeam and beech hedges are brown in winter (../autumn.ts)
    diffuseColor.rgb = mix( diffuseColor.rgb, l * vec3( 0.78, 1.12, 0.62 ), 0.55 * uWinter ) * ( 1.0 - 0.3 * uWinter );
    diffuseColor.rgb *= mix( vec3( 0.62, 0.72, 0.7 ), vec3( 1.22, 1.1, 0.92 ), smoothstep( 0.15, 0.85, spot ) );
  }
}`;
/** Bark: tone of the kind, lighter and darker trunks, a slow change over the picture that repeats, algae at the foot and on the north side. */
export const VARY_BARK = /* glsl */ `
{
  float round = atan( vVaryN.z, vVaryN.x );
  float slow = plantNoise( vec2( round * 1.3 + vVary.w * 40.0, vVary.z * 0.55 ) ), patchy = plantNoise( vec2( round * 3.0 + vVary.w * 17.0, vVary.z * 2.2 ) );
  diffuseColor.rgb *= uTone * ( 0.8 + 0.34 * vVary.w ) * ( 0.8 + 0.4 * slow );
  float north = 0.5 - 0.5 * normalize( vVaryN + vec3( 0.0, 1e-4, 0.0 ) ).z; // north is -z
  float algae = clamp( smoothstep( 2.6, 0.0, vVary.z ) * 0.55 + north * north * smoothstep( 7.0, 1.0, vVary.z ) * 0.6, 0.0, 1.0 ) * smoothstep( 0.25, 0.75, patchy * 0.6 + slow * 0.4 );
  float l = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, l * vec3( 0.92, 1.06, 0.62 ), algae * 0.55 );
  if ( uMoss > 0.0 ) {
    // a green film up the side the rain comes from (north-west), and cushions of moss between the roots
    vec3 out_ = normalize( vVaryN + vec3( 0.0, 1e-4, 0.0 ) );
    float wet = smoothstep( -0.1, 0.9, dot( out_, vec3( -0.64, 0.25, -0.72 ) ) ), fine = plantNoise( vec2( round * 9.0 + vVary.w * 31.0, vVary.z * 6.0 ) );
    float film = wet * smoothstep( 9.0, 0.5, vVary.z ) * smoothstep( 0.2, 0.7, slow * 0.5 + patchy * 0.3 + fine * 0.2 );
    float cushion = smoothstep( 1.1, 0.0, vVary.z - wet * 0.9 ) * smoothstep( 0.48, 0.66, patchy * 0.55 + fine * 0.45 + wet * 0.12 );
    diffuseColor.rgb = mix( diffuseColor.rgb, ( l * 0.85 + 0.008 ) * vec3( 0.94, 1.08, 0.62 ), film * 0.5 * uMoss );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.058, 0.07, 0.026 ) * ( 0.4 + 0.5 * fine + min( l * 5.0, 0.8 ) ), cushion * 0.6 * uMoss );
  }
}`;
