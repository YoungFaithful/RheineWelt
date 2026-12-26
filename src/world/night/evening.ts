// Evening life behind the windows (switch `eveningWindows`): how many homes have light at which hour, in which rooms, in which
// tone, and what one sees behind the pane. Works inside the two shaders the houses have anyway (houses.ts): no program, light or
// draw call of its own. dark.ts still says from when on lamps are wanted; the hour here says who is up.
import * as THREE from 'three';
import { minuteOfDay, isDriven } from '../light-clock';

/** Share of the home windows with light, by the hour. Homes go dark slowly from seven in the evening on; a few never sleep. */
export const HOMES: readonly (readonly [hour: number, share: number])[] = [
  [0, 0.17], [1, 0.1], [2, 0.06], [3.5, 0.04], [5, 0.08], [6.5, 0.24], [7.5, 0.3], [9, 0.18], [14, 0.16], [16, 0.32], [17.5, 0.54],
  [19, 0.66], [20.5, 0.62], [22, 0.44], [23, 0.29], [24, 0.17],
];

export function homeShare(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const i = HOMES.findIndex(([at]) => at > h);
  const [[a, from], [b, to]] = [HOMES[i - 1]!, HOMES[i]!];
  return from + ((to - from) * (h - a)) / (b - a);
}

/** The hour the windows go by. Where the light was asked for by name (tests, a cheat), the clock may say noon at night: then a fitting one. */
export function windowHour(night: number, clock: number | null): number {
  if (clock !== null && !(night > 0.6 && clock > 9 && clock < 16)) return clock;
  return night > 0.6 ? 20 : 17.25;
}

/** x: how dark it is (dark.ts), y: share of the home windows with light, z: hours since noon, w: seconds, for the televisions. */
export const EVENING = { value: new THREE.Vector4() };

export function setEvening(night: number): void {
  const hour = windowHour(night, isDriven() ? minuteOfDay() / 60 : null);
  EVENING.value.set(night, homeShare(hour), (hour + 12) % 24, (performance.now() / 1000) % 3600);
}

/** Who has light: `r.x` belongs to the flat, `r.y` to the room. Both wander with the hours, so that lamps go on as well as off. */
export const WHO = /* glsl */ `
uniform vec4 uEvening;
float homeLit(vec2 r) { return step(fract(r.x + uEvening.z * .017), pow(uEvening.y, .3)) * step(fract(r.y + uEvening.z * .053), pow(uEvening.y, .7)); }
vec3 homeTone(float t) { return t < .4 ? vec3(1., .50, .17) : t < .74 ? vec3(1., .61, .27) : t < .92 ? vec3(1., .77, .50) : vec3(.80, .92, 1.); }`;

/** Vertex shader of the parts: which flat a window belongs to, from its place on the wall. Storeys of 2.9 m, flats 7 m wide, shops 12 m. */
export const WHERE = /* glsl */ `
{ vec3 at = instanceMatrix[3].xyz; vec2 wall = normalize(instanceMatrix[0].xz); float run = dot(at.xz, wall), row = floor(at.y / 2.9), front = floor(dot(at.xz, vec2(-wall.y, wall.x)) / 9.);
  bool trade = iTint2.w > .5; vec2 flatNo = vec2(floor(run / (trade ? 12. : 7.)) + row * 37., front + (trade ? 11. : 0.));
  vHome = vec4(bh(flatNo), bh(vec2(run * 1.7 + row * 5.3, front)), bh(flatNo + 41.), bh(vec2(run * 2.3 + row * 3.1, front + 17.))); }`;

/** A furnished room behind the pane, lit by its own lamp. `p`, `rd`: metres in the window's frame, sill at y = 0, the room towards −z. */
export const HOME_ROOM = /* glsl */ `
void homeRoom(vec3 p, vec3 rd, float seed, vec4 who, vec2 wh, float on, out vec3 day, out vec3 glow) {
  float a = fract(seed * 7.31), b = fract(seed * 13.7), c = fract(who.z * 29.3), e = fract(who.w * 41.9), kind = fract(who.w * 7.7 + who.y);
  float hw = max(wh.x * .5 + .7, 1.5), y0 = -.9, y1 = max(wh.y, 1.3) + .3, zb = -3. - 1.6 * a;
  vec3 t = vec3(((rd.x > 0. ? hw : -hw) - p.x) / rd.x, ((rd.y > 0. ? y1 : y0) - p.y) / rd.y, (zb - p.z) / rd.z);
  float m = min(t.x, min(t.y, t.z)); vec3 h = p + rd * m;
  // wallpaper by the flat: cream, ochre, pale green, grey blue, terracotta, white
  vec3 paper = c < .3 ? vec3(.62, .55, .43) : c < .48 ? vec3(.60, .46, .26) : c < .6 ? vec3(.44, .50, .38) : c < .7 ? vec3(.40, .46, .52) : c < .8 ? vec3(.55, .34, .24) : vec3(.66, .64, .60);
  vec3 col = m == t.y ? (rd.y > 0. ? vec3(.68, .66, .62) : vec3(.20, .13, .08)) : paper;
  vec3 up = m == t.y ? vec3(0., rd.y > 0. ? -1. : 1., 0.) : m == t.x ? vec3(rd.x > 0. ? -1. : 1., 0., 0.) : vec3(0., 0., 1.);
  if (m != t.y) {
    vec2 s = m == t.z ? h.xy : vec2(h.z + 1.7, h.y); float x = s.x - (b - .5) * 1.5;
    if (e < .34) { // a shelf up to under the ceiling, books in rows
      if (abs(x) < .75 && s.y < y1 - .45) { vec2 bk = vec2(floor(s.x / .055), floor((s.y + .9) / .34)); float f = fract((s.y + .9) / .34), r = bh(bk + seed * 50.);
        col = f < .09 || abs(x) > .71 ? vec3(.24, .15, .09) : f < .55 + .35 * r ? mix(vec3(.12, .09, .08), vec3(.52 * r + .1, .34 * bh(bk + 3.) + .08, .24 * bh(bk + 9.) + .06), .8) : vec3(.10, .07, .05); } }
    else if (e < .66) { // a cupboard and a picture above it
      if (abs(x) < .8 && s.y < .25) col = vec3(.22, .14, .08) * (.8 + .4 * step(.02, abs(x)));
      vec2 q = abs(vec2(x - .1, s.y - .85)) - vec2(.36, .26); float d = max(q.x, q.y); if (d < 0.) col = d > -.05 ? vec3(.12, .09, .06) : mix(vec3(.30, .38, .40), vec3(.55, .42, .26), smoothstep(.65, 1., s.y + .12 * sin(x * 9. + seed * 40.))); }
    else if (e < .86) { if (abs(x) < .46 && s.y < 1.12) col = abs(x) > .40 || s.y > 1.06 ? vec3(.74, .72, .68) : vec3(.60, .57, .52); } // the door
    if (s.y > y1 - .06) col = vec3(.7);
  }
  day = col * .26 * exp(-.42 * max(-h.z, 0.));
  // one lamp: under the ceiling, on a table by the wall, a kitchen's bright ceiling, or the television
  bool table = kind > .5 && kind < .76, kitchen = kind >= .76 && kind < .92, tele = kind >= .92;
  vec3 lamp = table ? vec3((b > .5 ? .62 : -.62) * hw, .35, zb + .6) : tele ? vec3((b - .5) * hw, .05, zb + 1.1) : vec3((b - .5) * .7, y1 - (kitchen ? .08 : .52), zb * .5);
  vec3 tone = tele ? vec3(.36, .58, 1.) * (.65 + .35 * bh(vec2(floor(uEvening.w * 2.5), seed))) : homeTone(kitchen ? max(who.z, .8) : who.z);
  float power = (table ? .55 : tele ? .5 : kitchen ? 1.25 : 1.) * (.75 + .5 * a);
  vec3 to = lamp - h; float d2 = dot(to, to);
  float lit = .16 + (.35 + .65 * max(dot(up, to) / sqrt(d2), 0.)) * 1.5 / (.55 + d2);
  // corners are darker than walls
  float cx = min(hw - abs(h.x), min(y1 - h.y, h.z - zb)); if (m == t.x) cx = min(y1 - h.y, h.z - zb); else if (m == t.y) cx = min(hw - abs(h.x), h.z - zb); else cx = min(hw - abs(h.x), y1 - h.y);
  lit *= .72 + .28 * smoothstep(0., .45, cx);
  glow = col * lit * tone * power * 2.4;
  float al = dot(lamp - p, rd); vec3 off = p + rd * al - lamp;
  if (!tele && al > 0. && al < m + .1) { // the shade, wider than high, and its cord
    float r = length(off * vec3(1., kitchen ? 2.6 : 1.35, 1.)), size = kitchen ? .2 : .17;
    if (!table && !kitchen && abs(off.x) < .008 && off.y > 0.) glow *= .3;
    glow = mix(glow, tone * power * (table ? vec3(3.4, 3., 2.6) : vec3(3.4)), smoothstep(size, size * .75, r)); }
  // on the sill and behind the glass: a plant, then net curtains, drapes, blinds
  vec3 q = p + rd * (.10 / max(-rd.z, .15)); float x = abs(q.x) / (wh.x * .5), y = q.y / wh.y;
  if (fract(seed * 51.7) > .66) { float px = q.x - (a - .5) * wh.x * .6, leaf = bn(q.xy * vec2(17., 13.) + seed * 70.) + .5 * bn(q.xy * 34.);
    float plant = max(step(abs(px), .07) * step(q.y, .11), step(length(vec2(px, (q.y - .27) * .9)), .10 + .13 * leaf) * step(.5, leaf)); glow *= 1. - .9 * plant; day = mix(day, vec3(.035, .06, .025), plant); }
  float fold = .80 + .20 * sin(q.x * 38. + 6. * bn(vec2(q.x * 3., seed * 90.))), cover = 0., through = .72; vec3 cloth = vec3(.62, .61, .58);
  float drawn = on * step(.74, fract(who.w * 23.1)); // in the evening some draw the curtains
  if (drawn > .5) { cover = x < .015 ? .5 : .97; cloth = c < .4 ? vec3(.66, .56, .42) : c < .6 ? vec3(.62, .40, .20) : c < .75 ? vec3(.52, .24, .17) : c < .88 ? vec3(.42, .47, .36) : vec3(.60, .60, .62); through = .62; }
  else if (a < .30) cover = .62;                                                                                    // full net curtain
  else if (a < .58) { cover = smoothstep(.60, .64, x + .03 * sin(q.y * 3. + seed * 20.)) * .95; cloth = mix(vec3(.50, .47, .42), vec3(.47, .28, .20), c * c); through = .42; } // side drapes
  else if (a < .68) cover = step(y, .46 + .012 * sin(q.x * 38.)) * .8;                                              // half height
  else if (a < .76) { cover = step(.35, y) * .92; cloth = vec3(.55, .53, .48); fold = .8 + .2 * step(.3, fract(q.y * 22.)); through = .3; } // venetian blind
  // cloth lit from behind: brightest where the lamp stands behind it
  vec2 spot = q.xy - lamp.xy; vec3 back = cloth * tone * power * fold * through * (.55 + 1.5 / (1. + 1.6 * dot(spot, spot)));
  day = mix(day, cloth * fold * .5, cover); glow = mix(glow, back, cover);
}
/** Light of a shop or a café: 1 while it is open, less for what stays on in the window at night, 0 where all is dark. \`z\`: hours since noon. */
vec3 cafeGlow(vec3 p, vec3 rd, vec3 r) { // lamps hang low over the tables, each lights its own piece of the wall
  float tz = (-2. - p.z) / rd.z; vec3 q = p + rd * tz, h = p + rd * ((-5. - p.z) / rd.z);
  vec2 l = vec2((fract(q.x / 1.7) - .5) * 1.7, q.y - 1.82), w = vec2((fract(h.x / 1.7) - .5) * 1.7, h.y - 1.7);
  vec3 c = r * vec3(1., .56, .24) * (.45 + 2.6 / (1. + 3.2 * dot(w, w)));
  if (abs(l.x) < .008 && l.y > 0.) c *= .4;
  return mix(c, vec3(4.2, 2.5, 1.15), smoothstep(.15, .11, length(l * vec2(1., 1.5))));
}
float tradeLit(vec4 who, bool service) {
  float z = uEvening.z, shut = service ? 9.5 + 2.8 * who.x : 6.5 + 1.5 * who.x, opens = service ? 21. + 2. * who.z : 19. + 2.5 * who.z;
  return z < shut || z > opens ? 1. : (service ? step(.6, who.z) * .12 : step(.35, who.z) * .3);
}`;

/** The simple walls farther away: a dot of light per window, by the same rule (names from `farMaterial` in houses.ts). */
export const FAR_GLOW = /* glsl */ `
if (vWin.x > 0. && vWin.w < .25 && uDark > 0.) {
  vec2 no = floor(vCell), home = vec2(floor(no.x / 3.), no.y) + vWall * 2.3;
  float t = farDice(home + 41.), w = farDice(no + vWall);
  float shine = mix(homeLit(vec2(farDice(home), w)) * (.45 + .8 * fract(w * 17.)), uEvening.y * .8, farTiny) * lampNow(uDark, mix(fract(w * 71.3), .4, farTiny));
  totalEmissiveRadiance += farGlass * shine * mix(homeTone(t), vec3(1., .66, .36), farTiny) * .85;
}`;
