// Weather in the light: takes the values the time of day has set in look.ts (its `LookParts`) and
// works the weather into them once per picture — sun, sky, clouds, sky light, haze, exposure.
// look.ts stays the owner; this is the only other file that touches those objects.
import * as THREE from 'three';
import type { LookParts } from '../look';
import type { WeatherValues } from './sim';
import { MIST_DENSITY, MIST_HEIGHT, hazeDensity } from './states';
import { wx } from './uniforms';

type Target = THREE.WebGLCubeRenderTarget;

/** Seconds a new sky light takes to replace the old one. */
const BLEND = 1.6;

/** Closed cloud over a town at night: overhead, over the far roofs, and fog. Far darker than the ground under a lamp. */
const NIGHT_CLOUD = new THREE.Color(0.0106, 0.0111, 0.0126);
const NIGHT_ROOFS = new THREE.Color(0.0182, 0.0162, 0.0158);
const NIGHT_FOG = new THREE.Color(0.0145, 0.0175, 0.0225);

const SKY_PARS = /* glsl */ `
uniform vec4 wxCeiling; // rgb of the closed ceiling at the zenith, a = share
uniform vec3 wxHorizon; // colour of the haze
uniform vec4 wxVeil;    // x haze over the horizon, y ground fog up to the top, z share of haze in the clear sky, w lightning
uniform vec3 wxFlashAt; uniform vec2 wxDrift;
vec3 wxSky( vec3 c, vec3 dir ) {
  float up = max( dir.y, 0.0 );
  if ( wxCeiling.a > 0.001 ) {
    // a low, ragged layer in front of an even one
    vec2 q = dir.xz / ( up + 0.16 );
    float a = noise( q * 1.3 + wxDrift, 0.0 ), b = noise( q * 3.1 + wxDrift * 1.7 + 5.0, 0.0 ), d = noise( q * 7.3 + wxDrift * 2.3, 1.0 );
    float rag = a * 0.55 + b * 0.32 + d * 0.16;
    float tone = 1.0 + rag * 0.34 * smoothstep( 0.02, 0.3, up );
    // an overcast sky is brightest overhead
    vec3 grey = mix( wxHorizon, wxCeiling.rgb * tone, smoothstep( 0.0, 0.45, up ) );
    float torn = clamp( wxCeiling.a * 1.5 - 0.25 + rag * 0.5, 0.0, 1.0 );
    c = mix( c, grey, wxCeiling.a > 0.97 ? 1.0 : torn * smoothstep( 0.0, 0.08, wxCeiling.a ) );
  }
  if ( wxVeil.w > 0.0 ) c += vec3( 0.75, 0.8, 1.0 ) * wxVeil.w * ( 0.35 + 1.9 * pow( max( dot( dir, wxFlashAt ), 0.0 ), 6.0 ) );
  float veil = max( wxVeil.z * exp( - up * 9.0 ), 1.0 - exp( - wxVeil.y / max( up, 0.012 ) - wxVeil.x / max( up, 0.02 ) ) );
  return mix( c, wxHorizon, dir.y <= 0.0 ? max( veil, step( 0.02, wxVeil.x + wxVeil.y ) ) : veil );
}
`;

export class WeatherLight {
  private u = {
    wxCeiling: { value: new THREE.Vector4(0, 0, 0, 0) },
    wxHorizon: { value: new THREE.Vector3() },
    wxVeil: { value: new THREE.Vector4() },
    wxFlashAt: { value: new THREE.Vector3(0, 0.2, 1) },
    wxDrift: { value: new THREE.Vector2() },
  };
  private skyU: Record<string, THREE.IUniform>;
  private pmrem: THREE.PMREMGenerator;
  private bakeScene = new THREE.Scene();
  private bakeSky: THREE.Mesh;
  private floor: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private env: Target | null = null;
  private next: Target | null = null;
  private blended = 1;
  /** Draws one sky light over another, all six sides and every step of roughness. */
  private blit = new THREE.Mesh(
    new THREE.BoxGeometry(5, 5, 5),
    new THREE.ShaderMaterial({
      uniforms: { envMap: { value: null }, share: { value: 1 }, lod: { value: 0 } },
      vertexShader: THREE.ShaderChunk.cube_vert,
      fragmentShader: 'varying vec3 vWorldDirection; uniform samplerCube envMap; uniform float share; uniform float lod; void main() { gl_FragColor = vec4( textureLod( envMap, vWorldDirection, lod ).rgb, share ); }',
      side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    }),
  );
  private blitCamera = new THREE.CubeCamera(1, 10, null as unknown as THREE.WebGLCubeRenderTarget);
  private waited = 0;
  private bakedFor: number[] = [];
  private sinceBake = Infinity;
  private cloudTime = 0;
  /** Counts sky-light bakes, for tests and measurements. */
  bakes = 0;
  private haze = new THREE.Color();
  private ceiling = new THREE.Color();
  private tmp = new THREE.Color();

  constructor(private p: LookParts) {
    const m = p.sky.material;
    m.fragmentShader = m.fragmentShader
      .replace('void main() {', `${SKY_PARS}\nvoid main() {`)
      .replace('gl_FragColor = vec4( texColor * skyGain, 1.0 );', 'gl_FragColor = vec4( wxSky( texColor * skyGain, direction ), 1.0 );');
    if (!m.fragmentShader.includes('wxSky( texColor')) console.warn('weather: the sky shader has changed, clouds stay as they are');
    Object.assign(m.uniforms, this.u);
    m.needsUpdate = true;
    this.skyU = m.uniforms as Record<string, THREE.IUniform>;
    this.pmrem = new THREE.PMREMGenerator(p.renderer);
    // a second mesh with the same material: the sky in the scene need not move for a bake
    this.bakeSky = new THREE.Mesh(p.sky.geometry, m);
    this.bakeSky.scale.setScalar(80);
    this.bakeSky.frustumCulled = false;
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshBasicMaterial({ toneMapped: false }));
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -0.6;
    this.bakeScene.add(this.bakeSky, this.floor);
  }

  /** `eyeY`, `groundY`: heights of the camera and of the ground below it. `interval`: least seconds between two bakes. */
  update(v: WeatherValues, flash: number, strikeBearing: number, eyeY: number, groundY: number, dt: number, interval: number, jump: boolean): void {
    const b = this.p.base();
    const u = this.u;
    const { day, dusk, night } = b;
    const mix = (x: number, y: number, k: number): number => x + (y - x) * k;
    // how bright the sky as a whole is at this time of day, against noon
    const level = b.bright;

    // fair weather: single clouds pass in front of the sun
    const passing = v.cloud > 0.4 && v.grey < 0.5 ? smooth(0.15, 0.6, Math.sin(this.cloudTime * 0.11) * Math.sin(this.cloudTime * 0.047 + 1)) * smooth(0.4, 0.55, v.cloud) * 0.6 : 0;
    const sun = v.sun * (1 - passing);
    for (const l of this.p.sunLights()) {
      l.intensity = b.sun * sun;
      l.color.copy(b.sunColour);
    }

    // the ceiling: whitish grey when thin, slate when thick; in town the night cloud is lamp-lit
    const lum = (0.74 - 0.52 * v.dense) * level;
    this.ceiling.setRGB(0.95, 0.985, 1.05, THREE.LinearSRGBColorSpace).lerp(this.tmp.setRGB(0.84, 0.97, 1.12, THREE.LinearSRGBColorSpace), v.dense).multiplyScalar(lum);
    const late = dusk / Math.max(1e-6, day + dusk);
    this.ceiling.multiply(this.tmp.setRGB(mix(1, 0.32, late), mix(1, 0.37, late), mix(1, 0.48, late), THREE.LinearSRGBColorSpace));
    this.ceiling.lerp(this.tmp.copy(NIGHT_CLOUD).multiplyScalar(1 - 0.25 * v.dense), night);
    u.wxCeiling.value.set(this.ceiling.r, this.ceiling.g, this.ceiling.b, v.grey);

    // haze has the colour of the sky at the horizon: that of the clear day, or a paler ceiling
    const pale = 0.8 + 0.12 * Math.max(v.mist, v.snow);
    const cover = smooth(0, 0.85, Math.max(v.grey, v.mist));
    this.haze.copy(b.haze).lerp(this.tmp.copy(this.ceiling).multiplyScalar(pale), cover);
    // at night the town shines on the clouds from below, most over the far roofs; fog between the lamps is blue-grey
    this.haze.lerp(this.tmp.copy(NIGHT_ROOFS).lerp(NIGHT_FOG, smooth(0.1, 0.6, v.mist)), cover * night);
    if (flash > 0) this.haze.addScalar(flash * 0.3 * Math.max(level, 0.25));
    u.wxHorizon.value.set(this.haze.r, this.haze.g, this.haze.b);
    const density = b.fog ? hazeDensity(v.visibility) : 0;
    const mist = b.fog ? v.mist * v.mist * MIST_DENSITY : 0;
    this.p.fog.color.copy(this.haze);
    this.p.fog.density = density + mist * 0.8;
    wx.wxHaze.value.set(density, mist, groundY + 1, 1 / MIST_HEIGHT);
    wx.wxHazeSun.value = (1 - night) * (1 - cover);

    // the sky meets the haze: above the horizon as much as the ground shows of it at 1 km
    const over = Math.max(0, density - hazeDensity(13600));
    const aboveMist = Math.exp(-Math.max(0, eyeY - groundY - 1) / MIST_HEIGHT);
    u.wxVeil.value.set(over * 45, mist * MIST_HEIGHT * aboveMist * 0.5, 0.75 * smooth(0, 0.6, v.grey), flash * Math.max(level, 0.3));
    const bearing = (strikeBearing * Math.PI) / 180;
    u.wxFlashAt.value.set(Math.sin(bearing), 0.12, -Math.cos(bearing)).normalize();

    // clouds: speed is added up, so a change of wind never makes them jump
    const speed = 0.35 + v.wind * 0.22;
    this.cloudTime += dt * speed;
    u.wxDrift.value.set(this.cloudTime * 0.0105, this.cloudTime * 0.0079);
    this.skyU.time!.value = this.cloudTime;
    this.skyU.cloudCoverage!.value = v.cloud;
    this.skyU.cloudDensity!.value = 0.5 + 0.35 * v.grey;
    // a disc behind closed cloud would shine through the haze
    this.skyU.showSunDisc!.value = smooth(0.3, 0.9, sun) * b.disc;

    // light from everywhere: the sky light carries most of it, this is the neutral rest
    const open = 1 - cover;
    // at night the clouds throw the town's own light back: what the moon no longer gives comes from there
    const closed = mix(0.72 + 0.28 * open - 0.34 * v.dense, 1 + 0.8 * (1 - sun), night);
    this.p.bounce.intensity = b.bounce * closed * (1 + 0.55 * v.snowCover * (day + 0.6 * dusk)) + flash * (0.5 + 0.4 * day);
    this.p.scene.environmentIntensity = b.env * (1 + 0.12 * cover);
    // the eye opens under a dark sky, but not so far that rain looks like noon
    this.p.renderer.toneMappingExposure = b.exposure * (1 + (0.22 + 0.24 * v.dense) * cover * (day + 0.25 * dusk) - v.snowCover * (0.13 * day + 0.052 * dusk + 0.38 * night));

    const white = Math.max(0.02 + 0.01 * night, 0.55 * (this.ceiling.g * v.grey + mix(b.haze.g, 0.62 * b.bright, day) * (1 - v.grey)) + 0.3 * sun * day * Math.min(1, b.sunShare.g));
    wx.wxLit.value.setRGB(0.96, 0.99, 1.04, THREE.LinearSRGBColorSpace).multiplyScalar(white + flash * 0.8 * Math.max(level, 0.25));

    this.skyLight(v, sun, b, dt, interval, jump);
  }

  /** Sky light and reflections follow the sky in steps, and every step fades in. */
  private skyLight(v: WeatherValues, sun: number, b: ReturnType<LookParts['base']>, dt: number, interval: number, jump: boolean): void {
    this.sinceBake += dt;
    const now = [(b.haze.r / b.bright) * 0.35, (b.haze.b / b.bright) * 0.35, b.sunUp / 40, (b.sunBearing / 120) * (1 - b.night), v.cloud, v.grey, v.dense * 1.5, v.mist * 0.5, v.snowCover * 0.6, sun * 0.25];
    const off = this.bakedFor.length ? now.reduce((m, x, i) => Math.max(m, Math.abs(x - this.bakedFor[i]!)), 0) : 1;
    if (this.blended >= 1 && (jump || (off > 0.07 && this.sinceBake > interval))) {
      if (off < 0.01) return;
      this.bakedFor = now;
      this.sinceBake = 0;
      this.bake(v, sun, b, jump || !this.env);
    } else if (this.blended < 1 && this.next && this.env) {
      // even steps of a cross-fade: each one takes its share of what is left
      this.waited += dt;
      if (this.waited < BLEND / 16) return;
      const step = Math.min(1 - this.blended, this.waited / BLEND);
      this.waited = 0;
      this.copy(this.next, this.env, step / (1 - this.blended));
      this.blended += step;
      if (this.blended > 0.999) {
        this.blended = 1;
        this.next.dispose();
        this.next = null;
      }
    }
  }

  private bake(v: WeatherValues, sun: number, b: ReturnType<LookParts['base']>, atOnce: boolean): void {
    this.bakes++;
    const u = this.skyU;
    const keep = { disc: u.showSunDisc!.value, gain: u.skyGain!.value, flash: this.u.wxVeil.value.w };
    const scale = 1 / b.bright;
    // the sky light is always baked at day strength; `env` of the time of day scales it down
    u.showSunDisc!.value = 0;
    u.skyGain!.value *= scale;
    this.u.wxVeil.value.w = 0;
    this.u.wxCeiling.value.multiplyScalar(scale).setW(v.grey);
    this.u.wxHorizon.value.multiplyScalar(scale);
    this.floor.material.color.copy(b.land).multiplyScalar(0.2 + 0.55 * sun).lerp(this.tmp.setRGB(0.5, 0.54, 0.6, THREE.LinearSRGBColorSpace), v.snowCover * 0.8);
    const made = this.pmrem.fromScene(this.bakeScene, 0, 0.1, 200, { size: 128 }) as unknown as Target;
    u.showSunDisc!.value = keep.disc;
    u.skyGain!.value = keep.gain;
    this.u.wxVeil.value.w = keep.flash;
    this.u.wxCeiling.value.multiplyScalar(1 / scale).setW(v.grey);
    this.u.wxHorizon.value.multiplyScalar(1 / scale);
    if (!this.env) {
      // one target for good: a new one would make every material look its program up again
      this.env = made;
      this.p.scene.environment = made.texture;
      return;
    }
    if (atOnce) {
      this.copy(made, this.env, 1);
      made.dispose();
      return;
    }
    this.next = made;
    this.blended = 0;
  }

  private copy(from: Target, to: Target, share: number): void {
    const r = this.p.renderer;
    const autoClear = r.autoClear;
    const u = this.blit.material.uniforms;
    u.envMap!.value = from.texture;
    u.share!.value = share;
    r.autoClear = false;
    this.blitCamera.renderTarget = to;
    for (let lod = 0; lod < to.texture.mipmaps!.length; lod++) {
      u.lod!.value = lod;
      this.blitCamera.activeMipmapLevel = lod;
      to.viewport.set(0, 0, to.width >> lod, to.width >> lod);
      this.blitCamera.update(r, this.blit as unknown as THREE.Scene);
    }
    to.viewport.set(0, 0, to.width, to.height);
    r.autoClear = autoClear;
  }
}

export function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
