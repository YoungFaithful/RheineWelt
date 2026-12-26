// Draws every shell in the sky at once: one drawing for the sparks, one for their light on the water, one for the smoke they
// leave, which the next burst lights up. The graphics chip works out where each spark is from a small table with one row per
// shell; nothing is moved from here. No lamp, no render target, no material made while it runs.
import * as THREE from 'three';
import { dark } from '../../../world/night/dark';
import { burns, COLOURS, FORM, lifeOf, SORTS, type Shell } from './shells';

/** Shells that can burn at the same time. */
export const MOST = 96;
const WIDE = 6;
/** Points of a picture (heart, blossom …). */
export const POINTS = 256;
/** Clouds of smoke that hang in the air at the same time, and seconds each lasts. */
const CLOUDS = 48;
const SMOKE = 16;
/** Light in the sky from which on the eye closes. Two or three shells of flowers have about 2, two golden willows 6, the end of the show over 30. */
const EYE = 6;

const SPARKS = /* glsl */ `
precision highp sampler2D;
uniform sampler2D uShells; uniform sampler2D uPictures;
uniform float uTime, uPixel, uGain, uWater;
uniform int uSparks, uParts;
varying vec2 vAt; varying vec3 vLight; varying vec3 vKind;
float dice(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
vec4 cell(int row, int k) { return texelFetch(uShells, ivec2(k, row), 0); }
vec3 ball(float i, float n) { float y = 1. - 2. * (i + .5) / n, a = i * 2.39996323; float r = sqrt(max(0., 1. - y * y)); return vec3(cos(a) * r, y, sin(a) * r); }
mat3 turned(float s) {
  float a = dice(s) * 6.283, b = dice(s + 3.7) * 6.283;
  return mat3(cos(a), 0., -sin(a), 0., 1., 0., sin(a), 0., cos(a)) * mat3(1., 0., 0., 0., cos(b), sin(b), 0., -sin(b), cos(b));
}
// where spark i is, t seconds after the burst
vec3 sparkAt(vec4 c0, vec4 c1, vec4 c4, vec4 c5, float i, float n, float t) {
  float wide = c1.y, drag = c4.x;
  int form = int(c1.x + .5);
  if (form == 3) {
    // up along its way, slower and slower, with a slight weave
    float s = clamp(t / c1.z, 0., 1.);
    float k = 1. - (1. - s) * (1. - s);
    vec3 p = mix(c5.xyz, c0.xyz, k);
    return p + vec3(sin(s * 19. + c1.w + i), 0., cos(s * 17. + c1.w + i)) * (.7 + i * .5) * (1. - s);
  }
  float late = 0.;
  vec3 dir, from = c0.xyz;
  float own = 1. + (dice(i + c1.w * 7.) - .5) * .09;
  if (form == 0) dir = turned(c1.w) * ball(i, n) * own;
  else if (form == 1) { float a = 6.28319 * i / n; dir = turned(c1.w * 1.7) * vec3(cos(a), 0., sin(a)); }
  else if (form == 2) {
    vec2 p = texelFetch(uPictures, ivec2(int(i / n * ${POINTS}.), int(c5.w + .5)), 0).xy;
    dir = vec3(c5.x, 0., c5.z) * p.x + vec3(0., p.y, 0.);
  }
  else if (form == 4) {
    float g = mod(i, 34.);
    vec3 to = ball(g, 34.) * (.45 + .6 * dice(g + c1.w));
    from += to * wide * .92;
    late = dice(g * 3.1 + c1.w) * .7;
    dir = ball(floor(i / 34.), ceil(n / 34.)) * .22;
  }
  else { float a = (i / n - .5) * 1.75 + (dice(i + c1.w) - .5) * .05; dir = (vec3(c5.x, 0., c5.z) * sin(a) + vec3(0., cos(a), 0.)) * (.75 + .35 * dice(i * 1.7 + c1.w)); }
  t = max(0., t - late);
  float e = 1. - exp(-drag * t);
  vec3 p = from + dir * wide * e;
  p.y -= 9.81 * c4.y / drag * (t - e / drag);
  return p + vec3(1.6, 0., .7) * t; // a light wind
}
// how brightly spark i burns, and in which colour
vec3 burning(vec4 c1, vec4 c2, vec4 c3, float glitter, float i, float t, out float light) {
  float life = c1.z, r = dice(i * 2.1 + c1.w);
  float dies = life * (.8 + .2 * r);
  light = 1. - smoothstep(dies * .6, dies, t);
  // the change runs through the ball, not over it all at once
  vec3 c = mix(c2.rgb, c3.rgb, smoothstep(c3.w - .1, c3.w + .1, t - r * .22));
  c = mix(c, vec3(2.6, 2.4, 2.), .6 * exp(-t * 6.));
  light *= 1. + 1.4 * exp(-t * 4.);
  // crackles white before it goes out
  float end = smoothstep(dies * .62, dies * .8, t) * step(.5, r) * (1. - glitter);
  return mix(c, vec3(2.8) * step(.6, dice(i + floor(uTime * 21.) * 1.7)), end * .7);
}
void hide() { gl_Position = vec4(2., 2., 2., 1.); }
#ifdef ON_WATER
void main() {
  int half_ = uSparks / 2, each = half_ * 2 + 1;
  int row = gl_InstanceID / each, rest = gl_InstanceID - row * each;
  vec4 c0 = cell(row, 0), c1 = cell(row, 1), c2 = cell(row, 2), c3 = cell(row, 3), c4 = cell(row, 4), c5 = cell(row, 5);
  float t = uTime - c0.w, size = c1.y, light;
  vAt = position.xy; vKind = vec3(0.);
  hide();
  if (t < 0. || uWater <= -999.) return;
  bool halo = rest == each - 1;
  bool rise = int(c1.x + .5) == 3;
  vec3 m, colour;
  if (halo) {
    m = rise ? sparkAt(c0, c1, c4, c5, 0., 1., t) : c0.xyz - vec3(0., c4.y * t * 1.5, 0.);
    float share = clamp(t / c1.z, 0., 1.);
    colour = mix(c2.rgb, c3.rgb, smoothstep(c3.w - .1, c3.w + .1, t));
    light = rise ? .4 : .9 * exp(-t * 7.) + .1 * (1. - share);
    if (rise) size = 6.;
  } else {
    float i = float(rest / 2) * 2. + .5 * float(rest - rest / 2 * 2), n = max(1., floor(float(uSparks) * c4.z));
    i = floor(i);
    if (i >= n || dice(i * 5.3 + c1.w) > floor(c4.w) / 100.) return;
    float back = float(rest - rest / 2 * 2) * .35 * c2.w;
    if (t < back) return;
    m = sparkAt(c0, c1, c4, c5, i, n, t - back);
    colour = burning(c1, c2, c3, fract(c4.w) / .9, i, t, light) * (back > 0. ? .5 : 1.);
  }
  // the mirror picture lies under the water; the light is seen where the line to it goes through the surface
  m.y = 2. * uWater - m.y;
  float up = cameraPosition.y - uWater, below = uWater - m.y;
  if (up <= .1 || below <= 0.) return;
  vec3 p = cameraPosition + (m - cameraPosition) * (up / (up + below));
  vec2 way = p.xz - cameraPosition.xz;
  float far = length(way);
  way /= max(far, .001);
  vec2 side = vec2(-way.y, way.x);
  // waves pull every light into an upright streak that breaks and wanders
  float w = float(rest) * .37;
  float sway = sin(uTime * 2.1 + w) + sin(uTime * 3.7 + p.x * .9 + w * 2.);
  float slant = up / max(far, 1.), away = distance(m, cameraPosition);
  float length_ = halo ? size * .9 * far / away / slant : far * .1;
  float width = halo ? size * .8 * far / away : max(far * .0026, .05);
  length_ = min(length_, far * .8);
  p.xz += side * (sway * far * .003 + position.x * width) + way * (position.y * length_ + (dice(w) - .5) * length_ * 2.);
  p.y = uWater;
  float fres = .02 + .98 * pow(1. - slant / sqrt(1. + slant * slant), 5.);
  vLight = max(vec3(0.), colour * light * fres * (halo ? .4 : .34 + .24 * sway)) * uGain;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}
#else
void main() {
  int each = uSparks + 1;
  int row = gl_InstanceID / each, rest = gl_InstanceID - row * each;
  vec4 c0 = cell(row, 0), c1 = cell(row, 1), c2 = cell(row, 2), c3 = cell(row, 3), c4 = cell(row, 4), c5 = cell(row, 5);
  float t = uTime - c0.w, life = c1.z;
  int form = int(c1.x + .5);
  bool trail = position.z > .5, halo = rest == each - 1;
  hide();
  vAt = position.xy; vKind = vec3(halo ? 2. : trail ? 1. : 0., 0., 0.);
  if (t < 0. || halo && trail) return;
  if (halo) {
    // the flash of the burst
    vec3 a = form == 3 ? sparkAt(c0, c1, c4, c5, 0., 1., t) : c0.xyz + vec3(0., form == 5 ? c1.y * .3 : -c4.y * t * 1.5, 0.);
    vec4 v = viewMatrix * vec4(a, 1.);
    v.xy += position.xy * (form == 3 ? 9. : c1.y * 1.5);
    float share = clamp(t / life, 0., 1.);
    vLight = mix(c2.rgb, vec3(2.5), .4 * exp(-t * 9.)) * (form == 3 ? .4 : (form == 5 ? .12 : .34) * exp(-t * 7.) + .03 * (1. - share)) * uGain;
    gl_Position = projectionMatrix * v;
    return;
  }
  float i = float(rest), n = max(1., floor(float(uSparks) * c4.z)), glitter = fract(c4.w) / .9;
  if (i >= n || dice(i * 5.3 + c1.w) > floor(c4.w) / 100.) return;
  float back = trail ? position.y : 0., step_ = c2.w / float(uParts);
  float t1 = t - back * c2.w - (form == 3 ? i * .03 : 0.);
  vec3 a = sparkAt(c0, c1, c4, c5, i, n, max(0., t1)), b = sparkAt(c0, c1, c4, c5, i, n, max(0., t1 - step_));
  float light;
  vec3 colour = form == 3 ? c2.rgb : burning(c1, c2, c3, glitter, i, t, light);
  if (form == 3) light = i < 1. ? 1. : .4;
  // close together in the first moment, they would be one white patch
  light *= mix(form == 5 ? .1 : .3, 1., smoothstep(0., form == 5 ? .8 : .35, t));
  vec4 va = viewMatrix * vec4(a, 1.), vb = viewMatrix * vec4(b, 1.);
  float away = max(1., -va.z), size = form == 3 ? 2.2 : 2.5;
  float least = uPixel * away * 2.2; // a glow needs a few points of the screen
  if (size < least) { light *= size / least; size = least; }
  if (trail) {
    vec2 along = va.xy / -va.z - vb.xy / -vb.z;
    float l = length(along);
    along = l > 1e-6 ? along / l : vec2(0., 1.);
    va.xy += vec2(-along.y, along.x) * position.x * size * (.95 - .4 * back);
    // what falls off a star cools down from its colour to a dull red
    colour *= mix(vec3(1.), vec3(1., .5, .24), smoothstep(.1, 1., back) * (.35 + .5 * glitter));
    light *= pow(1. - back, 1.2) * .42;
    if (t1 < 0.) light = 0.;
    vKind = vec3(1., t1, glitter * smoothstep(.12, .4, t / life) + float(rest) * 2.);
  } else {
    va.xy += position.xy * size * 1.25;
    // glittering stars go dark now and then
    light *= mix(1., step(.35, dice(i * 3.7 + floor(uTime * 15. + dice(i) * 15.) * 1.31)) * 1.4, glitter * smoothstep(.2, .6, t / life));
  }
  vLight = colour * light * uGain;
  gl_Position = projectionMatrix * va;
}
#endif`;

const LIGHT = /* glsl */ `
varying vec2 vAt; varying vec3 vLight; varying vec3 vKind;
uniform float uTime;
float dice(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float k;
  vec3 c = vLight;
  #ifdef ON_WATER
    k = exp(-3.2 * dot(vAt, vAt)) - .04;
  #else
    if (vKind.x > 1.5) { float r = dot(vAt, vAt); k = exp(-5. * r) * (1. - r); }
    else if (vKind.x > .5) {
      float x = vAt.x * vAt.x;
      k = (exp(-13. * x) + .28 * exp(-3. * x)) * (1. - x);
      // embers that stay where the star has lost them, each with its own flicker
      float who = floor(vKind.z * .5 + .001), glitter = clamp(vKind.z - who * 2., 0., 1.);
      float ember = floor(vKind.y * 15.), at = fract(vKind.y * 15.) - .5;
      float on = step(.42, dice(ember * 1.37 + who * 3.1 + floor(uTime * 11.) * .73)) * exp(-9. * at * at) * 2.3;
      k *= mix(1., on, glitter * .85);
    } else {
      float r = dot(vAt, vAt);
      k = (exp(-9. * r) * 1.5 + .3 * exp(-3. * r)) * max(0., 1. - r);
      // white in the middle
      c = mix(c, vec3(max(c.r, max(c.g, c.b))), .35 * exp(-14. * r));
    }
  #endif
  gl_FragColor = vec4(c * max(0., k), 1.);
}`;

const CLOUD = /* glsl */ `
attribute vec4 aPlace; attribute vec4 aLit;
varying vec2 vAt; varying vec3 vLight; varying float vSeed;
void main() {
  vAt = position.xy; vLight = aLit.rgb; vSeed = aLit.w;
  vec4 v = viewMatrix * vec4(aPlace.xyz, 1.);
  v.xy += position.xy * aPlace.w;
  gl_Position = aPlace.w > 0. ? projectionMatrix * v : vec4(2., 2., 2., 1.);
}`;
const PUFF = /* glsl */ `
varying vec2 vAt; varying vec3 vLight; varying float vSeed;
float dice(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(dice(i), dice(i + vec2(1., 0.)), f.x), mix(dice(i + vec2(0., 1.)), dice(i + 1.), f.x), f.y); }
void main() {
  float r = dot(vAt, vAt);
  if (r > 1.) discard;
  vec2 p = vAt * 2.3 + vSeed * 17.;
  float n = soft(p) * .5 + soft(p * 2.1 + 3.) * .3 + soft(p * 4.3 + 9.) * .2;
  gl_FragColor = vec4(vLight * smoothstep(.3, .85, n + .25 * (1. - r)) * (1. - r) * (1. - r), 1.);
}`;

/** Picture `n` as points in −1..1, x to the right for who stands before it, y up. */
export type Picture = readonly (readonly [number, number])[];

/** A spark: four corners of its glow (z 0), and a ribbon behind it (z 1, y = 0 at the star to 1 at the end). */
function sparkShape(parts: number): THREE.InstancedBufferGeometry {
  const p = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
  const index = [0, 1, 2, 0, 2, 3];
  for (let k = 0; k <= parts; k++) {
    p.push(-1, k / parts, 1, 1, k / parts, 1);
    const a = 4 + k * 2;
    if (k < parts) index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.instanceCount = 1;
  return g;
}

export class Sky {
  readonly root = new THREE.Group();
  /** Seconds of the show. */
  time = 0;
  /** What lights up from the sky now: colour and strength together. */
  readonly flash = new THREE.Color(0, 0, 0);
  /** Pictures stand upright and face the promenade: to the right for who looks at them. */
  front: readonly [number, number] = [1, 0];
  private table = new Float32Array(MOST * WIDE * 4);
  private shells: THREE.DataTexture;
  private lit: Shell[] = [];
  private smoke: Shell[] = [];
  private now: Shell[] = [];
  private place = new THREE.InstancedBufferAttribute(new Float32Array(CLOUDS * 4), 4);
  private shine = new THREE.InstancedBufferAttribute(new Float32Array(CLOUDS * 4), 4);
  private uniforms: Record<'uShells' | 'uPictures' | 'uTime' | 'uPixel' | 'uGain' | 'uWater' | 'uSparks' | 'uParts', THREE.IUniform>;
  private sparks_: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private water_: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private clouds: THREE.Mesh<THREE.InstancedBufferGeometry>;
  private drawn = new Set<string>();
  private sparks: number;

  constructor(pictures: readonly Picture[], private readonly most = 480, private readonly parts = 7) {
    this.sparks = most;
    this.shells = new THREE.DataTexture(this.table, WIDE, MOST, THREE.RGBAFormat, THREE.FloatType);
    const points = new Float32Array(POINTS * Math.max(1, pictures.length) * 4);
    pictures.forEach((p, k) => {
      for (let i = 0; i < POINTS; i++) points.set(p[Math.floor((i / POINTS) * p.length)]!, (k * POINTS + i) * 4);
    });
    const table = new THREE.DataTexture(points, POINTS, Math.max(1, pictures.length), THREE.RGBAFormat, THREE.FloatType);
    table.needsUpdate = this.shells.needsUpdate = true;
    this.uniforms = { uShells: { value: this.shells }, uPictures: { value: table }, uTime: { value: 0 }, uPixel: { value: 0.0005 }, uGain: { value: 1 }, uWater: { value: -1000 }, uSparks: { value: most }, uParts: { value: parts } };
    const quad = (): THREE.InstancedBufferGeometry => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.instanceCount = 1;
      return g;
    };
    const make = (name: string, g: THREE.InstancedBufferGeometry, vertexShader: string, fragmentShader: string, more: THREE.ShaderMaterialParameters = {}): THREE.Mesh<THREE.InstancedBufferGeometry> => {
      const m = new THREE.ShaderMaterial({ name, vertexShader, fragmentShader, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false, ...more });
      const mesh = new THREE.Mesh(g, m);
      mesh.name = name;
      mesh.frustumCulled = false;
      mesh.renderOrder = 8;
      // each is drawn once, with nothing in it, so that no shader is built when the first shell goes up
      mesh.onAfterRender = () => void this.drawn.add(name);
      this.root.add(mesh);
      return mesh;
    };
    this.sparks_ = make('fireworks', sparkShape(parts), SPARKS, LIGHT, { uniforms: this.uniforms });
    this.water_ = make('fireworks on the water', quad(), SPARKS, LIGHT, { uniforms: this.uniforms, defines: { ON_WATER: 1 } });
    const g = quad();
    g.setAttribute('aPlace', this.place);
    g.setAttribute('aLit', this.shine);
    this.clouds = make('fireworks smoke', g, CLOUD, PUFF);
    this.clouds.renderOrder = 7;
    this.root.name = 'fireworks';
  }

  /** Share of the sparks by the picture's quality. */
  setShare(k: number): void {
    this.sparks = this.uniforms.uSparks.value = Math.round((this.most * k) / 2) * 2;
  }

  /** Height of the water that mirrors it. */
  set water(y: number) {
    this.uniforms.uWater.value = y;
  }

  /** Lets one go; `at` of the shell may lie ahead. */
  light(s: Shell): void {
    this.lit.push(s);
    if (SORTS[s.sort].form !== 'rise' && s.sort !== 'core') this.smoke.push(s);
  }

  clear(): void {
    this.lit.length = this.smoke.length = 0;
    this.time = 0;
  }

  /** Once per picture. `pixels`: height of the picture. */
  update(camera: THREE.PerspectiveCamera, pixels: number): void {
    const { time, table } = this;
    this.lit = this.lit.filter((s) => time < s.at || burns(s, time));
    this.now = this.lit.filter((s) => burns(s, time)).slice(-MOST);
    const { now } = this;
    this.flash.setRGB(0, 0, 0);
    now.forEach((s, i) => {
      const o = SORTS[s.sort];
      const [a, b] = [COLOURS[s.a], COLOURS[s.b]];
      const axis = s.from ?? [this.front[0], 0, this.front[1]];
      table.set([
        s.x, s.y, s.z, s.at, FORM[o.form], o.wide * s.size, lifeOf(s), s.seed, ...a, o.trail, ...b, o.turns,
        o.drag, o.fall, o.dense, Math.round(Math.min(1, s.full) * 100) + Math.min(0.9, o.glitter * 0.9), ...axis, s.picture,
      ], i * WIDE * 4);
      const k = this.brightness(s);
      this.flash.r += a[0] * k, this.flash.g += a[1] * k, this.flash.b += a[2] * k;
    });
    if (now.length) this.shells.needsUpdate = true;
    this.sparks_.geometry.instanceCount = Math.max(1, now.length * (this.sparks + 1));
    this.water_.geometry.instanceCount = Math.max(1, now.length * (this.sparks + 1));
    this.uniforms.uTime.value = now.length ? time : -1e6;
    this.uniforms.uPixel.value = 1 / (pixels * camera.projectionMatrix.elements[5]! * 0.5);
    // the night's picture is exposed longer (look.ts); by day a shell is pale
    // and when the whole sky is full of long petals the eye closes a little, else they add up to one white patch
    const load = now.reduce((n, s) => n + SORTS[s.sort].dense * (0.4 + SORTS[s.sort].trail) * s.size * s.full * Math.max(0, 1 - (time - s.at) / lifeOf(s)), 0);
    this.uniforms.uGain.value = (0.35 + 0.65 * Math.min(1, dark.value)) * Math.min(1, Math.sqrt(EYE / Math.max(EYE, load)));
    this.sparks_.visible = now.length > 0 || !this.drawn.has('fireworks');
    this.water_.visible = now.length > 0 || !this.drawn.has('fireworks on the water');
    this.smoulder();
  }

  /** How much light a shell throws around it now. */
  private brightness(s: Shell): number {
    if (s.sort === 'rise') return 0;
    const t = this.time - s.at;
    return s.size * s.full * (1.6 * Math.exp(-t * 4) + 0.45 * Math.max(0, 1 - t / lifeOf(s)));
  }

  /** The clouds that older shells have left, in the light of those that burn now. */
  private smoulder(): void {
    const { time } = this;
    this.smoke = this.smoke.filter((s) => time < s.at + SMOKE);
    const there = this.smoke.filter((s) => time > s.at + 0.25).slice(-CLOUDS);
    there.forEach((s, i) => {
      const [o, t] = [SORTS[s.sort], time - s.at];
      const r = o.wide * s.size * (0.42 + 0.35 * (1 - Math.exp(-t * 0.5)) + 0.012 * t);
      const [x, y, z] = [s.x + 3.2 * t, s.y + (o.form === 'fan' ? o.wide * 0.35 : 0) - 2 * Math.min(t, 5), s.z + 1.4 * t];
      let [lr, lg, lb] = [0.012, 0.009, 0.008];
      for (const n of this.now) {
        const k = this.brightness(n);
        if (k < 0.02) continue;
        const c = COLOURS[n.a];
        const near = k * 0.11 / (1 + ((n.x - x) ** 2 + (n.y - y) ** 2 + (n.z - z) ** 2) / 26000);
        lr += c[0] * near, lg += c[1] * near, lb += c[2] * near;
      }
      const thick = s.full * Math.min(1, t / 0.9) * Math.max(0, 1 - t / SMOKE) * this.uniforms.uGain.value;
      this.place.setXYZW(i, x, y, z, r);
      this.shine.setXYZW(i, lr * thick, lg * thick, lb * thick, s.seed);
    });
    if (!there.length) this.place.setW(0, 0);
    this.place.needsUpdate = this.shine.needsUpdate = there.length > 0 || !this.drawn.has('fireworks smoke');
    this.clouds.geometry.instanceCount = Math.max(1, there.length);
    this.clouds.visible = there.length > 0 || !this.drawn.has('fireworks smoke');
  }

  state(): { burning: number; clouds: number; triangles: number } {
    const n = this.now.length;
    return { burning: n, clouds: this.clouds.visible ? this.clouds.geometry.instanceCount : 0, triangles: n * (this.sparks + 1) * (2 + 2 * this.parts + 2) };
  }
}
