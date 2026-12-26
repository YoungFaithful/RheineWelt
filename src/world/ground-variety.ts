// Grounds without a visible repeat (switch `groundVariety`). Pure arithmetic for the two shaders that lay the tiling ground
// materials, surfaces.ts (open ground) and streets.ts: no picture, no texture slot, no program more than before.
//  - Loose grounds are laid in patches of about a metre and a half, each turned and moved by chance, some taken from a related
//    material; the patches run into each other stone by stone and blade by blade.
//  - Laid stones keep their joints: every slab shows another slab of the picture, bond patterns move by whole stones.
//  - Over that lie slow changes of tone, some 9, 27 and 70 m wide, and their causes: trampled beside hard ground, mossy
//    where the aerial photo shows shade, dry on slopes.

/** How a layer of the ground kit is laid. `loose`: turned patches; `slabs` and `bond`: `grid` = whole stones across and along one tile. */
interface Laying {
  way: 'loose' | 'slabs' | 'bond' | 'as it is';
  grid?: [number, number];
  /** Related layer that some of the patches take, and how many of them. */
  other?: string;
  share?: number;
}
const LAYING: Record<string, Laying> = {
  // a carriageway is one mixture: no patches of another one
  asphalt: { way: 'loose' },
  asphalt_patched: { way: 'loose' },
  asphalt_new: { way: 'loose' },
  gravel: { way: 'loose' },
  lawn: { way: 'loose', other: 'meadow', share: 0.5 },
  meadow: { way: 'loose', other: 'lawn', share: 0.35 },
  forest_floor: { way: 'loose', other: 'meadow', share: 0.2 },
  soil: { way: 'loose' },
  ballast: { way: 'loose' },
  paved: { way: 'slabs', grid: [6, 6] },
  herringbone: { way: 'bond', grid: [7, 22] },
  blocks: { way: 'bond', grid: [8, 8] },
};
const WAYS = ['as it is', 'loose', 'slabs', 'bond'];

/** GLSL: needs `uKitC`, `uKitN` and `uKitMean` declared before it. `layers`: names of the kit's layers in their order. */
export function varietyPars(layers: readonly string[]): string {
  const rows = layers.map((name, i) => {
    const l = LAYING[name] ?? { way: 'as it is' };
    const other = l.other ? layers.indexOf(l.other) : i;
    return { a: [WAYS.indexOf(l.way), other < 0 ? i : other, l.share ?? 0], grid: l.grid ?? [1, 1] };
  });
  const n = rows.length;
  const list = (v: number[]): string => v.map((x) => x.toFixed(3)).join(', ');
  return /* glsl */ `
      const vec3 V_LAY[ ${n} ] = vec3[ ${n} ]( ${rows.map((r) => `vec3( ${list(r.a)} )`).join(', ')} );
      const vec2 V_GRID[ ${n} ] = vec2[ ${n} ]( ${rows.map((r) => `vec2( ${list(r.grid)} )`).join(', ')} );
      float vLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
      vec4 vHash( ivec2 p ) { // whole numbers: the same on every chip, however far from the origin
        uvec4 v = uvec4( uint( p.x ), uint( p.y ), uint( p.x ) ^ 0x9e37u, uint( p.y ) + 0x79b9u ) * 1664525u + 1013904223u;
        v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
        v ^= v >> 16u;
        v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
        return vec4( v >> 8u ) / 16777216.0;
      }
      float vNoise( vec2 p ) {
        vec2 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); ivec2 k = ivec2( i );
        return mix( mix( vHash( k ).x, vHash( k + ivec2( 1, 0 ) ).x, f.x ), mix( vHash( k + ivec2( 0, 1 ) ).x, vHash( k + ivec2( 1, 1 ) ).x, f.x ), f.y );
      }
      // One look at the kit. uv, gx, gy in tiles. ratio = colour over the mean of its layer; slope = relief along u and v; nz as in the picture.
      void vTap( vec2 uv, vec2 gx, vec2 gy, float layer, out vec3 ratio, out vec3 slope ) {
        int li = int( layer + 0.5 );
        vec3 lay = V_LAY[ li ]; vec2 grid = V_GRID[ li ];
        const vec2 UP = vec2( 1.0, -1.0 );
        if ( lay.x < 0.5 || ( lay.x > 1.5 && lay.x < 2.5 ) ) {
          vec2 at = uv;
          if ( lay.x > 1.5 ) at += floor( vHash( ivec2( floor( uv * grid ) ) ).xy * grid ) / grid;
          ratio = textureGrad( uKitC, vec3( at, layer ), gx, gy ).rgb / uKitMean[ li ];
          vec3 n = textureGrad( uKitN, vec3( at, layer ), gx, gy ).rgb;
          slope = vec3( ( n.xy * 2.0 - 1.0 ) * UP, n.z );
          return;
        }
        // three patches of a triangular grid meet at every point
        vec2 g = mat2( 1.0, 0.0, -0.57735027, 1.15470054 ) * ( uv * 1.35 );
        vec2 cell = floor( g ), f = g - cell;
        bool upper = f.x + f.y > 1.0;
        ivec2 base = ivec2( cell );
        ivec2 at[ 3 ] = ivec2[ 3 ]( upper ? base + ivec2( 1, 1 ) : base, base + ivec2( 1, 0 ), base + ivec2( 0, 1 ) );
        vec3 w = upper ? vec3( f.x + f.y - 1.0, 1.0 - f.y, 1.0 - f.x ) : vec3( 1.0 - f.x - f.y, f.x, f.y );
        w = max( w - 0.12, 0.0 ); w *= w * w;
        w /= w.x + w.y + w.z;
        ratio = vec3( 0.0 ); slope = vec3( 0.0 ); float sum = 0.0;
        for ( int i = 0; i < 3; i ++ ) {
          if ( w[ i ] < 0.01 ) continue;
          vec4 h = vHash( at[ i ] );
          bool loose = lay.x < 1.5;
          float a = loose ? h.z * 6.2831853 : 0.0, c = cos( a ), s = sin( a );
          mat2 turn = mat2( c, s, -s, c );
          vec2 to = turn * uv + ( loose ? h.xy : floor( h.xy * grid ) / grid );
          float from = loose && h.w < lay.z ? lay.y : layer;
          vec3 r = textureGrad( uKitC, vec3( to, from ), turn * gx, turn * gy ).rgb / uKitMean[ int( from + 0.5 ) ];
          vec3 n = textureGrad( uKitN, vec3( to, from ), turn * gx, turn * gy ).rgb;
          float k = w[ i ] * ( 0.15 + vLum( r ) ); // the lighter blade or stone lies on top
          ratio += r * k; slope += vec3( ( ( n.xy * 2.0 - 1.0 ) * UP ) * turn, n.z ) * k; sum += k;
        }
        ratio /= sum; slope /= sum;
      }
      // Slow tone of a place, 0 … 1 each: x = dry to lush, y = dark to light, z = patches of a few metres.
      vec3 vSlow( vec2 xz ) {
        vec2 q = mat2( 0.8, 0.6, -0.6, 0.8 ) * xz;
        float mid = vNoise( q / 9.0 );
        return vec3( clamp( ( vNoise( xz / 27.0 + 31.0 ) * 0.62 + mid * 0.38 - 0.5 ) * 1.5 + 0.5, 0.0, 1.0 ),
          clamp( ( vNoise( q / 70.0 + 7.0 ) * 0.5 + vNoise( xz / 13.0 - 19.0 ) * 0.5 - 0.5 ) * 1.4 + 0.5, 0.0, 1.0 ),
          vNoise( q / 2.7 + 3.0 ) * 0.6 + vNoise( xz / 1.1 ) * 0.4 );
      }
      // Lawn and meadow. cause: x = trampled, y = shade, z = slope.
      vec3 vGreen( vec3 c, vec3 slow, vec3 cause ) {
        // a lawn is never blue or beige: that is the sky in the photo's shadows, or the path beside it. Such places take a lawn's own colour.
        float l = vLum( c );
        l = min( l, 0.15 + ( l - 0.15 ) * 0.3 );
        float off = smoothstep( 0.0, 0.35, max( c.r / max( c.g, 0.001 ) - 0.8, c.b / max( c.g, 0.001 ) - 0.5 ) );
        c.b = min( c.b, c.g * 0.5 ); c.r = clamp( c.r, c.g * 0.55, c.g * 0.86 );
        c *= l / max( vLum( c ), 0.001 );
        c = mix( c, vec3( 0.74, 1.13, 0.4 ) * l, off * 0.8 );
        float dry = clamp( 1.0 - slow.x + cause.z * 0.7 - cause.y * 0.5, 0.0, 1.0 );
        c *= mix( vec3( 0.78, 1.0, 0.8 ), vec3( 1.5, 1.32, 1.2 ), dry ) * mix( 0.7, 1.46, slow.y );
        c *= mix( vec3( 1.0 ), vec3( 0.74, 0.84, 0.6 ), cause.y * smoothstep( 0.3, 0.7, slow.z ) );
        float bare = smoothstep( 0.55, 0.85, cause.x + ( slow.z - 0.5 ) * 0.9 );
        return mix( c, vec3( 0.15, 0.118, 0.07 ) * ( 0.75 + 0.5 * slow.y ), bare * 0.6 );
      }
      // Under trees: bare floor with green in patches.
      vec3 vPlain( vec3 c, vec3 slow, vec3 cause, float loose );
      vec3 vFloor( vec3 c, vec3 slow, vec3 cause ) {
        return mix( vPlain( c, slow, cause, 1.0 ), vGreen( c, slow, cause ), 0.2 + 0.6 * smoothstep( 0.35, 0.65, slow.z * 0.6 + slow.x * 0.4 ) );
      }
      // Everything else: brightness and a breath of warmth; earth and gravel more than laid ground.
      vec3 vPlain( vec3 c, vec3 slow, vec3 cause, float loose ) {
        float l = vLum( c ); // no blue on earth and gravel either
        c.r = mix( c.r, max( c.r, c.g ), loose ); c.b = mix( c.b, min( c.b, c.g * 0.84 ), loose );
        c *= l / max( vLum( c ), 0.001 );
        c *= 1.0 + ( slow.y - 0.5 ) * mix( 0.14, 0.34, loose ) + ( slow.z - 0.5 ) * mix( 0.08, 0.16, loose );
        c *= mix( vec3( 0.97, 1.0, 1.035 ), vec3( 1.035, 1.0, 0.95 ), slow.x );
        return c * mix( vec3( 1.0 ), vec3( 0.8, 0.86, 0.7 ), cause.y * loose * smoothstep( 0.35, 0.7, slow.z ) );
      }`;
}

/** GLSL for surfaces.ts, at any distance: tone of the place; the photo further away takes the same colours as the material near the eye. */
export const GROUND_TONE = /* glsl */ `
          vSlowHere = vSlow( vGroundXZ );
          if ( nearK < 1.0 && clsHere > 2.5 && clsHere < 7.5 ) {
            // the class picture has steps of half a metre: the tones run into each other over some two metres
            vec3 share = vec3( 0.0 ); // green, under trees, loose
            vec2 at = floor( st + ( vSlowHere.zx - 0.5 ) * 4.0 ) + 0.5;
            for ( int i = 0; i < 9; i ++ ) {
              vec2 o = vec2( float( i % 3 - 1 ), float( i / 3 - 1 ) );
              float k = floor( texture2D( uSurface, ( at + o * 1.5 ) / 1024.0 ).r * 255.0 + 0.5 );
              share += ( k == 4.0 || k == 5.0 ? vec3( 1.0, 0.0, 0.0 ) : k == 6.0 ? vec3( 0.0, 1.0, 0.0 ) : k == 3.0 || k == 7.0 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 0.0 ) ) / 9.0;
            }
            vec3 was = c;
            c = was * ( 1.0 - share.x - share.y - share.z );
            if ( share.x > 0.0 ) c += share.x * vGreen( was, vSlowHere, vec3( 0.0 ) );
            if ( share.y > 0.0 ) c += share.y * vFloor( was, vSlowHere, vec3( 0.0 ) );
            if ( share.z > 0.0 ) c += share.z * vPlain( was, vSlowHere, vec3( 0.0 ), 1.0 );
          }`;

/** GLSL for surfaces.ts, near the eye: why the ground looks as it does here. `st` = place in the class picture, half a metre a pixel. */
export const GROUND_CAUSES = /* glsl */ `
            {
              float hard = 0.0; // paths, gravel, paving within 1.5 and 4 m
              for ( int i = 0; i < 8; i ++ ) {
                float a = float( i ) * 0.7853982 + 0.3, r = i % 2 == 0 ? 3.0 : 8.0;
                float k = floor( texture2D( uSurface, ( st + 0.5 + vec2( cos( a ), sin( a ) ) * r ) / 1024.0 ).r * 255.0 + 0.5 );
                hard += k > 0.5 && k < 3.5 ? ( i % 2 == 0 ? 0.16 : 0.09 ) : 0.0;
              }
              vec3 raw = textureLod( map, vMapUv, 4.0 ).rgb;
              vCause.x = hard;
              vCause.y = 1.0 - smoothstep( 0.02, 0.07, vLum( raw ) );
              vCause.z = 1.0 - smoothstep( 0.9, 0.985, dot( normalize( vNormal ), viewMatrix[ 1 ].xyz ) );
            }`;
