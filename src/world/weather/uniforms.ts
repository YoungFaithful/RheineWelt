// The shared values every weather shader reads. One object each: materials hold the reference, so a
// change here reaches all of them without touching a material again (like `surfaceClock`).
import * as THREE from 'three';
import { MIST_HEIGHT } from './states';

/** Edge of the map of roofs and crowns round the camera, metres, and its pixels. */
export const SHELTER_SIZE = 128;
export const SHELTER_PIXELS = 512;
/** Edge of the map of hollows, metres = pixels. */
export const HOLLOW_SIZE = 256;
/** Written where nothing stands: far below any ground. */
export const NOTHING = -60;

export const wx = {
  /** x film of water, y standing water, z lying snow, w 1 = weather shows on surfaces at all. */
  wxGround: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** x rain now, y snowfall now, z seconds, w wind m/s. */
  wxAir: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** Highest solid (r) and highest leaves (g) above `wxShelterAt.w`; xy = corner, z = 1 / size. */
  wxShelter: { value: null as THREE.Texture | null },
  wxShelterAt: { value: new THREE.Vector4(1e6, 1e6, 1 / SHELTER_SIZE, 0) },
  /** Depth of hollows in the terrain; xy = corner, z = 1 / size. */
  wxHollow: { value: null as THREE.Texture | null },
  wxHollowAt: { value: new THREE.Vector3(1e6, 1e6, 1 / HOLLOW_SIZE) },
  wxNoise: { value: null as THREE.Texture | null },
  /** Last picture and how to find a point of the world in it; w-strength 0 = no mirroring. */
  wxPicture: { value: null as THREE.Texture | null },
  wxPictureMatrix: { value: new THREE.Matrix4() },
  wxMirror: { value: 0 },
  /** Haze: x density everywhere, y ground fog, z height it lies on, w 1 / its thickness. */
  wxHaze: { value: new THREE.Vector4(0.00022, 0, 40, 1 / MIST_HEIGHT) },
  /** Haze glows towards the sun: 1 = clear day, 0 = no sun. */
  wxHazeSun: { value: 1 },
  /** Light on something white and matt in the open, for drops, flakes and breath. */
  wxLit: { value: new THREE.Color(0.6, 0.65, 0.7) },
};

/** Declares the last picture. A material that uses it says so with these very words, and the weather does not say it again:
 * the ground needs all 16 pictures a shader may have. */
export const LAST_PICTURE = 'uniform sampler2D wxPicture; uniform mat4 wxPictureMatrix;';

/** Declarations of the two maps with the question "how open to the sky is this point", for any shader. */
export const SHELTER_GLSL = /* glsl */ `
uniform sampler2D wxShelter; uniform vec4 wxShelterAt;
// r = highest solid, g = highest leaves, as world heights
vec2 wxAbove( vec2 xz ) {
  vec2 uv = ( xz - wxShelterAt.xy ) * wxShelterAt.z;
  if ( uv.x < 0.004 || uv.y < 0.004 || uv.x > 0.996 || uv.y > 0.996 ) return vec2( -1e4 );
  return textureLod( wxShelter, vec2( uv.x, 1.0 - uv.y ), 0.0 ).rg + wxShelterAt.w;
}
// 1 = open sky, 0 = under a roof; leaves keep off a good half
float wxOpen( vec3 p ) {
  vec2 h = wxAbove( p.xz ) - p.y;
  return ( 1.0 - smoothstep( 0.3, 0.8, h.x ) ) * ( 1.0 - 0.6 * smoothstep( 0.6, 2.2, h.y ) );
}`;
