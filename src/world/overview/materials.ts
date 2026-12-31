// Surfaces of the far view. The photos get exactly the treatment of the detailed ground
// (`makePhotoMaterial` in surfaces.ts); everything here also closes in haze towards the end of
// the far view, so that no edge of the data shows.
import * as THREE from 'three';
import { LAND, edgeUniforms } from '../look';
import { LEAF_YEAR } from '../autumn';
import { isOn } from '../../core/switches';
import { CALM_BLOCKS } from '../house-families';
import { LAMP_NOW, dark } from '../night/dark';
import { LAND_END, drawLand } from './land';
import { HORIZON } from '../weather/horizon';
import { ROOF_PARS, WORLD_NORMAL, valuesOf, type RoofPhoto } from '../photo-roofs';
import { leaf, winter } from '../season';
import { TREES_RISE } from './rules';
import { SURFACE_LOOK, detailTexture, makePhotoMaterial, surfaceClock } from '../surfaces';

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Shared by all far materials: metres at which the haze is closed. */
export const farEnd = { value: 2600 };
/** Land to the horizon (land.ts): the far view does not end in haze before it. */
export const TO_HORIZON = isOn('farLand');
const closed = TO_HORIZON ? { value: LAND_END } : farEnd;
/**
 * The camera sees 5.5 km. Beyond three quarters of that the depth of the skyline is pressed together, so
 * that all of it lies before the limit, in the right order; the camera and everything else stay as they are.
 */
const WITHIN_SIGHT = `
float skyLimit = 0.98 * projectionMatrix[ 3 ][ 2 ] / ( projectionMatrix[ 2 ][ 2 ] + 1.0 ); // a little less: the division is not exact
float skyKnee = 0.75 * skyLimit;
if ( gl_Position.w > skyKnee ) {
  float skyDepth = skyLimit - ( skyLimit - skyKnee ) * exp( ( skyKnee - gl_Position.w ) / ( skyLimit - skyKnee ) );
  gl_Position.z = ( projectionMatrix[ 3 ][ 2 ] / skyDepth - projectionMatrix[ 2 ][ 2 ] ) * gl_Position.w;
}`;
/** Share of the haze beyond the far view that is left out for the skyline: true to nature nothing would be left of the centre seen from the south. */
const SKYLINE_CLEAR = 0.65;
/** Metres at which tree shapes have shrunk to nothing. */
export const treeEnd = { value: 800 };

/** After the usual haze: the rest of the way to the colour the sky has right on the horizon (look.ts). */
function closeHaze(s: Shader, rim = false): void {
  s.uniforms.uFarEnd = closed;
  Object.assign(s.uniforms, edgeUniforms);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform float uFarEnd;${HORIZON}`)
    .replace(
      '#include <fog_fragment>',
      `#include <fog_fragment>
      #ifdef USE_FOG
        if ( fogDensity > 0.0 ) gl_FragColor.rgb = mix( gl_FragColor.rgb, horizonHaze( fogColor, hazeSunTint, hazeToSun ) * lowRed( uEdgeRed, hazeToSun ), ${rim ? 'max( landRim( vGroundXZ ), smoothstep( 0.5, 0.96, length( vFogDir.xz ) / uFarEnd ) )' : 'smoothstep( 0.5, 0.96, length( vFogDir.xz ) / uFarEnd )'} );
      #endif`,
    );
}

/** `vGroundXZ` = world position on the map, for the drawn-in irregularities. */
function mapPosition(s: Shader): void {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundXZ = position.xz;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;\nuniform sampler2D uDetail;\nuniform float uClock;');
  s.uniforms.uDetail = { value: detailTexture() };
  s.uniforms.uClock = surfaceClock;
}

function finish(m: THREE.MeshStandardMaterial, name: string, hook: (s: Shader) => void, rim = false): THREE.MeshStandardMaterial {
  m.name = name;
  m.onBeforeCompile = (s) => {
    hook(s);
    closeHaze(s, rim);
  };
  m.customProgramCacheKey = () => name;
  return m;
}

export function farGround(photo: THREE.Texture): THREE.MeshStandardMaterial {
  const m = makePhotoMaterial(photo, { detail: true });
  const own = m.onBeforeCompile;
  return finish(m, 'far-ground', (s) => own.call(m, s, undefined as unknown as THREE.WebGLRenderer));
}

/**
 * Lit windows of the far houses, worked out from the place on the wall: a third of them is lit, in the warm colours of
 * living rooms and now and then a cool one; a few go on or off in the course of minutes. Farther off than a window is
 * wide in the picture, the wall gets their average, so that nothing flickers.
 */
const WINDOWS = /* glsl */ `
if ( uDark > 0.0 && vWall.w > 0.5 ) {
  vec2 at = vWallAt / vec2( 2.7, 3.2 ), wide = max( fwidth( at ), vec2( 1e-4 ) );
  vec2 cell = floor( at ), off = abs( fract( at ) - vec2( 0.5, 0.53 ) );
  float own = windowDice( cell + vWall.z ), other = windowDice( cell * 1.7 + vWall.z + 5.3 );
  float home = windowDice( vec2( floor( cell.x / 3.0 ), cell.y ) + vWall.z * 2.3 ); // rooms of one flat go together
  float lit = step( mix( own, home, 0.55 ), 0.4 );
  if ( other > 0.93 ) lit = step( 0.5, fract( uClock / 240.0 + own * 7.0 ) );
  vec2 pane = clamp( ( vec2( 0.23, 0.25 ) - off ) / wide + 0.5, 0.0, 1.0 );
  float far = smoothstep( 0.45, 1.1, max( wide.x, wide.y ) );
  float shine = mix( lit * pane.x * pane.y * ( 0.45 + 0.9 * other ), 0.08, far ) * lampNow( uDark, mix( own, 0.4, far ) );
  vec3 tint = other < 0.12 ? vec3( 0.62, 0.8, 1.0 ) : mix( vec3( 1.0, 0.5, 0.17 ), vec3( 1.0, 0.76, 0.45 ), own );
  totalEmissiveRadiance += mix( tint, vec3( 1.0, 0.66, 0.34 ), far ) * shine * 0.85;
}`;
/** By day the same windows are dark panes, and no roof has one colour from end to end; farther off than a window is wide the wall gets their average. */
const BY_DAY = /* glsl */ `
if ( vWall.w > 0.5 ) {
  vec2 at = vWallAt / vec2( 2.7, 3.2 ), wide = max( fwidth( at ), vec2( 1e-4 ) );
  vec2 pane = clamp( ( vec2( 0.23, 0.25 ) - abs( fract( at ) - vec2( 0.5, 0.53 ) ) ) / wide + 0.5, 0.0, 1.0 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.03, 0.035, 0.04 ), 0.8 * mix( pane.x * pane.y, 0.23, smoothstep( 0.45, 1.1, max( wide.x, wide.y ) ) ) );
} else {
  vec2 at = vRoofAt * 0.4, wide = fwidth( at );
  float patch1 = windowDice( floor( vRoofAt / 7.0 ) ), worn = windowDice( floor( at ) );
  diffuseColor.rgb *= 0.86 + 0.2 * patch1 * ( 1.0 - smoothstep( 1.0, 4.0, wide.x + wide.y ) ) + 0.14 * worn * ( 1.0 - smoothstep( 0.3, 1.0, wide.x + wide.y ) );
}`;
const wallDark = { get value() { return dark.value; } };

/** Houses: roof and wall colours come as sRGB with the corners. `photo` (switch `photoRoofs`): seen from above the roofs show it. */
export function farBlocks(photo?: RoofPhoto): THREE.MeshStandardMaterial {
  return finish(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }), 'far-blocks', (s) => {
    s.uniforms.uDark = wallDark;
    s.uniforms.uClock = surfaceClock;
    // x, y along the wall; z = a number of its own for every wall, w = 1 on walls
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWallAt; varying vec2 vRoofAt; flat varying vec4 vWall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoofAt = position.xz;\nvWallAt = vec2( dot( position.xz, vec2( - normal.z, normal.x ) ), position.y );\nvWall = vec4( 0.0, 0.0, floor( dot( position.xz, normal.xz ) ) * 0.37, step( abs( normal.y ), 0.3 ) );');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vWallAt; varying vec2 vRoofAt; flat varying vec4 vWall; uniform float uDark; uniform float uClock;\nfloat windowDice( vec2 p ) { vec3 q = fract( p.xyx * vec3( 0.1031, 0.103, 0.0973 ) ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }\n${LAMP_NOW}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${WINDOWS}`);
    if (TO_HORIZON) s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${BY_DAY}`);
    if (photo) {
      Object.assign(s.uniforms, valuesOf(photo));
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vHigh;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHigh = position.y;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vHigh;${ROOF_PARS}`)
        .replace('#include <emissivemap_fragment>', `if ( vWall.w < 0.5 ) {
          vec4 fromAir = roofFromAir( vec3( 1.0 ), vec3( 1.0 ), vec3( vRoofAt.x, vHigh, vRoofAt.y ), ${WORLD_NORMAL} );
          diffuseColor.rgb = mix( diffuseColor.rgb, fromAir.rgb, fromAir.a );
        }\n#include <emissivemap_fragment>`);
    }
    s.vertexShader = s.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>\n${isOn('houseFamilies') ? CALM_BLOCKS : ''}vColor.rgb = pow( vColor.rgb, vec3( 2.2 ) ) * ( normal.y > 0.5 ? 0.74 : 0.9 );`);
  });
}

/**
 * Tall buildings beyond the far view: they stand out faintly where everything lower has gone in haze. They take over while the far view's own blocks fade.
 */
export function skylineMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, flatShading: true });
  m.name = 'skyline';
  m.onBeforeCompile = (s) => {
    s.uniforms.uFarEnd = farEnd;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFarEnd;\nattribute vec2 aMid;\nattribute float aTone;\nvarying float vTone;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = aTone;\nif ( distance( aMid, cameraPosition.xz ) < 0.62 * uFarEnd ) transformed = vec3( 0.0, -1e4, 0.0 );')
      .replace('#include <project_vertex>', `#include <project_vertex>\n${WITHIN_SIGHT}`)
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n#ifdef USE_FOG\nfloat skyFar = max( 1.0, length( vFogDir ) );\nvFogDir *= mix( skyFar, min( skyFar, uFarEnd ), SKYLINE_CLEAR ) / skyFar;\n#endif'.replace('SKYLINE_CLEAR', SKYLINE_CLEAR.toFixed(2)));
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTone;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTone * vec3( 1.0, 0.94, 0.86 );');
  };
  m.customProgramCacheKey = () => m.name;
  return m;
}

/**
 * Metres from the camera within which these crowns are not shown, and from where they have their full size: only what
 * would stand in his face goes. They are plain seen close, but a tile whose detailed trees are late has no others.
 */
export const TREES_FROM = { none: 25, full: 60 };

export function farTrees(): THREE.MeshStandardMaterial {
  return finish(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), 'far-trees', (s) => {
    s.uniforms.uTreeEnd = treeEnd;
    s.uniforms.uWinter = winter;
    s.uniforms.uYear = leaf;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTreeEnd;\nconst float FAR_KINDS[12] = float[12](0.0, 0.0, 0.0, 1.0, 1.0, 2.0, 2.0, 3.0, 4.0, 4.0, 5.0, 6.0);\nvarying float vOwn; varying float vCrown; varying vec3 vCrownAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrown = position.y; vOwn = FAR_KINDS[ int( 12.0 * fract( dot( instanceMatrix[ 3 ].xz, vec2( 0.0731, 0.1117 ) ) ) ) ] + 0.98 * fract( dot( instanceMatrix[ 3 ].xz, vec2( 0.137, 0.291 ) ) ); vCrownAt = position + instanceMatrix[ 3 ].xyz * 7.31;\ntransformed *= 1.0 - smoothstep( uTreeEnd - min( RISE, SHARE * uTreeEnd ), uTreeEnd, distance( instanceMatrix[ 3 ].xz, cameraPosition.xz ) );\ntransformed *= smoothstep( NEAR_NONE, NEAR_FULL, distance( instanceMatrix[ 3 ].xyz, cameraPosition ) );'.replace('RISE', TREES_RISE.metres.toFixed(1)).replace('SHARE', TREES_RISE.share.toFixed(2)).replace('NEAR_NONE', TREES_FROM.none.toFixed(1)).replace('NEAR_FULL', TREES_FROM.full.toFixed(1)));
    // the lower crown lies in its own shade
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uWinter; uniform vec3 uYear; varying float vOwn; varying float vCrown; varying vec3 vCrownAt; ${LEAF_YEAR}`).replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= mix( 0.35, 1.1, smoothstep( 0.05, 0.85, vCrown ) );
        if ( uWinter < 0.5 ) diffuseColor.rgb = leafYear( diffuseColor.rgb, vOwn, 0.2 + vCrown, uYear );
        if ( uWinter > 0.5 ) { // bare: grey-brown twigs with gaps, wider ones towards the outline
          vec3 q = fract( floor( vCrownAt * 6.0 ) * vec3( 0.1031, 0.103, 0.0973 ) );
          q += dot( q, q.yzx + 33.33 );
          vec3 face = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
          if ( fract( ( q.x + q.y ) * q.z ) > 0.3 + 0.55 * abs( dot( face, normalize( vViewPosition ) ) ) ) discard;
          float l = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
          diffuseColor.rgb = vec3( 1.12, 0.94, 0.84 ) * ( 0.03 + 0.45 * l );
        }`)
      // leaves do not mirror the sky: without this the crowns turn grey
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= 0.15; material.specularColorBlended *= 0.15; material.specularF90 = 0.1;');
  });
}

/** Same water as the class "water" of the detailed ground at some distance. */
export function farWater(): THREE.MeshStandardMaterial {
  const w = SURFACE_LOOK.water;
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(...w.colour), roughness: 0.05, metalness: 0 });
  return finish(m, 'far-water', (s) => {
    mapPosition(s);
    s.fragmentShader = s.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      vec2 ripple = ( texture2D( uDetail, vGroundXZ * 0.045 + uClock * vec2( 0.006, 0.004 ) ).gb + texture2D( uDetail, vGroundXZ * 0.083 - uClock * vec2( 0.005, 0.007 ) ).gb - 1.0 ) * 0.07 * ( 1.0 - smoothstep( 30.0, 160.0, length( vViewPosition ) ) );
      normal = normalize( normal + mat3( viewMatrix ) * vec3( -ripple.x, 0.0, -ripple.y ) );`,
    );
  });
}

/** Land beyond the data, and below tiles that are still on their way. */
export function farLand(): THREE.MeshStandardMaterial {
  if (TO_HORIZON) {
    return finish(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), 'far-land', (s) => {
      mapPosition(s);
      drawLand(s);
      s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${WITHIN_SIGHT}`);
    }, true);
  }
  return finish(new THREE.MeshStandardMaterial({ color: LAND, roughness: 1, metalness: 0 }), 'far-land', (s) => {
    mapPosition(s);
    s.fragmentShader = s.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      diffuseColor.rgb *= 0.55 + 0.5 * texture2D( uDetail, vGroundXZ / 2900.0 ).r + 0.4 * texture2D( uDetail, vGroundXZ / 1100.0 ).a;`,
    );
  });
}
