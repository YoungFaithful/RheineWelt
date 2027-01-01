// The painted ground of the gardens (paint.ts) round the camera, for the ground's shader (src/world/surfaces.ts): lawn, beds
// and paving over whatever the aerial photo made of them. One picture of 256 m, filled anew in portions and swapped when whole.
import * as THREE from 'three';
import { BLOCK, PAINT_BYTES, PAINT_CELL, type Paint } from './paint';

/** Blocks along one side of the picture, and its cells. */
const BLOCKS = 16;
const N = BLOCKS * BLOCK;
const SPAN = BLOCK * PAINT_CELL;
/** Metres the camera may leave the middle before the next picture is begun. */
const SLACK = 20;
/** Blocks filled in one frame. */
const PORTION = 32;

/** Read by the ground's shader. */
export const gardenGround = {
  map: { value: null as THREE.DataTexture | null },
  /** xy = corner in metres, z = cells per metre, w = 1 while there is a garden in it. */
  at: { value: new THREE.Vector4(0, 0, 1 / PAINT_CELL, 0) },
};

const texture = (): THREE.DataTexture => new THREE.DataTexture(new Uint8Array(N * N * 4), N, N, THREE.RGBAFormat); // nearest, linear numbers

const keyOf = (i: number, j: number): number => (i + 50000) * 100003 + j + 50000;

/** Blocks of all tiles that are there. A block on a border may come from two tiles, each with its own houses' cells. */
const blocks = new Map<number, { id: string; data: Uint8Array; from: number }[]>();
let changed = false;

export function layPaint(id: string, p: Paint): void {
  for (let n = 0; n < p.blocks.length / 2; n++) {
    const key = keyOf(p.blocks[n * 2]!, p.blocks[n * 2 + 1]!);
    const b = { id, data: p.data, from: n * BLOCK * BLOCK * PAINT_BYTES };
    const list = blocks.get(key);
    if (list) list.push(b);
    else blocks.set(key, [b]);
  }
  changed = true;
}

export function liftPaint(id: string): void {
  for (const [key, list] of blocks) {
    const rest = list.filter((b) => b.id !== id);
    if (rest.length === list.length) continue;
    if (rest.length) blocks.set(key, rest);
    else blocks.delete(key);
    changed = true;
  }
}

/** What a garden has at a point: nothing (0), lawn (1), a bed (2) or paving (3). */
export function paintedAt(x: number, z: number): 0 | 1 | 2 | 3 {
  if (!blocks.size) return 0;
  const [gx, gz] = [Math.floor(x / PAINT_CELL), Math.floor(z / PAINT_CELL)];
  const [i, j] = [Math.floor(gx / BLOCK), Math.floor(gz / BLOCK)];
  for (const b of blocks.get(keyOf(i, j)) ?? []) {
    const k = b.from + ((gz - j * BLOCK) * BLOCK + gx - i * BLOCK) * PAINT_BYTES;
    const [soft, hard] = [b.data[k]!, b.data[k + 1]! & 15];
    if (hard > 5) return 3;
    if (soft >> 4 > 5) return 2;
    // a cell that is less than half painted lies beyond the garden's edge
    if ((soft & 15) + (soft >> 4) + hard > 6) return 1;
  }
  return 0;
}

/** Which of the three greens the lawn of the garden at a point has (`tone` in GARDEN_COLOUR). */
export function lawnToneAt(x: number, z: number): number {
  const [gx, gz] = [Math.floor(x / PAINT_CELL), Math.floor(z / PAINT_CELL)];
  const [i, j] = [Math.floor(gx / BLOCK), Math.floor(gz / BLOCK)];
  const b = blocks.get(keyOf(i, j))?.[0];
  return b ? Math.min(2, b.data[b.from + ((gz - j * BLOCK) * BLOCK + gx - i * BLOCK) * PAINT_BYTES + 1]! >> 6) : 1;
}

let [front, spare]: (THREE.DataTexture | null)[] = [null, null];
let middle: { i: number; j: number } | null = null;
let work: { i: number; j: number; next: number; any: boolean } | null = null;

/** Once per picture. */
export function updateGround(eye: { x: number; z: number }): void {
  if (!work) {
    const far = !middle || Math.max(Math.abs(eye.x - middle.i * SPAN), Math.abs(eye.z - middle.j * SPAN)) > SLACK;
    if (!far && !changed) return;
    if (!blocks.size && !gardenGround.at.value.w) {
      changed = false;
      return;
    }
    changed = false;
    work = { i: Math.round(eye.x / SPAN), j: Math.round(eye.z / SPAN), next: 0, any: false };
    spare ??= texture();
  }
  const w = work;
  const out = spare!.image.data as Uint8Array;
  for (const end = Math.min(BLOCKS * BLOCKS, w.next + PORTION); w.next < end; w.next++) {
    const [a, b] = [w.next % BLOCKS, Math.floor(w.next / BLOCKS)];
    const list = blocks.get(keyOf(w.i - BLOCKS / 2 + a, w.j - BLOCKS / 2 + b));
    w.any ||= !!list;
    for (let v = 0; v < BLOCK; v++) {
      const o = ((b * BLOCK + v) * N + a * BLOCK) * 4;
      out.fill(0, o, o + BLOCK * 4);
      for (const { data, from } of list ?? []) {
        for (let u = 0, k = from + v * BLOCK * PAINT_BYTES, q = o; u < BLOCK; u++, k += PAINT_BYTES, q += 4) {
          if (!data[k] && !(data[k + 1]! & 15)) continue;
          out[q] = data[k]!;
          out[q + 1] = data[k + 1]!;
          out[q + 2] = data[k + 2]!;
        }
      }
    }
  }
  if (w.next < BLOCKS * BLOCKS) return;
  [front, spare] = [spare, front];
  front!.needsUpdate = true;
  gardenGround.map.value = front;
  gardenGround.at.value.set((w.i - BLOCKS / 2) * SPAN, (w.j - BLOCKS / 2) * SPAN, 1 / PAINT_CELL, w.any ? 1 : 0);
  middle = { i: w.i, j: w.j };
  work = null;
}

/** GLSL. The shares are mixed between the cells by hand: four numbers share a byte, so the card cannot do it. */
export const GARDEN_PARS = /* glsl */ `
        uniform sampler2D uGarden; uniform vec4 uGardenAt;
        vec3 gardenCell( ivec2 g ) {
          vec2 t = floor( texelFetch( uGarden, clamp( g, ivec2( 0 ), ivec2( ${N - 1} ) ), 0 ).rg * 255.0 + 0.5 );
          return vec3( mod( t.r, 16.0 ), floor( t.r / 16.0 ), mod( t.g, 16.0 ) ) / 15.0;
        }`;

/** For the slopes between pavement and garden (streets.ts): the paving of a garden there, and how much of it. `px`: metres a pixel. */
export const GARDEN_PATH = /* glsl */ `${GARDEN_PARS}
        vec4 gardenPath( vec2 xz, float px ) {
          vec2 gq = ( xz - uGardenAt.xy ) * uGardenAt.z;
          if ( uGardenAt.w < 0.5 || min( gq.x, gq.y ) < 1.0 || max( gq.x, gq.y ) > ${(N - 1).toFixed(1)} ) return vec4( 0.0 );
          ivec2 g0 = ivec2( floor( gq - 0.5 ) );
          vec2 f = fract( gq - 0.5 );
          vec3 s = mix( mix( gardenCell( g0 ), gardenCell( g0 + ivec2( 1, 0 ) ), f.x ), mix( gardenCell( g0 + ivec2( 0, 1 ) ), gardenCell( g0 + ivec2( 1, 1 ) ), f.x ), f.y );
          vec2 own = floor( texelFetch( uGarden, ivec2( floor( gq ) ), 0 ).gb * 255.0 + 0.5 );
          float kind = mod( floor( own.x / 16.0 ), 4.0 ), way = own.y * ${(Math.PI / 512).toFixed(8)};
          vec2 size = kind < 0.5 ? vec2( 0.5 ) : kind < 1.5 ? vec2( 0.2, 0.1 ) : vec2( 0.4 );
          vec2 q = mat2( cos( way ), - sin( way ), sin( way ), cos( way ) ) * xz / size;
          if ( kind > 0.5 && kind < 1.5 ) q.x += 0.5 * mod( floor( q.y ), 2.0 );
          vec2 e = ( 0.5 - abs( fract( q ) - 0.5 ) ) * size;
          float each = fract( sin( dot( floor( q ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
          vec3 stone = ( kind < 0.5 ? vec3( 0.27, 0.265, 0.25 ) : kind < 1.5 ? vec3( 0.205, 0.199, 0.187 ) : kind < 2.5 ? vec3( 0.34, 0.32, 0.28 ) : vec3( 0.3, 0.275, 0.235 ) ) * ( 0.86 + 0.28 * each );
          float gap = kind > 1.5 && kind < 2.5 ? 0.0 : ( 1.0 - smoothstep( 0.004, 0.009 + px, min( e.x, e.y ) ) ) * ( 1.0 - smoothstep( 0.03, 0.12, px ) );
          return vec4( mix( stone, vec3( 0.075, 0.08, 0.055 ), gap * 0.8 ), smoothstep( 0.44 - px, 0.56 + px, s.z / max( s.x + s.y + s.z, 0.001 ) ) * step( 0.02, s.x + s.y + s.z ) );
        }`;

/** Goes after the ground's own colouring: changes c, groundSlope, groundRough, groundShine. `plain`: brick paths have the grey stones of the yards (paving.ts), so that a plot has one paving, and gravel has an edge of stones instead of a frayed one. */
export const gardenColour = (plain: boolean): string => /* glsl */ `
          vec2 gq = ( vGroundXZ - uGardenAt.xy ) * uGardenAt.z;
          vec2 gdx = dFdx( vGroundXZ ), gdz = dFdy( vGroundXZ );
          float gardenK = uGardenAt.w * ( 1.0 - smoothstep( 62.0, 84.0, distance( vGroundXZ, cameraPosition.xz ) ) );
          if ( gardenK > 0.0 && min( gq.x, gq.y ) > 1.0 && max( gq.x, gq.y ) < ${(N - 1).toFixed(1)} ) {
            ivec2 g0 = ivec2( floor( gq - 0.5 ) );
            vec2 gf = fract( gq - 0.5 );
            vec3 gs = mix( mix( gardenCell( g0 ), gardenCell( g0 + ivec2( 1, 0 ) ), gf.x ), mix( gardenCell( g0 + ivec2( 0, 1 ) ), gardenCell( g0 + ivec2( 1, 1 ) ), gf.x ), gf.y );
            float any = gs.x + gs.y + gs.z;
            if ( any > 0.02 ) {
              vec2 own = floor( texelFetch( uGarden, ivec2( floor( gq ) ), 0 ).gb * 255.0 + 0.5 );
              float kind = mod( floor( own.x / 16.0 ), 4.0 ), tone = floor( own.x / 64.0 );
              float way = own.y * ${(Math.PI / 512).toFixed(8)};
              vec2 q = mat2( cos( way ), -sin( way ), sin( way ), cos( way ) ) * vGroundXZ; // along and across the house
              float fray = ( d1.a - 0.5 ) * 0.5 * fineK + ( d2.a - 0.5 ) * 0.2;
              float grainy = 1.0 + ( d1.a - 0.5 ) * 0.5 * fineK;

              // lawn, a little different from garden to garden
              vec3 gc = K_COLOUR[ 4 ] * ( tone < 0.5 ? vec3( 0.86, 0.94, 0.9 ) : tone < 1.5 ? vec3( 1.0 ) : vec3( 1.2, 1.08, 1.0 ) ) * ( 1.0 + ( d3.r - 0.5 ) * 0.3 );
              float s4 = K_SCALE[ 4 ];
              gc *= mix( vec3( 1.0 ), lawnTap( vGroundXZ * s4, gdx * s4, gdz * s4 ), 0.8 * nearK );
              float gr = 0.97, gh = 0.2;
              vec2 gn = ( d1.gb - 0.5 ) * 0.8 * fineK;

              // bed: dark mulch; vegetables stand in ridges
              float bedK = smoothstep( 0.4, 0.6, gs.y / max( any, 0.001 ) + fray * 0.25 );
              if ( bedK > 0.0 ) {
                float s7 = K_SCALE[ 7 ];
                vec3 earth = vec3( 0.072, 0.052, 0.036 ) * textureGrad( uKitC, vec3( vGroundXZ * s7, K_LAYER[ 7 ] ), gdx * s7, gdz * s7 ).rgb / uKitMean[ int( K_LAYER[ 7 ] + 0.5 ) ] * grainy;
                float ridge = tone > 2.5 ? sin( q.x * 8.3776 ) : 0.0;
                gc = mix( gc, earth * ( 1.0 + 0.25 * ridge * midK ), bedK );
                gn = mix( gn, ( d1.gb - 0.5 ) * 1.2 * fineK, bedK );
              }

              // paving with a clean edge
              float paveK = smoothstep( 0.5 - 0.06 - px, 0.5 + 0.06 + px, gs.z / max( any, 0.001 ) );
              ${plain ? '' : 'if ( kind > 1.5 && kind < 2.5 ) paveK = smoothstep( 0.35, 0.65, gs.z / max( any, 0.001 ) + fray * 0.3 );'}
              if ( paveK > 0.0 ) {
                vec3 stone; float gap = 0.0;
                if ( kind > 1.5 && kind < 2.5 ) {
                  float s3 = K_SCALE[ 3 ];
                  stone = vec3( 0.34, 0.32, 0.28 ) * textureGrad( uKitC, vec3( vGroundXZ * s3, K_LAYER[ 3 ] ), gdx * s3, gdz * s3 ).rgb / uKitMean[ int( K_LAYER[ 3 ] + 0.5 ) ];
                } else {
                  vec2 size = kind < 0.5 ? vec2( 0.5 ) : kind < 1.5 ? ${plain ? 'vec2( 0.2, 0.1 )' : 'vec2( 0.21, 0.105 )'} : vec2( 0.4 );
                  vec2 s = q / size;
                  if ( kind > 0.5 && kind < 1.5 ) s.x += 0.5 * mod( floor( s.y ), 2.0 );
                  vec2 id = floor( s ), e = ( 0.5 - abs( fract( s ) - 0.5 ) ) * size; // metres to the joint
                  float each = fract( sin( dot( id, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
                  gap = ( 1.0 - smoothstep( 0.004, 0.009 + px, min( e.x, e.y ) ) ) * ( 1.0 - smoothstep( 0.03, 0.12, px ) );
                  float seen = 1.0 - smoothstep( 0.08, 0.4, px );
                  stone = ( kind < 0.5 ? vec3( 0.27, 0.265, 0.25 ) : kind < 1.5 ? ${plain ? 'vec3( 0.205, 0.199, 0.187 )' : 'vec3( 0.23, 0.105, 0.075 )'} : vec3( 0.3, 0.275, 0.235 ) ) * ( 1.0 + ( each - 0.5 ) * 0.28 * seen );
                  if ( kind > 2.5 ) stone *= 1.0 + ( texture2D( uDetail, vGroundXZ * 4.1 ).a - 0.5 ) * 1.1 * fineK;
                  stone *= 1.0 + ( d2.a - 0.5 ) * 0.12;
                  stone = mix( stone, vec3( 0.075, 0.08, 0.055 ), gap * 0.8 );
                }
                ${plain ? `// gravel lies within a row of narrow stones
                float rim = kind > 1.5 && kind < 2.5 ? ( 1.0 - smoothstep( 0.05, 0.055 + px, abs( gs.z / max( any, 0.001 ) - 0.55 ) ) ) * ( 1.0 - smoothstep( 0.1, 0.3, px ) ) : 0.0;
                stone = mix( stone, vec3( 0.27, 0.262, 0.245 ) * ( 0.94 + 0.12 * d2.a ), rim );` : ''}
                gc = mix( gc, stone * mix( 1.0, grainy, 0.5 ), paveK );
                gn *= 1.0 - 0.75 * paveK;
                gr = mix( gr, 0.86, paveK );
                gh = mix( gh, 0.3, paveK );
              }
              float onK = gardenK * smoothstep( 0.35, 0.6, any + fray * 0.3 );
              onK *= 1.0 - yardK * paveK; // no second pattern on ground that is paved already
              c = mix( c, gc, onK );
              groundSlope = mix( groundSlope, gn, onK );
              groundRough = mix( groundRough, gr, onK );
              groundShine = mix( groundShine, gh, onK );
            }
          }`;
