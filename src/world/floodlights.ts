// Floodlight on a landmark comes from its lamps (switch `floodlightFromBelow`): the region says where they stand and where
// they aim (content/landmarks/floodlights.json), the landmark's own glass material works out per pixel what arrives. No light
// of the scene and no shader program of its own: a landmark without lamps has the same shader with a count of 0.
import * as THREE from 'three';
import data from '@region/content/landmarks/floodlights.json';
import { isOn } from '../core/switches';

interface Ring {
  /** Middle of the circle of lamps; they aim at the upright line through it. */
  ring: [number, number];
  radius: number;
  y: number;
  /** Degrees, 0 = east, 90 = south. */
  at: number[];
  power: number;
  /** Degrees above the horizon the lamp looks up. */
  tilt: number;
  /** Half angles of the cone in degrees: full light inside the first, none outside the second. */
  cone: [number, number];
  /** Share of white in its light; 0 (default) = the warm light of the ground lamps. */
  white?: number;
  /** Hangs under a ceiling and looks down (`tilt` -90): a small disc is drawn there. */
  ceiling?: boolean;
  /** Set into the ground: a disc of glass, glare around it, a little light on the paving. */
  paving?: boolean;
}
export interface Floodlights {
  lamps: Ring[];
  /** Upper edge and overhang of what sticks out of the wall. */
  ledges: [number, number][];
  /** A block before the wall that shades it: its middle, half width and half depth, the direction it looks (degrees), lower and upper edge. */
  block?: { at: [number, number]; half: [number, number]; looks: number; y: [number, number] };
  /** Light of the ground lamps that passes the wall and is caught under the eaves: begins at, still weak at, full from (heights), strength. */
  crown?: [number, number, number, number];
  /** Walls of cut stone: foot of the wall and height of a course; only where the model marks its stone (code 7.2 to 7.9). */
  courses?: [number, number][];
  /** Half stones round the tower. */
  halves?: number;
  top: number;
  spill: number;
  /** How much of the grey night light the walls lose: beside a floodlight the eye takes what is unlit for dark. */
  dim: number;
  tint: [number, number, number];
  /** Trees with a lamp of their own at the foot: place of the trunk and height of the ground. */
  trees?: { at: [number, number]; y: number }[];
}

/** Sizes of the shader's lists. */
export const MOST = { lamps: 20, ledges: 5, courses: 3, trees: 2 } as const;

const all = data as unknown as Record<string, Floodlights | string>;
export function floodlightsOf(name: string): Floodlights | null {
  const f = all[name];
  return f && typeof f !== 'string' && isOn('floodlightFromBelow') ? f : null;
}
const inUse = (): Floodlights[] => Object.keys(all).flatMap((name) => floodlightsOf(name) ?? []);

export interface Lamp {
  at: THREE.Vector3;
  aim: THREE.Vector3;
  /** Cosines of the cone: outer, inner; then the share of white. */
  cone: THREE.Vector3;
  power: number;
}
export function lampsOf(f: Floodlights, only: (r: Ring) => boolean = () => true): Lamp[] {
  const { degToRad } = THREE.MathUtils;
  return f.lamps.filter(only).flatMap((r) => r.at.map((d) => {
    const [c, s, up] = [Math.cos(degToRad(d)), Math.sin(degToRad(d)), degToRad(r.tilt)];
    return {
      at: new THREE.Vector3(r.ring[0] + r.radius * c, r.y, r.ring[1] + r.radius * s),
      aim: new THREE.Vector3(-c * Math.cos(up), Math.sin(up), -s * Math.cos(up)),
      cone: new THREE.Vector3(Math.cos(degToRad(r.cone[1])), Math.cos(degToRad(r.cone[0])), r.white ?? 0),
      power: r.power,
    };
  }));
}

/** Lamps in the paving of any landmark, for whoever draws the ground there. */
export const pavingLamps = (): { x: number; y: number; z: number }[] => inUse().flatMap((f) => lampsOf(f, (r) => r.paving === true).map(({ at }) => ({ x: at.x, y: at.y, z: at.z })));
/** Lamps under a ceiling. */
export const ceilingLamps = (): { x: number; y: number; z: number }[] => inUse().flatMap((f) => lampsOf(f, (r) => r.ceiling === true).map(({ at }) => ({ x: at.x, y: at.y, z: at.z })));
/** Metres from the middle of a trunk to its lamp, on the side away from the tower: there people come from, and photos show the trunk lit there. */
const BESIDE = 1.9;
export const treeLamps = (): { x: number; y: number; z: number }[] => inUse().flatMap((f) => (f.trees ?? []).map(({ at: [x, z], y }) => {
  const [cx, cz] = f.lamps[0]!.ring;
  const away = Math.hypot(x - cx, z - cz) || 1;
  return { x: x + ((x - cx) / away) * BESIDE, y, z: z + ((z - cz) / away) * BESIDE };
}));

/** The same for the bark of the trees (vegetation/foliage.ts): x, y, z and strength, which follows the night. */
export const uFootLamps = { value: Array.from({ length: MOST.trees }, () => new THREE.Vector4()) };
/** How strongly bark and leaves take it. */
export const uFootShare = { value: new THREE.Vector2(13, 3) };
export function lightTrees(night: number): void {
  const lamps = treeLamps();
  uFootLamps.value.forEach((v, i) => (lamps[i] ? v.set(lamps[i].x, lamps[i].y, lamps[i].z, night) : v.set(0, 0, 0, 0)));
}
/** Worked out per corner: the trunk's light fades with the height, on the side that looks to the lamp; leaves and twigs let it through from any side. */
export const footLampVertex = (leaves: boolean): string => `
vFootLamp = 0.0;
#ifdef USE_INSTANCING
if (uFootLamps[0].w > 0.0) {
  vec3 bark = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz${leaves ? '' : ', out1 = normalize(mat3(instanceMatrix) * objectNormal)'};
  for (int i = 0; i < ${MOST.trees}; i++) {
    vec3 to = uFootLamps[i].xyz - bark; float far1 = length(to);
    vFootLamp += uFootLamps[i].w * uFootShare.${leaves ? 'y * 0.6' : 'x * max(0.35 + 0.65 * dot(out1, to) / max(far1, 0.01), 0.0)'} * smoothstep(15.0, 1.0, far1) / (1.0 + 0.35 * far1);
  }
}
#endif
`;

const filled = <T>(n: number, of: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => of(i));
export function floodUniforms(name: string): Record<string, THREE.IUniform> {
  const f = floodlightsOf(name);
  const lamps = f ? lampsOf(f) : [];
  const [x, z] = f?.lamps[0]?.ring ?? [0, 0];
  const looks = THREE.MathUtils.degToRad(f?.block?.looks ?? 0);
  return {
    uFlood: { value: filled(MOST.lamps, (i) => (lamps[i] ? new THREE.Vector4(...lamps[i].at.toArray(), lamps[i].power) : new THREE.Vector4())) },
    uFloodAim: { value: filled(MOST.lamps, (i) => lamps[i]?.aim ?? new THREE.Vector3()) },
    uFloodCone: { value: filled(MOST.lamps, (i) => lamps[i]?.cone ?? new THREE.Vector3(0, 1, 0)) },
    uFloodLedge: { value: filled(MOST.ledges, (i) => new THREE.Vector2(...(f?.ledges[i] ?? [1e6, 1]))) },
    uFloodCourse: { value: filled(MOST.courses, (i) => new THREE.Vector2(...(f?.courses?.[i] ?? [1e6, 1]))) },
    uFloodBlock: { value: new THREE.Vector4(...(f?.block ? [...f.block.at, ...f.block.half] : [0, 0, 0, 0])) },
    uFloodBlockLooks: { value: new THREE.Vector4(Math.cos(looks), Math.sin(looks), ...(f?.block?.y ?? [0, 0])) },
    uFloodCrown: { value: new THREE.Vector4(...(f?.crown ?? [1e6, 1e6, 2e6, 0])) },
    uFloodRound: { value: new THREE.Vector3(x, z, f?.halves ?? 1) },
    /** Count, top, spill, dim. */
    uFloodNow: { value: new THREE.Vector4(lamps.length, f?.top ?? 0, f?.spill ?? 0, f?.dim ?? 0) },
    uFloodTint: { value: new THREE.Color(...(f?.tint ?? [1, 1, 1])) },
  };
}

/**
 * `floodAt(place, normal, steep, white)`, both in the world: light of the lamps that reaches this spot of the wall; `steep` comes back as
 * how much it grazes the wall from below (0 … 1), `white` as the share of white in it. `floodStone(place, steep, near)`: the relief of cut stone under such light.
 */
export const FLOOD_PARS = `
uniform vec4 uFlood[${MOST.lamps}], uFloodNow; uniform vec3 uFloodAim[${MOST.lamps}], uFloodCone[${MOST.lamps}], uFloodRound, uFloodTint;
uniform vec4 uFloodBlock, uFloodBlockLooks, uFloodCrown;
uniform vec2 uFloodLedge[${MOST.ledges}], uFloodCourse[${MOST.courses}];
// share of the light that passes the block on its way; metres inside it make a soft rim
float floodPast(vec3 at, vec3 to, float off) {
  vec2 c = uFloodBlockLooks.xy, p = at.xz - uFloodBlock.xy;
  vec3 a = vec3(p.y * c.x - p.x * c.y, at.y, dot(p, c)), d = vec3(to.z * c.x - to.x * c.y, to.y, dot(to.xz, c));
  d += vec3(lessThan(abs(d), vec3(1e-4))) * 1e-4;
  vec3 e = (vec3(-uFloodBlock.z, uFloodBlockLooks.z, -uFloodBlock.w) - a) / d, f = (vec3(uFloodBlock.z, uFloodBlockLooks.w, uFloodBlock.w) - a) / d;
  vec3 near = min(e, f), far = max(e, f);
  return 1. - smoothstep(0., .4, (min(min(far.x, min(far.y, far.z)), 1.) - max(max(near.x, max(near.y, near.z)), 0.)) * off);
}
float floodAt(vec3 at, vec3 n, out float steep, out float white) {
  float sum = 0.; steep = 0.; white = 0.;
  for (int i = 0; i < ${MOST.lamps}; i++) {
    if (float(i) >= uFloodNow.x) break;
    vec3 to = uFlood[i].xyz - at;
    bool up = uFloodAim[i].y > 0.;
    if (up ? to.y > .4 : to.y < 0.) continue; // nothing behind it, which spares the lower walls the lamps of the ledge
    float face = dot(to, n) + (up ? 0. : .3); // under a ceiling light comes back from all sides
    if (face <= 0.) continue; // the lamp stands behind this wall
    float off = length(to), cone = smoothstep(uFloodCone[i].x, uFloodCone[i].y, -dot(to, uFloodAim[i]) / off);
    if (cone <= 0.) continue;
    float open = 1.;
    if (up) for (int k = 0; k < ${MOST.ledges}; k++) {
      float over = at.y - uFloodLedge[k].x, below = uFloodLedge[k].x - uFlood[i].y;
      // how far from the wall the ray passes the ledge: closer than its edge = shade, with a narrow soft rim
      if (over > 0. && below > 0.) open *= smoothstep(.88, 1.12, face * over / ((over + below) * uFloodLedge[k].y));
    }
    if (up && open > 0. && uFloodBlock.z > 0.) open *= floodPast(at, to, off);
    float light = uFlood[i].w * open * cone * face / (off * max(off * off, .3));
    sum += light; white += light * uFloodCone[i].z; steep += light * clamp(-to.y / off, 0., 1.);
  }
  // what passes the wall on its way up is caught under the eaves; the deeper parts below them stay dark
  if (at.y > uFloodCrown.x) sum += uFloodCrown.w * mix(.1, 1., smoothstep(uFloodCrown.y, uFloodCrown.z, at.y)) * (max(-n.y, 0.) + .45 * (1. - abs(n.y)));
  steep /= max(sum, 1e-4); white /= max(sum, 1e-4);
  return sum;
}
float floodHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 4758.5); }
float floodStone(vec3 at, float steep, float near) {
  vec2 c = vec2(0.);
  for (int k = 0; k < ${MOST.courses}; k++) if (at.y > uFloodCourse[k].x) c = uFloodCourse[k];
  if (c.y <= 0.) return 1.;
  float row = floor((at.y - c.x) / c.y), up = at.y - c.x - row * c.y;
  float round = fract(atan(at.z - uFloodRound.y, at.x - uFloodRound.x) / 6.2831853) * uFloodRound.z;
  float stone = floor((round + mod(row, 2.)) * .5);
  // no stone sits quite upright: under light along the wall one is brighter than the next
  float relief = 1. + (floodHash(vec2(stone, row + c.x)) - .5) * .42 * steep;
  // the lower edge of a stone catches the light, its upper edge and the joint above lie in shade
  float dark = smoothstep(c.y - .05, c.y - .02, up) + 1. - smoothstep(.014, .026, up), bright = smoothstep(.022, .034, up) * (1. - smoothstep(.04, .075, up));
  return relief * (1. + near * steep * (bright * .35 - min(dark, 1.) * .55));
}`;
