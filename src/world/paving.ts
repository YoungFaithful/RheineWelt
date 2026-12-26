// Paving worked out by maths (switch `realPavements`): what streets.ts puts into its shader for slabs, setts and granite kerbs,
// and what it needs to know about a pavement when a tile loads: where few people tread and where cars cross.
import * as THREE from 'three';
import type { KerbLine } from '../core/types';
import { drivesOf } from './kerbstones';
import { pushTo } from './lines';
import type { Look } from './streets';

const SETTS: Partial<Look> = { tex: 'asphalt_new', metres: 2.1, colour: [0.165, 0.158, 0.145], bump: 0.4 };
/** The texture gives only the grain of the stone. */
export const WORKED: Record<string, Partial<Look>> = {
  kerb: { colour: [0.3, 0.29, 0.268], bump: 0.35, shine: 0.4 },
  gutter_sett: { tex: 'asphalt_new', metres: 2.1, colour: [0.15, 0.145, 0.134], bump: 0.4 },
  pave_blocks: { tex: 'asphalt_new', metres: 2.1, colour: [0.232, 0.222, 0.202], bump: 0.4 },
  pave_slabs: { tex: 'asphalt_new', metres: 2.1, colour: [0.25, 0.24, 0.22], bump: 0.4 },
  pave_drive: { ...SETTS },
  road_sett: { ...SETTS },
  tram_bed: { ...SETTS },
  drive_sett: { ...SETTS },
  path_sett: { ...SETTS },
  bank_paved: { tex: 'asphalt_new', metres: 2.1, bump: 0.4 },
  drive_paving: { tex: 'asphalt_new', metres: 2.1, bump: 0.4 },
  path_paving: { tex: 'asphalt_new', metres: 2.1, bump: 0.4 },
};

/** Length along the street and depth across it of one stone, width of the joint (metres), share of its length by which every other row is moved; 2 = in arcs. */
export const STONES: Record<string, readonly [number, number, number, number]> = {
  gutter_sett: [0.19, 0.17, 0.014, 0.5],
  pave_blocks: [0.3, 0.3, 0.005, 0.5],
  pave_slabs: [0.5, 0.5, 0.006, 0.5],
  pave_drive: [0.1, 0.1, 0.011, 2],
  road_sett: [0.1, 0.1, 0.011, 2],
  tram_bed: [0.1, 0.1, 0.011, 2],
  drive_sett: [0.1, 0.1, 0.011, 2],
  path_sett: [0.1, 0.1, 0.011, 2],
  bank_paved: [0.3, 0.3, 0.005, 0.5],
  drive_paving: [0.2, 0.1, 0.004, 0.5],
  drive_paving_grey: [0.2, 0.1, 0.004, 0.5],
  drive_paving_red: [0.2, 0.1, 0.004, 0.5],
  path_paving: [0.2, 0.1, 0.004, 0.5],
};

/** `stones`: STONES per kind, zeros where a kind is not laid in stones. */
export const PAVING_PARS = (stones: readonly (readonly number[])[]): string => /* glsl */ `
      const vec4 S_STONE[ ${stones.length} ] = vec4[ ${stones.length} ]( ${stones.map((s) => `vec4( ${s.map((x) => x.toFixed(4)).join(', ')} )`).join(', ')} );
      // share of a pixel (w cells wide) that lies on lines of width l (in cells) round the whole numbers
      float sLines( float x, float l, float w ) {
        float a = x + 0.5 * l - 0.5 * w, b = a + w;
        return clamp( ( floor( b ) * l + min( fract( b ), l ) - floor( a ) * l - min( fract( a ), l ) ) / w, 0.0, 1.0 );
      }`;

/**
 * Joints are averaged over what a pixel covers, so they thin out into the plain tone with distance instead of flickering; tone,
 * tilt, cracks and moss come from the place of a stone and fade the same way. `kerb`, `slabs`: numbers of these kinds.
 */
export const PAVING = (kerb: number, slabs: number): string => /* glsl */ `
      vec4 stone = S_STONE[ vKind ];
      if ( stone.x > 0.0 ) {
        vec2 size = stone.xy, q = vUvM.yx / size, w = max( fwidth( q ), vec2( 0.0005 ) );
        if ( stone.w > 1.0 ) { // small setts in arcs, the same all over the town: no seam between lanes, tiles and ways
          float u = vXZ.x / 1.32, side = 2.0 * fract( u ) - 1.0;
          w = max( vec2( length( vec2( dFdx( vXZ.x ), dFdy( vXZ.x ) ) ), length( vec2( dFdx( vXZ.y ), dFdy( vXZ.y ) ) ) ) / size, vec2( 0.0005 ) );
          q = vec2( fract( u ) * 13.0 + floor( u ) * 40.0, ( vXZ.y - 0.36 * sqrt( 1.0 - 0.72 * side * side ) ) / size.y );
          q.x += ( sh( vec2( floor( q.y ), floor( u ) ) ) - 0.5 ) * 0.9;
        } else q.x += stone.w * mod( floor( q.y ), 2.0 );
        vec2 cell = floor( q ), f = q - cell, l = stone.z / size;
        float a = sh( cell ), b = sh( cell + 17.3 ), d = sh( cell.yx + 5.1 );
        // how much there is to see of single stones, and of their edges
        float one = 1.0 - smoothstep( 0.25, 0.9, max( w.x, w.y ) );
        float near = 1.0 - smoothstep( 0.02, 0.09, max( w.x, w.y ) );
        float jx = sLines( q.x, l.x, w.x ), jy = sLines( q.y, l.y, w.y ), joint = jx + jy - jx * jy;
        c *= 1.0 + ( ( a - 0.5 ) * 0.2 + ( b > 0.93 ? 0.13 : 0.0 ) - ( d > 0.94 ? 0.15 : 0.0 ) ) * one;
        c *= mix( vec3( 1.0 ), vec3( 1.03, 1.0, 0.95 ), ( d - 0.5 ) * 1.6 * one );
        vec2 m = min( f, 1.0 - f ) * size; // metres to the edge of the stone
        c *= 1.0 - 0.1 * near * ( 1.0 - smoothstep( 0.0, 0.03, min( m.x, m.y ) ) );
        // here and there one has sunk at a side or is broken
        vec2 tilt = ( vec2( a, d ) - 0.5 ) * mix( 0.035, 0.13, step( 0.94, b ) ) * one;
        if ( a > 0.975 && size.x > 0.25 ) {
          float line = f.y - 0.5 - ( d - 0.5 ) * ( f.x - 0.5 ) * 1.8 - ( sn( vUvM * 21.0 ) - 0.5 ) * 0.16;
          c *= 1.0 - 0.55 * near * ( 1.0 - smoothstep( 0.006, 0.006 + w.y * 1.5, abs( line ) ) );
        }
        // the joint: a groove full of sand and dirt; moss where few feet go: at walls and lawns, and in patches
        float quiet = clamp( vMask.z * 1.1 + smoothstep( 0.62, 0.95, sn( vXZ * 0.45 + 31.0 ) ) * 0.7, 0.0, 1.0 );
        vec3 fill = mix( vec3( 0.062, 0.055, 0.044 ), vec3( 0.04, 0.055, 0.02 ), quiet * smoothstep( 0.3, 0.7, sn( vXZ * 3.1 ) ) );
        c = mix( c, fill, joint * mix( 0.62, 0.95, quiet ) );
        float creep = quiet * quiet * near * ( 1.0 - smoothstep( 0.0, 0.035, min( m.x, m.y ) ) ) * smoothstep( 0.45, 0.8, sn( vXZ * 23.0 ) );
        c = mix( c, vec3( 0.045, 0.062, 0.022 ), creep * 0.7 );
        c *= 1.0 - 0.16 * vMask.z * sn( vXZ * 2.3 + 11.0 );
        float br = max( stone.z * 1.6, 0.007 );
        vec2 bevel = vec2( f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0 ) * ( 1.0 - smoothstep( vec2( 0.0 ), vec2( br ), m ) );
        sBump.xy += ( tilt + bevel * 0.5 * near ).yx; // vUvM.x runs across, vUvM.y along
        sBump.z -= 0.25 * joint;
        if ( vKind == ${slabs} ) { // trodden chewing gum
          vec2 g = vXZ * 2.6, gi = floor( g ), gp = vec2( sh( gi ), sh( gi + 3.7 ) );
          float gum = ( 1.0 - smoothstep( 0.035, 0.05, length( g - gi - 0.2 - 0.6 * gp ) ) ) * step( 0.55, sh( gi + 9.1 ) );
          c *= 1.0 - 0.3 * gum * ( 1.0 - smoothstep( 0.02, 0.1, max( w.x, w.y ) ) );
        }
      }
      if ( vKind == ${kerb} ) { // granite: grey stones with a grain of black and white
        float fw = fwidth( vUvM.y ), id = floor( vUvM.y ), e = min( fract( vUvM.y ), 1.0 - fract( vUvM.y ) );
        float pw = fwidth( vUvM.x );
        vec2 g = vUvM * vec2( 160.0, 150.0 );
        float grain = 1.0 - smoothstep( 0.002, 0.012, max( pw, fw ) ), s1 = sh( floor( g ) ), s2 = sh( floor( g * 0.43 + 7.0 ) );
        c *= 1.0 + grain * ( ( s1 - 0.5 ) * 0.34 - step( 0.86, s2 ) * 0.3 + step( 0.93, s1 ) * 0.25 );
        float show = 1.0 - smoothstep( 0.3, 1.2, fw );
        c *= 1.0 + show * ( sh( vec2( id, 3.0 ) ) - 0.5 ) * 0.34;
        c *= mix( vec3( 1.0 ), mix( vec3( 0.95, 0.99, 1.05 ), vec3( 1.07, 0.99, 0.88 ), sh( vec2( id, 9.0 ) ) ), show );
        float joint = 1.0 - smoothstep( 0.006, 0.006 + max( fw, 0.004 ), e );
        c = mix( c, vec3( 0.05, 0.045, 0.036 ), 0.8 * joint * clamp( 0.03 / max( fw, 0.001 ), 0.0, 1.0 ) );
        // the joint to the paving behind, and black from tyres on the face
        c = mix( c, vec3( 0.055, 0.052, 0.036 ), 0.8 * smoothstep( 0.342 - pw, 0.342 + pw, vUvM.x ) );
        c *= 1.0 - 0.3 * smoothstep( 0.45, 0.75, sn( vec2( vUvM.y * 1.3, 4.0 ) ) ) * ( 1.0 - smoothstep( 0.1, 0.16, vUvM.x ) );
      }`;

/** Kinds laid slab by slab. */
export const SLABS = /^(pave_|bank_paved|drive_paving|path_paving)/;

type Positions = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
const nameOf = (P: Positions, v: number): string => `${Math.round(P.getX(v) * 50)}_${Math.round(P.getZ(v) * 50)}`;

/** Where few people tread: at the free edge of the paving (walls, gardens, lawns), not at the kerb. */
export class Quiet {
  private edge = new Set<string>();
  private road = new Set<string>();

  constructor(slabs: readonly THREE.BufferGeometry[], kerbs: readonly KerbLine[]) {
    for (const { line } of kerbs) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25) || 1;
        for (let s = 0; s <= n; s++) this.road.add(`${Math.round((ax + ((bx - ax) * s) / n) * 2)}_${Math.round((az + ((bz - az) * s) / n) * 2)}`);
      }
    }
    // sides that belong to one triangle only are the border
    const sides = new Map<string, [string, string]>();
    for (const g of slabs) {
      const [P, I] = [g.getAttribute('position'), g.index!];
      for (let k = 0; k < I.count; k += 3) {
        const names = [0, 1, 2].map((c) => nameOf(P, I.getX(k + c)));
        for (let c = 0; c < 3; c++) {
          const [a, b] = [names[c]!, names[(c + 1) % 3]!];
          const name = a < b ? `${a} ${b}` : `${b} ${a}`;
          if (!sides.delete(name)) sides.set(name, [a, b]);
        }
      }
    }
    for (const [a, b] of sides.values()) this.edge.add(a).add(b);
  }

  private byRoad(x: number, z: number): boolean {
    const [i, j] = [Math.round(x * 2), Math.round(z * 2)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (this.road.has(`${i + a}_${j + b}`)) return true;
    return false;
  }

  /** 0 … 255 for every corner. */
  of(g: THREE.BufferGeometry): Uint8Array {
    const P = g.getAttribute('position');
    return Uint8Array.from({ length: P.count }, (_, v) => (this.edge.has(nameOf(P, v)) && !this.byRoad(P.getX(v), P.getZ(v)) ? 255 : 0));
  }
}

/** The metre of pavement behind a lowered kerb where cars cross it: paved with small setts. */
export class Drives {
  private cells = new Map<string, { x: number; z: number }[]>();

  constructor(kerbs: readonly KerbLine[]) {
    for (const p of drivesOf(kerbs)) pushTo(this.cells, `${Math.floor(p.x / 2)}_${Math.floor(p.z / 2)}`, p);
  }

  /** Does the triangle at place `k` of the index lie there? */
  has(P: Positions, I: THREE.BufferAttribute, k: number): boolean {
    const [a, b, c] = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
    const [x, z] = [(P.getX(a) + P.getX(b) + P.getX(c)) / 3, (P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3];
    const [i, j] = [Math.floor(x / 2), Math.floor(z / 2)];
    for (let m = -1; m <= 1; m++) {
      for (let n = -1; n <= 1; n++) for (const p of this.cells.get(`${i + m}_${j + n}`) ?? []) if (Math.hypot(p.x - x, p.z - z) < 1.15) return true;
    }
    return false;
  }
}
