// The shader part of street wear, put into the street materials (streets.ts). `vRoad.x` = 0 lanes
// means: no wear known here, everything stays as it was. Needs `sn` and `sh` from streets.ts.
//   vLane  lane number with fraction, metres along the street
//   vWear  wear in the wheel tracks, age of the asphalt, junction mouth
//   vRoad  lanes, metres per lane, number of the street 0..255, length of the street

export const WEAR_VERTEX_PARS = /* glsl */ `
  attribute vec2 aLane; attribute vec4 aWear; attribute vec4 aRoad;
  varying vec2 vLane; varying vec3 vWear; flat varying vec4 vRoad;`;
export const WEAR_VERTEX = /* glsl */ `
  vLane = aLane; vWear = aWear.xyz; vRoad = vec4( floor( aRoad.x + 0.5 ), aRoad.y * 0.05, aRoad.z, aRoad.w * 4.0 );`;

export const WEAR_PARS = /* glsl */ `
  varying vec2 vLane; varying vec3 vWear; flat varying vec4 vRoad;
  /** Metres from the middle of the lane one is in; lanes wander a little, as drivers do. */
  float laneMetres() {
    return ( fract( clamp( vLane.x, 0.001, vRoad.x - 0.001 ) ) - 0.5 ) * vRoad.y
      + ( sn( vec2( vLane.y * 0.045, vRoad.z + floor( vLane.x ) * 7.0 ) ) - 0.5 ) * 0.3;
  }
  /** 1 in the middle of the two wheel tracks of a lane, 0 between and beside them. */
  float wheelTracks( float m, float width ) {
    float a = ( m - 0.76 ) / width, b = ( m + 0.76 ) / width;
    return min( 1.0, exp( - a * a ) + exp( - b * b ) );
  }
  /** A thin line at distance d, w wide, softened to the pixel p; keeps its weight when it gets thinner than one. */
  float thin( float d, float w, float p ) {
    return ( 1.0 - smoothstep( w * 0.5, w * 0.5 + max( p, 0.006 ), abs( d ) ) ) * clamp( w / max( p, 0.001 ), 0.0, 1.0 );
  }`;

/** For asphalt. Changes `c`; leaves `worn` (polish 0..1) and `fresh` (bitumen on top 0..1) for the shine. */
export const WEAR_ASPHALT = /* glsl */ `
  float worn = 0.0, fresh = 0.0;
  if ( vRoad.x > 0.5 ) {
    float age = vWear.y, mouth = vWear.z, along = vLane.y, side = vLane.x * vRoad.y, px = max( fwidth( vXZ.x ), fwidth( vXZ.y ) );
    float whole = vRoad.x * vRoad.y;
    float inner = smoothstep( 1.0, 5.0, min( along, vRoad.w - along ) ) * step( 0.1, side ) * step( side, whole - 0.1 );
    float m = laneMetres();
    // age: bitumen black when new, bare grey stone when old; never even
    float slow = sn( vXZ * 0.045 + 3.0 ) * 0.6 + sn( vXZ * 0.13 + 11.0 ) * 0.4;
    float old = clamp( age + ( slow - 0.5 ) * 0.36, 0.0, 1.0 );
    c *= mix( 0.7, 1.24, old );
    c = mix( c, vec3( sLum( c ) ) * vec3( 1.03, 1.0, 0.95 ), 0.6 * old );
    // coarse stones stand out of old asphalt: the same picture at another size also hides its repeat
    vec3 rough = texture( uKitC, vec3( vXZ.yx * 0.171 + 0.37, S_LAYER[ vKind ] ) ).rgb / uKitMean[ int( S_LAYER[ vKind ] + 0.5 ) ];
    c *= mix( 1.0, sLum( rough ), 0.18 + 0.22 * old );
    // sections laid in different years meet at a straight cut
    float part = along / ( 62.0 + vRoad.z * 0.22 ) + vRoad.z * 0.13, cut = floor( part );
    float tone = sh( vec2( cut, vRoad.z ) ) - 0.5;
    c *= 1.0 + inner * tone * 0.24;
    c *= 1.0 - inner * 0.45 * thin( ( part - cut ) * ( 62.0 + vRoad.z * 0.22 ), 0.05, px );
    // the joint between the lanes, sealed with bitumen here and there
    float seamAt = vRoad.x < 1.5 ? 9.0 : ( vLane.x - clamp( floor( vLane.x + 0.5 ), 1.0, vRoad.x - 1.0 ) ) * vRoad.y;
    seamAt += 0.16 + 0.05 * ( sn( vec2( along * 0.7, 2.0 ) ) - 0.5 );
    c *= 1.0 - inner * smoothstep( 0.35, 0.6, sn( vec2( along * 0.09, vRoad.z ) ) ) * smoothstep( 0.2, 0.6, age ) * 0.42 * thin( seamAt, 0.04, px );
    // repairs: a patch in one lane, or a trench across the whole street. Straight cuts, a sealed edge, younger asphalt inside
    float cell = floor( along / 19.0 ), q = sh( vec2( cell, vRoad.z ) ), r = sh( vec2( cell + 0.5, vRoad.z + 1.0 ) );
    float y = along - cell * 19.0, lm = fract( vLane.x ) * vRoad.y;
    vec2 e = vec2( - 1.0 );
    if ( q < 0.02 + 0.34 * age * age && floor( vLane.x ) == floor( vRoad.x * fract( r * 13.7 ) ) ) { // edges in metres inwards, along and across
      float from = 2.0 + 6.0 * r, len = 1.2 + 5.5 * fract( r * 7.3 ), l0 = r < 0.5 ? 0.12 : 0.45 * vRoad.y, l1 = r < 0.5 ? vRoad.y * 0.62 : vRoad.y - 0.15;
      e = vec2( min( y - from, from + len - y ), min( lm - l0, l1 - lm ) );
    }
    float trench = sh( vec2( floor( along / 47.0 ), vRoad.z + 31.0 ) );
    if ( trench < 0.55 * age ) {
      float at = along - floor( along / 47.0 ) * 47.0 - 8.0 - 50.0 * trench;
      vec2 t = vec2( min( at, 0.7 + 0.9 * fract( trench * 31.0 ) - at ), min( side, whole - side ) );
      if ( min( t.x, t.y ) > - 0.04 ) { e = t; r = fract( trench * 57.0 ); }
    }
    float edge = min( e.x, e.y ) + ( sn( vXZ * 3.0 ) - 0.5 ) * 0.03;
    float inside = smoothstep( 0.0, max( px, 0.01 ), edge ) * inner;
    float stone = sn( vXZ * 46.0 ) - 0.5;
    c *= mix( 1.0, ( 0.76 + 0.18 * r ) * ( 1.0 + 0.3 * stone * clamp( 0.02 / max( px, 0.001 ), 0.0, 1.0 ) ), inside );
    float seal = thin( edge, 0.07, px ) * inner;
    c *= 1.0 - 0.42 * seal;
    // cracks filled with bitumen: snakes along the lane and across it, only in old asphalt
    float tired = smoothstep( 0.5, 0.85, old ) * inner * ( 1.0 - inside );
    float run = smoothstep( 0.56, 0.66, sn( vec2( along * 0.035, vRoad.z + 50.0 ) ) );
    float snake = side - whole * ( 0.25 + 0.5 * sh( vec2( vRoad.z, 8.0 ) ) ) - ( sn( vec2( along * 0.22, 5.0 ) ) - 0.5 ) * 1.5 - ( sn( vec2( along * 1.7, 9.0 ) ) - 0.5 ) * 0.24;
    float row = floor( along / 13.0 ), over = along - row * 13.0 - 3.0 - 7.0 * sh( vec2( row, vRoad.z + 3.0 ) ) - ( sn( vec2( side * 0.6, row ) ) - 0.5 ) * 1.3 - ( sn( vec2( side * 3.1, row + 4.0 ) ) - 0.5 ) * 0.22;
    float reach = step( sh( vec2( row, vRoad.z + 9.0 ) ), 0.42 ) * smoothstep( 0.3, 0.4, sn( vec2( side * 0.45, row * 3.0 ) ) );
    float crack = tired * max( run * thin( snake, 0.035, px ), reach * thin( over, 0.03, px ) );
    c *= 1.0 - 0.55 * crack;
    // wheel tracks: polished and darkened by rubber, wider and darker where cars brake and turn
    float grain = 0.72 + 0.56 * sn( vec2( side * 2.6, along * 0.16 ) );
    float track = wheelTracks( m, 0.3 + 0.1 * mouth ) * vWear.x * ( 1.0 - 0.25 * inside );
    worn = track;
    c *= 1.0 + vWear.x * 0.1 - track * grain * ( 0.33 + 0.1 * mouth + 0.06 * old );
    // oil and drips in the middle of the lane, most where cars wait
    float drip = exp( - m * m / 0.05 ) * vWear.x * ( 0.15 + 0.85 * mouth );
    c *= 1.0 - drip * ( 0.03 + 0.3 * smoothstep( 0.45, 0.8, sn( vXZ * 2.3 ) * 0.6 + sn( vXZ * 7.0 ) * 0.4 ) );
    // hardly driven: dust and grit beside the lanes and between them
    float rim = 1.0 - smoothstep( 0.0, 0.7, min( side, whole - side ) );
    c = mix( c, vec3( 0.13, 0.122, 0.105 ), 0.3 * rim * ( 0.4 + 0.6 * sn( vXZ * 1.9 ) ) );
    fresh = max( max( seal, crack ), inside * 0.35 );
  }`;

/** For paint. `share` = how much of the paint is left, before the picture of the mark. */
export const WEAR_PAINT = /* glsl */ `
  float share = vMask.y;
  if ( vRoad.x > 0.5 ) {
    float even = 0.5 + 0.5 * ( 1.0 - vWear.x ), m = laneMetres();
    // vWear.x is the share lost in the middle of a track. Between tracks a busy street's paint is fresh, a quiet one's evenly tired
    float lost = 1.0 - ( 0.95 - 0.09 * even ) * ( 1.0 + 0.25 * ( vMask.y - 0.8 ) );
    float track = wheelTracks( m, 0.36 ) * ( 0.9 + 0.25 * sn( vec2( vLane.x * 9.0, vLane.y * 0.8 ) ) );
    lost = 1.0 - ( 1.0 - lost ) * ( 1.0 - min( 0.8, vWear.x * track ) );
    // where cars turn and brake, everything goes sooner
    lost = 1.0 - ( 1.0 - lost ) * ( 1.0 - 0.15 * vWear.z );
    // paint goes from the tips of the stones first, and in flakes
    float px = max( fwidth( vXZ.x ), fwidth( vXZ.y ) );
    // (every size turned another way, or one sees the squares of the noise)
    float stone = sn( mat2( 0.8, 0.6, - 0.6, 0.8 ) * vXZ * 97.0 ) * 0.34 + sn( mat2( 0.28, 0.96, - 0.96, 0.28 ) * vXZ * 53.0 + 5.0 ) * 0.3
      + sn( mat2( 0.6, - 0.8, 0.8, 0.6 ) * vXZ * 27.0 + 2.0 ) * 0.2 + sn( mat2( 0.96, 0.28, - 0.28, 0.96 ) * vXZ * 6.0 + 9.0 ) * 0.16;
    stone = clamp( ( stone - 0.5 ) * 2.0 + 0.5, 0.0, 1.0 );
    float speck = smoothstep( - 0.22, 0.22, stone - lost );
    share = mix( 1.0 - lost, speck, 0.7 * ( 1.0 - smoothstep( 0.006, 0.03, px ) ) );
    // rubber and dirt on what is left
    diffuseColor.rgb *= 1.0 - 0.5 * vWear.x * track;
  }`;
