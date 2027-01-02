// Real streets: raised pavements with kerbs and gutters, carriageways, paths with soft edges,
// road markings, tram and railway track beds (tools/bake/roads_geom.py, formats and
// how the game uses them in docs/contracts/world.md).
//
// All surface kinds of a 125 m chunk are ONE mesh with one shader: every vertex carries its kind,
// and the shader takes colour, texture layer and shine from the table LOOKS. The colour is tinted
// by the aerial photo the way surfaces.ts tints the ground, so street and ground match where they
// meet. Towards the end of the range the street turns into the plain photo; past it the chunk is
// not drawn, and the terrain triangles that were left out under it come back (`plug`).
//
// Light and shadows come from look.ts. Physics gets `collision.bin` through World.
import * as THREE from 'three';
import { isOn } from '../core/switches';
import { townOf, type TownMap } from './town';
import { digging } from './tree-pits';
import { lowerStreets, settleStreets, type BridgeEdit } from './bridges';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { dataUrl } from '../core/base';
import type { AreaShape, PointObject, RailLine, RoadLine, StreetEdges, WaterShape } from '../core/types';
import { varietyPars } from './ground-variety';
import { layArrows, loadArrows, rowsOf, type ArrowData } from './lane-arrows';
import { stripPaths, type Bare } from './mend/ground';
import { LAYER_DETAIL } from './look';
import { pushTo } from './lines';
import { LyingOn } from './lying-on';
import { geometryOf, still } from './meshes';
import { kerbstones } from './kerbstones';
import { ALONG_KERBS, Courses, coursesOf } from './laying';
import { cutGeometry, type Outline } from './openings';
import { WINTER_GREEN, lawn } from './season';
import { PAVING, PAVING_PARS, Quiet, SLABS, STONES, WORKED } from './paving';
import { meetPavements, seams, type Surface } from './seams';
import { isCleared } from './clearings';
import { isDriven } from './drives/driven';
import { crossVerges } from './drives/crossing';
import { driveMeshes, pavedDrives } from './drives/mesh';
import { lowered, type Drive } from './drives/plan';
import type { LaidAt } from './ground-picture';
import type { EvenKerbs } from './kerb-line';
import { GARDEN_PATH, gardenGround } from './dressing/gardens/ground';
import { refine } from './street-refine';
import { driveways, layDriveways } from './driveways';
import { promenadeIn } from './canal-street/tile';
import { bankStands, guideStones, keepStands, paveStands, standsOf } from './stops';
import type { Levels } from './levels';
import { StreetCover, coverOf } from './street-cover';
import { FLOOR_GLSL, floorKinds } from './stations/benrath/floor-look';
import { atOnce, breathe as pause, paced, type Steps } from './tiles/pace';
import { readModel, resting } from './give-up';
import { ownersOf, readLines, type MarkOwner, type MarkShape } from './street-wear/marks';
import { StreetWear, paintLoss, type Way } from './street-wear/rule';
import { WEAR_ASPHALT, WEAR_PAINT, WEAR_PARS, WEAR_VERTEX, WEAR_VERTEX_PARS } from './street-wear/shader';
import { warmUp } from './night/dark';
import { nowhere } from './weather/warm';
import { dressing, dressTracks, Fittings, growOn, sinkGround, TRACK_KINDS, trackGlsl, type Near } from './tracks';
import { DELIGHT_FN, SURFACE_LOOK, detailTexture, loadStack, type GroundKit, type SurfaceClass } from './surfaces';
import { knownBanks } from './mend/known-paving';
import type { FirmEdge } from './railed-edge';
import { clearCyclePaths, hasCyclePaths, layCyclePaths } from './cycle-paths/lay';
import { CYCLE_LOOK } from './cycle-paths/look';

export interface Look {
  /** Layer of the ground kit that gives the structure; null = plain colour. */
  tex: string | null;
  /** Real size of one texture tile. */
  metres: number;
  /** Mean colour in linear light. */
  colour: [number, number, number];
  /** How far the photo may move the brightness (`lo`..`hi` times `colour`) and how much of its tint shows. */
  lo: number;
  hi: number;
  hue: number;
  bump: number;
  shine: number;
  /** Where surfaces overlap by some centimetres, the higher order wins. */
  order: number;
  /** Blur of the photo that tints it (texture level): 3.4 = 2.6 m, 5 = 8 m. */
  blur: number;
  /** Distance of joints along the piece, metres. */
  joint?: number;
  metal?: number;
}

/** A carriageway or pavement: the photo shows cars, shadows and paint there, so it may tint only a little. */
const hard = (tex: string, metres: number, colour: [number, number, number], more: Partial<Look> = {}): Look => ({
  tex, metres, colour, lo: 0.88, hi: 1.22, hue: 0.12, bump: 0.8, shine: 0.3, order: 1, blur: 5, ...more,
});
/** The same surface as a ground class of surfaces.ts, colour and tint included. */
const like = (cls: SurfaceClass, more: Partial<Look> = {}): Look => {
  const s = SURFACE_LOOK[cls];
  return { tex: s.layer!, metres: 2, colour: s.colour, lo: s.lo, hi: s.hi, hue: s.hue, bump: s.bump, shine: s.shine, order: 1, blur: 3.4, ...more };
};

const SETT_GREY: [number, number, number] = [0.17, 0.165, 0.155];
const CONCRETE: [number, number, number] = [0.27, 0.26, 0.24];

/** Every kind in roads.glb. The order is the number stored in the vertices. */
const LOOKS: Record<string, Look> = {
  road_asphalt: hard('asphalt_patched', 2.2, [0.095, 0.095, 0.096]),
  road_asphalt_quiet: hard('asphalt', 2, [0.115, 0.113, 0.11]),
  road_paving: hard('blocks', 1.8, [0.24, 0.225, 0.205]),
  road_concrete: hard('asphalt_new', 2.1, CONCRETE),
  road_sett: hard('sett', 2, SETT_GREY, { bump: 1.1 }),
  road_gravel: like('gravel'),
  road_earth: like('soil'),
  gutter_sett: hard('sett', 1.3, [0.15, 0.147, 0.14], { order: 2, bump: 1.1 }),
  gutter_concrete: hard('asphalt_new', 2.1, [0.25, 0.243, 0.225], { order: 2, joint: 0.5 }),
  kerb: hard('asphalt_new', 2.1, [0.31, 0.305, 0.29], { order: 3, joint: 1 }),
  pave_blocks: hard('paved', 1.35, [0.225, 0.215, 0.2]),
  pave_slabs: hard('paved', 1.8, [0.265, 0.255, 0.235]),
  // cycle paths in pavements and the line of lanes on the carriageway (cycle-paths/): laid in at load time, only with the switch `cyclePaths`
  cycle_asphalt: hard('asphalt_new', 2.1, [0.135, 0.067, 0.055], { hue: 0.03, lo: 0.92, hi: 1.08 }),
  cycle_paving: hard('asphalt_new', 2.1, [0.126, 0.079, 0.064], { hue: 0.03, lo: 0.92, hi: 1.08, bump: 0.4 }),
  cycle_grey: hard('asphalt_new', 2.1, [0.13, 0.127, 0.122], { hue: 0.03, lo: 0.92, hi: 1.08 }),
  cycle_tar: hard('asphalt_new', 2.1, [0.022, 0.022, 0.022], { hue: 0, lo: 1, hi: 1 }),
  cycle_line: hard('asphalt_new', 2.1, [0.5, 0.49, 0.46], { hue: 0, lo: 0.95, hi: 1.05 }),
  // the photo is grey beside a road: less of its tint than on an open lawn
  verge_grass: like('lawn', { hue: 0.3, hi: 1.4 }),
  bank_grass: like('lawn', { hue: 0.3, hi: 1.4 }),
  bank_paved: hard('paved', 1.35, [0.235, 0.225, 0.208]),
  drive_asphalt: hard('asphalt_new', 2.1, [0.105, 0.104, 0.102]),
  drive_concrete: hard('asphalt_new', 2.1, CONCRETE),
  drive_paving: hard('herringbone', 2, [0.22, 0.2, 0.18]),
  drive_sett: hard('sett', 2, SETT_GREY, { bump: 1.1 }),
  drive_gravel: like('gravel'),
  path_paving: hard('herringbone', 2, [0.22, 0.205, 0.185]),
  path_asphalt: hard('asphalt_new', 2.1, [0.105, 0.104, 0.1]),
  path_concrete: hard('asphalt_new', 2.1, CONCRETE),
  path_sett: hard('sett', 2, SETT_GREY, { bump: 1.1 }),
  path_gravel: like('gravel'),
  path_earth: like('soil'),
  tram_bed: hard('sett', 1.6, [0.15, 0.147, 0.14], { bump: 1.1 }),
  ballast: like('ballast', { metres: 1.6 }),
  rail: { tex: null, metres: 1, colour: [0.15, 0.128, 0.107], lo: 1, hi: 1, hue: 0, bump: 0, shine: 0.8, order: 3, blur: 5, metal: 0.6 },
  tram_rail: { tex: null, metres: 1, colour: [0.159, 0.144, 0.127], lo: 1, hi: 1, hue: 0, bump: 0, shine: 0.8, order: 3, blur: 5, metal: 0.5 },
  sleeper: { tex: null, metres: 1, colour: [0.266, 0.254, 0.227], lo: 1, hi: 1, hue: 0, bump: 0, shine: 0.3, order: 2, blur: 5 },
  // u = metres from the left edge of the lanes, a lane counted as 3.75 m; second mask value = number of lanes (tools/bake/motorway/)
  road_motorway: hard('asphalt', 2.4, [0.112, 0.112, 0.113], { hue: 0.05, lo: 0.94, hi: 1.08 }),
  // only with the switch `realPavements`
  worn_earth: like('soil', { colour: [0.078, 0.071, 0.058], lo: 0.9, hi: 1.1, hue: 0 }),
  // where people wait for a bus (stops.ts)
  pave_stand: hard('paved', 1.8, [0.265, 0.255, 0.235]),
  // … and where the map gives the platform a paving of its own, in grey and pale fields
  pave_check: hard('asphalt_new', 2.1, [0.2, 0.193, 0.18]),
  pave_drive: hard('asphalt_new', 2.1, [0.15, 0.143, 0.13]),
  // the paving of yards (LAID_STONES in paving.ts) where it goes up to a pavement
  yard_paving: hard('asphalt_new', 2.1, [0.205, 0.199, 0.187], { order: 2, bump: 0.4 }),
  // white slabs with ribs for blind people, at stops (stops.ts)
  guide_slabs: hard('asphalt_new', 2.1, [0.42, 0.41, 0.385], { bump: 0.4 }),
  // drives with stones of their own (drives/mesh.ts)
  drive_clinker: hard('asphalt_new', 2.1, [0.185, 0.103, 0.075], { order: 2, bump: 0.4 }),
  drive_dark: hard('asphalt_new', 2.1, [0.098, 0.098, 0.1], { order: 2, bump: 0.4 }),
  ...floorKinds(hard),
  // the rows round the pits of trees, and grates in the pedestrian zone (tree-pits.ts)
  pit_sett: hard('sett', 1.2, [0.27, 0.265, 0.245], { order: 2, bump: 1.1 }),
  iron: { tex: null, metres: 1, colour: [0.045, 0.042, 0.04], lo: 1, hi: 1, hue: 0, bump: 0, shine: 0.5, order: 3, blur: 5, metal: 0.3 },
};
/** Tracks with their real shape (switch `trackBed`, src/world/tracks/): kinds of their own, behind the others. */
const TRACK_BED = isOn('trackBed');
if (TRACK_BED) Object.assign(LOOKS, TRACK_KINDS satisfies Record<string, Look>);
const KINDS = Object.keys(LOOKS);
/** Kinds that are grass and follow the year. */
const GRASSY = ['verge_grass', 'bank_grass'];
const TRACKS = TRACK_BED ? trackGlsl((kind) => KINDS.indexOf(kind)) : { pars: '', surface: '', steel: '' };
const BALLAST = KINDS.indexOf('ballast');
const CYCLE = [KINDS.indexOf('cycle_asphalt'), KINDS.indexOf('cycle_paving'), KINDS.indexOf('cycle_grey'), KINDS.indexOf('cycle_tar')] as const;

/** Layers of public/textures/streets/marks.webp (tools/assets/street_marks.py); the last one is no layer, but the line in yellow. */
const MARKS = ['line', 'area', 'bicycle', 'thirty', 'arrow_left', 'arrow_right', 'arrow_straight', 'arrow_straightright', 'line_yellow'];
/**
 * Place in the picture for a mark. Lines and areas repeat; a symbol lies once, its uv running from its left foot (0, 0) to its
 * right head (1, 1) in the direction of travel. The pictures begin at their upper edge, so a symbol's v is turned over: without
 * that every arrow points against the traffic.
 */
export const MARK_UV = 'mark == 0 ? vUvM * vec2( 1.0, 0.25 ) : mark == 1 ? vUvM * 0.5 : vec2( vUvM.x, 1.0 - vUvM.y )';
const PAINT = 'vec3( 0.50, 0.495, 0.46 )';

const CHUNK = 125;
const PER = 4;
/** Road marks move with a kerb by so much at most, metres. */
const PAINT_MOVES = 0.2;
/** The baked gutter below the stones of the new one, metres. */
const GUTTER_BED = 0.006;
/** Deeper than the terrain ever pokes through the streets (10 cm, by the brook). */
const BED_DEPTH = 0.15;
/** The street starts to turn into the photo at this share of the range. */
const FADE_FROM = 0.62;

const f1 = (v: number[]): string => v.map((x) => x.toFixed(4)).join(', ');
const NOISE = /* glsl */ `
float sh( vec2 p ) { return fract( sin( dot( p, vec2( 12.98, 78.23 ) ) ) * 43758.5 ); }
float sn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( sh( i ), sh( i + vec2( 1, 0 ) ), f.x ), mix( sh( i + vec2( 0, 1 ) ), sh( i + vec2( 1, 1 ) ), f.x ), f.y ); }`;

type StreetPart = 'solid' | 'edge' | 'mark';
/** The parts in the order in which they are drawn, streets before the ground: that saves shading the ground that lies hidden below them. */
const ORDER = [['solid', -1], ['edge', 1], ['mark', 2]] as const;

/** What the name of a surface in the files means; kind < 0 = nothing known. */
function kindOf(name: string): { part: StreetPart; kind: number } {
  if (name.startsWith('mark_')) return { part: 'mark', kind: MARKS.indexOf(name.slice(5)) };
  return { part: name.endsWith('_edge') ? 'edge' : 'solid', kind: KINDS.indexOf(name.replace('_edge', '')) };
}

/** For the shadow of kerbs. One of their own, so that its shader does not hang on which other meshes threw a shadow before. */
const SHADOW = new THREE.MeshDepthMaterial();

/** Draws that shadow once while the game loads: where a game begins without a kerb near by, its shader would be built while playing. */
function warmShadow(): THREE.Mesh {
  const m = warmUp(new THREE.Mesh(nowhere({ normal: 4 }), new THREE.MeshBasicMaterial()));
  m.name = 'once while loading';
  m.castShadow = true;
  m.customDepthMaterial = SHADOW;
  let [drawn, left] = [false, 600]; // pictures it waits for its shadow; there may be none
  m.onAfterShadow = () => void (drawn = true);
  m.onAfterRender = () => void ((drawn || --left < 0) && (m.visible = false));
  return m;
}

function partMesh(part: StreetPart, order: number, merged: THREE.BufferGeometry, material: THREE.Material, name: string): THREE.Mesh {
  // kerbs throw their small shadow in the nearest shadow band only
  const mesh = still(new THREE.Mesh(merged, material), name, part === 'solid' ? 'both' : 'receive');
  mesh.renderOrder = order;
  if (part === 'solid') mesh.customDepthMaterial = SHADOW;
  return mesh;
}

/** One material per part and tile (the photo differs); the shader program is shared per part. */
function makeMaterial(part: StreetPart, photo: THREE.Texture, rect: THREE.Vector3, kit: GroundKit, marks: THREE.DataArrayTexture, range: { value: number }): THREE.MeshStandardMaterial {
  const see = part !== 'solid';
  const m = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0, transparent: see, depthWrite: !see });
  m.name = `street-${part}`;
  m.userData.perTile = true; // goes with its tile (tiles/stream.ts)
  m.polygonOffset = true;
  m.polygonOffsetFactor = m.polygonOffsetUnits = part === 'mark' ? -4 : -1;
  const real = isOn('realPavements') && part !== 'mark';
  const L = KINDS.map((k) => (real && WORKED[k] ? { ...LOOKS[k]!, ...WORKED[k] } : LOOKS[k]!));
  const layer = L.map((l) => {
    if (!l.tex) return -1;
    const i = kit.layers.indexOf(l.tex);
    if (i < 0) throw new Error(`streets: ground texture "${l.tex}" is missing`);
    return i;
  });
  const n = L.length;
  const varies = isOn('groundVariety');
  const cycle = part === 'solid' && isOn('cyclePaths');
  /** What tone a kind takes: 1 = green, 2 = loose, 0 = laid. */
  const sort = KINDS.map((k) => (/_grass/.test(k) ? 1 : /_(gravel|earth)|ballast/.test(k) ? 2 : 0));
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uPhoto: { value: photo }, uRect: { value: rect }, uKitC: { value: kit.colour }, uKitN: { value: kit.normal },
      uKitMean: { value: kit.means }, uMarks: { value: marks }, uRange: range, uDetail: { value: detailTexture() }, uWinter: lawn,
      ...(real && { uGarden: gardenGround.map, uGardenAt: gardenGround.at }),
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aUv; attribute vec4 aStreet;
        varying vec2 vUvM; varying vec2 vXZ; varying vec3 vMask; flat varying int vKind;${WEAR_VERTEX_PARS}
        const float S_PULL[ ${n} ] = float[ ${n} ]( ${f1(L.map((l) => l.order - 1))} );`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vUvM = aUv; vXZ = position.xz; vMask = aStreet.yzw / 255.0; vKind = int( aStreet.x + 0.5 );${WEAR_VERTEX}`)
      // kerb over gutter over road: the winner is drawn a hair nearer to the eye, on the same pixel
      .replace('#include <project_vertex>', part === 'solid' ? `#include <project_vertex>
        mvPosition.xyz *= 1.0 - 0.0008 * S_PULL[ vKind ];
        gl_Position = projectionMatrix * mvPosition;` : '#include <project_vertex>');
    const pars = `
      varying vec2 vUvM; varying vec2 vXZ; varying vec3 vMask; flat varying int vKind;
      uniform sampler2D uPhoto; uniform vec3 uRect; uniform sampler2D uDetail; uniform float uRange; uniform float uWinter;
      uniform highp sampler2DArray uKitC; uniform highp sampler2DArray uKitN; uniform highp sampler2DArray uMarks;
      uniform vec3 uKitMean[ ${kit.means.length} ];
      const float S_LAYER[ ${n} ] = float[ ${n} ]( ${f1(layer)} );
      const float S_SCALE[ ${n} ] = float[ ${n} ]( ${f1(L.map((l) => 1 / l.metres))} );
      const vec3 S_COLOUR[ ${n} ] = vec3[ ${n} ]( ${L.map((l) => `vec3( ${f1(l.colour)} )`).join(', ')} );
      const vec4 S_TINT[ ${n} ] = vec4[ ${n} ]( ${L.map((l) => `vec4( ${f1([l.lo, l.hi, l.hue, l.bump])} )`).join(', ')} );
      const vec4 S_MORE[ ${n} ] = vec4[ ${n} ]( ${L.map((l) => `vec4( ${f1([l.shine, l.joint ?? 0, l.metal ?? 0, l.blur])} )`).join(', ')} );
      float sLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
      ${NOISE}
      ${varies && part !== 'mark' ? `${varietyPars(kit.layers)}\n      const float S_SORT[ ${n} ] = float[ ${n} ]( ${f1(sort)} );` : ''}
      ${real ? PAVING_PARS(KINDS.map((k) => STONES[k] ?? [0, 0, 0, 0])) : ''}
      ${WEAR_PARS}
      ${real ? GARDEN_PATH : ''}
      ${DELIGHT_FN}
      ${WINTER_GREEN}${TRACKS.pars}`;
    const surface = /* glsl */ `
      float far = smoothstep( uRange * ${FADE_FROM.toFixed(2)}, uRange, length( vViewPosition ) );
      vec2 sUv = vec2( ( vXZ.x - uRect.x ) * uRect.z, 1.0 - ( vXZ.y - uRect.y ) * uRect.z );
      vec3 sPhoto = photoDelight( texture2D( uPhoto, sUv ).rgb, 3.4, 0.74 );
      vec4 tint = S_TINT[ vKind ]; vec4 more = S_MORE[ vKind ];
      // hard surfaces: a wide blur, so that parked cars and old paint of the photo do not show
      vec3 low = photoDelight( textureLod( uPhoto, sUv, more.w ).rgb, 3.4, 0.74 );
      vec3 nominal = S_COLOUR[ vKind ];
      float lp = max( sLum( low ), 0.002 ), ln = sLum( nominal );
      vec3 c = nominal * clamp( lp / ln, tint.x, tint.y );
      c = mix( c, low * ( sLum( c ) / lp ), tint.z );
      vec3 sBump = vec3( 0.0 );
      ${varies ? `vec3 vary = vSlow( vXZ );
      if ( S_SORT[ vKind ] == 1.0 ) c = vGreen( c, vary, vec3( 0.12, 0.0, 0.0 ) );
      else if ( S_LAYER[ vKind ] > -0.5 ) c = vPlain( c, vary, vec3( 0.0 ), S_SORT[ vKind ] * 0.5 );` : ''}
      if ( S_LAYER[ vKind ] > -0.5 ) {
        vec3 uvw = vec3( vUvM * S_SCALE[ vKind ], S_LAYER[ vKind ] );
        ${varies ? 'vec3 t, nn; vTap( uvw.xy, dFdx( uvw.xy ), dFdy( uvw.xy ), S_LAYER[ vKind ], t, nn );' : 'vec3 t = texture( uKitC, uvw ).rgb / uKitMean[ int( S_LAYER[ vKind ] + 0.5 ) ];'}
        c *= mix( vec3( 1.0 ), mix( vec3( sLum( t ) ), t, 0.4 ), 0.85 );
        ${varies ? 'sBump = vec3( nn.xy * tint.w, nn.z );' : `vec3 nn = texture( uKitN, uvw ).rgb;
        sBump = vec3( ( nn.xy * 2.0 - 1.0 ) * vec2( 1.0, -1.0 ) * tint.w, nn.z );`}
      }
      ${real ? PAVING(KINDS.indexOf('kerb'), KINDS.indexOf('guide_slabs'), KINDS.indexOf('pave_check'), ['pave_slabs', 'pave_stand'].map((k) => KINDS.indexOf(k)), ['pave_slabs', 'pave_blocks', 'bank_paved'].map((k) => KINDS.indexOf(k)), KINDS.flatMap((k, i) => (/^road_/.test(k) && k !== 'road_motorway' && !STONES[k] ? [i] : []))) : ''}
      ${cycle ? CYCLE_LOOK(...CYCLE) : ''}
      ${real ? `if ( vKind == ${KINDS.indexOf('bank_grass')} ) { // the path of a garden goes on up to the pavement
        vec4 path = gardenPath( vXZ, max( fwidth( vXZ.x ), fwidth( vXZ.y ) ) );
        c = mix( c, path.rgb, path.a ); sBump *= 1.0 - path.a;
      }${part === 'edge' ? ` if ( vKind == ${KINDS.indexOf('verge_grass')} ) diffuseColor.a *= 1.0 - gardenPath( vXZ, 0.02 ).a;` : ''}` : ''}
      // slow changes of tone against tiling, dirt towards the gutter
      c *= 0.86 + 0.28 * ( sn( vXZ * 0.33 ) * 0.6 + sn( vXZ * 1.7 ) * 0.4 );
      float dirt = ${cycle ? `( vKind >= ${CYCLE[0]} && vKind <= ${CYCLE[3]} ? 0.0 : vMask.x )` : 'vMask.x'} * ( 0.55 + 0.9 * sn( vXZ * 5.0 ) * sn( vXZ * 1.3 + 7.0 ) );
      c = mix( c, vec3( 0.055, 0.048, 0.036 ), clamp( dirt, 0.0, 1.0 ) * 0.62 );
      if ( vKind == ${BALLAST} ) { // dust of brakes and rails near the track, washed grey stone beside it
        float rust = vMask.z * ( 0.55 + 0.6 * sn( vXZ * 1.1 + 3.0 ) );
        c = mix( vec3( sLum( c ) ) * vec3( 1.1, 1.09, 1.06 ), c * vec3( 1.22, 0.86, 0.62 ), clamp( rust, 0.0, 1.0 ) );
      }
      ${TRACKS.surface}
      if ( more.y > 0.0${real ? ` && vKind != ${KINDS.indexOf('kerb')}` : ''} ) { // joints between kerb stones or gutter slabs, every stone a little different
        float w = fwidth( vUvM.y ), j = more.y * ( 0.5 - abs( fract( vUvM.y / more.y ) - 0.5 ) );
        c *= mix( 1.0, 0.45, ( 1.0 - smoothstep( 0.004, 0.004 + max( w, 0.004 ), j ) ) * clamp( 0.02 / max( w, 0.001 ), 0.0, 1.0 ) );
        c *= 0.88 + 0.24 * sh( vec2( floor( vUvM.y / more.y ), 3.0 ) );
      }
      if ( vKind == ${KINDS.indexOf('tram_rail')} && vUvM.x > 0.085 && vUvM.x < 0.115 ) c *= 0.06; // the groove
      if ( vKind == ${KINDS.indexOf('road_motorway')} ) {
        float lanes = floor( vMask.y * 255.0 + 0.5 ), lx = vUvM.x / 3.75, lane = floor( lx );
        float soft = clamp( 0.5 / max( fwidth( vUvM.x ), 0.001 ), 0.0, 1.0 );
        if ( lx > 0.0 && lx < lanes ) {
          // two wheel tracks per lane, darkest where the lorries drive; the middle between them stays pale
          float m = ( lx - lane ) * 3.75, a = ( m - 0.98 ) / 0.36, b = ( m - 2.77 ) / 0.36;
          float worn = exp( - a * a ) + exp( - b * b );
          float load = lane > lanes - 1.5 ? 1.0 : 0.6;
          c *= 1.05 - soft * worn * load * ( 0.17 + 0.1 * sn( vec2( lane * 9.0, vUvM.y * 0.05 ) ) );
          // paved in sections, mended in places, with a dark seam round each
          c *= 0.95 + 0.1 * sh( vec2( floor( vUvM.y / 310.0 + sh( vec2( lane, 5.0 ) ) ), 11.0 ) );
          float cell = floor( vUvM.y / 17.0 ), q = sh( vec2( cell, lane * 3.0 + 1.0 ) );
          if ( q > 0.955 ) {
            float along = vUvM.y - cell * 17.0, e = min( min( along - 1.0, 3.0 + 200.0 * ( q - 0.955 ) - along ), min( m - 0.12, 3.63 - m ) );
            if ( e > 0.0 ) c *= mix( 1.0, e < 0.05 ? 0.45 : 0.8, clamp( 0.06 / max( fwidth( vUvM.y ), 0.001 ), 0.25, 1.0 ) );
          }
        } else {
          c *= lx < 0.0 ? 1.1 : 1.16; // hard shoulder and edge strip: hardly driven, paler and dustier
        }
        // the seam between two lanes' paving
        float seam = abs( lx - floor( lx + 0.5 ) ) * 3.75;
        c *= 1.0 - 0.22 * ( 1.0 - smoothstep( 0.01, 0.035, seam ) ) * clamp( 0.03 / max( fwidth( vUvM.x ), 0.001 ), 0.0, 1.0 );
      }
      ${WEAR_ASPHALT}
      ${FLOOR_GLSL(KINDS)}
      diffuseColor.rgb = mix( c, sPhoto, far );
      // verges and banks go through the year with the lawns beside them (surfaces.ts)
      if ( ${GRASSY.map((k) => `vKind == ${KINDS.indexOf(k)}`).join(' || ')} ) diffuseColor.rgb = winterGreen( diffuseColor.rgb, uWinter );
      float sRough = mix( S_LAYER[ vKind ] < -0.5 ? ( more.z > 0.0 ? 0.52 : 0.95 ) : clamp( 0.72 + 0.28 * sBump.z, 0.6, 1.0 ), 0.9, far );
      float sMetal = more.z * ( 1.0 - far );
      sRough -= ( 0.13 * worn + 0.2 * fresh ) * ( 1.0 - far );
      sBump.xy *= 1.0 - 0.6 * max( worn, fresh );
      float sShine = mix( more.x + 0.2 * worn + 0.25 * fresh, 0.25, far );
      ${TRACKS.steel}
      sBump.xy *= 1.0 - far;
      ${part === 'edge' ? `float rag = sn( vXZ * 9.0 ) * 0.6 + sn( vXZ * 2.3 ) * 0.4 - 0.5;
      ${real ? `if ( vKind == ${KINDS.indexOf('path_gravel')} && vMask.x < 0.004 ) { // a gravel path is rolled up to a cut lawn; only trails fray out
        float soft = max( 0.06, fwidth( vMask.y ) );
        diffuseColor.a *= smoothstep( 0.5 - soft, 0.5 + soft, vMask.y + rag * 0.12 ) * ( 1.0 - far );
      } else` : ''} diffuseColor.a *= smoothstep( 0.15, 0.85, vMask.y + rag * 0.7 ) * ( 1.0 - far );` : ''}`;
    const paint = /* glsl */ `
      float far = smoothstep( uRange * ${FADE_FROM.toFixed(2)}, uRange, length( vViewPosition ) );
      int mark = vKind == ${MARKS.indexOf('line_yellow')} ? 0 : vKind;
      vec2 muv = ${MARK_UV};
      float laid = texture( uMarks, vec3( muv, float( mark ) ) ).r;
      diffuseColor.rgb = ( mark == vKind ? ${PAINT} : vec3( 0.62, 0.36, 0.02 ) ) * ( 0.9 + 0.2 * sn( vXZ * 3.0 ) );
      ${WEAR_PAINT}
      diffuseColor.a *= laid * share * ( 1.0 - far );
      float sRough = 0.8, sMetal = 0.0, sShine = 0.35;`;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${pars}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${part === 'mark' ? paint : surface}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = sRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = sMetal;')
      .replace('#include <normal_fragment_maps>', part === 'mark' ? '' : /* glsl */ `#include <normal_fragment_maps>
        { // relief along the texture's own directions, which follow the street
          vec3 px = dFdx( - vViewPosition ), py = dFdy( - vViewPosition );
          vec2 ux = dFdx( vUvM ), uy = dFdy( vUvM );
          vec3 a = cross( py, normal ), b = cross( normal, px );
          vec3 tu = a * ux.x + b * uy.x, tv = a * ux.y + b * uy.y;
          float len = max( dot( tu, tu ), dot( tv, tv ) );
          if ( len > 0.0 ) normal = normalize( normal + ( tu * sBump.x + tv * sBump.y ) * inversesqrt( len ) );
        }`)
      // dry stone and asphalt: no wet shine at flat angles
      .replace('vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;',
        'vec3 totalSpecular = ( reflectedLight.directSpecular + reflectedLight.indirectSpecular ) * sShine;');
  };
  m.customProgramCacheKey = () => `street-${part}`;
  return m;
}

/** The slope behind a pavement is baked paved or green by the photo: where the ground beside it grows, it does too. */
function banks(s: Surface, grown: ((x: number, z: number) => boolean) | undefined): Surface[] {
  if (s.kind !== 'bank_paved' || !grown) return [s];
  const [P, I] = [s.geometry.getAttribute('position'), s.geometry.index!];
  const [paved, green]: number[][] = [[], []];
  for (let k = 0; k < I.count; k += 3) {
    const t = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
    const [x, z] = [t.reduce((v, i) => v + P.getX(i), 0) / 3, t.reduce((v, i) => v + P.getZ(i), 0) / 3];
    (grown(x, z) ? green! : paved!).push(...t);
  }
  const part = (index: number[], kind: string): Surface[] => {
    if (!index.length) return [];
    const geometry = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(s.geometry.attributes)) geometry.setAttribute(name, a);
    return [{ geometry: geometry.setIndex(index), kind }];
  };
  return [...part(paved!, s.kind), ...part(green!, 'bank_grass')];
}

/** How rusty the ballast is at each corner: full within a metre of the middle of a track, none beyond 2.2 m. */
export function rustOf(P: Pick<THREE.BufferAttribute, 'count' | 'getX' | 'getZ'>, rails: readonly Pick<RailLine, 'line'>[]): Uint8Array {
  const CELL = 8;
  const cells = new Map<number, [number, number, number, number][]>();
  const key = (i: number, j: number): number => (i + 20000) * 40000 + j + 20000;
  for (const { line } of rails) {
    for (let k = 0; k + 3 < line.length; k += 2) {
      const [ax, az, bx, bz] = [line[k]!, line[k + 1]!, line[k + 2]!, line[k + 3]!];
      const cell = (v: number): number => Math.floor(v / CELL);
      for (let i = cell(Math.min(ax, bx) - 2.2); i <= cell(Math.max(ax, bx) + 2.2); i++) {
        for (let j = cell(Math.min(az, bz) - 2.2); j <= cell(Math.max(az, bz) + 2.2); j++) pushTo(cells, key(i, j), [ax, az, bx, bz]);
      }
    }
  }
  return Uint8Array.from({ length: P.count }, (_, v) => {
    const [x, z] = [P.getX(v), P.getZ(v)];
    const near = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
    let d = Infinity;
    for (const [ax, az, bx, bz] of near) {
      const [dx, dz] = [bx - ax, bz - az];
      const f = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      d = Math.min(d, Math.hypot(ax + dx * f - x, az + dz * f - z));
    }
    return Math.round(255 * Math.min(1, Math.max(0, (2.2 - d) / 1.2)));
  });
}

/** Range of structures: they keep their surfaces at every distance. */
const ALWAYS = { value: 1e6 };

/** True when the triangle [ax, az, bx, bz, cx, cz] reaches into one of the polygons (sampled at 28 points). */
export function touches(t: readonly number[], polygons: readonly (readonly (readonly [number, number])[])[]): boolean {
  const [ax, az, bx, bz, cx, cz] = t as [number, number, number, number, number, number];
  for (const p of polygons) {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const q of p) {
      x0 = Math.min(x0, q[0]);
      x1 = Math.max(x1, q[0]);
      z0 = Math.min(z0, q[1]);
      z1 = Math.max(z1, q[1]);
    }
    if (Math.max(ax, bx, cx) < x0 || Math.min(ax, bx, cx) > x1 || Math.max(az, bz, cz) < z0 || Math.min(az, bz, cz) > z1) continue;
    for (let a = 0; a <= 6; a++) {
      for (let c = 0; c <= 6 - a; c++) {
        const [u, v, w] = [a / 6, c / 6, 1 - (a + c) / 6];
        const [x, z] = [ax * u + bx * v + cx * w, az * u + bz * v + cz * w];
        let inside = false;
        for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
          const [m, n] = [p[i]!, p[j]!];
          if (m[1] > z !== n[1] > z && x < ((n[0] - m[0]) * (z - m[1])) / (n[1] - m[1]) + m[0]) inside = !inside;
        }
        if (inside) return true;
      }
    }
  }
  return false;
}

/** What a chunk is put together from: triangles of one kind in a source geometry. */
interface Piece {
  geometry: THREE.BufferGeometry;
  kind: number;
  /** First corners of the triangles, as places in the index. */
  tris: number[];
  /** The street of every triangle (carriageways) or of every corner (paint), where wear is drawn. */
  worn?: { wear: StreetWear; ways?: (Way | null)[]; owners?: readonly (MarkOwner | null)[] };
  /** 0 … 255 for every corner of the source. */
  rust?: Uint8Array | null;
}

/** Kinds with wheel tracks, age and repairs. */
const WORN = [KINDS.indexOf('road_asphalt'), KINDS.indexOf('road_asphalt_quiet')];

const shapeOf = (g: THREE.BufferGeometry): MarkShape => {
  const P = g.getAttribute('position');
  return { count: P.count, x: (v) => P.getX(v), z: (v) => P.getZ(v), index: g.index!.array };
};

/** Where the numbers of an attribute lie, to read them without asking it for each one: `list[v * step + from] / part`. */
function numbersOf(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): { list: ArrayLike<number>; step: number; from: number; part: number } {
  const [list, step, from] = 'data' in a ? [a.data.array, a.data.stride, a.offset] : [a.array, a.itemSize, 0];
  // whole numbers that stand for a share of 1
  return { list, step, from, part: a.normalized && !(list instanceof Float32Array) ? 2 ** (8 * list.BYTES_PER_ELEMENT - (list instanceof Int8Array || list instanceof Int16Array ? 1 : 0)) - 1 : 1 };
}

/** Box and sphere as three.js works them out, straight from the list. */
function bound(g: THREE.BufferGeometry, pos: Float32Array, n: number): void {
  const box = (g.boundingBox = new THREE.Box3());
  const { min, max } = box;
  for (let i = 0; i < n * 3; i += 3) {
    const [x, y, z] = [pos[i]!, pos[i + 1]!, pos[i + 2]!];
    if (x < min.x) min.x = x;
    if (x > max.x) max.x = x;
    if (y < min.y) min.y = y;
    if (y > max.y) max.y = y;
    if (z < min.z) min.z = z;
    if (z > max.z) max.z = z;
  }
  const { center } = (g.boundingSphere = new THREE.Sphere());
  box.getCenter(center);
  let far = 0;
  for (let i = 0; i < n * 3; i += 3) far = Math.max(far, (pos[i]! - center.x) ** 2 + (pos[i + 1]! - center.y) ** 2 + (pos[i + 2]! - center.z) ** 2);
  g.boundingSphere.radius = Math.sqrt(far);
}

/** One geometry out of all pieces; vertices used by several triangles of a piece are kept once. */
export const mergePieces = (pieces: readonly Piece[]): THREE.BufferGeometry => atOnce(merging(pieces));

function* merging(pieces: readonly Piece[]): Steps<THREE.BufferGeometry> {
  let corners = 0;
  let most = 0;
  for (const p of pieces) {
    corners += p.tris.length * 3;
    most = Math.max(most, p.geometry.getAttribute('position').count);
  }
  const pos = new Float32Array(corners * 3);
  const nrm = new Int8Array(corners * 4);
  const uv = new Float32Array(corners * 2);
  const more = new Uint8Array(corners * 4);
  const idx = new Uint32Array(corners);
  const wears = pieces.some((p) => p.worn);
  const [lane, worn, road] = wears ? [new Float32Array(corners * 2), new Uint8Array(corners * 4), new Uint8Array(corners * 4)] : [null, null, null];
  // Where a corner of the source went: its latest place + 1. What an earlier piece left there is below `first` and counts as nothing.
  // A corner on the seam of two streets is kept once for each: `before` leads to its other places, `street` says whose one is.
  const at = new Uint32Array(most);
  const [before, street] = wears ? [new Uint32Array(corners), new Array<Way | null>(corners)] : [null, null];
  let n = 0;
  let o = 0;
  for (const { geometry: g, kind, tris, rust, worn: w } of pieces) {
    const [P, N, U, M] = [numbersOf(g.getAttribute('position')), numbersOf(g.getAttribute('normal')), numbersOf(g.getAttribute('uv')), numbersOf(g.getAttribute('uv1'))] as const;
    const I = g.index!.array;
    const first = n;
    for (let i = 0; i < tris.length; i++) {
      if (i % 500 === 499) yield;
      const t = tris[i]!;
      const way = w?.ways?.[i] ?? null;
      for (let c = 0; c < 3; c++) {
        const v = I[t + c]!;
        let k = at[v]! - 1;
        if (street) while (k >= first && street[k] !== way) k = before![k]! - 1;
        if (k < first) {
          k = n++;
          if (street) {
            street[k] = way;
            before![k] = at[v]!;
          }
          at[v] = k + 1;
          const [p, q, u, m] = [v * P.step + P.from, v * N.step + N.from, v * U.step + U.from, v * M.step + M.from];
          const [x, z] = [P.list[p]! / P.part, P.list[p + 2]! / P.part];
          const mark = w?.owners?.[v] ?? null;
          const on = way ?? mark?.way;
          if (w && on && lane && worn && road) {
            const f = w.wear.at(on, x, z, !!mark);
            // a line along the street lies between the tracks: evenly worn, more at a junction's mouth
            lane[k * 2] = mark?.along ? 0 : f.lane;
            lane[k * 2 + 1] = f.along;
            worn[k * 4] = Math.round((mark ? (mark.along ? 0 : paintLoss(on.road.class)) : f.wear) * 255);
            worn[k * 4 + 1] = Math.round(f.age * 255);
            worn[k * 4 + 2] = Math.round(f.mouth * 255);
            road.set(w.wear.bytes(on), k * 4);
          }
          pos[k * 3] = x;
          pos[k * 3 + 1] = P.list[p + 1]! / P.part;
          pos[k * 3 + 2] = z;
          for (let a = 0; a < 3; a++) nrm[k * 4 + a] = Math.round(Math.max(N.list[q + a]! / N.part, -1) * 127);
          uv[k * 2] = U.list[u]! / U.part;
          uv[k * 2 + 1] = U.list[u + 1]! / U.part;
          more[k * 4] = kind;
          more[k * 4 + 1] = Math.round((M.list[m]! / M.part) * 255);
          more[k * 4 + 2] = Math.round((M.list[m + 1]! / M.part) * 255);
          more[k * 4 + 3] = rust ? rust[v]! : 0;
        }
        idx[o++] = k;
      }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos.slice(0, n * 3), 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm.slice(0, n * 4), 4, true));
  out.setAttribute('aUv', new THREE.BufferAttribute(uv.slice(0, n * 2), 2));
  out.setAttribute('aStreet', new THREE.BufferAttribute(more.slice(0, n * 4), 4));
  if (lane && worn && road) {
    out.setAttribute('aLane', new THREE.BufferAttribute(lane.slice(0, n * 2), 2));
    out.setAttribute('aWear', new THREE.BufferAttribute(worn.slice(0, n * 4), 4, true));
    out.setAttribute('aRoad', new THREE.BufferAttribute(road.slice(0, n * 4), 4));
  }
  out.setIndex(new THREE.BufferAttribute(n > 65535 ? idx : new Uint16Array(idx), 1));
  bound(out, pos, n);
  return out;
}

interface Chunk {
  box: THREE.Box3;
  group: THREE.Group;
  /** Terrain corners that are drawn only while the chunk is not. */
  under: Uint32Array;
  shown: boolean;
}

interface Tile {
  /** Of the tile, or its `lightBook`. */
  id: string;
  mats: Record<StreetPart, THREE.Material>;
  chunks: Chunk[];
  /** The left-out terrain below streets that are not drawn; shares its vertices with the ground. */
  plug: THREE.Mesh | null;
  plugIndex: THREE.BufferAttribute | null;
}

/** Under this name the books of a tile's light streets are kept: for a while they stand beside the full ones. */
export const lightBook = (id: string): string => `${id} light`;

export interface StreetTileInput {
  /** Ends the work between two steps when nobody wants the tile any more. */
  signal?: AbortSignal;
  id: string;
  x0: number;
  z0: number;
  size: number;
  photo: THREE.Texture;
  /** The tile's ground mesh with the full index of `buildGroundGeometry`; its index is cut down here. */
  ground: THREE.Mesh;
  hide: Uint8Array;
  /** The tile's roads: where wheels run and how old the asphalt is (street-wear/). */
  roads?: readonly RoadLine[];
  /** Only the baked streets, without kerbstones, stops, driveways and seams (src/world/tiles/level.ts). */
  light?: boolean;
  /** Places without the paths baked there (mend/ground.ts). */
  bare?: readonly Bare[];
  /** `roads.glb` with its pavements mended (src/world/mend/); else the baked file is read. */
  file?: ArrayBuffer;
  /** Left out of the streets: stairs go down there. */
  openings?: readonly Outline[];
  /** Tracks: the ballast is brown with rust near them. */
  rails?: readonly RailLine[];
  /** The kerbs without their jags: carriageway and paving go with them. */
  even?: EvenKerbs;
  /** How the ground was laid even: the streets go up and down with it. */
  levels?: Levels;
  /** Ground raised behind railings beside water: the paving goes up with it and on to the posts. */
  firm?: FirmEdge;
  /** Drives of garages: the kerb is lowered there. */
  drives?: readonly Drive[];
  /** Where the ground beside the streets is paved. */
  laid?: LaidAt;
  /** The bare ground, for the lawn beside a tram's track. */
  groundAt?: (x: number, z: number) => number | null;
  /** What the map knows of stops and driveways, and the trees near them. */
  stops?: { roads: readonly RoadLine[]; areas: readonly AreaShape[]; points: readonly PointObject[]; trees: readonly { x: number; z: number; h: number; r: number }[]; buildings: readonly { ring: number[] }[]; pois?: TownMap['pois'] };
}

/** Chunk of a triangle; whole 2 m terrain cells, so that street and terrain below it always go together. */
function chunkOf(P: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, a: number, b: number, c: number, { x0, z0, size }: { x0: number; z0: number; size: number }): number {
  const cells = size / 2;
  const at = (v: number): number => Math.min(PER - 1, Math.floor((Math.min(cells - 1, Math.max(0, Math.floor(v / 2))) * PER) / cells));
  return at((P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3 - z0) * PER + at((P.getX(a) + P.getX(b) + P.getX(c)) / 3 - x0);
}

/**
 * A strip of gravel along the shore of ponds and streams, fading out on both sides: it hides the
 * steps of half a metre with which `surface.png` ends the water. Same shape as the streets' own
 * soft path edges (`path_gravel_edge`).
 */
export function shoreGeometry(water: readonly WaterShape[], heightAt: (x: number, z: number) => number | null, tile: { x0: number; z0: number; size: number }): THREE.BufferGeometry | null {
  const ACROSS = [[-0.75, 0], [-0.3, 1], [0.35, 1], [1.0, 0]] as const; // metres from the shore (minus = water side), opacity
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const mask: number[] = [];
  const idx: number[] = [];
  const onBorder = (v: number, from: number): boolean => Math.abs(v - from) < 0.15 || Math.abs(v - from - tile.size) < 0.15;
  // where two waters touch (river and harbour) their common side is no shore
  const sides = new Map<string, number>();
  const side = (g: readonly number[], i: number): string => {
    const [p, q] = [i * 2, ((i + 1) % (g.length / 2)) * 2].map((k) => `${Math.round(g[k]! * 5)} ${Math.round(g[k + 1]! * 5)}`) as [string, string];
    return p < q ? `${p} ${q}` : `${q} ${p}`;
  };
  for (const w of water) for (const g of w.rings ?? []) for (let i = 0; i < g.length / 2; i++) sides.set(side(g, i), (sides.get(side(g, i)) ?? 0) + 1);
  for (const w of water) {
    if (w.tunnel || w.modelled || w.kind === 'pool') continue;
    for (const [r, ring] of (w.rings ?? []).entries()) {
      const n = ring.length / 2;
      let area = 0;
      for (let i = 0; i < n; i++) area += ring[i * 2]! * ring[((i + 1) % n) * 2 + 1]! - ring[((i + 1) % n) * 2]! * ring[i * 2 + 1]!;
      const out = Math.sign(area) * (r === 0 ? 1 : -1); // which side of the line is land
      // evenly spaced points; a side along the tile border is a cut, not a shore
      const pts: { x: number; z: number; s: number; cut: boolean }[] = [];
      let s = 0;
      for (let i = 0; i < n; i++) {
        const [ax, az, bx, bz] = [ring[i * 2]!, ring[i * 2 + 1]!, ring[((i + 1) % n) * 2]!, ring[((i + 1) % n) * 2 + 1]!];
        const len = Math.hypot(bx - ax, bz - az);
        const cut = (onBorder(ax, tile.x0) && onBorder(bx, tile.x0)) || (onBorder(az, tile.z0) && onBorder(bz, tile.z0)) || sides.get(side(ring, i))! > 1;
        const steps = Math.max(1, Math.round(len / 1.2));
        for (let k = 0; k < steps; k++) pts.push({ x: ax + ((bx - ax) * k) / steps, z: az + ((bz - az) * k) / steps, s: s + (len * k) / steps, cut });
        s += len;
      }
      const first = pos.length / 3;
      pts.forEach((p, i) => {
        const [a, b] = [pts[(i + pts.length - 1) % pts.length]!, pts[(i + 1) % pts.length]!];
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const [nx, nz] = [((b.z - a.z) / l) * out, (-(b.x - a.x) / l) * out];
        for (const [d, opacity] of ACROSS) {
          const [x, z] = [p.x + nx * d, p.z + nz * d];
          const y = heightAt(x, z) ?? heightAt(p.x, p.z) ?? 0;
          pos.push(x, y + 0.015, z);
          nrm.push(0, 1, 0);
          uv.push(d, p.s);
          mask.push(Math.min(1, Math.max(0, 0.9 - (d + 0.3) * 1.4)), opacity); // wet and dark at the water
        }
        if (p.cut) return;
        const [here, next] = [first + i * 4, first + ((i + 1) % pts.length) * 4];
        for (let k = 0; k < 3; k++) {
          const q = [here + k, next + k, here + k + 1, here + k + 1, next + k, next + k + 1];
          idx.push(...(out > 0 ? q : [q[0]!, q[2]!, q[1]!, q[3]!, q[5]!, q[4]!]));
        }
      });
    }
  }
  if (!idx.length) return null;
  return geometryOf({ position: [pos, 3], normal: [nrm, 3], uv: [uv, 2], uv1: [mask, 2] }, idx);
}

/** Road marks by the German line patterns, for tiles baked before `roads_geom.py --line-patterns` (tools/bake/lane_lines.py). */
const LINES = dataUrl('/models/street/lines');
async function patternTiles(): Promise<string[]> {
  const r = await fetch(`${LINES}/index.json`).catch(() => null);
  return r?.ok ? ((await r.json()) as { tiles: string[] }).tiles : [];
}

/** A geometry of its own with the same lists: they are replaced, not written to. */
function sharing(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const own = new THREE.BufferGeometry().setIndex(g.index);
  for (const [name, a] of Object.entries(g.attributes)) own.setAttribute(name, a);
  return own;
}

export class Streets {
  readonly group = new THREE.Group();
  /** Where a tile's meshes go while it is being loaded piece by piece; null = straight into `group`. */
  into: THREE.Group | null = null;
  triangles = 0;
  /** Where they lie, for the grass. */
  readonly cover = new StreetCover();
  private range = { value: 200 };
  private tiles: Tile[] = [];
  private fittings = new Fittings();
  private covered: Pick<StreetTileInput, 'id' | 'x0' | 'z0' | 'size' | 'hide'>[] = [];
  private loader = new GLTFLoader();

  /** `lines`: tiles whose road marks are taken from public/models/street/lines/ instead of the baked world. */
  private constructor(private base: string, private kit: GroundKit, private marks: THREE.DataArrayTexture, private lines: ReadonlySet<string>, private laneArrows: ArrowData | null) {
    this.group.name = 'streets';
    this.group.add(warmShadow());
  }

  static async create(base: string, kit: GroundKit): Promise<Streets> {
    const [marks, lines, arrows] = await Promise.all([loadStack(dataUrl('/textures/streets/marks.webp'), 256, 512, MARKS.length - 1, false), isOn('lanePatterns') ? patternTiles() : [], isOn('laneArrows') ? loadArrows() : null]);
    return new Streets(base, kit, marks, new Set(lines), arrows);
  }

  /**
   * Street surfaces that belong to a structure (deck of a bridge, floor of an underpass): the same
   * materials as the streets, but never hidden with distance and not tied to the ground's chunks.
   */
  structure(t: Pick<StreetTileInput, 'id' | 'x0' | 'z0' | 'size' | 'photo'>, items: readonly { geometry: THREE.BufferGeometry; kind: string }[], shared?: Partial<Record<StreetPart, THREE.Material>>): THREE.Mesh[] {
    if (TRACK_BED) items = dressTracks(items);
    const parts: Record<StreetPart, Piece[]> = { solid: [], edge: [], mark: [] };
    for (const { geometry, kind: name } of items) {
      const { part, kind } = kindOf(name);
      if (kind < 0) {
        console.warn(`streets: no material for "${name}" of a structure, left out`);
        continue;
      }
      const tris: number[] = [];
      for (let k = 0; k < geometry.index!.count; k += 3) tris.push(k);
      parts[part].push({ geometry, kind, tris });
      this.triangles += tris.length;
    }
    const rect = new THREE.Vector3(t.x0, t.z0, 1 / t.size);
    return ORDER.flatMap(([part, order]) =>
      parts[part].length ? [partMesh(part, order, mergePieces(parts[part]), shared?.[part] ?? makeMaterial(part, t.photo, rect, this.kit, this.marks, ALWAYS), `structure ${part} ${t.id}`)] : []);
  }

  /** The floor of a railway platform: as `structure`, in a frame of its own and without the photo, which shows roofs and trains there.
   *  One set of materials for all of them, for they come and go with the player. */
  platform(id: string, items: readonly { geometry: THREE.BufferGeometry; kind: string }[]): THREE.Mesh[] {
    if (!this.floors) {
      const grey = new THREE.DataTexture(new Uint8Array([118, 116, 112, 255]), 1, 1);
      grey.colorSpace = THREE.SRGBColorSpace;
      grey.needsUpdate = true;
      const make = (part: StreetPart): THREE.Material => {
        const m = makeMaterial(part, grey, new THREE.Vector3(0, 0, 1), this.kit, this.marks, ALWAYS);
        delete m.userData.perTile;
        return m;
      };
      this.floors = { grey, solid: make('solid'), mark: make('mark') };
    }
    return this.structure({ id, x0: 0, z0: 0, size: 1, photo: this.floors.grey }, items, this.floors);
  }
  private floors: { grey: THREE.Texture; solid: THREE.Material; mark: THREE.Material } | null = null;

  /** `heightAt`: the open ground, for the seams beside the paving. `edit`: what bridges change in this tile's streets (dropped triangles, corners lowered with the ground). */
  async loadTile(t: StreetTileInput, extra: { geometry: THREE.BufferGeometry; kind: string }[] = [], edit: BridgeEdit | null = null, heightAt: ((x: number, z: number) => number | null) | null = null): Promise<void> {
    const breathe = resting(pause, t.signal);
    if (t.light) {
      t = { ...t, even: undefined, stops: undefined };
      heightAt = null;
    }
    const book = t.light ? lightBook(t.id) : t.id;
    const leaveOut = edit?.hideRoads ?? [];
    const dir = `${this.base}/${t.id}`;
    const real = heightAt !== null && isOn('realPavements');
    const own = this.lines.has(t.id) ? `${LINES}/${t.id}.glb` : null;
    const [roads, marks, edges] = await Promise.all([
      t.file ? this.loader.parseAsync(t.file, '') : readModel(this.loader, `${dir}/roads.glb`, t.signal), readModel(this.loader, own ?? `${dir}/markings.glb`, t.signal),
      real && !t.even ? fetch(`${dir}/edges.json`, t.signal && { signal: t.signal }).then((r) => (r.ok ? (r.json() as Promise<StreetEdges>) : null), () => null) : null,
    ]);
    await breathe();
    const kerbs = lowered(real ? (t.even ?? edges)?.kerbs ?? [] : [], t.drives ?? []);
    await breathe();
    const courses = kerbs.length ? new Courses(coursesOf(kerbs)) : null;
    await breathe();
    let quiet: Quiet | null = null;
    const parts: Record<StreetPart, Piece[][]> = { solid: [], edge: [], mark: [] };
    for (const k of Object.keys(parts) as StreetPart[]) for (let i = 0; i < PER * PER; i++) parts[k].push([]);
    const wear = isOn('markingWear') && t.roads?.length ? new StreetWear(t.roads) : null;
    if (wear) for (const o of marks.scene.children as THREE.Mesh[]) if (o.userData.kind === 'mark_line') {
      await breathe();
      readLines(wear, shapeOf(o.geometry));
    }
    const sort = async (geometry: THREE.BufferGeometry, name: string): Promise<void> => {
      t.signal?.throwIfAborted();
      const { part, kind } = kindOf(name);
      if (kind < 0) {
        console.warn(`streets: no material for "${name}", left out`);
        return;
      }
      const P = geometry.getAttribute('position');
      const I = geometry.index!;
      const lists = new Map<number, number[]>();
      for (let k = 0; k < I.count; k += 3) {
        if (k % 9000 === 8997) await breathe();
        const [a, b, c] = [I.getX(k), I.getX(k + 1), I.getX(k + 2)];
        if (leaveOut.length && touches([P.getX(a), P.getZ(a), P.getX(b), P.getZ(b), P.getX(c), P.getZ(c)], leaveOut)) continue;
        const ch = chunkOf(P, a, b, c, t);
        pushTo(lists, ch, k);
      }
      await breathe();
      const rust = kind === BALLAST && t.rails?.length ? rustOf(P, t.rails) : geometry.userData.tree ? (geometry.userData.tree as Uint8Array) : quiet && SLABS.test(name) ? quiet.at(geometry) : null;
      const owners = wear && part === 'mark' ? ownersOf(wear, shapeOf(geometry), MARKS[kind]!) : null;
      const middle = (k: number, by: (v: number) => number): number => (by(I.getX(k)) + by(I.getX(k + 1)) + by(I.getX(k + 2))) / 3;
      for (const [ch, tris] of lists) {
        await breathe();
        const piece: Piece = { geometry, kind, tris, rust };
        if (wear && owners) piece.worn = { wear, owners };
        else if (wear && part === 'solid' && WORN.includes(kind)) piece.worn = { wear, ways: tris.map((k) => wear.ownerAt(middle(k, (v) => P.getX(v)), middle(k, (v) => P.getZ(v)))) };
        parts[part][ch]!.push(piece);
      }
      this.triangles += I.count / 3;
    };
    const settle = (g: THREE.BufferGeometry): void => {
      if (edit) settleStreets(g, edit.settle);
      if (edit?.lower) lowerStreets(g, edit.lower);
    };
    /** Trams and trains run on lines of their own. */
    const TRACKS = /^(tram_|rail$|sleeper|ballast)/;
    const onGround = /^(path_|drive_|ballast|rail$|sleeper)/;
    const rows = rowsOf(this.laneArrows, t.id, t.x0, t.z0);
    const replaced = (kind: string): boolean => rows !== null && kind.startsWith('mark_arrow'); // the map's arrows come instead
    // with tracks of their real shape everything is first collected, then dressed
    const todo: Surface[] = [];
    let near: Near[] = [];
    const place = async (s: Surface): Promise<void> => {
      if (TRACK_BED) todo.push(s);
      else await sort(s.geometry, s.kind);
    };
    for (const gltf of [roads, marks]) {
      for (const o of gltf.scene.children as THREE.Mesh[]) {
        await breathe();
        t.signal?.throwIfAborted();
        if (t.even && !TRACKS.test(String(o.userData.kind))) {
          await refine(o.geometry, t.even, breathe);
          const P = o.geometry.getAttribute('position');
          for (let k = 0; k < P.count; k++) {
            if (k % 2000 === 1999) await breathe();
            const [x, z] = [P.getX(k), P.getZ(k)];
            const [dx, dz] = t.even.shift(x, z);
            // paint is no rubber: it goes along with small corrections only
            const f = gltf === marks ? Math.min(1, PAINT_MOVES / (Math.hypot(dx, dz) || 1)) : 1;
            if (dx || dz) P.setXYZ(k, x + dx * f, P.getY(k), z + dz * f);
          }
          P.needsUpdate = true;
        }
        if (t.levels) {
          const [P, { laid, open }, loose] = [o.geometry.getAttribute('position'), t.levels, onGround.test(String(o.userData.kind))];
          for (let k = 0; k < P.count; k++) {
            if (k % 2000 === 1999) await breathe();
            P.setY(k, loose ? P.getY(k) + open(P.getX(k), P.getZ(k)) : laid(P.getX(k), P.getY(k), P.getZ(k)));
          }
          P.needsUpdate = true;
        }
        settle(o.geometry);
        t.firm?.liftGeometry(o.geometry);
        if (t.openings?.length) cutGeometry(o.geometry, t.openings);
        await breathe();
        // before the pavements look for the edges of paths
        if (t.bare?.length) stripPaths(o.geometry, String(o.userData.kind), t.bare);
        if (courses && ALONG_KERBS.test(String(o.userData.kind))) await paced(courses.laying(o.geometry), breathe);
        if (!real && !replaced(String(o.userData.kind))) await place({ geometry: o.geometry, kind: String(o.userData.kind) });
      }
    }
    t.signal?.throwIfAborted();
    const pieces = (roads.scene.children as THREE.Mesh[]).flatMap((o) => banks({ geometry: o.geometry, kind: String(o.userData.kind) }, t.laid?.grown));
    if (real && isOn('knownPaving')) pieces.push(...knownBanks(pieces));
    if (real && t.firm) {
      for (const s of t.firm.paving(pieces)) {
        courses?.lay(s.geometry);
        pieces.push(s);
      }
    }
    if (real && t.stops) {
      const stands = standsOf(kerbs, t.stops.areas, t.stops.points, t.stops.buildings);
      await breathe();
      const bands = driveways(kerbs, t.stops.roads);
      keepStands(t.id, stands, bands);
      await breathe();
      const paved = await paveStands(pieces, stands, t.stops.trees, breathe);
      for (const s of paved) {
        if (courses && ALONG_KERBS.test(s.kind)) await paced(courses.laying(s.geometry), breathe);
        await breathe();
      }
      pieces.push(...paved);
      if (heightAt) pieces.push(...bankStands(pieces, stands, heightAt));
      await breathe();
      pieces.push(...(await layDriveways(pieces, bands, breathe)));
      pieces.push(...(await layDriveways(pieces, promenadeIn(t.id), breathe, /^(pave_(?!drive)|verge_|bank_)/)));
      pieces.push(...(await guideStones(pieces, stands, breathe)));
    }
    if (real && t.drives?.length) pieces.push(...(await crossVerges(pieces, t.drives, breathe)));
    if (real) await meetPavements(pieces, breathe);
    if (real) {
      const baked = [...pieces, ...(marks.scene.children as THREE.Mesh[]).map((o) => ({ geometry: o.geometry, kind: String(o.userData.kind) }))].filter((s) => !replaced(s.kind));
      await breathe();
      quiet = await paced(Quiet.of(baked.filter((s) => SLABS.test(s.kind)).map((s) => s.geometry), kerbs), breathe);
      await breathe();
      const behind = new LyingOn();
      for (const s of pieces) if (/^(pave|verge)_/.test(s.kind) && !s.kind.endsWith('_edge')) await paced(behind.adding(s.geometry), breathe);
      const laid = kerbs.length ? await paced(kerbstones(kerbs, t.levels?.gutter ?? heightAt!, behind.at), breathe) : [];
      if (t.levels) for (const s of laid) settle(s.geometry);
      for (const s of laid) if (t.openings?.length) cutGeometry(s.geometry, t.openings);
      // the stones take the place of the baked kerb and gutter
      // … but the baked gutter was wider where the kerb has moved: it stays below them as carriageway
      if (laid.length) for (const b of baked) if (b.kind.startsWith('gutter_')) laid.push({ geometry: b.geometry.translate(0, -GUTTER_BED, 0), kind: 'road_asphalt' });
      const all = [...baked.filter((b) => !laid.length || !/^(kerb|gutter_)/.test(b.kind)), ...laid].map((s) => ({ ...s }));
      if (isOn('cyclePaths') && hasCyclePaths(t)) {
        // a path takes the place of the paving under it, with its heights; what comes later still sees the paving whole
        for (const s of all) if (/^(pave|verge|bank|path|drive|road)_/.test(s.kind)) s.geometry = sharing(s.geometry);
        await breathe();
        all.push(...layCyclePaths(all, t));
      }
      for (const s of all) {
        await breathe();
        await place(s);
      }
    }
    t.signal?.throwIfAborted();
    if (todo.length) {
      const border = (v: number, from: number): boolean => Math.abs(v - from) < 0.05 || Math.abs(v - from - t.size) < 0.05;
      const steps = dressing(todo, { rails: t.rails ?? [], groundAt: t.groundAt ?? (() => null), isBorder: (x, z) => border(x, t.x0) || border(z, t.z0), area: t });
      let step = steps.next();
      for (; !step.done; step = steps.next()) await breathe();
      await breathe();
      growOn(book, step.value.grass);
      near = step.value.near;
      await paced(sinkGround(t.ground.geometry.getAttribute('position'), step.value.floors), breathe);
      for (const s of step.value.surfaces) {
        await breathe();
        await sort(s.geometry, s.kind);
      }
    }
    if (rows?.length) {
      const surfaces = [roads, marks].flatMap((g) => (g.scene.children as THREE.Mesh[]).map((o) => ({ geometry: o.geometry, kind: String(o.userData.kind) })));
      for (const p of (await layArrows(rows, surfaces, breathe)).pieces) await sort(p.geometry, p.kind);
    }
    t.signal?.throwIfAborted();
    if (heightAt && isOn('cleanGround')) {
      const strips = await seams(pieces, heightAt, t, t.laid, pavedDrives(t.drives ?? []));
      await breathe();
      if (t.openings?.length) for (const e of strips) cutGeometry(e.geometry, t.openings); // no strip across a stair
      if (real && isOn('cyclePaths') && hasCyclePaths(t)) clearCyclePaths(strips, t);
      extra = [...extra, ...strips];
    }
    // on ground that is paved already: only there its edges are clean
    await breathe();
    if (heightAt && t.laid && t.drives?.length) extra = [...extra, ...driveMeshes(t.drives, heightAt)];
    if (real && t.stops && isOn('cleanGround')) {
      const { roads: ways, areas, buildings, trees, pois } = t.stops;
      const town = townOf({ roads: ways, areas, buildings, pois });
      await breathe();
      extra = [...extra, ...(await paced(digging({ surfaces: pieces, trees: trees.filter((p) => !isCleared(p) && !isDriven(p.x, p.z, true)), kerbs, roads: ways, heightAt: heightAt!, yard: t.laid?.hard, town }))).surfaces];
    }
    for (const e of extra) {
      await breathe();
      await sort(e.geometry, e.kind);
    }
    await breathe();

    const rect = new THREE.Vector3(t.x0, t.z0, 1 / t.size);
    const make = (part: StreetPart): THREE.Material => makeMaterial(part, t.photo, rect, this.kit, this.marks, this.range);
    // full streets that take the place of light ones wear the same materials
    const mats: Tile['mats'] = this.tiles.find((o) => o.id === lightBook(t.id))?.mats ?? { solid: make('solid'), edge: make('edge'), mark: make('mark') };
    await breathe();
    const under = await paced(this.splitGround(t), breathe);
    const tile: Tile = { id: book, mats, chunks: [], plug: null, plugIndex: null };
    for (let i = 0; i < PER * PER; i++) {
      t.signal?.throwIfAborted();
      const group = new THREE.Group();
      const x = t.x0 + (i % PER) * CHUNK;
      const z = t.z0 + Math.floor(i / PER) * CHUNK;
      const box = new THREE.Box3(new THREE.Vector3(x, Infinity, z), new THREE.Vector3(x + CHUNK, -Infinity, z + CHUNK));
      for (const [part, order] of ORDER) {
        const pieces = parts[part][i]!;
        if (!pieces.length) continue;
        await breathe();
        if (part === 'solid') for (const p of pieces) {
          this.cover.paint(book, p.geometry, p.tris, coverOf(KINDS[p.kind]!));
          await breathe();
        }
        const mesh = partMesh(part, order, await paced(merging(pieces), breathe), mats[part], `street ${part} ${t.id}/${i}`);
        mesh.layers.set(LAYER_DETAIL);
        box.union(mesh.geometry.boundingBox!);
        group.add(mesh);
      }
      group.visible = false;
      (this.into ?? this.group).add(group);
      tile.chunks.push({ box, group, under: under[i]!, shown: false });
    }
    if (near.length) {
      this.fittings.add(book, near, this.into ?? this.group, (surfaces, name) => {
        const pieces = surfaces.flatMap(({ geometry, kind: k }): Piece[] => {
          const [P, I, kind, tris] = [geometry.getAttribute('position'), geometry.index!, kindOf(k).kind, [] as number[]];
          for (let n = 0; n < I.count; n += 3) if (!leaveOut.length || !touches([0, 1, 2].flatMap((q) => [P.getX(I.getX(n + q)), P.getZ(I.getX(n + q))]), leaveOut)) tris.push(n);
          return tris.length ? [{ geometry, kind, tris, rust: kind === BALLAST ? rustOf(P, t.rails ?? []) : null }] : [];
        });
        if (!pieces.length) return null;
        const mesh = partMesh('solid', -1, mergePieces(pieces), mats.solid, name);
        mesh.layers.set(LAYER_DETAIL);
        return mesh;
      });
    }
    const all = under.reduce((s, u) => s + u.length, 0);
    if (all) {
      const { attributes, boundingBox, boundingSphere } = t.ground.geometry;
      const add = (name: string, index: THREE.BufferAttribute, down: number): THREE.Mesh => {
        const g = new THREE.BufferGeometry(); // same corners as the ground, other triangles
        for (const [k, a] of Object.entries(attributes)) g.setAttribute(k, a);
        g.setIndex(index);
        Object.assign(g, { boundingBox, boundingSphere });
        const mesh = still(new THREE.Mesh(g, t.ground.material), name, 'receive');
        mesh.position.y = -down;
        mesh.updateMatrix();
        (this.into ?? this.group).add(mesh);
        return mesh;
      };
      tile.plugIndex = new THREE.BufferAttribute(new Uint32Array(all), 1).setUsage(THREE.DynamicDrawUsage);
      tile.plug = add('ground below far streets', tile.plugIndex, 0);
      this.fill(tile);
      // hairline cracks between the street's triangles would show the sky: the left-out ground lies
      // a little deeper below them, hidden from everywhere else
      add('ground below streets', new THREE.BufferAttribute(Uint32Array.from(under.flatMap((u) => Array.from(u))), 1), BED_DEPTH);
    }
    this.covered.push({ id: book, x0: t.x0, z0: t.z0, size: t.size, hide: t.hide });
    this.tiles.push(tile);
  }

  /** Lets go of a tile's books; whoever set `into` frees its meshes. */
  forget(id: string): void {
    growOn(id, []);
    this.fittings.forget(id);
    this.tiles = this.tiles.filter((t) => t.id !== id);
    this.covered = this.covered.filter((t) => t.id !== id);
    this.cover.forget(id);
    keepStands(id, []);
  }

  /** Takes the marked triangles out of the ground's index and returns them per chunk. */
  private *splitGround(t: StreetTileInput): Steps<Uint32Array[]> {
    const index = t.ground.geometry.index!.array;
    const P = t.ground.geometry.getAttribute('position');
    const keep = new Uint32Array(index.length);
    const under: number[][] = Array.from({ length: PER * PER }, () => []);
    let n = 0;
    for (let k = 0; k * 3 < index.length; k++) {
      if (k % 5000 === 4999) yield;
      const [a, b, c] = [index[k * 3]!, index[k * 3 + 1]!, index[k * 3 + 2]!];
      if ((t.hide[k >> 3]! >> (k & 7)) & 1) {
        const ch = chunkOf(P, a, b, c, t);
        under[ch]!.push(a, b, c);
      } else {
        keep[n++] = a;
        keep[n++] = b;
        keep[n++] = c;
      }
    }
    t.ground.geometry.setIndex(new THREE.BufferAttribute(keep.slice(0, n), 1));
    if (t.levels) {
      const [down, wide] = [yield* t.levels.sinking(t.hide), t.size / 2 + 1];
      for (let v = 0; v < P.count; v++) {
        if (v % 5000 === 4999) yield;
        const [i, j] = [(P.getX(v) - t.x0) / 2, (P.getZ(v) - t.z0) / 2];
        if (Number.isInteger(i) && Number.isInteger(j) && down[j * wide + i]) P.setY(v, P.getY(v) - down[j * wide + i]!);
      }
      P.needsUpdate = true;
    }
    return under.map((u) => Uint32Array.from(u));
  }

  private fill(tile: Tile): void {
    if (!tile.plug || !tile.plugIndex) return;
    const to = tile.plugIndex.array as Uint32Array;
    let n = 0;
    for (const c of tile.chunks) {
      if (c.shown) continue;
      to.set(c.under, n);
      n += c.under.length;
    }
    tile.plug.geometry.setDrawRange(0, n);
    tile.plug.visible = n > 0;
    tile.plugIndex.clearUpdateRanges();
    tile.plugIndex.addUpdateRange(0, n);
    tile.plugIndex.needsUpdate = true;
  }

  /** True where a street or path covers the whole terrain triangle at a point. */
  covers(x: number, z: number): boolean {
    for (const t of this.covered) {
      const [gx, gz] = [(x - t.x0) / 2, (z - t.z0) / 2];
      const n = t.size / 2;
      if (!(gx >= 0 && gz >= 0 && gx < n && gz < n)) continue;
      const [i, j] = [Math.floor(gx), Math.floor(gz)];
      const k = (j * n + i) * 2 + (gx - i + (gz - j) > 1 ? 1 : 0);
      return ((t.hide[k >> 3]! >> (k & 7)) & 1) === 1;
    }
    return false;
  }

  /** Streets within `range` metres of the eye are drawn; the photo ground beyond. */
  update(eye: THREE.Vector3, range: number): void {
    this.range.value = range;
    for (const tile of this.tiles) {
      let changed = false;
      for (const c of tile.chunks) {
        const shown = c.box.distanceToPoint(eye) < range;
        if (shown === c.shown) continue;
        c.shown = c.group.visible = shown;
        changed = true;
      }
      if (changed) this.fill(tile);
    }
    this.fittings.update(eye, range);
  }

  /** What is made and drawn of the tracks' fittings (debug hook). */
  trackStats(): ReturnType<Fittings['stats']> {
    return this.fittings.stats();
  }
}
