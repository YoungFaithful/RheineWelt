// Roofs seen from above show the state's air photo, which every tile already has on the graphics card for its ground (switch
// `photoRoofs`, docs/dev/photo-roofs.md). From the street, where one looks up at a roof, they stay as they are drawn.
import * as THREE from 'three';
import { isOn } from '../core/switches';
import { sunOfPhoto } from './photo-suns';
import { DELIGHT_FN } from './surfaces';

/** A photo and the square it shows. The texture may be exchanged for one of another size while it is in use. */
export interface RoofPhoto {
  photo: { value: THREE.Texture | null };
  /** West and north edge in world metres, and one over the side: 0 = no photo. */
  at: { value: THREE.Vector3 };
  /** The way to the sun that shone when it was taken. */
  sun: { value: THREE.Vector3 };
  /** The copies of roof materials that show it, by what they were made from. */
  copies: Map<THREE.Material, THREE.Material>;
}

export const roofPhoto = (photo: THREE.Texture, x0: number, z0: number, size: number): RoofPhoto => ({ photo: { value: photo }, at: { value: new THREE.Vector3(x0, z0, 1 / size) }, sun: { value: new THREE.Vector3(...sunOfPhoto(x0, z0)) }, copies: new Map() });
const NONE: RoofPhoto = { photo: { value: null }, at: { value: new THREE.Vector3() }, sun: { value: new THREE.Vector3(0, 1, 0) }, copies: new Map() };

/** Where a point of the world lies in the photo of its tile: from the left and from below, 0 to 1. */
export const inPhoto = (x: number, z: number, x0: number, z0: number, size: number): [number, number] => [(x - x0) / size, 1 - (z - z0) / size];

/** How far the eye looks down on a roof, as the rise of the way to the eye (0 = level): nothing of the photo below the first, all from the second. */
export const FROM_ABOVE = [0.02, 0.1] as const;
/** The upward share of a roof's normal: nothing below the first (65 degrees), all from the second (50 degrees). */
export const STEEP = [0.42, 0.64] as const;
type Rgb = readonly [number, number, number];
/** What a middling roof of tiles shows in the photo, linear: in the light of the sky alone, and what full sun adds, by the angle to this power. */
const SKY: Rgb = [0.0113, 0.0365, 0.0675], FULL: Rgb = [0.405, 0.362, 0.303], POWER = 1.31;
/** How bright such a roof is in the photo if it faces this way, with the sun there (unit vectors). */
export const lightInPhoto = (n: Rgb, sun: Rgb): number[] => {
  const k = Math.max(0, n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]) ** POWER;
  return SKY.map((s, i) => s + FULL[i]! * k);
};
const f = (n: number): string => n.toFixed(4);

/** GLSL: `roofFromAir( drawn, own, at, n )` = the photo's colour for a roof, and its share; `own` = its plain colour, `drawn` = with tiles or gravel, `n` = its normal in the world. */
export const ROOF_PARS = /* glsl */ `
uniform sampler2D uRoofPhoto; uniform vec3 uRoofAt; uniform vec3 uRoofSun;
${DELIGHT_FN}
vec4 roofFromAir( vec3 drawn, vec3 own, vec3 at, vec3 n ) {
  vec2 uv = vec2( at.x - uRoofAt.x, uRoofAt.y - at.z ) * uRoofAt.z + vec2( 0.0, 1.0 );
  vec2 gx = dFdx( uv ), gy = dFdy( uv ); // before the branch: inside it they are not defined
  n *= sign( n.y );
  float k = smoothstep( ${f(FROM_ABOVE[0])}, ${f(FROM_ABOVE[1])}, normalize( cameraPosition - at ).y ) * smoothstep( ${f(STEEP[0])}, ${f(STEEP[1])}, n.y );
  // the part of a house that reaches into the next tile is not in this photo
  if ( uRoofAt.z == 0.0 || k == 0.0 || uv != clamp( uv, 0.0, 1.0 ) ) return vec4( 0.0 );
  vec3 p = textureGrad( uRoofPhoto, uv, gx, gy ).rgb;
  // its sun has lit the slopes already, those that face away not at all: as if they were level
  const vec3 sky = vec3( ${SKY.map(f).join(', ')} ), full = vec3( ${FULL.map(f).join(', ')} ), grey = vec3( 0.2126, 0.7152, 0.0722 );
  vec2 met = pow( max( vec2( uRoofSun.y, dot( n, uRoofSun ) ), 0.0 ), vec2( ${f(POWER)} ) );
  vec3 level = sky + full * met.x, lit = sky + full * met.y;
  vec3 even = p * level / lit;
  float l = max( dot( even, grey ), 0.0001 ), mid = dot( level, grey ), here = dot( lit, grey );
  float dim = smoothstep( 1.2, 2.6, mid / here );
  // in the shade there is hardly any red in the photo: made ten times as strong it is orange and teal. So less of the colour and of the contrast there
  float bright = min( mid * pow( l / mid, 1.0 - 0.6 * dim ), mix( l, 0.4, dim ) );
  vec3 calm = bright * mix( even / l, vec3( 1.034, 1.004, 0.964 ) * 0.995, 0.7 * dim );
  // sky light is blue: what is redder and brighter than such a slope can be was in the sun (a dormer, a skylight) and stays as it is
  float sunny = dim * smoothstep( 2.0, 3.2, p.r * lit.b / max( p.b * lit.r, 0.0001 ) ) * smoothstep( 2.0, 4.0, dot( p, grey ) / here );
  k *= smoothstep( 0.010, 0.028, l ); // in the shade of a high-rise the photo knows nothing
  p = photoDelight( mix( calm, p, sunny ), 2.2, 0.7 );
  // close by the photo is a smear: tiles and gravel go on being drawn, in its colour
  return vec4( p * clamp( drawn / max( own, vec3( 0.004 ) ), 0.55, 1.6 ), k );
}`;
/** The normal of the face in the world, in a fragment shader of three.js. */
export const WORLD_NORMAL = 'normalize( ( vec4( vNormal, 0.0 ) * viewMatrix ).xyz )';

type Hook = THREE.Material['onBeforeCompile'];
const made = new WeakMap<THREE.Material, { hook: Hook; key: string; order: number }>();
const photos = new WeakMap<THREE.Material, RoofPhoto>();

/**
 * three.js draws by the number of the material. The copies of a tile get theirs among those of its ground, so the graphics card
 * would change its program from mesh to mesh, which cost 9 ms a picture over Benrath. A small order of its own for each look
 * keeps the copies of one look together. The far blocks have the first.
 */
const STEP = 0.001;
export const FAR_BLOCKS_ORDER = STEP;
let looks = 1;

/** Call it once the material has its shader, before the look (look.ts) makes it its own: copies are made from what it is now. */
export function remember(m: THREE.Material): void {
  if (isOn('photoRoofs')) made.set(m, { hook: m.onBeforeCompile, key: m.customProgramCacheKey(), order: STEP * ++looks });
}

export const remembered = (m: THREE.Material): boolean => made.has(m);

type Values = { uRoofPhoto: RoofPhoto['photo']; uRoofAt: RoofPhoto['at']; uRoofSun: RoofPhoto['sun'] };
export const valuesOf = (p: RoofPhoto): Values => ({ uRoofPhoto: p.photo, uRoofAt: p.at, uRoofSun: p.sun });
/** For the shader hook of a roof material: the values of this copy. */
export const photoUniforms = (m: THREE.Material): Values => valuesOf(photos.get(m) ?? NONE);

/**
 * The material with this photo, one copy for the whole tile: its light and its full houses use the same one. It has the
 * very same hook and key, and so the same shader program. A material without a memory comes back as it is.
 */
export function withPhoto(m: THREE.Material, p: RoofPhoto): THREE.Material {
  const was = made.get(m);
  if (!was) return m;
  let own = p.copies.get(m);
  if (!own) {
    p.copies.set(m, (own = m.clone()));
    own.onBeforeCompile = was.hook;
    own.customProgramCacheKey = () => was.key;
    photos.set(own, p);
  }
  return own;
}

/** Gives a roof the photo of its tile, if it has a material with a memory. */
export function showPhoto(o: THREE.Mesh, p: RoofPhoto): void {
  if (Array.isArray(o.material)) return;
  const was = made.get(o.material);
  if (!was) return;
  o.material = withPhoto(o.material, p);
  o.renderOrder = was.order;
}

/** The tile goes, and its copies with it. */
export function dropPhoto(p: RoofPhoto): void {
  for (const m of p.copies.values()) m.dispose();
  p.copies.clear();
}
