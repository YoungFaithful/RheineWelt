// Surface materials of the world: ground and roofs (which show the aerial photo) and walls.
// All of them are physically based, so the one sun, the sky light and the shadows from
// look.ts act on them the same way as on any loaded model.
//
// The aerial photo is a picture of a lit scene, not of surface colours: it carries the
// shadows of the afternoon it was taken on. The sun in look.ts stands where it stood then,
// so the real-time shadows fall on the photo's own. To keep those places from going black
// twice, the material lifts the photo's shadow tones towards the colour the surface has in
// the sun, and leaves the darkening to the real-time light.
import * as THREE from 'three';
import { isOn } from '../core/switches';
import { GARDEN_COLOUR, GARDEN_PARS, gardenGround } from './dressing/gardens/ground';
import { river } from '../water/river-map';
import { riverTint } from '../water/level/tint';
import { LAST_PICTURE, wx } from './weather/uniforms';
import { WINTER_GREEN, lawn } from './season';

let detail: THREE.DataTexture | null = null;

/**
 * A small tiling texture of fine irregularities, made once at start (no file):
 * G, B = slope of a bumpy surface along x and z, A = brightness variation, R = coarser bumps.
 */
export function detailTexture(): THREE.DataTexture {
  if (detail) return detail;
  const N = 256;
  let seed = 1234567;
  const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const layer = (cells: number): Float32Array => {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    const out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const fx = (x / N) * cells;
        const fy = (y / N) * cells;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        let tx = fx - x0;
        let ty = fy - y0;
        tx = tx * tx * (3 - 2 * tx);
        ty = ty * ty * (3 - 2 * ty);
        const a = g[(y0 % cells) * cells + (x0 % cells)]!;
        const b = g[(y0 % cells) * cells + ((x0 + 1) % cells)]!;
        const c = g[((y0 + 1) % cells) * cells + (x0 % cells)]!;
        const d = g[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)]!;
        out[y * N + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
      }
    }
    return out;
  };
  const fbm = (cells: number[], weights: number[]): Float32Array => {
    const out = new Float32Array(N * N);
    let sum = 0;
    cells.forEach((c, k) => {
      const l = layer(c);
      const w = weights[k]!;
      sum += w;
      for (let i = 0; i < out.length; i++) out[i]! += l[i]! * w;
    });
    for (let i = 0; i < out.length; i++) out[i]! /= sum;
    return out;
  };
  const height = fbm([8, 16, 32, 64, 128], [0.5, 0.6, 0.7, 0.8, 1.0]);
  const tone = fbm([4, 12, 48, 128], [1.0, 0.8, 0.7, 0.6]);
  const coarse = fbm([4, 8, 16], [1, 0.6, 0.4]);
  const data = new Uint8Array(N * N * 4);
  const at = (x: number, y: number): number => height[((y + N) % N) * N + ((x + N) % N)]!;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const dx = (at(x + 1, y) - at(x - 1, y)) * 9;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 9;
      data[i] = Math.round(255 * Math.min(1, Math.max(0, coarse[y * N + x]!)));
      data[i + 1] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + dx)));
      data[i + 2] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + dy)));
      data[i + 3] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + (tone[y * N + x]! - 0.5) * 2.2)));
    }
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  detail = t;
  return t;
}

/** Seconds since start, for water ripples; look.ts advances it once per picture. */
export const surfaceClock = { value: 0 };

/** The tiling ground materials blended in near the camera (tools/assets/ground_textures.py). */
export interface GroundKit {
  colour: THREE.DataArrayTexture;
  normal: THREE.DataArrayTexture;
  /** mean colour of each layer, linear light */
  means: THREE.Vector3[];
  /** 1 / real-world size of one tile, per layer */
  perMetre: number[];
  layers: string[];
}

/** Lets go of the numbers of a picture when they are on the graphics chip; nobody reads or changes them after that. */
export function onceOnly(t: THREE.DataTexture | THREE.DataArrayTexture): void {
  t.onUpdate = () => ((t.image as { data: unknown }).data = null);
}

/** A picture with `layers` square or upright pictures stacked top to bottom, as one array texture. */
export async function loadStack(url: string, width: number, height: number, layers: number, srgb: boolean): Promise<THREE.DataArrayTexture> {
  const blob = await fetch(url).then((r) => {
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.blob();
  });
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(width, height * layers);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const data = ctx.getImageData(0, 0, width, height * layers).data;
  const t = new THREE.DataArrayTexture(new Uint8Array(data.buffer), width, height, layers);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  onceOnly(t);
  return t;
}

export async function loadGroundKit(base: string): Promise<GroundKit> {
  const info = (await fetch(`${base}/ground.json`).then((r) => r.json())) as { size: number; layers: { name: string; metres: number; mean: number[] }[] };
  const [colour, normal] = await Promise.all([
    loadStack(`${base}/ground_c.webp`, info.size, info.size, info.layers.length, true),
    loadStack(`${base}/ground_n.webp`, info.size, info.size, info.layers.length, false),
  ]);
  return {
    colour,
    normal,
    means: info.layers.map((l) => new THREE.Vector3(l.mean[0], l.mean[1], l.mean[2])),
    perMetre: info.layers.map((l) => 1 / l.metres),
    layers: info.layers.map((l) => l.name),
  };
}

/** Ground classes of `surface.png` (docs/contracts/world.md). */
export const SURFACE_CLASSES = ['unknown', 'asphalt', 'paved', 'gravel', 'lawn', 'meadow', 'forest_floor', 'soil', 'water', 'sports', 'ballast', 'building'] as const;
export type SurfaceClass = (typeof SURFACE_CLASSES)[number];

/**
 * How each ground class is drawn near the camera. `layer`: which kit material gives the fine
 * structure (null = none, the photo stays). `colour`: plausible surface colour in linear light;
 * the photo may move its brightness between `lo` and `hi` times that and gives `hue` of the tint.
 * `bump`, `shine`: strength of the relief and of reflections. `grip` is for the car (1 = dry asphalt).
 */
export const SURFACE_LOOK: Record<SurfaceClass, { layer: string | null; colour: [number, number, number]; lo: number; hi: number; hue: number; bump: number; shine: number; grip: number }> = {
  unknown: { layer: null, colour: [0.15, 0.15, 0.14], lo: 1, hi: 1, hue: 1, bump: 0, shine: 0.25, grip: 1 },
  asphalt: { layer: 'asphalt', colour: [0.115, 0.113, 0.11], lo: 0.75, hi: 1.4, hue: 0.2, bump: 0.9, shine: 0.3, grip: 1 },
  paved: { layer: 'paved', colour: [0.25, 0.24, 0.22], lo: 0.7, hi: 1.35, hue: 0.35, bump: 1.0, shine: 0.3, grip: 0.95 },
  gravel: { layer: 'gravel', colour: [0.33, 0.3, 0.245], lo: 0.7, hi: 1.25, hue: 0.45, bump: 1.2, shine: 0.2, grip: 0.7 },
  lawn: { layer: 'lawn', colour: [0.085, 0.13, 0.04], lo: 0.65, hi: 1.6, hue: 0.6, bump: 1.4, shine: 0.2, grip: 0.6 },
  meadow: { layer: 'meadow', colour: [0.1, 0.14, 0.05], lo: 0.65, hi: 1.6, hue: 0.6, bump: 1.4, shine: 0.2, grip: 0.55 },
  forest_floor: { layer: 'forest_floor', colour: [0.1, 0.085, 0.05], lo: 0.7, hi: 1.5, hue: 0.45, bump: 1.4, shine: 0.2, grip: 0.6 },
  soil: { layer: 'soil', colour: [0.17, 0.13, 0.09], lo: 0.7, hi: 1.5, hue: 0.6, bump: 1.0, shine: 0.25, grip: 0.65 },
  water: { layer: null, colour: [0.014, 0.022, 0.018], lo: 1, hi: 1, hue: 0, bump: 0, shine: 0.9, grip: 0.3 },
  sports: { layer: 'gravel', colour: [0.3, 0.14, 0.1], lo: 0.6, hi: 1.7, hue: 1, bump: 0.5, shine: 0.3, grip: 0.9 },
  ballast: { layer: 'ballast', colour: [0.13, 0.12, 0.11], lo: 0.75, hi: 1.4, hue: 0.3, bump: 1.6, shine: 0.3, grip: 0.5 },
  building: { layer: 'paved', colour: [0.25, 0.24, 0.22], lo: 0.7, hi: 1.35, hue: 0.35, bump: 1.0, shine: 0.3, grip: 0.95 },
};

/** Classes laid by people, with a firm edge. */
const BUILT: ReadonlySet<SurfaceClass> = new Set<SurfaceClass>(['asphalt', 'paved', 'sports', 'building']);

// ---- the water near the eye (switch `riverLook`)
const RIVER_PARS = `
        uniform sampler2D uRiver; uniform vec4 uRiverAt; uniform float uRiverMirror; ${LAST_PICTURE}
        vec3 riverAt( vec2 xz ) { return textureLod( uRiver, ( xz - uRiverAt.xy ) * uRiverAt.z, 0.0 ).xyz; }
        // What the ray sees that leaves the water: it is followed to the bank by the map of distances, and the point it
        // meets there is looked up in the last picture. a = 0: it meets the sky.
        vec4 riverMirror( vec3 from, vec3 dir ) {
          float flat1 = length( dir.xz );
          if ( flat1 < 0.05 ) return vec4( 0.0 );
          vec2 way = dir.xz / flat1;
          float t = 2.0, hit = 0.0, near = 100.0;
          for ( int i = 0; i < 14; i ++ ) {
            vec2 p = from.xz + way * t;
            vec2 uv = ( p - uRiverAt.xy ) * uRiverAt.z;
            if ( min( uv.x, uv.y ) < 0.01 || max( uv.x, uv.y ) > 0.99 ) return vec4( 0.0 );
            float d = riverAt( p ).z;
            near = d;
            if ( d < 1.0 ) { hit = 1.0; break; }
            t += max( d * 0.95, 1.5 );
          }
          // it came close to another bank and would arrive: no gap in the picture; along its own bank it meets nothing
          if ( hit < 0.5 && near < 8.0 ) hit = smoothstep( 0.5, 0.2, near / max( riverAt( from.xz ).z, 0.1 ) );
          float up = dir.y / flat1 * t;
          if ( hit < 0.01 || up > 30.0 ) return vec4( 0.0 );
          vec4 c = wxPictureMatrix * vec4( from.x + way.x * t, from.y + up, from.z + way.y * t, 1.0 );
          if ( c.w <= 0.0 ) return vec4( 0.0 );
          vec2 uv = c.xy / c.w * 0.5 + 0.5;
          vec2 edge = smoothstep( vec2( 0.0 ), vec2( 0.08 ), uv ) * smoothstep( vec2( 1.0 ), vec2( 0.92 ), uv );
          return vec4( min( textureLod( wxPicture, clamp( uv, 0.002, 0.998 ), 0.0 ).rgb, vec3( 4.0 ) ), hit * edge.x * edge.y * ( 1.0 - smoothstep( 22.0, 30.0, up ) ) );
        }`;
/** After `ripple`, `camDist` and `clsHere`: waves that go with the current. Two copies fade into each other, with a start that differs by place. */
const RIVER_WAVES = `
          if ( clsHere == 8.0 && uRiverAt.w > 0.0 ) {
            vec2 ruv = abs( ( vGroundXZ - uRiverAt.xy ) * uRiverAt.z - 0.5 );
            riverK = 1.0 - smoothstep( 0.3, 0.37, max( ruv.x, ruv.y ) );
            vec3 rv = riverAt( vGroundXZ );
            riverBank = rv.z;
            float start = texture2D( uDetail, vGroundXZ * 0.0031 ).r * 2.0;
            float a1 = fract( uClock * 0.2 + start ), a2 = fract( a1 + 0.5 );
            vec2 own = uClock * vec2( 0.012, 0.009 );
            vec2 p1 = vGroundXZ - rv.xy * a1 * 5.0, p2 = vGroundXZ - rv.xy * a2 * 5.0 + 17.0;
            vec2 w1 = texture2D( uDetail, p1 * 0.045 + own ).gb + texture2D( uDetail, p1 * 0.11 - own ).gb - 1.0;
            vec2 w2 = texture2D( uDetail, p2 * 0.045 + own ).gb + texture2D( uDetail, p2 * 0.11 - own ).gb - 1.0;
            // calm and ruffled patches some 30 m wide
            float patches = mix( 0.35, 1.5, smoothstep( 0.35, 0.65, texture2D( uDetail, ( vGroundXZ - rv.xy * uClock ) * 0.0042 ).r ) );
            vec2 waves = mix( w1, w2, abs( a1 * 2.0 - 1.0 ) ) * 0.1 * patches * ( 1.0 - smoothstep( 60.0, 260.0, camDist ) );
            ripple = mix( ripple, waves, riverK );
          }`;
const RIVER_COLOUR = `
          if ( riverK > 0.0 ) {
            float shallow = 1.0 - smoothstep( 0.0, 4.5, riverBank );
            vec3 water = mix( K_COLOUR[ 8 ], vec3( 0.058, 0.062, 0.034 ), shallow );
            float flecks = texture2D( uDetail, vGroundXZ * 0.37 + ripple * 2.0 ).a * 0.6 + texture2D( uDetail, vGroundXZ * 1.3 - uClock * 0.02 ).a * 0.4;
            float line = 0.7 + 0.35 * sin( uClock * 0.9 + flecks * 9.0 );
            float foam = smoothstep( line + 0.5, line, abs( riverBank ) ) * smoothstep( 0.42, 0.62, flecks ) * ( 1.0 - smoothstep( 50.0, 120.0, camDist ) );
            c += ( mix( water, vec3( 0.42, 0.43, 0.4 ), foam * 0.5 ) - K_COLOUR[ 8 ] ) * riverK;
            groundRough = mix( groundRough, mix( 0.05, 0.6, foam ) + 0.16 * smoothstep( 60.0, 400.0, camDist ), riverK ); // far off dull instead of flickering
          }`;
const RIVER_MIRROR = `#include <lights_fragment_end>
      if ( uRiverMirror * riverK > 0.0 && riverBank > 0.5 ) {
        mat3 rV = mat3( viewMatrix );
        vec3 rP = cameraPosition - vViewPosition * rV, rEye = normalize( rP - cameraPosition ), rN = normalize( normal * rV );
        vec3 rR = reflect( rEye, normalize( vec3( rN.x * 0.6, rN.y, rN.z * 0.6 ) ) );
        if ( rR.y > 0.004 ) {
          vec4 seen = riverMirror( rP, rR );
          float fres = 0.02 + 0.98 * pow( 1.0 - clamp( dot( - rEye, rN ), 0.0, 1.0 ), 5.0 );
          reflectedLight.indirectSpecular = mix( reflectedLight.indirectSpecular, seen.rgb * fres / max( groundShine, 0.1 ), seen.a * riverK * 0.85 );
        }
      }`;

/** Borders between the ground classes: the four nearest pixels of the class picture, blended along a wobbling line. */
const roughSeams = (level: boolean): string => `
            // class borders: wobble them by a third of a metre so they are not straight steps
            vec2 wob = ( texture2D( uDetail, vGroundXZ * 0.29 ).gb - 0.5 ) * 1.6 + ( texture2D( uDetail, vGroundXZ * 1.1 ).gb - 0.5 ) * 0.5;
            vec2 sj = st + wob;
            vec2 f = smoothstep( 0.32, 0.68, fract( sj ) );
            vec2 b = ( floor( sj ) + 0.5 ) / 1024.0;
            float px1 = 1.0 / 1024.0;
            float c00 = floor( texture2D( uSurface, b ).r * 255.0 + 0.5 );
            float c10 = floor( texture2D( uSurface, b + vec2( px1, 0.0 ) ).r * 255.0 + 0.5 );
            float c01 = floor( texture2D( uSurface, b + vec2( 0.0, px1 ) ).r * 255.0 + 0.5 );
            float c11 = floor( texture2D( uSurface, b + vec2( px1, px1 ) ).r * 255.0 + 0.5 );
            ${level ? 'c00 = levelClass( c00 ); c10 = levelClass( c10 ); c01 = levelClass( c01 ); c11 = levelClass( c11 );' : ''}
            vec3 kc; vec3 kr; float ks;
            kitTap( c00, vGroundXZ, gx, gz, c, photoLow, ripple, kc, kr, ks );
            if ( c10 != c00 || c01 != c00 || c11 != c00 ) {
              vec3 c2; vec3 r2; float s2;
              float w = ( 1.0 - f.x ) * ( 1.0 - f.y );
              kc *= w; kr *= w; ks *= w;
              w = f.x * ( 1.0 - f.y ); kitTap( c10, vGroundXZ, gx, gz, c, photoLow, ripple, c2, r2, s2 ); kc += c2 * w; kr += r2 * w; ks += s2 * w;
              w = ( 1.0 - f.x ) * f.y; kitTap( c01, vGroundXZ, gx, gz, c, photoLow, ripple, c2, r2, s2 ); kc += c2 * w; kr += r2 * w; ks += s2 * w;
              w = f.x * f.y; kitTap( c11, vGroundXZ, gx, gz, c, photoLow, ripple, c2, r2, s2 ); kc += c2 * w; kr += r2 * w; ks += s2 * w;
            }`;

/**
 * The same borders tidied (switch `cleanGround`). The classes of 3 × 3 pixels are weighed by a smooth bell, which rounds the
 * steps of the picture and drops single stray pixels. Built and grown ground (`K_BUILT`) meet along the clean line where both
 * weigh the same: an edging stone on the built side, a worn strip of earth on the other. Grown grounds run into each other
 * over half a metre, broken up by noise.
 */
const cleanSeams = (level: boolean, earth = isOn('realPavements') ? 'vec3( 0.12, 0.079, 0.045 )' : 'mix( K_COLOUR[ 7 ], photoLow, 0.3 ) * 0.62'): string => `
            vec2 cellAt = floor( st + 0.5 ), off = st - cellAt;
            vec2 b0 = 0.5 * ( 0.5 - off ) * ( 0.5 - off ), b1 = 0.75 - off * off, b2 = 0.5 * ( 0.5 + off ) * ( 0.5 + off );
            float share[ 12 ] = float[ 12 ]( 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0 );
            for ( int j = 0; j < 9; j ++ ) {
              int jx = j % 3, jy = j / 3;
              float w = ( jx == 0 ? b0.x : jx == 1 ? b1.x : b2.x ) * ( jy == 0 ? b0.y : jy == 1 ? b1.y : b2.y );
              float cls = floor( texture2D( uSurface, ( cellAt + vec2( float( jx ), float( jy ) ) - 0.5 ) / 1024.0 ).r * 255.0 + 0.5 );
              share[ int( clamp( ${level ? 'levelClass( cls )' : 'cls'}, 0.0, 11.0 ) + 0.5 ) ] += w;
            }
            float built = share[ 1 ] + share[ 2 ] + share[ 9 ] + share[ 11 ];
            float wet = share[ 8 ];
            float soft1 = max( fwidth( built ) * 0.7, 0.03 ), soft2 = max( fwidth( wet ) * 0.7, 0.08 );
            float edge = built + wet * 0.5; // beside water the stone's line is where the water ends
            float builtK = built > 0.0 ? smoothstep( 0.5 - soft1, 0.5 + soft1, edge ) * step( 0.001, 1.0 - wet ) : 0.0;
            float wetK = smoothstep( 0.5 - soft2, 0.5 + soft2, wet );
            // noise that differs from class to class, a hand to half a metre across
            vec4 broad = texture2D( uDetail, r1 * 0.061 ), fine = texture2D( uDetail, r2 * 0.23 );
            vec3 kc = vec3( 0.0 ); vec3 kr = vec3( 0.0 ); float ks = 0.0; float sum = 0.0;
            for ( int k = 0; k < 12; k ++ ) {
              if ( share[ k ] < 0.004 ) continue;
              float w;
              if ( k == 8 ) w = wetK;
              else if ( K_BUILT[ k ] > 0.5 ) w = ( 1.0 - wetK ) * builtK * smoothstep( 0.3, 0.7, share[ k ] / max( built, 0.001 ) ) + 0.0001;
              else {
                float own = share[ k ] / max( 1.0 - built - wet, 0.001 );
                float n = 0.5 + 0.5 * sin( 6.2832 * ( broad.r * 1.7 + fine.a * 0.55 + float( k ) * 0.37 ) );
                w = ( 1.0 - wetK ) * ( 1.0 - builtK ) * own * own * mix( 0.25, 1.75, mix( n, 0.5, smoothstep( 0.75, 1.0, own ) ) ) + 0.0001;
              }
              if ( w < 0.004 && sum > 0.0 ) continue;
              vec3 c2; vec3 r2k; float s2;
              kitTap( float( k ), vGroundXZ, gx, gz, c, photoLow, ripple, c2, r2k, s2 );
              kc += c2 * w; kr += r2k * w; ks += s2 * w; sum += w;
            }
            kc /= sum; kr /= sum; ks /= sum;
            float grown = 1.0 - built - wet - share[ 0 ];
            if ( built > 0.02 && grown > 0.02 && wet < 0.3 ) {
              float close = 1.0 - smoothstep( 0.04, 0.16, px );
              // the stone: a hand wide, pale, with a dark joint on both sides
              float stone = smoothstep( 0.5 - soft1, 0.5 + soft1, edge ) * ( 1.0 - smoothstep( 0.66 - soft1, 0.66 + soft1, edge ) );
              float joint = max( 1.0 - abs( edge - 0.5 ) / ( soft1 + 0.02 ), 1.0 - abs( edge - 0.66 ) / ( soft1 + 0.02 ) );
              float real = smoothstep( 0.1, 0.35, grown + built - 0.62 ) * close;
              kc = mix( kc, vec3( 0.25, 0.243, 0.225 ) * ( 0.85 + 0.3 * fine.a ), stone * real * 0.8 );
              kc *= 1.0 - 0.45 * clamp( joint, 0.0, 1.0 ) * real;
              // the worn strip: bare earth at the stone, thinning out into the green
              float worn = smoothstep( 0.02, 0.5, edge + ( broad.r - 0.5 ) * 0.35 + ( fine.a - 0.5 ) * 0.3 ) * ( 1.0 - builtK ) * ( 1.0 - wetK );
              kc = mix( kc, ${earth} * ( 0.8 + 0.4 * fine.a ), worn * 0.7 );
            }`;

// ---- the level of the river (switch `riverLevel`, src/water/level/): vWater = metres of water, below 0 = dry bed, 0 = as the class says
const LEVEL_PARS = `
        varying float vWater; uniform vec4 uRiverTint;
        float levelClass( float cls ) { return vWater > 0.0 ? 8.0 : ( vWater < 0.0 && cls == 8.0 ? 3.0 : cls ); }`;
const LEVEL_COLOUR = `
          if ( clsHere == 8.0 && vWater > 0.0 ) c = mix( c, uRiverTint.rgb * ( 0.85 + 0.3 * texture2D( uDetail, vGroundXZ * 0.013 + uClock * 0.004 ).r ), uRiverTint.a );
          if ( clsMap == 8.0 && vWater < 0.0 ) { // gravel and sand of the bed, dark where it is still wet
            vec3 bed = K_COLOUR[ 3 ] * ( 0.7 + 0.5 * texture2D( uDetail, vGroundXZ * 0.031 ).r );
            c = mix( bed, c, nearK * 0.7 ) * mix( 1.0, 0.5, smoothstep( -0.5, 0.0, vWater ) );
          }`;

/** Within NEAR_FULL metres the tiling materials show fully; beyond NEAR_END only the photo. */
const NEAR_FULL = 26;
const NEAR_END = 46;

/** Shader function that takes the photo's own shadows out; streets.ts uses it too. */
export const DELIGHT_FN = `
  // The photo's shadows are dark AND blue (sky light only); dark plants are green and stay.
  vec3 photoDelight( vec3 c, float lift, float gain ) {
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    float dark = 1.0 - smoothstep( 0.012, 0.085, l );
    float blue = clamp( ( c.b - c.r ) / ( c.b + c.r + 0.004 ) * 2.2 - 0.25, 0.0, 1.0 ) * smoothstep( 0.7, 1.0, c.b / ( c.g + 0.002 ) );
    vec3 sunlit = mix( c, vec3( l ) * vec3( 1.08, 1.0, 0.86 ), 0.62 ) * lift + 0.012;
    return mix( c, sunlit, dark * blue ) * gain;
  }`;

function glslList(values: number[]): string {
  return values.map((v) => v.toFixed(4)).join(', ');
}

/**
 * Ground or roof showing the aerial photo.
 * `detail`: this is ground (fine irregularities near the camera).
 * `surface` + `kit`: the tile's ground-class picture and the tiling materials — near the camera
 * the ground is then drawn from those, tinted by the photo; the photo alone further away.
 */
export function makePhotoMaterial(
  map: THREE.Texture,
  opts: { detail: boolean; doubleSide?: boolean; surface?: THREE.Texture | null; kit?: GroundKit | null },
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, roughness: opts.detail ? 0.9 : 0.78, metalness: 0, side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide });
  m.name = opts.detail ? 'ground-photo' : 'roof-photo';
  const tex = opts.detail ? detailTexture() : null;
  const kit = opts.detail && opts.surface ? (opts.kit ?? null) : null;
  const surface = opts.surface ?? null;
  m.onBeforeCompile = (shader) => {
    const lift = opts.detail ? '3.4' : '2.2';
    const gain = opts.detail ? '0.74' : '0.7';
    if (!tex) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${DELIGHT_FN}`)
        .replace('#include <map_fragment>', `#include <map_fragment>\ndiffuseColor.rgb = photoDelight( diffuseColor.rgb, ${lift}, ${gain} );`)
        .replace(
          'vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;',
          'vec3 totalSpecular = ( reflectedLight.directSpecular + reflectedLight.indirectSpecular ) * 0.5;',
        );
      return;
    }
    shader.uniforms.uDetail = { value: tex };
    shader.uniforms.uClock = surfaceClock;
    shader.uniforms.uWinter = lawn;
    let kitPars = '';
    let kitCode = '';
    const flows = !!kit && !!surface && isOn('riverLook');
    const clean = isOn('cleanGround');
    const gardens = !!kit && !!surface && isOn('gaerten');
    const moves = !!kit && !!surface && isOn('riverLevel');
    if (moves) shader.uniforms.uRiverTint = riverTint;
    if (gardens) Object.assign(shader.uniforms, { uGarden: gardenGround.map, uGardenAt: gardenGround.at });
    if (flows) Object.assign(shader.uniforms, { uRiver: river.map, uRiverAt: river.at, uRiverMirror: river.mirror, wxPicture: wx.wxPicture, wxPictureMatrix: wx.wxPictureMatrix });
    if (kit && surface) {
      shader.uniforms.uSurface = { value: surface };
      shader.uniforms.uKitC = { value: kit.colour };
      shader.uniforms.uKitN = { value: kit.normal };
      shader.uniforms.uKitMean = { value: kit.means };
      const L = SURFACE_CLASSES.map((c) => SURFACE_LOOK[c]);
      const layerOf = L.map((l) => (l.layer ? kit.layers.indexOf(l.layer) : -1));
      kitPars = `${moves ? LEVEL_PARS : ''}${flows ? RIVER_PARS : ''}${gardens ? GARDEN_PARS : ''}
        uniform sampler2D uSurface;
        uniform highp sampler2DArray uKitC;
        uniform highp sampler2DArray uKitN;
        uniform vec3 uKitMean[ ${kit.means.length} ];
        const float K_LAYER[ 12 ] = float[ 12 ]( ${glslList(layerOf)} );
        const float K_SCALE[ 12 ] = float[ 12 ]( ${glslList(layerOf.map((i) => (i >= 0 ? kit.perMetre[i]! : 1)))} );
        const vec3 K_COLOUR[ 12 ] = vec3[ 12 ]( ${L.map((l) => `vec3( ${glslList(l.colour)} )`).join(', ')} );
        const vec4 K_TINT[ 12 ] = vec4[ 12 ]( ${L.map((l) => `vec4( ${glslList([l.lo, l.hi, l.hue, l.bump])} )`).join(', ')} );
        ${clean ? `const float K_BUILT[ 12 ] = float[ 12 ]( ${glslList(SURFACE_CLASSES.map((k) => (BUILT.has(k) ? 1 : 0)))} );` : ''}
        const float K_SHINE[ 12 ] = float[ 12 ]( ${glslList(L.map((l) => l.shine))} );
        float kitLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
        // one ground class at this spot: colour, relief (x, z slope) and roughness, shine
        void kitTap( float cls, vec2 xz, vec2 gx, vec2 gz, vec3 photo, vec3 photoLow, vec2 ripple, out vec3 colour, out vec3 relief, out float shine ) {
          int ci = int( clamp( cls, 0.0, 11.0 ) + 0.5 );
          float layer = K_LAYER[ ci ];
          shine = K_SHINE[ ci ];
          if ( ci == 8 ) { colour = K_COLOUR[ 8 ]; relief = vec3( ripple, 0.05 ); return; }
          if ( layer < 0.0 ) { colour = photo; relief = vec3( 0.0, 0.0, 0.9 ); return; }
          float s = K_SCALE[ ci ];
          vec4 tint = K_TINT[ ci ];
          vec3 uvw = vec3( xz * s, layer );
          vec3 t = textureGrad( uKitC, uvw, gx * s, gz * s ).rgb;
          vec3 n = textureGrad( uKitN, uvw, gx * s, gz * s ).rgb;
          vec3 mean = uKitMean[ int( layer + 0.5 ) ];
          vec3 nominal = K_COLOUR[ ci ];
          float lp = max( kitLum( photoLow ), 0.002 );
          float ln = kitLum( nominal );
          vec3 base = nominal * clamp( lp / ln, tint.x, tint.y );
          base = mix( base, photoLow * ( kitLum( base ) / lp ), tint.z );
          colour = base * mix( vec3( 1.0 ), t / mean, 0.85 );
          // painted lines on roads are much lighter than the road around them: keep those
          float lighter = kitLum( photo ) / lp;
          float paint = ( ci == 1 ? 1.0 : 0.0 ) * smoothstep( 1.7, 2.5, lighter ) * step( 0.2, kitLum( photo ) );
          colour = mix( colour, vec3( 0.46, 0.46, 0.44 ) * ( 0.75 + 0.25 * t.g / mean.g ), paint * 0.6 );
          relief = vec3( ( n.xy * 2.0 - 1.0 ) * vec2( 1.0, -1.0 ) * tint.w, max( n.z, 0.55 ) );
        }`;
      kitCode = `
          float camDist = length( vViewPosition );
          float nearK = 1.0 - smoothstep( ${NEAR_FULL.toFixed(1)}, ${NEAR_END.toFixed(1)}, camDist );
          // ripples for water, from the drifting detail texture
          vec2 ripple = ( texture2D( uDetail, vGroundXZ * 0.045 + uClock * vec2( 0.006, 0.004 ) ).gb + texture2D( uDetail, vGroundXZ * 0.083 - uClock * vec2( 0.005, 0.007 ) ).gb - 1.0 ) * 0.07 * ( 1.0 - smoothstep( 30.0, 160.0, length( vViewPosition ) ) );
          vec2 st = vMapUv * 1024.0 - 0.5;
          float clsHere = floor( texture2D( uSurface, ( floor( st + 0.5 ) + 0.5 ) / 1024.0 ).r * 255.0 + 0.5 );
          ${moves ? 'float clsMap = clsHere; clsHere = levelClass( clsHere );' : ''}
          ${flows ? RIVER_WAVES : ''}
          if ( nearK > 0.0 ) {
            vec2 gx = dFdx( vGroundXZ );
            vec2 gz = dFdy( vGroundXZ );
            vec3 photoLow = photoDelight( textureLod( map, vMapUv, 3.4 ).rgb, ${lift}, ${gain} );
            ${(clean ? cleanSeams : roughSeams)(moves)}
            c = mix( c, kc, nearK );
            groundSlope = mix( groundSlope, kr.xy, nearK );
            groundRough = mix( groundRough, kr.z, nearK );
            groundShine = mix( groundShine, ks, nearK );
          }
          if ( clsHere == 8.0 && nearK < 1.0 ) { // water stays water at any distance
            c = mix( K_COLOUR[ 8 ], c, nearK );
            groundSlope = mix( ripple, groundSlope, nearK );
            groundRough = mix( 0.05, groundRough, nearK );
            groundShine = mix( 1.0, groundShine, nearK );
          }
          ${flows ? RIVER_COLOUR : ''}
          ${moves ? LEVEL_COLOUR : ''}`;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vGroundXZ;${moves ? '\nattribute float aWater;\nvarying float vWater;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGroundXZ = ( modelMatrix * vec4( position, 1.0 ) ).xz;${moves ? '\nvWater = aWater;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vGroundXZ;\nuniform sampler2D uDetail;\nuniform float uClock;\nuniform float uWinter;\n${WINTER_GREEN}\n${DELIGHT_FN}\n${kitPars}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        ${flows ? 'float riverK = 0.0, riverBank = 100.0;' : ''}
        diffuseColor.rgb = photoDelight( diffuseColor.rgb, ${lift}, ${gain} );
        vec2 groundSlope = vec2( 0.0 );
        float groundRough = 0.9;
        float groundShine = 0.25;
        {
          vec3 c = diffuseColor.rgb;
          // without a class picture: plants are greener than anything built
          float veg = smoothstep( 0.0, 0.03, c.g - max( c.r, c.b ) * 1.03 );
          vec2 w = fwidth( vGroundXZ );
          float px = max( w.x, w.y ); // metres per pixel
          float fineK = 1.0 - smoothstep( 0.02, 0.22, px );
          float midK = 1.0 - smoothstep( 0.3, 2.5, px );
          vec2 r1 = mat2( 0.8, -0.6, 0.6, 0.8 ) * vGroundXZ;
          vec2 r2 = mat2( 0.28, 0.96, -0.96, 0.28 ) * vGroundXZ;
          vec4 d1 = texture2D( uDetail, r1 * 0.83 );
          vec4 d2 = texture2D( uDetail, r2 * 0.171 );
          vec4 d3 = texture2D( uDetail, vGroundXZ * 0.023 );
          float patchy = ( d2.a - 0.5 ) * mix( 0.03, 0.12, veg ) * midK + ( d3.r - 0.5 ) * 0.05;
          groundSlope = ( d1.gb - 0.5 ) * mix( 0.3, 0.9, veg ) * fineK + ( d2.gb - 0.5 ) * mix( 0.05, 0.2, veg ) * midK;
          groundRough = mix( 0.84, 0.98, veg ) + ( d1.a - 0.5 ) * 0.12 * fineK;
          c *= 1.0 + ( d1.a - 0.5 ) * mix( 0.14, 0.3, veg ) * fineK;
          ${kitCode}
          ${gardens ? GARDEN_COLOUR : ''}
          c = winterGreen( c, uWinter );
          diffuseColor.rgb = c * ( 1.0 + patchy );
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp( groundRough, 0.04, 1.0 );')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize( normal + mat3( viewMatrix ) * vec3( -groundSlope.x, 0.0, -groundSlope.y ) );')
      // matt by default: otherwise the level ground mirrors the bright horizon like wet snow
      .replace(
        'vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;',
        'vec3 totalSpecular = ( reflectedLight.directSpecular + reflectedLight.indirectSpecular ) * groundShine;',
      );
    if (flows) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', RIVER_MIRROR);
  };
  return m;
}

/**
 * Walls from the baked colour (linear light) with a simple window pattern drawn from the
 * wall coordinates (metres along, metres up; v = −1 marks "not a house": no windows).
 * Window glass is smooth and mirrors the sky. Stands in until the detailed houses arrive.
 */
export function makeWallMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
  m.name = 'walls';
  const tex = detailTexture();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: tex };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWallUv;\nvarying float vWallUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWallUv = uv;\nvWallUp = abs( normal.y );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWallUv;\nvarying float vWallUp;\nuniform sampler2D uDetail;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float wallGlass = 0.0;
        {
          // storeys of 2.9 m, a window every 2.4 m; the ground floor starts 0.3 m above the base
          vec2 cell = vec2( fract( vWallUv.x / 2.4 ), fract( ( vWallUv.y - 0.3 ) / 2.9 ) );
          vec2 fw = fwidth( vec2( vWallUv.x / 2.4, vWallUv.y / 2.9 ) );
          float inX = smoothstep( 0.27 - fw.x, 0.27 + fw.x, cell.x ) * ( 1.0 - smoothstep( 0.73 - fw.x, 0.73 + fw.x, cell.x ) );
          float inY = smoothstep( 0.34 - fw.y, 0.34 + fw.y, cell.y ) * ( 1.0 - smoothstep( 0.80 - fw.y, 0.80 + fw.y, cell.y ) );
          float fade = 1.0 - smoothstep( 0.25, 0.6, max( fw.x, fw.y ) ); // far away the pattern melts into the wall
          float house = step( -0.5, vWallUv.y );
          float win = inX * inY * step( 0.3, vWallUv.y ) * step( vWallUp, 0.5 ) * fade * house;
          // plaster: a darker plinth, weather streaks and fine grain
          vec4 d1 = texture2D( uDetail, vWallUv * vec2( 0.31, 0.11 ) );
          vec4 d2 = texture2D( uDetail, vWallUv * 1.7 );
          float plinth = 1.0 - 0.2 * house * ( 1.0 - smoothstep( 0.25, 0.5, vWallUv.y ) );
          diffuseColor.rgb *= plinth * ( 1.0 + ( d1.a - 0.5 ) * 0.22 + ( d2.a - 0.5 ) * 0.1 * fade );
          float frame = win * ( 1.0 - smoothstep( 0.0, 0.07, min( min( cell.x - 0.27, 0.73 - cell.x ) * 2.4, min( cell.y - 0.34, 0.80 - cell.y ) * 2.9 ) ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.045, 0.06, 0.075 ), win * 0.92 );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.61, 0.58 ), frame * fade );
          wallGlass = win * ( 1.0 - frame );
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.07, wallGlass );')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix( metalnessFactor, 0.55, wallGlass );\ndiffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.32, 0.36, 0.4 ), wallGlass * 0.8 );');
  };
  return m;
}

/** Plain land beyond the loaded area. */
export function makeLandMaterial(color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  m.name = 'land';
  return m;
}
