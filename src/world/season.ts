// Summer or winter in everything that grows. One value for all shaders: 0 = in leaf, 1 = bare trees and dull lawns.
// main.ts sets it by the game's calendar (switch `winterTrees`) through `World.setWinter`.

export const winter = { value: 0 };

/** Broadleaf trees stand bare from about 10 November to the end of March. */
export const bareOn = (d: { month: number; day: number }): boolean => d.month === 12 || d.month <= 3 || (d.month === 11 && d.day >= 10);

/** GLSL: a lawn's colour in winter. Only what is green changes, by as much as it is green. */
export const WINTER_GREEN = /* glsl */ `
vec3 winterGreen( vec3 c, float winter ) {
  float green = clamp( ( c.g - max( c.r, c.b ) ) / max( c.g, 0.001 ) * 3.0, 0.0, 1.0 );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  return mix( c, mix( c, l * vec3( 1.12, 1.0, 0.62 ), 0.5 ) * 0.94, winter * green );
}`;
