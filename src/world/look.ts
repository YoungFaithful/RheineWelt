// The look: EVERYTHING about how the picture is lit and finished lives in this one module —
// renderer set-up, sun, sky with clouds, sky light, haze, sun shadows, ambient occlusion,
// bloom, tone mapping, anti-aliasing and the three quality settings.
//
// Boundary (docs/contracts/runtime.md, "The look"):
//   main.ts calls createLook() once, look.resize() on window changes and look.render() once
//   per frame. Nobody else creates lights, fog or render targets.
//   Other parts only add meshes to the scene. The look finds them by itself (adoptNew) and
//   makes them cast and receive sun shadows. A mesh can opt out with
//   `mesh.userData.shadow = 'receive' | 'cast' | 'none'`.
//   Costly detail can keep out of the far shadow bands: put the detailed meshes on
//   LAYER_DETAIL only (drawn in the picture and in the nearest shadow band) and add a simple
//   stand-in on LAYER_SHADOW_FAR only (never in the picture, drawn in the far shadow bands).
//
// Units: a white matt surface facing the full sun comes out at about 1.0 before tone
// mapping (sun intensity ≈ π). The sky is scaled so that it lights a level white surface
// in shade to about a fifth of that, as on a clear day with some cloud.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { N8AOPass } from 'n8ao';
import { dataUrl } from '../core/base';
import { isOn } from '../core/switches';
import { hourColours, lateShare, lum as light } from '../vendor/ruhrside/sky/light';
import { CloudMap } from '../vendor/ruhrside/sky/map';
import { GLOW_MIX, GLOW_PARS, GLOW_SHARE, Glow as ClearGlow } from './glow';
import { placeShown, shownWalk } from './shown-only';
import { surfaceClock } from './surfaces';
import { FOG_FRAGMENT } from './weather/shading';
import { wx } from './weather/uniforms';
import { overThePatches } from './night/beams';
import { NIGHT_EXPOSURE, dark } from './night/dark';
import { fireShader } from './night/fire-light';
import { headlightShader } from './night/headlight';
import { addGroundContact } from './ground-contact';
import { addDayGrade } from './day-grade';
import { BANDS, ShadowBands, type BandSpec } from './shadow-bands';
import { standIns } from './stand-ins';
import { Glow, Sum } from './still';
import { BORDER, SUN_RADIUS, shiftOf, type PhotoPlan, type Piece } from '../photo/plan';

/**
 * The haze's glow towards the sun, for every material with fog: the sun's flat direction, and how much of the haze's colour
 * more there is that way. Plain objects on purpose: three.js copies vectors when it makes a material, these stay shared.
 */
export const hazeSunAt = { x: 0, y: 1 };
export const hazeSunTint = { x: 1, y: 1, z: 1 };
for (const uniforms of [THREE.UniformsLib.fog, ...Object.values(THREE.ShaderLib).map((s) => s.uniforms)] as Record<string, THREE.IUniform>[]) {
  if (uniforms.fogColor) Object.assign(uniforms, { hazeSunAt: { value: hazeSunAt }, hazeSunTint: { value: hazeSunTint } });
}

/** How far the camera sees, metres. */
export const VIEW_DISTANCE = 1100;
/** Colour of the plain land beyond the loaded area (matt surface colour, linear light). */
export const LAND = new THREE.Color(0x66755a);

/**
 * Where the sun stands. Measured from the aerial photo's own shadows (tools/shots/README
 * has the method): compass bearing 230° (south-west), 47° above the horizon — an afternoon
 * in spring. Real-time shadows therefore fall where the photo's shadows already are.
 */
export const SUN_BEARING_DEG = 230;
export const SUN_ELEVATION_DEG = 47;

export type Quality = 'low' | 'medium' | 'high';
export const QUALITIES: readonly Quality[] = ['low', 'medium', 'high'];

interface QualitySpec extends BandSpec {
  /** upper limit for device pixels per CSS pixel */
  pixelRatio: number;
  /** samples of multisample anti-aliasing on the scene picture */
  samples: number;
  ao: 'off' | 'half' | 'full';
  bloom: boolean;
  /** By day the scene picture holds its colours in 32 bits a pixel instead of 64; no alpha, nothing below zero (docs/dev/small-colours.md). */
  smallColours?: boolean;
}

const SPECS: Record<Quality, QualitySpec> = {
  low: { pixelRatio: 1, samples: 2, ...BANDS.low, ao: 'off', bloom: false },
  // 1.3 and 2 samples: measured 22 Dec 2026 with trees and streets in, a tree-lined street cost
  // 13 ms at 1.5 / 4 samples on a Retina screen and 9 ms like this (Apple M2 Pro)
  medium: { pixelRatio: 1.3, samples: 2, ...BANDS.medium, ao: 'half', bloom: true, smallColours: isOn('smallColours') },
  high: { pixelRatio: 1.75, samples: 4, ...BANDS.high, ao: 'half', bloom: true },
};

const SUN_INTENSITY = 3.0;
const SUN_COLOUR = new THREE.Color(1.0, 0.955, 0.87);
const EXPOSURE = 1.15;
const GRADE_SATURATION = 1.22;
const GRADE_CONTRAST = 0.18;
/**
 * The grade with `clearView`: more contrast than before, since no milk has to be fought through any more, by day and by night;
 * and what counts as black: the tone curve never comes down to it by itself. The curve turns at a quarter of white
 * (old: at half), so that shadows get deeper and the road in the middle stays as bright as it was.
 */
const CLEAR_CONTRAST = { day: 0.45, night: 0.2 } as const;
const CLEAR_BLACK = { day: 0.0015, night: 0.0008 } as const;
/** Haze: share of the far colour after 1 km is 1 − exp(−1000 · HAZE). */
const HAZE = 0.00022;
/** Colour of the sky right on the horizon as a share of the haze colour (2.5° above it): the far view ends in it. */
export const skyEdge = { away: { value: new THREE.Vector3(1, 1, 1) }, sun: { value: new THREE.Vector3(1, 1, 1) }, red: { value: 0 } };
/** For the shaders that use `HORIZON` (weather/horizon.ts). */
export const edgeUniforms = { uEdgeAway: skyEdge.away, uEdgeSun: skyEdge.sun, uEdgeRed: skyEdge.red, uEdgeShare: wx.wxHazeSun };
/** The sky picture (`scene.environment`) times this is the sky as one sees it at this moment: what window panes mirror. */
export const skySeen = { value: 1 };
/** Brightness of the analytic sky in our units (see file header). */
const SKY_GAIN = 0.08;
/** Share of the sky picture in the ambient light, and strength of the neutral bounce light. */
const ENV_SHARE = 0.62;
const BOUNCE = 0.42;

export interface LookStats {
  quality: Quality;
  auto: boolean;
  pixelRatio: number;
  width: number;
  height: number;
  shadowCascades: number;
  shadowDistance: number;
  ao: string;
  bloom: boolean;
  adoptedMaterials: number;
  /** measured at start-up, milliseconds per picture for each setting tried */
  measured: Partial<Record<Quality, number>>;
  sky: { hazeAway: number[]; hazeSun: number[]; zenith: number[] };
}

export type TimeOfDay = 'day' | 'dusk' | 'night';

/** What the time of day sets, before any weather. */
export interface LookBase {
  /** What it is most of; for the light itself take the shares below, they change evenly. */
  preset: TimeOfDay;
  /** Shares of day, dusk and night, together 1. */
  day: number;
  dusk: number;
  night: number;
  sun: number;
  sunColour: THREE.Color;
  /** Strength of the sky picture and of the neutral bounce light. */
  env: number;
  bounce: number;
  exposure: number;
  haze: THREE.Color;
  /** Strength of the sky picture. */
  skyLevel: number;
  /** Brightness of the whole sky as one sees it, against a high sun's. */
  bright: number;
  /** Height of the sun over the horizon and its bearing, degrees. */
  sunUp: number;
  sunBearing: number;
  /** How high the sun really stands, also below the horizon; `sunUp` is the height the sky is drawn for. */
  sunTrue: number;
  /** Strength of the sun's disc in the sky. */
  disc: number;
  /** Light of the sun, colour by colour, against the high sun the plants were made for. */
  sunShare: THREE.Color;
  land: THREE.Color;
  fog: boolean;
}

/** The objects an extension (the weather, src/world/weather/) works on once per picture. */
export interface LookParts {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sky: Sky;
  fog: THREE.FogExp2;
  bounce: THREE.HemisphereLight;
  output: OutputPass;
  /** The map of the clouds (switch `fullClouds`), or null. */
  clouds: CloudMap | null;
  sunLights(): readonly THREE.DirectionalLight[];
  base(): LookBase;
  /** Unit vector towards the lamp that throws the shadows. */
  readonly sunDirection: THREE.Vector3;
  /** The finished light of the last picture before tone mapping, or null on settings that do not keep it. */
  lastPicture(): THREE.Texture | null;
  /** Milliseconds as performance.now(); stands still while a photo is drawn. */
  now(): number;
  /** World to picture for `lastPicture`, where that is not simply the picture before (photo mode); otherwise null. */
  lastView(): THREE.Matrix4 | null;
  /** How far everything in the picture just drawn is; null before the first one. */
  depth(): THREE.DepthTexture | null;
}

export interface LookExtension {
  /** Adds to a lit material's shader, after the material's own changes. */
  shader(m: THREE.Material, skinned: boolean, shader: THREE.WebGLProgramParametersWithUniforms): void;
  shaderKey(m: THREE.Material, skinned: boolean): string;
  /** Before each picture: sun, sky, haze and exposure. */
  before(camera: THREE.PerspectiveCamera): void;
  /** True when the sun is so weak that nobody sees its shadows move. */
  dimSun(): boolean;
}

/** A photo being taken (src/photo/): the look draws the same moment many times and adds it up. */
export interface Still {
  /** One picture of the whole view at a modest size, number `i` of them. They give the glow and what puddles mirror. */
  whole(sc: THREE.Scene, i: number): void;
  /** All of those are drawn: from here on the pieces may be drawn. */
  wholeDone(): void;
  /** Picture number `i` of one piece; with 0 the piece begins anew. `w`, `h`: the size all pieces are drawn at. */
  piece(sc: THREE.Scene, p: Piece, w: number, h: number, i: number): void;
  /** The finished piece, `w` × `h` pixels of four bytes, the lowest row first. */
  pixels(p: Piece, w: number, h: number): Uint8Array<ArrayBuffer>;
  /** Everything as it was before. */
  end(): void;
}

export type MirrorSlot = 'inner' | 'left' | 'right';
/** Pixels: left, below, width, height of each mirror's part, and of the whole; a gap between them, so that none runs into the next. */
const MIRROR_PARTS: Readonly<Record<MirrorSlot, readonly [number, number, number, number]>> = { inner: [0, 0, 384, 104], left: [0, 108, 208, 136], right: [212, 108, 172, 136] };
const MIRROR_SHEET = [384, 244] as const;

export interface Look {
  /** Starts a photo with this camera. Until `end()` `render` draws a plain picture into nothing, for what has to be loaded and laid out. */
  still(plan: PhotoPlan, camera: THREE.PerspectiveCamera): Still;
  /** Adds one extension; call it before the first picture. */
  extend(make: (parts: LookParts) => LookExtension): void;
  readonly viewDistance: number;
  /** Unit vector from the ground towards the sun. */
  readonly sunDirection: THREE.Vector3;
  readonly quality: Quality;
  resize(width: number, height: number): void;
  /** Sets the quality by hand (pause menu). */
  /** Measuring only: change single values of the current quality level until the next setQuality. */
  trySpec(part: Partial<QualitySpec>): void;
  setQuality(q: Quality): void;
  /**
   * Draws a few pictures with each setting, measures the real cost (not capped by the
   * screen's refresh rate or by power saving) and keeps the best setting that fits `budgetMs`: medium or low.
   */
  chooseQuality(scene: THREE.Scene, camera: THREE.PerspectiveCamera, budgetMs?: number): Quality;
  /** Real cost of one picture in milliseconds with the current setting. */
  measure(scene: THREE.Scene, camera: THREE.PerspectiveCamera, frames?: number): number;
  /** Overrides the resolution scale (debug and pictures). 0 = back to the quality setting. */
  setPixelRatio(ratio: number): void;
  /** Haze off for pictures from far above. */
  setFog(on: boolean): void;
  /**
   * At the end of loading: builds the shaders of everything in the scene, seen or hidden, and of `more`, in the picture and in
   * the shadows, and keeps them for good. The browser builds them side by side where it can. `progress` counts from 0 to 1.
   */
  warmUp(scene: THREE.Scene, camera: THREE.PerspectiveCamera, more: readonly THREE.Object3D[], progress: (share: number) => void): Promise<WarmUp>;
  /** Draws one picture. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  /** Leaves out what is hidden when it walks through the scene (switch `shownOnly`), or not: to compare both in one page. */
  shownOnly(on: boolean): void;
  /** The one small picture all mirrors of the player's car share, and where in it each has its part (corner and size, 0 … 1). `size` = share of its usual pixels. */
  mirrorSheet(size: number): { target: THREE.WebGLRenderTarget; place(slot: MirrorSlot): readonly number[] };
  /** Draws what this camera sees into that part; call it after `render`. Light, shadows and shaders are those of the picture before. */
  drawMirror(scene: THREE.Scene, camera: THREE.PerspectiveCamera, slot: MirrorSlot, size: number): void;
  stats(): LookStats;
  /** A time of day by name instead of the clock's (cheats, tests); null = back to the clock. It fades over, or at once with 'now'. */
  setPreset(preset: TimeOfDay | null, how?: 'now'): void;
  /** The sun of a date (src/world/sun.ts), degrees: the light follows it evenly through day, dusk and night. Without this call it stands where the aerial photo has it. */
  setSun(at: { bearing: number; elevation: number } | null): void;
  /** `who` wants a deeper night (1 = the usual one, lower = darker), or is done with it (null). The lowest level asked for counts; it fades over. */
  askNight(who: string, level: number | null): void;
  /** Debug: 'final' | 'ao' (occlusion only) | 'noao' */
  setDebugView(mode: 'final' | 'ao' | 'noao'): void;
}

export interface WarmUp {
  /** Different things looked at, shaders built for them, all there are now. */
  things: number;
  built: number;
  programs: number;
  /** Milliseconds: finding and handing over, waiting for the browser, the shadows. */
  ms: { ask: number; wait: number; shadows: number };
}

type Hook = (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => void;
interface Adopted {
  own: Hook | null;
  ownKey: string;
  skinned: boolean;
}

/** Layer of detailed meshes: seen by the camera and the nearest shadow band only. */
export const LAYER_DETAIL = 4;
/** Milliseconds the game waits for the browser to build shaders at most; the rest is ready a little later. */
const WARM_LIMIT = 20_000;
/** Layer of simple shadow stand-ins: seen by the far shadow bands only, never in the picture. */
export const LAYER_SHADOW_FAR = 2;
/** Layer of shadow stand-ins for thin things: seen by the nearest shadow band only, never in the picture. */
export const LAYER_SHADOW_NEAR = 5;
/**
 * Layer of thicker stand-ins for thin things: seen by the middle shadow band only, never in the picture. The farthest
 * band is too coarse for them, so where the bands run into each other their shadows fade out.
 */
export const LAYER_SHADOW_MIDDLE = 7;
/** The far shadow bands are redrawn every so many pictures (index = band), or at once when the view turns away. */
const SHADOW_EVERY = [1, 2, 4];

function isLit(m: THREE.Material): boolean {
  const x = m as unknown as Record<string, boolean>;
  return !!(x.isMeshStandardMaterial || x.isMeshLambertMaterial || x.isMeshPhongMaterial || x.isMeshToonMaterial);
}

/** Sets the unit vector towards a bearing and a height in degrees. World frame: x east, z south, y up. */
export function aim(v: THREE.Vector3, bearing: number, height: number): THREE.Vector3 {
  const [az, el] = [(bearing * Math.PI) / 180, (height * Math.PI) / 180];
  return v.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
}

/** The sky just above the horizon at right angles to the sun; towards the sun as a share of that; both as shares at the very edge. */
interface SkyColours {
  away: number[];
  sun: number[];
  zenith: number[];
  edgeAway: number[];
  edgeSun: number[];
}
const SKY_HEIGHTS = [0, 1.2, 3, 6, 10, 16, 25, SUN_ELEVATION_DEG, 63];
/** Lower than this the lamp of the shadows does not go: houses then stand in each other's shade anyway. */
const LOWEST_LAMP_DEG = 4;
/** Under this height the sun throws no shadow any more, and the lamp of the night may take its place. */
const LAMP_GAP_DEG = -0.3;
/** Lamps are made ready from this height on. */
const PREPARE_DEG = 2;
/** `dark.value` for a time of day that is asked for by name. */
const LAMPS_AT = { day: 0, dusk: 0.5, night: 1 } as const;
/** Seconds the light takes to go over when the time is set and does not run. */
const FADE = 1.6;
/** The clock runs less than this in one picture, degrees; more means that somebody has set it. */
const SET_DEG = 1.5;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lum = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

/** What was read of the sky, between the two nearest heights of the sun. */
function skyColours(at: ReadonlyMap<number, SkyColours>, up: number): SkyColours | null {
  const above = SKY_HEIGHTS.find((h) => h >= up) ?? SKY_HEIGHTS[SKY_HEIGHTS.length - 1]!;
  const below = [...SKY_HEIGHTS].reverse().find((h) => h <= up) ?? SKY_HEIGHTS[0]!;
  const [a, b] = [at.get(below), at.get(above)];
  if (!a || !b) return null;
  const k = above > below ? (up - below) / (above - below) : 0;
  const mix = (x: number[], y: number[]): number[] => x.map((v, i) => v + (y[i]! - v) * k);
  return { away: mix(a.away, b.away), sun: mix(a.sun, b.sun), zenith: mix(a.zenith, b.zenith), edgeAway: mix(a.edgeAway, b.edgeAway), edgeSun: mix(a.edgeSun, b.edgeSun) };
}

/** Thickness of the air a ray goes through, against straight up. */
const airMass = (deg: number): number => 1 / (Math.sin((deg * Math.PI) / 180) + 0.50572 * (deg + 6.07995) ** -1.6364);
/** How much of each colour the air takes per thickness: least of the red, so that a low sun is warm. */
const AIR_TAKES = [0.1, 0.17, 0.27] as const;

/**
 * Daylight under a sun at this height, against the photo's sun (47°), where every share is 1. The eye's own opening is in it: with
 * a low sun every light is made stronger together, so that noon at Christmas is bright enough to race in, but not as bright as spring.
 * (In the lights and not in the exposure, so that lamps, signals and marks keep their brightness.)
 */
export function daylight(elevation: number): { up: number; sunShare: THREE.Color; env: number; bounce: number; bright: number; ground: number } {
  const up = Math.max(0, elevation);
  const high = Math.min(1, up / SUN_ELEVATION_DEG);
  const eye = 1 + 0.6 * (1 - high) ** 2;
  const more = airMass(up) - airMass(SUN_ELEVATION_DEG);
  const share = AIR_TAKES.map((t) => Math.exp(-t * more) * eye * Math.min(1, up / 1.5));
  // what the sky gives to streets and walls goes on into the dusk; the sky itself darkens earlier
  const open = (0.5 + 0.5 * (1 - (1 - high) ** 2.6)) * eye;
  const bright = Math.min(1, (0.25 + 0.75 * (1 - (1 - high) ** 3.5)) * eye);
  return {
    up, sunShare: new THREE.Color().setRGB(share[0]!, share[1]!, share[2]!, THREE.LinearSRGBColorSpace),
    env: ENV_SHARE * open, bounce: BOUNCE * open * (1 + 0.8 * (1 - high)), bright,
    // what the ground throws back into the sky light: sun and sky on level ground
    ground: open * (0.35 + 0.65 * Math.min(1, Math.sin((up * Math.PI) / 180) / Math.sin((SUN_ELEVATION_DEG * Math.PI) / 180))),
  };
}

export function createLook(renderer: THREE.WebGLRenderer, scene: THREE.Scene): Look {
  // ── colour management and tone mapping ────────────────────────────────────────────
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = EXPOSURE;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false; // one "picture" is several render calls; count them all

  const sunDirection = aim(new THREE.Vector3(), SUN_BEARING_DEG, SUN_ELEVATION_DEG);

  // ── sky with clouds (analytic atmosphere, three.js Sky) ───────────────────────────
  const sky = new Sky();
  sky.name = 'sky';
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  sky.userData.shadow = 'none';
  {
    const m = sky.material;
    m.fragmentShader = m.fragmentShader
      .replace('void main()', 'uniform float skyGain;\nuniform vec3 townGlow;\nuniform vec3 lateBlue;\nvoid main()')
      .replace('gl_FragColor = vec4( texColor, 1.0 );', 'texColor += townGlow * exp( - max( direction.y, 0.0 ) * 7.0 ) + lateBlue;\ngl_FragColor = vec4( texColor * skyGain, 1.0 );');
    const u = m.uniforms as Record<string, THREE.IUniform>;
    u.skyGain = { value: SKY_GAIN };
    u.townGlow = { value: new THREE.Vector3() };
    u.lateBlue = { value: new THREE.Vector3() };
    u.sunPosition!.value.copy(sunDirection);
    u.rayleigh!.value = 1.15;
    u.mieCoefficient!.value = 0.006;
    u.mieDirectionalG!.value = 0.8;
    u.cloudCoverage!.value = 0.3;
    u.cloudDensity!.value = 0.5;
    u.cloudElevation!.value = 0.5;
  }
  const skyUniforms = sky.material.uniforms as Record<string, THREE.IUniform>;
  let quality: Quality = 'high';
  const clouds = isOn('fullClouds')
    ? new CloudMap(renderer, (size, half) => new THREE.WebGLRenderTarget(size, size, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false }), dataUrl('/vendor/ruhrside/sky/cumulus.bin'), () => (quality === 'low' ? 0 : 1))
    : null;
  const bounce = new THREE.HemisphereLight(new THREE.Color(0.92, 0.94, 1.0), new THREE.Color(0.5, 0.46, 0.38), BOUNCE);

  // Sky light and reflections: the same sky, without the sun's disc (the sun is its own
  // lamp), over a ground of average land colour, blurred into an environment map.
  const skyInfo = { hazeAway: [0.62, 0.7, 0.8], hazeSun: [0.8, 0.82, 0.84], zenith: [0.1, 0.2, 0.45] };
  const skyAt = new Map<number, SkyColours>();
  {
    const envScene = new THREE.Scene();
    sky.scale.setScalar(80);
    envScene.add(sky);
    skyUniforms.showSunDisc!.value = 0;
    const groundLight = LAND.clone().multiplyScalar(0.75); // land in sun, seen from above
    const disc = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshBasicMaterial({ color: groundLight, toneMapped: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -0.6;
    envScene.add(disc);

    // what colour the sky has just above the horizon, towards and away from the sun —
    // distant things fade into exactly that colour
    try {
      const probe = new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType, depthBuffer: false });
      const cam = new THREE.PerspectiveCamera(6, 1, 0.1, 200);
      const read = (dir: THREE.Vector3): number[] | null => {
        cam.position.set(0, 0, 0);
        cam.lookAt(dir);
        cam.updateMatrixWorld();
        renderer.setRenderTarget(probe);
        renderer.render(envScene, cam);
        const px = new Float32Array(4 * 4 * 4);
        renderer.readRenderTargetPixels(probe, 0, 0, 4, 4, px);
        const c = [0, 0, 0];
        for (let i = 0; i < 16; i++) for (let k = 0; k < 3; k++) c[k]! += px[i * 4 + k]! / 16;
        return c.every((v) => Number.isFinite(v) && v >= 0) && c[0]! + c[1]! + c[2]! > 0.001 ? c : null;
      };
      disc.visible = false;
      const flat = new THREE.Vector3(sunDirection.x, 0, sunDirection.z).normalize();
      const [low, edge] = [2.5, 0.5].map((d) => Math.tan((d * Math.PI) / 180)) as [number, number];
      const share = (a: number[], b: number[]): number[] => a.map((v, i) => v / Math.max(b[i]!, 1e-4));
      const probed = (fov: number, dir: THREE.Vector3): number[] | null => {
        cam.fov = fov;
        cam.updateProjectionMatrix();
        return read(dir);
      };
      // for every height the sun can have; the sky turns with its bearing, so one bearing is enough
      for (const up of SKY_HEIGHTS) {
        const e = (up * Math.PI) / 180;
        skyUniforms.sunPosition!.value.set(flat.x * Math.cos(e), Math.sin(e), flat.z * Math.cos(e));
        // "away" is taken at right angles to the sun: that is what most of the horizon looks like
        const away = probed(6, new THREE.Vector3(-flat.z, low, flat.x));
        const towards = probed(6, new THREE.Vector3(flat.x, low, flat.z));
        const zenith = probed(6, new THREE.Vector3(0.05, 1, 0.05));
        const edgeAway = probed(0.6, new THREE.Vector3(-flat.z, edge, flat.x));
        const edgeSun = probed(0.6, new THREE.Vector3(flat.x, edge, flat.z));
        if (away && towards && zenith && edgeAway && edgeSun) skyAt.set(up, { away, sun: share(towards, away), zenith, edgeAway: share(edgeAway, away), edgeSun: share(edgeSun, towards) });
      }
      skyUniforms.sunPosition!.value.copy(sunDirection);
      const photo = skyAt.get(SUN_ELEVATION_DEG);
      if (photo) {
        Object.assign(skyInfo, { hazeAway: photo.away, hazeSun: photo.sun.map((v, i) => v * photo.away[i]!), zenith: photo.zenith });
        skyEdge.away.value.fromArray(photo.edgeAway);
        skyEdge.sun.value.fromArray(photo.edgeSun);
      }
      disc.visible = true;
      renderer.setRenderTarget(null);
      probe.dispose();
    } catch (e) {
      console.warn('look: could not read the sky colour, using defaults', e);
    }

    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(envScene, 0, 0.1, 200);
    pmrem.dispose();
    envScene.remove(sky);
    disc.geometry.dispose();
    scene.environment = env.texture;
    // The clear sky alone would light every shaded wall blue. Real shade also gets light
    // bounced from clouds, ground and houses: a neutral share is added as plain sky-and-ground light.
    scene.environmentIntensity = ENV_SHARE;
    bounce.name = 'bounce';
    scene.add(bounce);
    skyUniforms.showSunDisc!.value = 1;
    sky.scale.setScalar(VIEW_DISTANCE * 4);
    scene.add(sky);
  }
  scene.background = null;

  // ── haze with aerial perspective ──────────────────────────────────────────────────
  // Replaces three.js's fog for every material: exponential with distance, and the colour
  // follows the sky at the horizon in the direction one looks (lighter towards the sun).
  const fog = new THREE.FogExp2(new THREE.Color().fromArray(skyInfo.hazeAway), HAZE);
  scene.fog = fog;
  {
    THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n\tvarying float vFogDepth;\n\tvarying vec3 vFogDir;\n#endif';
    THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n\tvFogDepth = - mvPosition.z;\n\tvFogDir = mvPosition.xyz * mat3( viewMatrix );\n#endif';
    THREE.ShaderChunk.fog_pars_fragment =
      '#ifdef USE_FOG\n\tuniform vec3 fogColor;\n\tuniform vec2 hazeSunAt;\n\tuniform vec3 hazeSunTint;\n\tvarying float vFogDepth;\n\tvarying vec3 vFogDir;\n\t#ifdef FOG_EXP2\n\t\tuniform float fogDensity;\n\t#else\n\t\tuniform float fogNear;\n\t\tuniform float fogFar;\n\t#endif\n#endif';
    THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
	${FOG_FRAGMENT('hazeSunAt.x', 'hazeSunAt.y', 'hazeSunTint')}
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * length( vFogDir ) );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	float hazeToSun = max( dot( normalize( vFogDir.xz + vec2( 1e-4 ) ), hazeSunAt ), 0.0 );
	vec3 hazeColor = fogColor * mix( vec3( 1.0 ), hazeSunTint, hazeToSun * hazeToSun * hazeToSun );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor, fogFactor );
	#endif
#endif`;
  }

  // ── render targets and finishing passes ───────────────────────────────────────────
  let auto = true;
  let spec = SPECS[quality];
  let cssW = 1;
  let cssH = 1;
  let ratioOverride = 0;
  let debugView: 'final' | 'ao' | 'noao' = 'final';
  const measured: Partial<Record<Quality, number>> = {};

  let sceneTarget: THREE.WebGLRenderTarget | null = null;
  let workTarget: THREE.WebGLRenderTarget | null = null;
  /** The work target once it holds a finished picture. */
  let picturesOf: THREE.WebGLRenderTarget | null = null;
  let aoPass: InstanceType<typeof N8AOPass> | null = null;
  let aoCamera: THREE.Camera | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  /** Clear air instead of a veil: glow only round bright lights, mixed in; deeper blacks (glow.ts). */
  const clearView = isOn('clearView');
  const glow = clearView ? new ClearGlow() : null;
  const glowMap = { value: null as THREE.Texture | null };
  const glowNow = { value: new THREE.Vector2(GLOW_SHARE.day, 1) };
  /** The part of the glow this picture shows, corner and size: all of it, but for the pieces of a photo. */
  const glowPlace = { value: new THREE.Vector4(0, 0, 1, 1) };
  /** Contrast and black point of the grade. */
  const grade = { value: new THREE.Vector2(CLEAR_CONTRAST.day, CLEAR_BLACK.day) };
  const outputPass = new OutputPass();
  outputPass.renderToScreen = true;
  // a light grade after tone mapping: AgX alone comes out a little pale
  outputPass.material.fragmentShader = outputPass.material.fragmentShader.replace(
    '// color space',
    `{
				vec3 c = clamp( gl_FragColor.rgb, 0.0, 1.0 );
				float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
				c = mix( vec3( l ), c, ${GRADE_SATURATION.toFixed(3)} );
				${
      clearView
        ? 'c = sqrt( clamp( ( c - gradeNow.y ) / ( 1.0 - gradeNow.y ), 0.0, 1.0 ) );\n\t\t\t\tc = mix( c, c * c * ( 3.0 - 2.0 * c ), gradeNow.x );\n\t\t\t\tc *= c;'
        : `c = mix( c, c * c * ( 3.0 - 2.0 * c ), ${GRADE_CONTRAST.toFixed(3)} );`
    }
				gl_FragColor.rgb = c;
			}
			// color space`,
  );
  if (clearView) {
    outputPass.material.fragmentShader = outputPass.material.fragmentShader
      .replace('uniform sampler2D tDiffuse;', `uniform sampler2D tDiffuse;\nuniform vec2 gradeNow;\n${GLOW_PARS}`)
      .replace('// tone mapping', GLOW_MIX);
    Object.assign(outputPass.material.uniforms, { glowMap, glowNow, glowPlace, gradeNow: grade });
  }

  const dayGrade = addDayGrade(outputPass.material);

  const pixelRatio = (): number => (ratioOverride > 0 ? ratioOverride : Math.min(window.devicePixelRatio || 1, spec.pixelRatio));

  /** Only while a photo is taken. */
  let still: StillState | null = null;
  interface StillState {
    /** All pictures of a photo show this moment, milliseconds as performance.now(); null while the view is still being laid out. */
    time: number | null;
    /** Size drawn at now, border included. */
    width: number;
    height: number;
    shift: ReturnType<typeof shiftOf> | null;
    /** The whole view, once it is there, and the way into it. */
    mirror: THREE.Texture | null;
    view: THREE.Matrix4;
    /** A quality chosen meanwhile, for afterwards. */
    quality: Quality | null;
  }

  const pictureTime = (): number => still?.time ?? performance.now();

  /** The scene picture has the small colours now. */
  let small = false;
  /** The guide arrows' pure orange lies below zero in the dark (night/unlit.ts): from dusk on the picture needs the format that can hold it. */
  const nightColours = (isSmall: boolean): boolean => dark.open > (isSmall ? 0.15 : 0.1);

  function buildTargets(): void {
    const pr = pixelRatio();
    const w = still ? still.width : Math.max(2, Math.round(cssW * pr));
    const h = still ? still.height : Math.max(2, Math.round(cssH * pr));
    if (!still) {
      renderer.setPixelRatio(pr);
      renderer.setSize(cssW, cssH, false);
    }

    sceneTarget?.depthTexture?.dispose();
    sceneTarget?.dispose();
    const colours = (small = !still && !!spec.smallColours && !nightColours(small)) ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : { type: THREE.HalfFloatType };
    sceneTarget = new THREE.WebGLRenderTarget(w, h, { ...colours, samples: spec.samples, depthBuffer: true, stencilBuffer: true });
    sceneTarget.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedInt248Type);
    sceneTarget.depthTexture.format = THREE.DepthStencilFormat; // the stencil: night/beams.ts

    workTarget?.dispose();
    workTarget = spec.ao !== 'off' || spec.bloom ? new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }) : null;

    dropAo();
    bloomPass?.dispose();
    if (!still) glow?.setSize(w, h); // a photo has one of its own
    bloomPass = spec.bloom && !clearView ? new UnrealBloomPass(new THREE.Vector2(w, h), 0.16, 0.55, 1.05) : null;
  }

  /** The pass itself lets go of nothing: its targets and shaders would stay behind with every change of size or quality. */
  function dropAo(): void {
    for (const part of Object.values(aoPass ?? {}) as (Partial<{ material: { dispose?(): void }; dispose(): void }> | null)[]) {
      if (!part || typeof part.dispose !== 'function' || (part as unknown) === sceneTarget) continue;
      part.material?.dispose?.();
      part.dispose();
    }
    aoPass = null;
    aoCamera = null;
  }

  function makeAo(sc: THREE.Scene, camera: THREE.Camera, target: THREE.WebGLRenderTarget, mode: 'Medium' | 'Low' | 'Performance', half: boolean): InstanceType<typeof N8AOPass> {
    const p = new N8AOPass(sc, camera, target.width, target.height);
    p.beautyRenderTarget.dispose();
    p.beautyRenderTarget = target;
    p.configuration.autoRenderBeauty = false;
    p.configuration.gammaCorrection = false;
    p.configuration.aoRadius = 2.2; // metres
    p.configuration.distanceFalloff = 1.0;
    p.configuration.intensity = 2.6;
    p.configuration.halfRes = half;
    p.setQualityMode(mode);
    p.setSize(target.width, target.height);
    p.renderToScreen = false;
    if (isOn('groundContact')) addGroundContact(p, camera);
    return p;
  }

  function ensureAo(sc: THREE.Scene, camera: THREE.Camera): void {
    if (spec.ao === 'off' || !sceneTarget) return;
    if (aoPass && aoCamera === camera) return;
    dropAo();
    aoPass = makeAo(sc, camera, sceneTarget, still ? 'Medium' : quality === 'high' ? 'Low' : 'Performance', spec.ao === 'half');
    aoCamera = camera;
  }

  /**
   * One mesh for each shader of the finishing passes, for every level. The passes are made anew with every change
   * of level, size or camera; three.js finds their shaders again as long as one material with the same text was never let go.
   * So the materials given here must not be disposed.
   */
  function passExamples(sc: THREE.Scene, camera: THREE.Camera): THREE.Mesh[] {
    const speck = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType });
    speck.depthTexture = new THREE.DepthTexture(64, 64, THREE.UnsignedIntType);
    const passes = [makeAo(sc, camera, speck, 'Performance', true), makeAo(sc, camera, speck, 'Low', true), ...(clearView ? [] : [new UnrealBloomPass(new THREE.Vector2(64, 64), 0.16, 0.55, 1.05)])];
    const shape = new THREE.PlaneGeometry(2, 2);
    const found = new Set<THREE.Material>();
    const parts = passes.flatMap((p) => [...Object.values(p), ...Object.values((p as { depthMipAtlas?: object }).depthMipAtlas ?? {})]).flat();
    for (const part of parts as (THREE.Material & { material?: THREE.Material; isWebGLRenderTarget?: boolean } | null)[]) {
      if (part?.isWebGLRenderTarget) part.dispose();
      const m = part?.isMaterial ? part : part?.material;
      if (m?.isMaterial) found.add(m);
    }
    return [...found].map((m) => new THREE.Mesh(shape, m));
  }

  // ── sun and its cascaded shadows ──────────────────────────────────────────────────
  const adopted = new Map<THREE.Material, Adopted>();
  /** Everything looked at, with the material it had: a repainted car or bicycle is new again. */
  const seen = new WeakMap<THREE.Object3D, THREE.Material | THREE.Material[] | null>();
  let csm: ShadowBands | null = null;
  let csmCamera: THREE.PerspectiveCamera | null = null;
  let csmProjection = '';

  /** Where and when each far shadow band was last drawn. */
  const bands: { at: THREE.Vector3; to: THREE.Vector3; picture: number }[] = [];
  let pictures = 0;

  /**
   * The nearest band is drawn every picture. A far band keeps its map for a few pictures and
   * stays where it was drawn, unless the view has moved by more than a small part of its width.
   */
  function scheduleShadows(): void {
    pictures++;
    const dim = extension?.dimSun() ?? false;
    csm!.lights.forEach((l, i) => {
      if (i === 0 && !dim) {
        l.shadow.autoUpdate = true;
        return;
      }
      l.shadow.autoUpdate = false;
      const cam = l.shadow.camera;
      const b = (bands[i] ??= { at: new THREE.Vector3(), to: new THREE.Vector3(), picture: -100 - i });
      const due = pictures - b.picture >= (dim ? 24 : (SHADOW_EVERY[i] ?? 4));
      if (due || b.at.distanceTo(l.position) > (cam.right - cam.left) * 0.03) {
        b.at.copy(l.position);
        b.to.copy(sunDirection); // it keeps the direction it was drawn with until its next turn
        b.picture = pictures;
        l.shadow.needsUpdate = true;
      } else {
        l.position.copy(b.at);
        l.target.position.copy(b.at).sub(b.to);
      }
    });
  }

  function applyCsm(m: THREE.Material, a: Adopted): void {
    if (!csm) return;
    csm.setupMaterial(m);
    const csmHook = m.onBeforeCompile as Hook;
    m.onBeforeCompile = (shader, r) => {
      a.own?.call(m, shader, r);
      csmHook.call(m, shader, r);
      extension?.shader(m, a.skinned, shader);
      headlightShader(shader);
      fireShader(shader);
    };
    const key = `${a.ownKey}|csm|${extension?.shaderKey(m, a.skinned) ?? ''}`;
    m.customProgramCacheKey = () => key;
    m.needsUpdate = true;
  }

  /** Once per session; after that only the values change, so that no shader is built anew (shadow-bands.ts). */
  function buildShadows(camera: THREE.PerspectiveCamera): void {
    const first = !csm;
    csm ??= ShadowBands.create({
      camera,
      parent: scene,
      lightDirection: sunDirection.clone().negate(),
      lightIntensity: SUN_INTENSITY,
      lightNear: 1,
      lightFar: 1100,
      lightMargin: 160,
      shadowBias: -0.00004,
    }, spec);
    bands.length = 0; // every band is drawn anew
    csmCamera = camera;
    csmProjection = '';
    if (!first) return csm.fit(spec, camera);
    csm.lights.forEach((l, i) => {
      l.name = `sun-${i}`;
      l.color.copy(SUN_COLOUR);
      l.shadow.radius = i === 0 ? 1.6 : 1.2;
      l.shadow.camera.layers.set(0);
      l.shadow.camera.layers.enable(i === 0 ? LAYER_DETAIL : LAYER_SHADOW_FAR);
      if (i === 0) l.shadow.camera.layers.enable(LAYER_SHADOW_NEAR);
      if (i === 1) l.shadow.camera.layers.enable(LAYER_SHADOW_MIDDLE);
      l.shadow.autoUpdate = i === 0;
    });
    for (const [m, a] of adopted) applyCsm(m, a);
    apply(now);
  }

  /** Finds meshes that were added since the last picture and makes them part of the light. `examples`: they only stand in for others and have no place of their own. */
  function adoptNew(sc: THREE.Object3D, examples = false, walk = (root: THREE.Object3D, visit: (o: THREE.Object3D) => void): void => root.traverse(visit)): void {
    walk(sc, (o) => {
      const mesh = o as THREE.Mesh;
      const material = mesh.material ?? null;
      if (seen.get(o) === material) return;
      seen.set(o, material);
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      if (!examples) overThePatches(mesh, mats); // a stand-in has the material of the paving too: marked, no lamp would light the ground
      const wish = mesh.userData.shadow as string | undefined;
      let lit = false;
      for (const m of mats) {
        if (!m || !isLit(m)) continue;
        lit = true;
        if (adopted.has(m)) continue;
        const own = (Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile') ? (m.onBeforeCompile as Hook) : null) ?? null;
        const a: Adopted = { own, ownKey: `${m.customProgramCacheKey()}|${own ? own.toString() : ''}`, skinned: !!(mesh as THREE.SkinnedMesh).isSkinnedMesh };
        adopted.set(m, a);
        m.addEventListener('dispose', () => {
          adopted.delete(m);
          (csm as unknown as { shaders: Map<THREE.Material, unknown> } | null)?.shaders.delete(m); // CSM never lets go by itself
        });
        applyCsm(m, a);
      }
      if (!lit) return;
      const see = mats.some((m) => m && m.transparent && !(m.alphaTest > 0));
      mesh.castShadow = wish ? wish === 'cast' || wish === 'both' : !see;
      mesh.receiveShadow = wish ? wish === 'receive' || wish === 'both' : true;
    });
  }

  const walkShown = shownWalk();
  let skips = false;
  /** The next time the scene is placed new meshes are looked for on the same walk: three.js does that at the start of a picture. */
  let looking = false;
  function shownOnly(on: boolean): void {
    skips = on;
    if (on) scene.updateMatrixWorld = () => {
      if (!looking) return placeShown(scene);
      looking = false;
      adoptNew(scene, false, walkShown);
    };
    else delete (scene as Partial<THREE.Scene>).updateMatrixWorld; // back to that of three.js
  }
  shownOnly(isOn('shownOnly'));

  let fogOn = true;
  const dayHaze = fog.color.clone();
  const DAY_BOUNCE: readonly [THREE.Color, THREE.Color] = [bounce.color.clone(), bounce.groundColor.clone()];
  /** The lamps of the town in the haze over the roofs, seen all round the horizon at night. */
  const NIGHT_GLOW = new THREE.Color(0.03, 0.021, 0.016);
  const NIGHT_SKY = 0.035;
  interface Time extends Omit<LookBase, 'preset' | 'day' | 'dusk' | 'night' | 'fog' | 'land' | 'sunBearing' | 'sunTrue' | 'sunShare' | 'disc'> {
    /** Neutral light from above and from below. */
    from: readonly [THREE.Color, THREE.Color];
    glow: THREE.Color;
  }
  interface Light extends LookBase, Time {
    blue: THREE.Color;
    dark: number;
    /** Where the lamp of the shadows stands. */
    lamp: { bearing: number; elevation: number };
  }
  /** The last light all round the horizon. */
  const DUSK_GLOW = new THREE.Color(0.1, 0.088, 0.108);
  /** What is left of the day high in a clear sky after sunset. */
  const DUSK_BLUE = new THREE.Color(0.02, 0.042, 0.1);
  /** A sun this low stands in the picture all day: its disc at full strength would bloom over half of it. */
  const LOW_DISC = 0.003;
  const NO_GLOW = new THREE.Color(0, 0, 0);
  const EVEN = new THREE.Vector3(1, 1, 1);
  const FULL = new THREE.Vector3();
  /**
   * Dusk: the sun has just gone behind the roofs in the south-west; the sky lights everything.
   * Night: a town at night is never black. Moon, sky and bounce light together show road, kerbs, parked cars
   * and house fronts without any lamp, at about a quarter of the day's brightness and blue-grey.
   */
  const TIMES: Record<TimeOfDay, Time> = {
    day: { sun: SUN_INTENSITY, sunColour: SUN_COLOUR, env: ENV_SHARE, bounce: BOUNCE, from: DAY_BOUNCE, exposure: EXPOSURE, haze: dayHaze, skyLevel: 1, bright: 1, glow: NO_GLOW, sunUp: SUN_ELEVATION_DEG },
    dusk: { sun: 0.09, sunColour: new THREE.Color(1.0, 0.72, 0.5), env: ENV_SHARE * 0.4, bounce: 0.42, from: DAY_BOUNCE, exposure: EXPOSURE * NIGHT_EXPOSURE, haze: new THREE.Color(0.105, 0.108, 0.135), skyLevel: 0.62, bright: 0.17, glow: DUSK_GLOW, sunUp: 1.2 },
    night: {
      sun: 0.26, sunColour: new THREE.Color(0.6, 0.74, 1.0), env: 0.13, bounce: 0.18, from: [new THREE.Color(0.62, 0.76, 1.0), new THREE.Color(0.5, 0.47, 0.46)],
      exposure: EXPOSURE * NIGHT_EXPOSURE, haze: dayHaze.clone().multiplyScalar(NIGHT_SKY).add(NIGHT_GLOW), skyLevel: NIGHT_SKY, bright: NIGHT_SKY, glow: NIGHT_GLOW, sunUp: SUN_ELEVATION_DEG,
    },
  };
  /** The sun of the game's calendar; null = the photo's. */
  let calendarSun: { bearing: number; elevation: number } | null = null;
  let now: Light = null!;
  const NO_SHARE = new THREE.Color(1, 1, 1);
  /** Where the sun stands at a dusk and in a night that are asked for by name. */
  const TRUE_SUN = { dusk: -2, night: -16 } as const;

  /** The table above, with day and dusk as they are under the sun of this moment. */
  function phaseLight(preset: TimeOfDay, sunNow: { bearing: number; elevation: number } | null): Light {
    const t = TIMES[preset];
    const base: Light = {
      ...t, preset, land: LAND, fog: fogOn, sunBearing: sunNow?.bearing ?? SUN_BEARING_DEG, sunTrue: preset === 'day' ? (sunNow?.elevation ?? SUN_ELEVATION_DEG) : TRUE_SUN[preset], sunShare: NO_SHARE, disc: preset === 'day' ? 1 : 0, blue: NO_GLOW,
      day: preset === 'day' ? 1 : 0, dusk: preset === 'dusk' ? 1 : 0, night: preset === 'night' ? 1 : 0, dark: LAMPS_AT[preset], lamp: { bearing: SUN_BEARING_DEG, elevation: SUN_ELEVATION_DEG },
    };
    if (!sunNow || preset === 'night') return base;
    if (preset === 'dusk') {
      // still light when the lamps go on; then the blue goes out of it slowly, down to the night's edge
      const gone = Math.min(1, Math.max(0, (-1.5 - sunNow.elevation) / 5.5));
      const left = 1.4 - 0.95 * gone;
      const blue = new THREE.Color(1 - 0.28 * gone, 1 - 0.1 * gone, 1 + 0.12 * gone).multiplyScalar(left);
      return { ...base, skyLevel: t.skyLevel * left, bright: t.bright * left, haze: t.haze.clone().multiply(blue), glow: t.glow.clone().multiply(blue), env: t.env * (1.4 - 0.75 * gone), bounce: t.bounce * (1.25 - 0.65 * gone), sun: t.sun * (1 - 0.6 * gone), sunUp: t.sunUp * (1 - gone), blue: DUSK_BLUE.clone().multiplyScalar(left) };
    }
    const day = daylight(sunNow.elevation);
    const c = skyColours(skyAt, day.up);
    const level = c ? (day.bright * lum(skyInfo.hazeAway)) / Math.max(1e-4, lum(c.away)) : day.bright;
    return {
      ...base, ...day, disc: LOW_DISC, sunColour: SUN_COLOUR.clone().multiply(day.sunShare), sun: SUN_INTENSITY, sunUp: day.up, skyLevel: level,
      haze: c ? new THREE.Color().fromArray(c.away).multiplyScalar(level) : dayHaze.clone().multiplyScalar(day.bright),
      land: LAND.clone().multiplyScalar(day.ground), lamp: { bearing: sunNow.bearing, elevation: Math.max(LOWEST_LAMP_DEG, sunNow.elevation) },
    };
  }

  const skyLum = (up: number): number => Math.max(1e-4, lum(skyColours(skyAt, up)?.away ?? [1, 1, 1]));
  /** Between two lights, `k` 0 … 1. What the eye takes as steps of equal size goes in equal shares. */
  function between(a: Light, b: Light, k: number): Light {
    if (k <= 0) return a;
    if (k >= 1) return b;
    const line = (x: number, y: number): number => x + (y - x) * k;
    const share = (x: number, y: number): number => Math.exp(line(Math.log(Math.max(1e-5, x)), Math.log(Math.max(1e-5, y))));
    const colour = (x: THREE.Color, y: THREE.Color): THREE.Color => new THREE.Color().setRGB(share(x.r, y.r), share(x.g, y.g), share(x.b, y.b), THREE.LinearSRGBColorSpace);
    const turn = (x: number, y: number): number => x + ((((y - x) % 360) + 540) % 360 - 180) * k;
    const sunUp = line(a.sunUp, b.sunUp);
    // only one lamp can throw shadows: when it has to go elsewhere, it goes out here first and comes on there
    const moves = Math.abs(turn(a.lamp.bearing, b.lamp.bearing) - a.lamp.bearing) / k + Math.abs(a.lamp.elevation - b.lamp.elevation) > 2;
    const side = k < 0.5 ? a : b;
    return {
      ...side, sunUp, sunBearing: turn(a.sunBearing, b.sunBearing), sunTrue: line(a.sunTrue, b.sunTrue),
      day: line(a.day, b.day), dusk: line(a.dusk, b.dusk), night: line(a.night, b.night), dark: line(a.dark, b.dark),
      sun: moves ? side.sun * Math.abs(1 - 2 * k) : line(a.sun, b.sun), sunColour: moves ? side.sunColour : colour(a.sunColour, b.sunColour),
      lamp: moves ? side.lamp : { bearing: turn(a.lamp.bearing, b.lamp.bearing), elevation: line(a.lamp.elevation, b.lamp.elevation) },
      env: share(a.env, b.env), bounce: share(a.bounce, b.bounce), from: [colour(a.from[0], b.from[0]), colour(a.from[1], b.from[1])], exposure: share(a.exposure, b.exposure),
      haze: colour(a.haze, b.haze), land: colour(a.land, b.land), glow: a.glow.clone().lerp(b.glow, k), blue: a.blue.clone().lerp(b.blue, k), sunShare: a.sunShare.clone().lerp(b.sunShare, k),
      skyLevel: share(a.skyLevel * skyLum(a.sunUp), b.skyLevel * skyLum(b.sunUp)) / skyLum(sunUp), bright: share(a.bright, b.bright), disc: line(a.disc, b.disc),
    };
  }

  /** The light of the calendar's sun: day, dusk and night run into each other with its height. */
  function clockLight(at: { bearing: number; elevation: number }): Light {
    const up = at.elevation;
    const light = between(between(phaseLight('day', at), phaseLight('dusk', at), smooth(0.8, -2.2, up)), phaseLight('night', at), smooth(-5.2, -9.5, up));
    const [day, moon] = [up > LAMP_GAP_DEG, TIMES.night];
    if (day) {
      const { sunShare } = daylight(up);
      Object.assign(light, { lamp: { bearing: at.bearing, elevation: Math.max(LOWEST_LAMP_DEG, up) }, sun: SUN_INTENSITY, sunColour: SUN_COLOUR.clone().multiply(sunShare) });
    } else {
      // the sun is gone and its shadows with it; what little throws shadows now comes on slowly from high up
      const n = smooth(-4.5, -9.5, up);
      light.lamp = { bearing: SUN_BEARING_DEG, elevation: SUN_ELEVATION_DEG };
      light.sun = (TIMES.dusk.sun + (moon.sun - TIMES.dusk.sun) * n) * smooth(LAMP_GAP_DEG, -2.5, up);
      light.sunColour = TIMES.dusk.sunColour.clone().lerp(moon.sunColour, n);
    }
    // the eye opens slowly: all at once with the dusk, sunset would be brighter than the afternoon before it
    light.exposure = EXPOSURE * (1 + (NIGHT_EXPOSURE - 1) * smooth(-1, -7.5, up));
    // a trace well before the first lamp: what the lamps need is made ready then, a little with every picture
    light.dark = Math.max(up < PREPARE_DEG ? 1e-4 : 0, 0.5 * Math.min(1, Math.max(0, (-0.3 - up) / 3.2)) + 0.5 * smooth(-4, -8.5, up));
    light.sunTrue = up;
    light.preset = light.night > 0.5 ? 'night' : light.day > 0.5 ? 'day' : 'dusk';
    return light;
  }

  /** What a cheat or a test wants instead of the clock's light. */
  let wish: TimeOfDay | null = null;
  let changed = true;
  /** The light goes over from what one sees now to where it belongs, instead of jumping there. */
  let fade: { from: Light; left: number; last: number } | null = null;
  const softly = (): void => {
    changed = true;
    // colours of its own: `now` may hold the two of `deeper`, which are written anew with every step
    if (now && pictures > 0) fade = { from: { ...now, haze: now.haze.clone(), glow: now.glow.clone() }, left: FADE, last: performance.now() };
  };
  /** Who wants which night, and the darkest of them. */
  const nights = new Map<string, number>();
  let nightLevel = 1;
  const [deepHaze, deepGlow] = [new THREE.Color(), new THREE.Color()];
  /** Takes moon and sky back as far as it is night. Exposure and lamps stay, so that windows and lamps keep their brightness. */
  function deeper(t: Light): Light {
    const k = 1 + (nightLevel - 1) * t.night;
    if (k === 1) return t;
    // the light is made anew by `wanted`, only its colours may belong to the table
    for (const part of ['sun', 'env', 'bounce', 'skyLevel', 'bright'] as const) t[part] *= k;
    t.haze = deepHaze.copy(t.haze).multiplyScalar(k);
    t.glow = deepGlow.copy(t.glow).multiplyScalar(k);
    return t;
  }
  function wanted(): Light {
    // a wished day under a sun that is down is the photo's day
    const t = wish ? phaseLight(wish, calendarSun && calendarSun.elevation > 4 ? calendarSun : null) : calendarSun ? clockLight(calendarSun) : phaseLight('day', null);
    const late = clouds ? lateShare(t.sunTrue) : 0;
    if (late > 0) {
      // as bright as it was, in the colour the sky has there at this hour
      const { horizon } = hourColours(t.sunTrue);
      t.haze = t.haze.clone().lerp(horizon.multiplyScalar(light(t.haze) / light(horizon)), late);
    }
    return t;
  }

  /** Before each picture: the light of this moment. Only numbers change, never the number of lamps or a shader. */
  function follow(): void {
    if (!changed && !fade) return;
    let t = deeper(wanted());
    if (fade) {
      const time = performance.now();
      fade.left -= Math.min(0.1, (time - fade.last) / 1000);
      fade.last = time;
      t = between(fade.from, t, smooth(0, FADE, FADE - fade.left));
      if (fade.left <= 0) fade = null;
    }
    changed = false;
    apply(t);
  }

  function apply(t: Light): void {
    now = t;
    const was = sunDirection.clone();
    // the shadows follow in steps too small to see (a fiftieth of a degree)
    aim(sunDirection, Math.round(t.lamp.bearing * 50) / 50, Math.round(t.lamp.elevation * 50) / 50);
    if (csm) csm.lightDirection.copy(sunDirection).negate();
    if (was.distanceTo(sunDirection) > 0.01) bands.forEach((b) => (b.picture = -100)); // the nearest band has no entry
    aim(skyUniforms.sunPosition!.value, t.sunBearing, t.sunUp);
    const flat = Math.hypot(skyUniforms.sunPosition!.value.x, skyUniforms.sunPosition!.value.z);
    hazeSunAt.x = skyUniforms.sunPosition!.value.x / flat;
    hazeSunAt.y = skyUniforms.sunPosition!.value.z / flat;
    const c = skyColours(skyAt, t.sunUp);
    if (c) {
      [hazeSunTint.x, hazeSunTint.y, hazeSunTint.z] = c.sun.map((v) => Math.min(3.5, v)) as [number, number, number];
      skyEdge.away.value.fromArray(c.edgeAway);
      skyEdge.sun.value.fromArray(c.edgeSun);
    }
    const late = clouds ? lateShare(t.sunTrue) : 0;
    if (late > 0) {
      // the haze towards the sun has the colour of the glowing band there, and the sky no edge of its own
      const { horizon, warm } = hourColours(t.sunTrue);
      // (the whole of it only in the sky: over a town seen from the air it would lie like a yellow filter)
      const most = (a: number, b: number): number => Math.min(3, (a / b) ** 0.6);
      hazeSunTint.x += (most(warm.r, horizon.r) - hazeSunTint.x) * late;
      hazeSunTint.y += (most(warm.g, horizon.g) - hazeSunTint.y) * late;
      hazeSunTint.z += (most(warm.b, horizon.b) - hazeSunTint.z) * late;
      // right on the horizon it has that colour in full
      skyEdge.away.value.lerp(EVEN, late);
      skyEdge.sun.value.lerp(FULL.set(warm.r / horizon.r / hazeSunTint.x, warm.g / horizon.g / hazeSunTint.y, warm.b / horizon.b / hazeSunTint.z), late);
    }
    for (const l of csm?.lights ?? []) {
      l.intensity = t.sun;
      l.color.copy(t.sunColour);
    }
    scene.environmentIntensity = t.env;
    skySeen.value = t.bright;
    bounce.intensity = t.bounce;
    bounce.color.copy(t.from[0]);
    bounce.groundColor.copy(t.from[1]);
    const gain = SKY_GAIN * t.skyLevel;
    skyUniforms.skyGain!.value = gain;
    skyUniforms.townGlow!.value.set(t.glow.r, t.glow.g, t.glow.b).divideScalar(gain);
    skyUniforms.lateBlue!.value.set(t.blue.r, t.blue.g, t.blue.b).divideScalar(gain);
    skyUniforms.showSunDisc!.value = t.disc;
    fog.color.copy(t.haze);
    renderer.toneMappingExposure = t.exposure;
    dark.value = t.dark;
    dark.open = (t.exposure / EXPOSURE - 1) / (NIGHT_EXPOSURE - 1);
  }

  let extension: LookExtension | null = null;
  follow();

  function applyQuality(q: Quality): void {
    if (still) return void (still.quality = q);
    const before = spec;
    quality = q;
    spec = SPECS[q];
    buildTargets();
    const sameShadows = before.shadowMapSize === spec.shadowMapSize && before.cascades.join() === spec.cascades.join();
    if (csmCamera && !(csm && sameShadows)) buildShadows(csmCamera);
  }

  // ── drawing one picture ───────────────────────────────────────────────────────────
  const clock = { t0: performance.now() };

  /** Everything up to the finished light; returns where it is. */
  function drawLight(sc: THREE.Scene, camera: THREE.PerspectiveCamera): THREE.WebGLRenderTarget {
    if (!sceneTarget || (!still && !!spec.smallColours && small === nightColours(small))) buildTargets();
    if (!csm || csmCamera !== camera) buildShadows(camera);
    const proj = `${camera.fov}|${camera.aspect}|${camera.near}|${camera.far}`;
    if (proj !== csmProjection) {
      csmProjection = proj;
      camera.updateProjectionMatrix();
      csm!.updateFrustums();
    }
    follow();
    looking = skips && sc === scene;
    if (!looking) adoptNew(sc);
    camera.updateMatrixWorld();
    camera.layers.enable(LAYER_DETAIL);
    if (still) stillShadows();
    else {
      csm!.update();
      scheduleShadows();
    }

    sky.position.copy(camera.position); // the sky stays centred on the viewer
    skyUniforms.time!.value = (pictureTime() - clock.t0) / 1000;
    surfaceClock.value = skyUniforms.time!.value;
    extension?.before(camera);

    renderer.info.reset();
    renderer.setRenderTarget(sceneTarget);
    renderer.render(sc, camera);

    let picture = sceneTarget!;
    picturesOf = null;
    if (spec.ao !== 'off' && debugView !== 'noao') {
      ensureAo(sc, camera);
      aoPass!.setDisplayMode(debugView === 'ao' ? 'AO' : 'Combined');
      aoPass!.render(renderer, workTarget!, sceneTarget!, 0, false);
      picture = workTarget!;
      picturesOf = workTarget;
    }
    return picture;
  }

  /** Share of the glow, contrast and black by the hour. */
  function clearNow(): void {
    const open = Math.min(1, Math.max(0, dark.open));
    glowNow.value.set(GLOW_SHARE.day + (GLOW_SHARE.night - GLOW_SHARE.day) * open, renderer.toneMappingExposure);
    grade.value.set(CLEAR_CONTRAST.day + (CLEAR_CONTRAST.night - CLEAR_CONTRAST.day) * open, CLEAR_BLACK.day + (CLEAR_BLACK.night - CLEAR_BLACK.day) * open);
  }

  // ── the mirrors of the player's car (src/player/inside/mirrors.ts) ──────────────────
  let mirrors: THREE.WebGLRenderTarget | null = null;
  function mirrorSheet(size: number): { target: THREE.WebGLRenderTarget; place(slot: MirrorSlot): readonly number[] } {
    const [w, h] = MIRROR_SHEET.map((v) => Math.round(v * size)) as [number, number];
    if (!mirrors) {
      mirrors = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: true, generateMipmaps: false });
      mirrors.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedInt248Type);
      mirrors.depthTexture.format = THREE.DepthStencilFormat;
      mirrors.texture.name = 'mirrors';
    } else if (mirrors.width !== w || mirrors.height !== h) mirrors.setSize(w, h);
    return { target: mirrors, place: (slot) => MIRROR_PARTS[slot].map((v, i) => v / MIRROR_SHEET[i % 2]!) };
  }

  function drawMirror(sc: THREE.Scene, camera: THREE.PerspectiveCamera, slot: MirrorSlot, size: number): void {
    if (still || !csm) return;
    const { target } = mirrorSheet(size);
    const [x, y, w, h] = MIRROR_PARTS[slot].map((v) => Math.round(v * size)) as [number, number, number, number];
    target.viewport.set(x, y, w, h);
    target.scissor.set(x, y, w, h);
    target.scissorTest = true;
    camera.layers.enable(LAYER_DETAIL);
    const was = { shadows: renderer.shadowMap.autoUpdate, moves: sc.matrixWorldAutoUpdate };
    renderer.shadowMap.autoUpdate = sc.matrixWorldAutoUpdate = false;
    try {
      renderer.setRenderTarget(target);
      renderer.render(sc, camera);
    } finally {
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = was.shadows;
      sc.matrixWorldAutoUpdate = was.moves;
    }
  }

  function render(sc: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const picture = drawLight(sc, camera);
    if (still) return renderer.setRenderTarget(null);
    if (bloomPass && picture === workTarget) bloomPass.render(renderer, workTarget!, workTarget!, 0, false);
    if (glow) {
      glowMap.value = glow.render(renderer, picture.texture);
      clearNow();
    }
    dayGrade?.(now.dusk, now.night);
    outputPass.render(renderer, null as unknown as THREE.WebGLRenderTarget, picture, 0, false);
    renderer.setRenderTarget(null);
  }

  // ── a photo: many pictures of one moment (src/photo/, docs/dev/photo-mode.md) ────────
  /** The shadow bands of a photo reach further and are finer; the near one stays where the fine shapes are. */
  const STILL_BANDS: BandSpec = { cascades: [20, 90, 420], shadowMapSize: 4096, finer: 1 };
  /** Longest side of the picture of the whole view, from which glow and mirror images come. */
  const WHOLE = 1920;
  const RAY = new THREE.Vector3();
  const ACROSS = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  /** All bands anew, with the light from another point of the sun's disc: added up that is a soft edge, as wide as a real one. */
  function stillShadows(): void {
    const s = still!.shift;
    RAY.copy(sunDirection);
    if (s) {
      ACROSS.crossVectors(UP, sunDirection).normalize();
      const size = Math.tan(SUN_RADIUS);
      RAY.addScaledVector(ACROSS, s.sunX * size).addScaledVector(ACROSS.cross(sunDirection), s.sunY * size).normalize();
    }
    csm!.lightDirection.copy(RAY).negate();
    csm!.update();
    for (const l of csm!.lights) l.shadow.needsUpdate = true;
  }

  function takeStill(plan: PhotoPlan, camera: THREE.PerspectiveCamera): Still {
    if (still) throw new Error('look: a photo is being taken already');
    const before = { spec, quality, layers: camera.layers.mask, radii: csm?.lights.map((l) => l.shadow.radius), masks: csm?.lights.map((l) => l.shadow.camera.layers.mask) };
    const k = Math.min(1, WHOLE / Math.max(plan.width, plan.height));
    const [W, H] = [Math.round(plan.width * k), Math.round(plan.height * k)];
    const state: StillState = (still = { time: null, width: W, height: H, shift: null, mirror: null, view: new THREE.Matrix4(), quality: null });
    spec = { pixelRatio: 1, samples: plan.sharp === 2 ? 2 : 4, ao: 'full', bloom: false, ...STILL_BANDS };
    quality = 'high';
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    buildTargets();
    buildShadows(camera);
    csm!.lights.forEach((l, i) => {
      l.shadow.radius = 1;
      // the middle band is so fine here that the simple stand-ins would show
      if (i === 1) {
        l.shadow.camera.layers.disable(LAYER_SHADOW_FAR);
        l.shadow.camera.layers.enable(LAYER_DETAIL);
      }
    });
    const whole = new Sum(renderer, W, H);
    // the clear glow is mixed in by the output pass, the old one is added by the sum
    const clear = clearView ? new ClearGlow() : null;
    clear?.setSize(W, H);
    const old = clear ? null : new Glow(renderer, W, H, 0.16, 0.55, 1.05);
    let glowing: THREE.Texture | null = null;
    let sum: Sum | null = null;
    const home = camera.position.clone();
    const side = new THREE.Vector3();
    const up = new THREE.Vector3();

    /** The camera on its point of the lens, and the picture moved back so that what is in focus stays in place. */
    function pose(i: number, fullH: number): [number, number] {
      camera.position.copy(home);
      if (!plan.focus) return [0, 0];
      const s = shiftOf(i);
      const r = plan.focus.opening / 2;
      camera.updateMatrixWorld();
      side.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      camera.position.addScaledVector(side, s.lensX * r).addScaledVector(up, s.lensY * r);
      const pixels = fullH / 2 / Math.tan((camera.fov * Math.PI) / 360) / plan.focus.distance;
      return [-s.lensX * r * pixels, s.lensY * r * pixels];
    }

    return {
      whole(sc, i) {
        if (i === 0) {
          state.time = performance.now();
          home.copy(camera.position);
          whole.clear(renderer.toneMappingExposure);
        }
        const s = (state.shift = shiftOf(i));
        const [dx, dy] = pose(i, H);
        camera.setViewOffset(W, H, s.x + dx, s.y + dy, W, H);
        const picture = drawLight(sc, camera);
        whole.add(picture.texture, 0, 0, 1);
      },
      wholeDone() {
        const light = whole.finish(null);
        if (clear) glowMap.value = clear.render(renderer, light.texture);
        else glowing = old!.of(light);
        camera.position.copy(home);
        camera.clearViewOffset();
        camera.updateMatrixWorld();
        state.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        state.mirror = light.texture;
      },
      piece(sc, p, w, h, i) {
        const n = plan.sharp;
        const [width, height] = [w * n + 2 * BORDER, h * n + 2 * BORDER];
        if (state.width !== width || state.height !== height) {
          Object.assign(state, { width, height });
          buildTargets();
          // whatever has a size in pixels (glow of lamps, rain) goes by the height of the canvas: it gets that of the whole picture
          renderer.setSize(w, Math.min(16384, plan.height * n), false);
        }
        sum ??= new Sum(renderer, w, h);
        if (i === 0) sum.clear(renderer.toneMappingExposure);
        const s = (state.shift = shiftOf(i));
        const [dx, dy] = pose(i, plan.height * n);
        // moved by whole pixels as well, and read from where the piece then lies: what sticks to the screen averages out
        camera.setViewOffset(plan.width * n, plan.height * n, p.x * n - BORDER - s.roamX + s.x + dx, p.y * n - BORDER - s.roamY + s.y + dy, width, height);
        const picture = drawLight(sc, camera);
        sum.add(picture.texture, BORDER + s.roamX, height - (BORDER + s.roamY) - h * n, n);
      },
      pixels(p, w, h) {
        const place = [p.x / plan.width, 1 - (p.y + h) / plan.height, w / plan.width, h / plan.height] as const;
        const light = sum!.finish(glowing, place);
        glowPlace.value.set(...place);
        clearNow();
        // drops on the lens belong to the whole picture, not to every piece of it: a photo is taken without them
        const lens = outputPass.material.uniforms.wxLens?.value as THREE.Vector4 | undefined;
        if (lens) lens.x = 0;
        renderer.setViewport(0, 0, w, h);
        dayGrade?.(now.dusk, now.night);
        outputPass.render(renderer, null as unknown as THREE.WebGLRenderTarget, light, 0, false);
        renderer.setViewport(0, 0, renderer.domElement.width, renderer.domElement.height);
        const out = new Uint8Array(w * h * 4);
        const gl = renderer.getContext();
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
        return out;
      },
      end() {
        if (still !== state) return;
        still = null;
        camera.position.copy(home);
        camera.clearViewOffset();
        camera.layers.mask = before.layers;
        whole.dispose();
        old?.dispose();
        clear?.dispose();
        glowMap.value = null;
        glowPlace.value.set(0, 0, 1, 1);
        sum?.dispose();
        spec = before.spec;
        quality = before.quality;
        csm!.lightDirection.copy(sunDirection).negate();
        csm!.lights.forEach((l, i) => {
          l.shadow.radius = before.radii?.[i] ?? (i === 0 ? 1.6 : 1.2);
          if (before.masks) l.shadow.camera.layers.mask = before.masks[i]!;
        });
        picturesOf = null;
        buildTargets();
        buildShadows(camera);
        if (state.quality) applyQuality(state.quality);
        renderer.setRenderTarget(null);
      },
    };
  }

  // ── the end of loading: every shader before the first of the game ──────────────────
  /** A program without a user is deleted and has to be built again: each gets one user that never leaves. */
  const kept = new WeakSet<object>();
  const keepPrograms = (): void => {
    for (const p of renderer.info.programs ?? []) {
      if (kept.has(p)) continue;
      kept.add(p);
      p.usedTimes++;
    }
  };

  async function warmUp(sc: THREE.Scene, camera: THREE.PerspectiveCamera, more: readonly THREE.Object3D[], progress: (share: number) => void): Promise<WarmUp> {
    /** The loading screen moves on; not by pictures, which a hidden tab does not get. */
    const rest = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
    const programs = renderer.info.programs!;
    const before = programs.length;
    const ms = { ask: 0, wait: 0, shadows: 0 };
    // sun, shadows and passes as they are while playing; the picture itself would build its shaders one by one
    if (!csm || csmCamera !== camera || !sceneTarget) drawLight(sc, camera);
    adoptNew(sc); // hidden ones too, which the picture leaves out
    const group = new THREE.Group();
    group.name = 'once while loading';
    group.add(...standIns([...sc.children, ...more]));
    adoptNew(group, true);
    const all = [...group.children] as THREE.Mesh[];
    // 1. handed over in slices
    let t = performance.now();
    let slice = t;
    const some = new THREE.Object3D();
    for (let i = 0; i < all.length; i += 25) {
      some.children = all.slice(i, i + 25); // their parent stays as it is
      // some materials choose what they show just before they are drawn (vehicles/paint.ts)
      for (const o of some.children as THREE.Mesh[]) (o.material as THREE.Material).onBeforeRender(renderer, sc, camera, o.geometry, o, null as unknown as THREE.Group);
      renderer.setRenderTarget(sceneTarget);
      renderer.compile(some, camera, sc);
      renderer.setRenderTarget(null);
      if (performance.now() - slice < 30) continue;
      progress((0.5 * i) / all.length);
      await rest();
      slice = performance.now();
    }
    ms.ask = performance.now() - t;
    // the finishing passes are drawn without lights, each into a picture
    some.children = passExamples(sc, camera);
    renderer.setRenderTarget(workTarget ?? sceneTarget);
    renderer.compile(some, camera, new THREE.Scene());
    renderer.setRenderTarget(null);
    // 2. until the browser has built them
    t = performance.now();
    const ready = (p: THREE.WebGLProgram): boolean => (p as unknown as { isReady(): boolean }).isReady();
    let open = programs.filter((p) => !ready(p));
    const most = open.length;
    while (open.length && performance.now() - t < WARM_LIMIT) {
      progress(0.5 + 0.4 * (1 - open.length / most));
      await rest(15);
      open = open.filter((p) => !ready(p));
    }
    slice = performance.now();
    for (const p of [...programs]) {
      p.getUniforms(); // asked for with the first use otherwise, a few milliseconds each
      p.getAttributes();
      if (performance.now() - slice < 30) continue;
      await rest();
      slice = performance.now();
    }
    ms.wait = performance.now() - t;
    // 3. the shadows: drawn once, for the far bands only, so that no picture is needed on the graphics card
    t = performance.now();
    progress(0.9);
    group.clear();
    group.add(...all.filter((o) => o.castShadow));
    for (const o of group.children) o.layers.set(LAYER_SHADOW_FAR);
    sc.add(group);
    for (const b of bands) if (b) b.picture = -100;
    drawLight(sc, camera);
    renderer.setRenderTarget(null);
    sc.remove(group);
    ms.shadows = performance.now() - t;
    keepPrograms();
    progress(1);
    return { things: all.length, built: programs.length - before, programs: programs.length, ms };
  }

  function measure(sc: THREE.Scene, camera: THREE.PerspectiveCamera, frames = 10): number {
    const gl = renderer.getContext();
    const px = new Uint8Array(4);
    for (let i = 0; i < 3; i++) render(sc, camera); // shaders and shadow maps settle
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) render(sc, camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // waits until the graphics card is done
    return (performance.now() - t0) / frames;
  }

  return {
    warmUp,
    shownOnly,
    extend(make) {
      extension = make({
        renderer, scene, sky, fog, bounce, output: outputPass, clouds,
        sunLights: () => csm?.lights ?? [],
        base: () => now,
        sunDirection,
        depth: () => sceneTarget?.depthTexture ?? null,
        lastPicture: () => still?.mirror ?? (picturesOf === workTarget ? (workTarget?.texture ?? null) : null),
        now: pictureTime,
        lastView: () => (still?.mirror ? still.view : null),
      });
      for (const [m, a] of adopted) applyCsm(m, a);
    },
    viewDistance: VIEW_DISTANCE,
    sunDirection,
    get quality() {
      return quality;
    },
    resize(width, height) {
      cssW = Math.max(1, width);
      cssH = Math.max(1, height);
      if (!still) buildTargets();
    },
    trySpec(part) {
      const before = spec;
      spec = { ...spec, ...part };
      buildTargets();
      const sameShadows = before.shadowMapSize === spec.shadowMapSize && before.cascades.join() === spec.cascades.join();
      if (csmCamera && !(csm && sameShadows)) buildShadows(csmCamera);
    },
    setQuality(q) {
      auto = false;
      applyQuality(q);
    },
    chooseQuality(sc, camera, budgetMs = 9.5) {
      let chosen: Quality = 'low';
      // at most medium by itself: with every part of the game on, one measured moment at the start came out
      // high, medium or low on the same machine, and high then runs at 30 to 42 pictures a second; high is the player's choice
      for (const q of ['medium', 'low'] as const) {
        applyQuality(q);
        const ms = measure(sc, camera, 8);
        measured[q] = Math.round(ms * 100) / 100;
        if (ms <= budgetMs) {
          chosen = q;
          break;
        }
      }
      if (quality !== chosen) applyQuality(chosen);
      auto = true;
      return chosen;
    },
    measure,
    still: takeStill,
    setPixelRatio(ratio) {
      ratioOverride = ratio;
      buildTargets();
    },
    setFog(on) {
      fogOn = on;
      now.fog = on;
      fog.density = on ? HAZE : 0;
    },
    render,
    mirrorSheet,
    drawMirror,
    stats() {
      return {
        quality,
        auto,
        pixelRatio: renderer.getPixelRatio(),
        width: sceneTarget?.width ?? 0,
        height: sceneTarget?.height ?? 0,
        shadowCascades: spec.cascades.length,
        shadowDistance: spec.cascades[spec.cascades.length - 1]!,
        ao: spec.ao,
        bloom: clearView || spec.bloom,
        adoptedMaterials: adopted.size,
        measured: { ...measured },
        sky: skyInfo,
      };
    },
    setPreset(p, how) {
      const before = wish;
      wish = p;
      if (how === 'now') {
        changed = true;
        fade = null;
      } else if (wish !== before) softly();
    },
    setSun(at) {
      const was = calendarSun;
      calendarSun = at;
      if (!at || !was) return softly();
      const turned = Math.abs(((((at.bearing - was.bearing) % 360) + 540) % 360) - 180) * Math.cos((at.elevation * Math.PI) / 180);
      if (turned + Math.abs(at.elevation - was.elevation) > SET_DEG) softly();
      changed = true;
    },
    askNight(who, level) {
      if (level === null) nights.delete(who);
      else nights.set(who, level);
      const lowest = Math.min(1, ...nights.values());
      if (lowest === nightLevel) return;
      nightLevel = lowest;
      softly();
    },
    setDebugView(mode) {
      debugView = mode;
    },
  };
}
