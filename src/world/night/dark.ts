// How dark it is, as one number that rises evenly through the dusk: look.ts sets it by the sun, all lamps read it.
// Every lamp, window and car has its own moment (`seed`, 0 … 1) at which it goes on; by half of the way all are on.
import type * as THREE from 'three';

export const dark = {
  /** 0 = day; a trace over 0 = the lamps will be wanted soon; 0.5 = all are on; 1 = night. */
  value: 0,
  /** How much longer the picture is exposed than by day, as a share of the way to the night's. */
  open: 0,
};
/** The night's exposure against the day's. */
export const NIGHT_EXPOSURE = 1.75;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));

/** Whether this lamp is on by now, 0 … 1 while it warms up. */
export const lampOn = (seed: number, now = dark.value): number => clamp((Math.min(1, now * 2) * 1.12 - 0.04 - clamp(seed)) / 0.08);
/** A lamp's moment by its place or number: the same sum in the shaders, simple enough to come out alike there. */
export const seedAt = (x: number, z: number): number => (((x * 0.137 + z * 0.291) % 1) + 1) % 1;
export const seedOf = (id: number): number => (id * 0.618034) % 1;

/** GLSL: a lamp's strength now; `n` is the shared value above. A lamp in the last daylight is weaker than one at night. */
export const LAMP_NOW = /* glsl */ `
float lampNow(float n, float seed) { return clamp((min(1., n * 2.) * 1.12 - .04 - clamp(seed, 0., 1.)) / .08, 0., 1.) * (.6 + .8 * max(n - .5, 0.)); }
float seedAt(vec2 at) { return fract(at.x * .137 + at.y * .291); }
`;

/** Draws a mesh once, so that its shader is there before the evening, and hides it. */
export function warmUp<T extends THREE.Object3D>(o: T): T {
  o.frustumCulled = false;
  o.visible = true;
  o.onAfterRender = () => void (o.visible = false);
  return o;
}
