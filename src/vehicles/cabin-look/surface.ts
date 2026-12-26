// What a cabin is made of (switch `cabinLook`): grain, a fine relief and uneven gloss for each stuff, and the share of light that
// gets to each point through the windows (light.ts). One program for all of them: they differ only in numbers.
import { Color, Vector3 } from 'three';
import type * as THREE from 'three';
import { grain } from './grain';

export type Stuff = 'plastic' | 'leather' | 'weave' | 'knit' | 'carpet' | 'wood' | 'plain';

interface Look {
  /** Metres the fine picture covers, along and across. */
  tile: readonly [number, number];
  /** Shares of its four parts (grain.ts). */
  of: readonly [number, number, number, number];
  /** Metres from the lowest to the highest point of the relief. */
  relief: number;
  /** How much brighter and darker, duller and glossier it gets. */
  light: number;
  dull: number;
}
export const STUFFS: Readonly<Record<Stuff, Look>> = {
  plastic: { tile: [0.12, 0.12], of: [1, 0, 0, 0], relief: 0.00022, light: 0.1, dull: 0.2 },
  leather: { tile: [0.15, 0.15], of: [0, 0, 1, 0], relief: 0.0003, light: 0.16, dull: 0.26 },
  weave: { tile: [0.15, 0.15], of: [0.15, 0.85, 0, 0], relief: 0.0004, light: 0.4, dull: 0.06 },
  knit: { tile: [0.1, 0.1], of: [0.5, 0.5, 0, 0], relief: 0.0001, light: 0.12, dull: 0 },
  carpet: { tile: [0.24, 0.24], of: [1, 0, 0, 0], relief: 0.0014, light: 0.55, dull: 0 },
  wood: { tile: [0.9, 0.05], of: [0.35, 0, 0, 0.65], relief: 0, light: 0.6, dull: 0.1 },
  plain: { tile: [0.12, 0.12], of: [1, 0, 0, 0], relief: 0, light: 0, dull: 0.08 },
};

/** Under a roof the picture has only the sky's share of the light, without what the trim throws back and forth (room-light.ts). */
export const SHARE = 2.6;
/** 0 = the same light everywhere, 1 = as worked out for this cabin; it comes in slowly. */
export const roomIn = { value: 0 };
/** The light the dials throw at night on the wheel, the hands and the seat: colour, and the place before the camera (its own axes). */
export const dialGlow = { value: new Color(0, 0, 0) };
export const dialsAt = { value: new Vector3() };

const VARY = 'varying vec3 vRoomAt, vRoomN; varying vec2 vRoom;';

export function roomShader(s: { vertexShader: string; fragmentShader: string }): void {
  s.vertexShader = s.vertexShader
    .replace('#include <common>', `#include <common>\nattribute vec2 room; ${VARY}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoomAt = position; vRoomN = normal; vRoom = room;');
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>
uniform sampler2D uGrain; uniform vec4 uRoomPart, uRoomTile; uniform float uRoomDull, uRoomIn; uniform vec3 uDialGlow, uDialsAt; ${VARY}
float roomHigh(vec2 at, vec2 gx, vec2 gy) { return dot(textureGrad(uGrain, at, gx, gy), uRoomPart); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
vec3 roomA = abs(vRoomN);
#define ROOM_SIDE(v) (roomA.y > roomA.x && roomA.y > roomA.z ? (v).xz : roomA.x > roomA.z ? (v).zy : (v).xy)
vec3 roomX = dFdx(vRoomAt), roomY = dFdy(vRoomAt);
vec2 roomAt = ROOM_SIDE(vRoomAt) * uRoomTile.xy, roomGx = ROOM_SIDE(roomX) * uRoomTile.xy, roomGy = ROOM_SIDE(roomY) * uRoomTile.xy;
float roomH = roomHigh(roomAt, roomGx, roomGy), roomWide = textureGrad(uGrain, roomAt * 0.23 + 0.37, roomGx * 0.23, roomGy * 0.23).a - 0.5;
diffuseColor.rgb *= max(0.1, 1.0 + (roomH - 0.55) * uRoomTile.w + roomWide * 0.2);`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (0.55 - roomH) * uRoomDull + roomWide * 0.22, 0.12, 1.0);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uRoomTile.z > 0.0) {
  vec2 roomBy = (vec2(roomHigh(roomAt + roomGx, roomGx, roomGy), roomHigh(roomAt + roomGy, roomGx, roomGy)) - roomH) * uRoomTile.z;
  vec3 vx = dFdx(-vViewPosition), vy = dFdy(-vViewPosition), r1 = cross(vy, normal), r2 = cross(normal, vx);
  float det = dot(vx, r1);
  normal = normalize(abs(det) * normal - sign(det) * (roomBy.x * r1 + roomBy.y * r2));
}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.indirectDiffuse *= ${SHARE.toFixed(1)} * max(0.0, 1.0 + vRoom.x * uRoomIn);
reflectedLight.indirectSpecular *= max(0.0, 1.0 + vRoom.y * uRoomIn);
if (uDialGlow.r + uDialGlow.g + uDialGlow.b > 0.0) {
  vec3 toDials = uDialsAt + vViewPosition; float d2 = dot(toDials, toDials);
  reflectedLight.indirectDiffuse += material.diffuseColor * uDialGlow * max(0.0, dot(normal, toDials) / sqrt(d2) * 0.75 + 0.25) / (d2 + 0.012);
}`);
}

/** The same function for every material, so all share one program; what differs hangs on the material. */
function hook(this: THREE.Material, s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }): void {
  Object.assign(s.uniforms, this.userData['roomUniforms'] as Record<string, THREE.IUniform>);
  roomShader(s);
}

/** Known again by light.ts and when a material is copied. */
export const stuffOf = (m: THREE.Material): Stuff | undefined => m.userData['stuff'] as Stuff | undefined;

export function dressed<T extends THREE.MeshStandardMaterial>(m: T, stuff: Stuff): T {
  const { tile, of, relief, light, dull } = STUFFS[stuff];
  m.userData['stuff'] = stuff;
  const uniforms: Record<string, THREE.IUniform> = {
    uGrain: { value: grain() }, uRoomIn: roomIn, uDialGlow: dialGlow, uDialsAt: dialsAt, uRoomDull: { value: dull },
    uRoomPart: { value: [...of] }, uRoomTile: { value: [1 / tile[0], 1 / tile[1], relief, light] },
  };
  // not counted among what is copied with the material: a copy would write out the picture as text
  Object.defineProperty(m.userData, 'roomUniforms', { value: uniforms, enumerable: false });
  m.onBeforeCompile = hook;
  return m;
}
