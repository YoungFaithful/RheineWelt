// The shaders of the white water, word for word from ruhrside.com (see ../README.md). `uSunDir`, `vWPos` and `uWaves` are
// given to them by look.ts.

/** Sheets, drops and mist beside a hull under way. */
export const SPRAY_HEAD = /* glsl */ `uniform float uNow, uPx;
varying vec4 vS;
varying vec4 vF;
varying vec3 vN;
flat varying float vPart;
const float G = 4.905;
/** From the boat's middle now to what left it t s ago, u ahead and l to the left of the middle, and went ahead with f m/s and l1 to the left. */
vec3 since(float t, float u, float l, float f, float l1) {
  float h = aBoat.w - aGoes.y * t, m = aBoat.w - aGoes.y * t * 0.5;
  vec2 ahead = vec2(sin(h), cos(h)), left = vec2(ahead.y, -ahead.x), p = ahead * (u + f * t) + left * (l + l1 * t) - vec2(sin(m), cos(m)) * aGoes.x * t;
  return vec3(p.x, 0.0, p.y);
}
/** Half the hull's width where the spray leaves it, s: 0 at the front to 1. */
float hullAt(float s) { return mix(aHull.y, aHull.z, 1.0 - pow(1.0 - clamp(s, 0.0, 1.0), aBlunt)); }
/** p beside the hull instead of in it: the side turns the water away, and who sits in an open boat sees none between the seats. */
vec3 beside(vec3 p, float side) {
  vec2 ahead = vec2(sin(aBoat.w), cos(aBoat.w)), left = vec2(ahead.y, -ahead.x);
  float u = dot(p.xz, ahead), l = dot(p.xz, left) * side, edge = aHull.x - aThrow.w, s = (aHull.x - u) / max(aThrow.w, 0.01);
  if (s < 0.0 || u < aProp.x) return p;
  float wide = (s < 1.0 ? hullAt(s) : mix(aHull.z, aHull.w, clamp((edge - u) / max(edge - aProp.x, 0.01), 0.0, 1.0))) * (1.0 + 0.07 * smoothstep(0.0, 0.25, p.y)) + 0.02;
  p.xz += left * side * max(0.0, wide - l);
  return p;
}
/** It comes in gulps. at: when it left the hull. */
float gulps(float at, float s, float side) { float n = aGoes.w * 40.0 + side * 2.1; return 0.72 + 0.16 * sin(at * 7.3 + s * 4.0 + n) + 0.14 * sin(at * 17.9 - s * 7.0 + n * 1.7) + 0.1 * sin(at * 31.0 + s * 19.0 + n * 2.3); }
/** In a turn the side it leans to throws more. */
float turned(float side) { return clamp(1.0 + 0.6 * side * aGoes.y, 0.4, 1.5); }
/** The sheet: what left the hull t ago at s, on one side. */
vec3 sheetAt(float s, float t, float side) {
  float g = gulps(uNow - t, s, side), up = aThrow.x * g * (1.0 - 0.6 * s) * turned(side), w = hullAt(s);
  vec3 p = since(t, aHull.x - s * aThrow.w, side * w, aGoes.x * 0.3, side * aThrow.y * (0.75 + 0.35 * g) * (1.0 - 0.35 * s));
  p.y = 0.45 * aGoes.z + up * t - G * t * t;
  return p;
}
`;
export const SPRAY_PLACE = /* glsl */ `
  {
    vPart = aPart; vS = vec4(0.0); vF = vec4(0.0); vN = vec3(0.0, 1.0, 0.0);
    vec3 p = vec3(0.0, -0.4, 0.0); // under water: not there
    if (aPart < 1.5) { // sheets: x the side and how far along the hull, y how long it has been flying
      float side = sign(position.x), s = abs(position.x) - 1.0, lasts = aThrow.x * 1.08 / G * (1.0 - 0.6 * s), t = position.y * lasts;
      if (aThrow.z > 0.02) {
        p = sheetAt(s, t, side);
        vec3 u = sheetAt(s + 0.02, t, side), v = sheetAt(s, t + 0.02, side), n = cross(u - p, v - p);
        vN = length(n) > 1e-7 ? normalize(n) : vec3(0.0, 1.0, 0.0);
        if (vN.y < 0.0) vN = -vN;
        p = beside(p, side);
        // the pattern flies with the water: it is of the moment it left the hull
        vS = vec4(s * aThrow.w * 0.16 + aGoes.w * 3.0, 0.45, 0.18 + position.y * 0.9 + 0.3 * (1.0 - aThrow.z) + 0.25 * s, uNow * 0.31 - t * 0.31);
        vF.x = smoothstep(-0.02, 0.12, p.y) * (1.0 - smoothstep(0.8, 1.0, s));
      }
    } else { // drops and mist: cards that face the eye, each thrown up again and again
      bool drop = aPart < 3.5;
      vec4 q = fract(aRnd + aGoes.w * vec4(7.13, 3.71, 5.37, 1.93));
      float often = drop ? 0.45 + 0.55 * q.w : 0.7 + 0.6 * q.w, turn = uNow / often + q.x * 7.0, t = fract(turn) * often, at = uNow - t;
      q = fract(q + floor(turn) * vec4(0.7549, 0.5698, 0.3819, 0.2361)); // another one each time
      bool jet = position.z > 0.68;
      float share = jet ? (position.z - 0.68) / 0.32 : position.z / 0.68;
      if (share < (jet ? aProp.z : aThrow.z)) {
        float side = q.x < 0.5 ? -1.0 : 1.0, s = fract(q.x * 2.0), big = fract(q.z * 13.7 + q.y * 3.1), up, l, l1, f, u, y0 = jet ? 0.03 : 0.45 * aGoes.z;
        s *= s;
        if (jet) { // behind the propeller: up, and a little to both sides
          up = aProp.y * (0.3 + 0.8 * q.y * q.y); l = side * s * aProp.w; l1 = side * (0.1 + 1.1 * q.z * q.z); f = aGoes.x * (0.05 + 0.2 * q.w); u = aProp.x - 0.5 * q.w;
        } else {
          float g = gulps(at, s, side);
          up = aThrow.x * g * (1.0 - 0.6 * s) * turned(side) * (0.45 + 0.8 * q.y); l = side * hullAt(s); l1 = side * aThrow.y * (0.45 + 0.95 * q.z); f = aGoes.x * (0.2 + 0.2 * q.w); u = aHull.x - s * aThrow.w;
          // some come off the sheet's edge late, and low
          if (q.w > 0.7) { float late = (q.w - 0.7) * 0.9; l += l1 * late; u -= (aGoes.x - f) * late; up *= 0.55; y0 += 0.05; }
        }
        float drag = drop ? mix(1.3, 0.2, big) : 2.2, run = (1.0 - exp(-drag * t)) / drag;
        vec3 c = since(t, u, l, 0.0, 0.0);
        float h = aBoat.w - aGoes.y * t;
        vec2 ahead = vec2(sin(h), cos(h)), v1 = ahead * f + vec2(ahead.y, -ahead.x) * l1;
        c.xz += v1 * run;
        c.y = y0 + up * run - G * t * t / (1.0 + 0.35 * drag * t);
        if (!jet) c = beside(c, side);
        vec3 eye = cameraPosition - aBoat.xyz - c;
        float away = length(eye);
        if (drop && c.y > -0.02) {
          vec3 v = vec3(v1.x, up, v1.y) * exp(-drag * t) - vec3(0.0, 2.0 * G * t, 0.0);
          float size = mix(0.0025, 0.013, pow(big, 7.0)), least = away * uPx, wide = max(size, least), speed = length(v);
          vec3 along = v / max(speed, 0.01), across = cross(along, eye / away);
          across = length(across) > 0.05 ? normalize(across) : normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
          vec3 upward = normalize(cross(eye, across));
          p = c + across * position.x * wide + upward * position.y * (wide + 0.006 * speed * abs(dot(upward, along)));
          vN = eye / away;
          vS = vec4(position.xy, size, q.x);
          vF = vec4(min(1.0, 0.25 + 0.75 * size / wide) * smoothstep(0.0, 0.03, t) * smoothstep(0.15, 0.5, away), clamp(size / least * 0.4 - 0.6, 0.0, 1.0), 0.0, 0.0);
        } else if (!drop) {
          float age = t / often, size = (0.16 + 0.3 * q.z) * (0.5 + 0.22 * (jet ? aProp.y : aThrow.x)) * (0.6 + 1.3 * sqrt(age));
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), upward = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          c.y = max(c.y, 0.0) + 0.5 * size;
          p = c + (right * position.x + upward * position.y) * size;
          vN = normalize(eye);
          vS = vec4(position.xy, age, q.x);
          vF = vec4(0.35 * smoothstep(0.0, 0.2, age) * (1.0 - age) * (1.0 - age) * smoothstep(0.6, 2.2, away), p.y - aGoes.z, size, 0.0);
        }
      }
    }
    transformed = aBoat.xyz + p;
    vNormal = normalize(normalMatrix * vN);
  }`;

/** Crown, column, drops and rings of something that falls into the water. */
export const SPLASH_HEAD = /* glsl */ `uniform float uNow, uPx;
varying vec4 vS;   // surface: metres from the middle, s, seed; sheets: round, along, how far it has torn, seed; drops and mist: corner, how big, seed
varying vec4 vF;   // surface: aFoam; others: how much of it is there, 0, 0, 0
varying vec3 vN;
flat varying float vPart;
const float G = 4.905;
float lumps(float a, float seed) { return 0.5 + 0.5 * (0.42 * sin(a * 3.0 + seed * 40.0) + 0.33 * sin(a * 7.0 - seed * 91.0) + 0.25 * sin(a * 13.0 + seed * 173.0)); }
/** The water of the crown that left at s (0: first) on the side a, t after the splash. */
vec3 crownAt(float a, float s, float t) {
  float l = lumps(a, aCrown.w), tip = (1.0 - s) * (1.0 - s);
  float up = aCrown.y * (0.62 + 0.38 * l) * pow(1.0 - s, 0.6) * (1.0 + 0.16 * tip * sin(a * 29.0 + aCrown.w * 211.0));
  float fly = max(t - s * (0.05 + 0.022 * aCrown.y), 0.0), away = aCrown.z * (0.6 + 0.4 * l) * (0.12 + 0.88 * (1.0 - s) * (1.0 - 0.5 * s)); // it opens as a bowl does
  vec2 d = vec2(cos(a), sin(a));
  float lean = dot(d, aGoes.xy) / (1.0 + length(aGoes.xy));
  vec2 q = d * (aCrown.x * (0.75 + 1.1 * s) + away * (1.0 + 0.8 * lean) * fly) + aGoes.xy * 0.35 * fly;
  return vec3(q.x, up * (1.0 + 0.35 * lean) * fly - G * fly * fly, q.y);
}
/** The same for the column, t after it started. */
vec3 coreAt(float a, float s, float t) {
  float l = lumps(a, fract(aCrown.w * 7.0)), fly = max(t - s * 0.34, 0.0), up = aCore.x * pow(1.0 - 0.94 * s, 0.5) * (0.82 + 0.18 * l);
  vec2 d = vec2(cos(a), sin(a)), bend = vec2(sin(s * 5.0 + aCrown.w * 50.0), cos(s * 4.0 + aCrown.w * 80.0));
  float knots = 0.75 + 0.5 * sin(s * 19.0 + aCrown.w * 130.0 + sin(a + s * 7.0)) * (0.35 + 0.65 * s); // it is shot up in gulps
  vec2 q = d * (aCrown.x * (0.1 + 0.75 * s * s) * knots + (0.08 + 0.34 * l * l) * fly) + bend * 0.16 * fly + aGoes.xy * 0.2 * fly;
  return vec3(q.x, up * fly - G * fly * fly, q.y);
}
`;
export const SPLASH_PLACE = /* glsl */ `
  {
    float t = uNow - aAt.w, seed = aCrown.w;
    vPart = aPart; vS = vec4(0.0); vF = vec4(0.0); vN = vec3(0.0, 1.0, 0.0);
    vec3 p = vec3(0.0, -0.3, 0.0); // under water: not there
    if (t < 0.0) { }
    else if (aPart < 0.5) { // the surface: a mound where the air comes up again, and the first wave
      if (t < aFoam.y + 1.5) {
        float r = position.x * aFoam.w, a = position.y * 6.2831853;
        vec2 d = vec2(cos(a), sin(a)) * r;
        float boil = aFoam.x * 0.16 * smoothstep(0.1, 0.5, t) * exp(-1.5 * max(t - 0.5, 0.0)) * exp(-2.2 * r * r / (aFoam.x * aFoam.x));
        float first = r - aCrown.x - 1.35 * t, wave = 0.12 * aFoam.z * exp(-first * first * 14.0) * exp(-0.9 * t) * smoothstep(0.0, 0.25, t);
        vS = vec4(d, t, seed); vF = aFoam;
        p = vec3(d.x, 0.015 + boil + wave, d.y) + vec3(aGoes.z, 0.0, aGoes.w) * t;
      }
    } else if (aPart < 2.5) { // the sheets
      bool crown = aPart < 1.5;
      float a = position.x * 6.2831853, s = position.y, own = crown ? t : t - aCore.y, speed = crown ? aCrown.y : aCore.x;
      if (own > 0.0 && speed > 0.5 && own < speed / G + 0.5) {
        const float e = 0.03;
        vec3 u, v;
        if (crown) { p = crownAt(a, s, own); u = crownAt(a + e * 3.0, s, own); v = crownAt(a, min(s + e, 1.0), own); }
        else { p = coreAt(a, s, own); u = coreAt(a + e * 3.0, s, own); v = coreAt(a, min(s + e, 1.0), own); }
        vec3 n = cross(u - p, v - p);
        vN = length(n) > 1e-7 ? normalize(n) : vec3(cos(a), 0.0, sin(a));
        if (dot(vN.xz, vec2(cos(a), sin(a))) < 0.0) vN = -vN;
        vS = vec4(position.x, s, own * G / speed, seed); // 1: the fastest of it is back
        vF.x = smoothstep(0.0, 0.22, p.y);
        p.y = max(p.y, -0.05);
      }
    } else { // drops and mist: cards that face the eye
      bool drop = aPart < 3.5;
      float share = drop ? aCore.z : aCore.w;
      if (position.z < share) {
        vec4 q = fract(aRnd + seed * vec4(7.13, 3.71, 5.37, 1.93));
        bool core = drop ? q.w < 0.3 && aCore.x > 1.0 : q.w < 0.45 && aCore.x > 1.0;
        bool froth = drop && !core && q.w < 0.56; // what leaps about low over the foam
        // most leave in strands, where the rim of the crown has its fingers
        float fingers = 23.0, a = (floor(q.x * fingers) + 0.5 + (fract(q.x * fingers) - 0.5) * (0.25 + q.z)) / fingers * 6.2831853, late = q.y * q.y;
        float from = core ? aCore.y + late * 0.3 : late * (0.06 + 0.022 * aCrown.y), fly = t - from;
        float big = fract(q.z * 13.7 + q.y * 3.1), l = lumps(a, seed);
        vec2 d = vec2(cos(a), sin(a));
        vec3 v0 = core ? vec3(d.x, 0.0, d.y) * (0.15 + 1.1 * q.z * q.z) + vec3(0.0, aCore.x * (1.12 - 0.85 * late) * (0.75 + 0.3 * big), 0.0)
                       : vec3(d.x, 0.0, d.y) * aCrown.z * (0.25 + 1.0 * q.z) * (1.0 - 0.5 * late) + vec3(0.0, aCrown.y * (0.55 + 0.45 * l) * (1.12 - 0.8 * late) * (0.7 + 0.45 * big), 0.0);
        v0.xz += aGoes.xy * (core ? 0.2 : 0.45);
        vec3 p0 = vec3(d.x, 0.0, d.y) * aCrown.x * (core ? 0.2 : 0.75 + 0.8 * late);
        if (froth) {
          float far = sqrt(fract(q.z * 5.3)) * 0.85;
          fly = t - q.y * (0.35 + 0.13 * aCrown.y);
          v0 = vec3(d.x * 0.5, aCrown.y * (0.1 + 0.3 * q.z * q.z) * (1.15 - far), d.y * 0.5);
          p0 = vec3(d.x, 0.0, d.y) * aFoam.x * far * (0.35 + 0.65 * q.y);
        }
        if (fly > 0.0) {
          if (drop) {
            // fine ones are soon slowed by the air
            float drag = mix(1.1, 0.15, big), size = mix(0.002, 0.016, pow(big, 9.0)) * (0.7 + 0.5 * sqrt(aCrown.x * 3.0)) * min(1.0, 0.25 + aFoam.x * 0.75), run = (1.0 - exp(-drag * fly)) / drag;
            vec3 c = p0 + v0 * run - vec3(0.0, G * fly * fly / (1.0 + 0.35 * drag * fly), 0.0), v = v0 * exp(-drag * fly) - vec3(0.0, 2.0 * G * fly, 0.0);
            if (c.y > -0.02) {
              vec3 eye = cameraPosition - aAt.xyz - c;
              float away = length(eye), least = away * uPx, wide = max(size, least), speed = length(v);
              vec3 along = v / max(speed, 0.01), side = cross(along, eye / away);
              side = length(side) > 0.05 ? normalize(side) : normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
              vec3 up = normalize(cross(eye, side));
              float end = abs(dot(up, along));
              p = c + side * position.x * wide + up * position.y * (wide + 0.0045 * speed * end);
              vN = eye / away;
              vS = vec4(position.xy, size, q.x);
              vF = vec4(min(1.0, 0.25 + 0.75 * size / wide) * smoothstep(0.0, 0.02, fly) * smoothstep(0.15, 0.5, away), clamp(size / least * 0.4 - 0.6, 0.0, 1.0), 0.0, 0.0);
            }
          } else {
            float lasts = 0.8 + 0.22 * (aCrown.y + aCore.x * 0.5) + q.y * 0.5, age = fly / lasts;
            if (age < 1.0) {
              float run = (1.0 - exp(-2.6 * fly)) / 2.6, size = (0.22 + 0.5 * q.z) * (0.3 + 0.11 * aCrown.y) * (0.6 + 1.5 * sqrt(age));
              vec3 c = p0 + v0 * vec3(0.9, 0.85, 0.9) * run - vec3(0.0, 0.55 * fly * fly, 0.0) + vec3(0.35, 0.0, 0.16) * fly * fly * 0.5;
              vec3 eye = cameraPosition - aAt.xyz - c;
              vec3 side = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
              p = c + (side * position.x + up * position.y) * size;
              vN = normalize(eye);
              vS = vec4(position.xy, age, q.x);
              vF = vec4(smoothstep(0.0, 0.2, age) * (1.0 - age) * (1.0 - age) * smoothstep(0.4, 1.6, length(eye)), p.y, size, 0.0);
            }
          }
        }
      }
    }
    transformed = aAt.xyz + p;
    vNormal = normalize(normalMatrix * vN);
  }`;

/** What all of it looks like. */
export const LOOK = /* glsl */ `
  float sRough = 0.35, sThrough = 0.0;
  vec3 sN = normalize(vN);
  if (vPart < 0.5) {
    vec2 q = vS.xy;
    float r = length(q), t = vS.z, age = t / vF.y, seed = vS.w;
    vec2 out2 = q / max(r, 0.02), slope = vec2(0.0);
    if (r > vF.w * 0.995) discard;
    // two trains of rings: long ones run ahead, short ones follow
    float live = exp(-0.42 * t) * (1.0 - smoothstep(0.7, 1.0, r / vF.w));
    float b1 = 0.3 + 1.35 * t - r, b2 = 0.15 + 0.72 * t - r, w1 = 0.5 + 0.55 * t, w2 = 0.3 + 0.35 * t;
    float s1 = cos(b1 * 6.2831853 / (0.62 + 0.16 * t)) * smoothstep(-0.25, 0.1, b1) * exp(-b1 * b1 / (w1 * w1));
    float s2 = cos(b2 * 6.2831853 / (0.2 + 0.05 * t)) * smoothstep(-0.1, 0.05, b2) * exp(-b2 * b2 / (w2 * w2));
    slope += out2 * (s1 * 0.5 + s2 * 0.42) * vF.z * live;
    // where the water boils, and where the drops come down again
    vec4 small = texture2D(uWaves, q * 0.42 + vec2(seed * 7.0, t * 0.23)), fine = texture2D(uWaves, q * 1.3 + vec2(-t * 0.6, seed * 5.0));
    float spread = vF.x * (1.0 - 0.75 * exp(-2.4 * t)) * (1.0 + 0.05 * t), in1 = 1.0 - smoothstep(0.35, 1.0, r / spread);
    float rains = smoothstep(0.25, 0.6, t) * exp(-1.3 * max(t - 0.9, 0.0)) * (1.0 - smoothstep(0.5, 1.15, r / (spread * 1.8)));
    slope += (small.rg * 2.0 - 1.0) * (0.8 * in1 * exp(-0.7 * t)) + (fine.rg * 2.0 - 1.0) * (0.7 * rains * vF.z);
    // foam: solid at first, then a web whose holes get wider, then scraps
    vec2 f = q / (1.0 + 0.09 * t);
    float web = texture2D(uWaves, f * 0.33 + seed).a * 0.55 + texture2D(uWaves, f * 0.9 + seed * 3.0).a * 0.45, lump = texture2D(uWaves, f * 0.11 + seed * 1.7).b;
    float much = clamp(mix(1.1, 0.74, smoothstep(0.4, 2.2, t)) * (1.0 - smoothstep(0.1, 1.1, r / spread + (lump - 0.5) * 1.5 + (small.b - 0.5) * 0.5)) * (1.0 - age * age) * smoothstep(0.0, 0.12, t), 0.0, 1.0) * step(age, 1.0);
    float foam = smoothstep(1.0 - much, 1.0 - much + 0.45, web * 0.9 + small.a * 0.15) * smoothstep(0.03, 0.2, much);
    // from far off and along the water the web is too fine for its picture: what is left is how much there is
    vec3 to = vWPos - cameraPosition;
    foam = mix(foam, 0.62 * much, smoothstep(0.04, 0.22, length(to) * 0.0015 / max(abs(normalize(to).y), 0.03)));
    // the fine bubbles under it
    float milk = 0.6 * (1.0 - smoothstep(0.3, 1.5, r / spread + (lump - 0.5) * 0.8)) * (1.0 - smoothstep(0.1, 0.8, age)) * (0.6 + 0.5 * lump) * smoothstep(0.05, 0.3, t);
    float ring = min(length(slope) * 1.15, 0.6) * (1.0 - smoothstep(0.75, 1.0, r / vF.w));
    float a = 1.0 - (1.0 - foam * 0.93) * (1.0 - milk) * (1.0 - ring);
    if (a < 0.006) discard;
    vec3 c = mix(vec3(0.016, 0.026, 0.026), vec3(0.5, 0.68, 0.67), milk / max(milk + ring * (1.0 - milk), 1e-3));
    diffuseColor = vec4(mix(c, vec3(0.86, 0.9, 0.9) * (0.75 + 0.35 * web), clamp(foam * 0.93 / a, 0.0, 1.0)), a);
    sRough = mix(0.07, 0.7, max(foam, milk));
    sN = normalize(vec3(-slope.x, 1.0, -slope.y) + uSunDir * 0.9 * max(foam, 0.6 * milk)); // bubbles take the light from the side as well
  } else if (vPart < 2.5) {
    float torn = vS.z, core = step(1.5, vPart);
    vec4 big = texture2D(uWaves, vec2(vS.x * 2.0, vS.y * 0.55 + vS.w * 3.0)), thin = texture2D(uWaves, vec2(vS.x * 7.0, vS.y * 1.1 - vS.w * 5.0));
    float n = big.a * 0.42 + thin.a * 0.4 + big.b * 0.28, holds = mix(0.22, 0.88, smoothstep(0.0, 0.85, torn * (1.2 - 0.4 * vS.y) - 0.1 * core)) + 0.25 * (1.0 - smoothstep(0.0, 0.25, vS.y)) + 0.3 * (1.0 - vF.x);
    float body = smoothstep(holds, holds + 0.2, n), a = body * mix(0.42, 0.97, smoothstep(0.35, 0.8, n + 0.2 * core));
    if (a < 0.01) discard;
    diffuseColor = vec4(mix(vec3(0.3, 0.38, 0.385), vec3(0.9), smoothstep(0.35, 0.85, n + 0.15 * core)), a);
    sN = normalize(sN + (viewNormalToWorld(vec3(0.0, 0.0, 1.0))) * 0.35 + vec3(big.r - 0.5, thin.b - 0.5, big.g - 0.5) * 1.6);
    sRough = 0.22; sThrough = 1.0;
  } else if (vPart < 3.5) {
    float r2 = dot(vS.xy, vS.xy);
    if (r2 >= 1.0) discard;
    diffuseColor = vec4(vec3(0.88) * mix(1.0, 0.35 + 0.8 * r2, vF.y), (1.0 - smoothstep(0.3, 1.0, r2)) * 0.8 * vF.x); // near by one sees through the middle of a drop
    sN = normalize(sN * sqrt(1.0 - r2) + viewNormalToWorld(vec3(vS.xy, 0.0)));
    sRough = 0.12; sThrough = 1.0;
  } else {
    float r2 = dot(vS.xy, vS.xy), n = texture2D(uWaves, vS.xy * 0.13 + vS.w * 9.0).b * 0.6 + texture2D(uWaves, vS.xy * 0.34 + vS.w * 4.0 + vS.z * 0.05).b * 0.4;
    float a = smoothstep(1.0, 0.1, r2 + (0.5 - n) * 1.7) * 0.05 * vF.x * smoothstep(0.0, 0.5 * vF.z, vF.y) * (1.0 - r2) * (1.0 - r2);
    if (r2 >= 1.0 || a < 0.0006) discard;
    diffuseColor = vec4(vec3(0.8), a);
    sRough = 1.0; sThrough = 1.0;
  }
  diffuseColor.rgb *= diffuse; // the colour of the material: white, but for the water of a road (src/vehicles/puddles/)
  // spray throws the sun's light every way, most of it on
  if (sThrough > 0.5) diffuseColor.rgb *= 1.0 + 0.9 * pow(max(dot(normalize(vWPos - cameraPosition), uSunDir), 0.0), 4.0);`;

/** The waves behind a hull: bow wave, crests along the arms, the heap behind the stern. */
export const SWELL = /* glsl */ `
uniform vec4 uHull; // half the stern's width, beam, how far the boat has come up onto the water, of the angle of the arms
float swell(float o, float b, float s, float a, float high, float v) {
  float B = uHull.y, T = uHull.x, k0 = 9.81 / max(v * v, 4.0);
  // the bow wave: steep on its outer side, broader and lower as it runs off
  float wide = 0.15 * B + 0.045 * b, e = (o - a) / wide, bow = exp(-e * e * (e > 0.0 ? 2.0 : 0.7)) * smoothstep(0.0, 0.16 * B + 0.05 * v, b) / (1.0 + b / (5.0 * B));
  // crests one behind the other along the arm, each at an angle to it; and the round ones across, which only a slow boat drags along
  float crest = 0.5 + 0.5 * cos(max(1.5 * k0, 5.4 / (0.9 + 0.55 * B)) * (0.816 * b - 0.577 * o)), out1 = o / max(a, 0.1);
  float run = (crest * crest * 1.5 - 0.55) * smoothstep(0.4, 0.85, out1) * (1.0 - smoothstep(0.95, 1.3, out1)) * smoothstep(1.2 * B, 3.0 * B, b) / (1.0 + b / (12.0 * B));
  float across = cos(k0 * s) * (1.0 - uHull.z) * (1.0 - smoothstep(0.45, 1.0, out1)) * smoothstep(0.0, 1.5, s) / (1.0 + s / (8.0 * B));
  // behind the stern: two ridges from its corners that meet, the water heaps up there and runs off in ripples
  float q = max(s, 0.0) / (1.0 * T + 0.2 * v), near = 1.0 - smoothstep(0.0, 1.0, q), r = (o - T * 0.95 * near) / (0.26 * T + 0.1 * B * min(q, 2.5));
  float stern = step(0.0, s) * exp(-r * r) * smoothstep(0.0, 0.5, q) * (0.75 + 0.5 * smoothstep(0.4, 1.0, q)) * exp(-0.42 * max(q - 1.1, 0.0)) * (q > 1.1 ? 0.55 + 0.45 * cos((q - 1.1) * 3.4) : 1.0);
  return high * (bow + 0.5 * run + 0.3 * across + stern * mix(0.45, 1.0, uHull.z));
}
`;
export const WAKE_PLACE = /* glsl */ `
  {
    vec4 place = mix(aAPlace, aBPlace, position.z), way = mix(aAWay, aBWay, position.z), wave = mix(aAWave, aBWave, position.z), stir = mix(aAFoam, aBFoam, position.z);
    float age = max(uNow - place.w, 0.0), gone = age * wave.y, far = 9.0 + 2.0 * uHull.y;
    // the wedge behind every boat is as wide, whatever its speed; here it stops after some metres
    float a = way.w + far * (1.0 - exp(-0.354 * uHull.w * gone / far)), b = wave.z + gone, s = wave.w + gone, side = sign(position.x), t = abs(position.x);
    float edge = a * 1.12 + 0.3 * uHull.y + 0.12 * b, o = mix(way.z, edge, t);
    float lives = 1.0 - smoothstep(0.55, 1.0, age / 10.0), high = wave.x * lives;
    float h = swell(o, b, s, a, high, wave.y), lift = 0.5 * (h + sqrt(h * h + 4e-4)); // it can only rise over the flat water
    float froth = stir.y * step(0.0, s) * exp(-0.5 * age) * (1.0 - smoothstep(0.5, 1.3, o / (uHull.x + 0.3 * sqrt(max(s, 0.0)))));
    vec2 w = place.xz + way.xy * side * o;
    lift += froth * 0.07 * (1.0 + sin(w.x * 3.1 + w.y * 1.3 + uNow) * sin(w.y * 3.7 - w.x * 1.1) + 0.6 * sin(w.x * 6.7 - w.y * 5.1) * sin(w.y * 7.9 + w.x * 2.3 - 2.0 * uNow)); // boiling
    transformed = vec3(w.x, place.y + 0.012 + lift * (1.0 - smoothstep(0.85, 1.0, t)), w.y);
    vRun = vec4(side * o, b, s, age); vWide = vec4(a, way.z, high, wave.y); vStir = vec3(stir.xy, t); vLeft = way.xy;
    
  }`;
export const WAKE_LOOK = /* glsl */ `
  {
    float o = abs(vRun.x), b = vRun.y, s = vRun.z, age = vRun.w, a = vWide.x, high = vWide.z, v = vWide.w, edge = 1.0 - smoothstep(0.8, 1.0, vStir.z);
    vec2 left = normalize(vLeft), outward = left * (vRun.x < 0.0 ? -1.0 : 1.0), back = vec2(left.y, -left.x);
    const float E = 0.06;
    float h = swell(o, b, s, a, high, v), dOut = (swell(o + E, b, s, a, high, v) - h) / E, dBack = (swell(o, b + E, s + E, a, high, v) - h) / E;
    wSwell = (outward * dOut + back * dBack) * edge;
    // foam: what the propeller stirs, what the bow wave and the spray leave beside the hull, and what stands on its crest
    float T = uHull.x, behind = step(0.0, s), wash = T * 0.75 + 0.28 * sqrt(max(s, 0.0)), lumps = texture2D(uWaves, p * 0.09).b - 0.5;
    float prop = vStir.y * behind * (1.0 - smoothstep(0.35, 1.1, o / wash + lumps * 0.9)) * exp(-0.5 * age) * (0.82 + 0.5 * lumps + 0.3 * exp(-1.2 * s));
    float seam = behind * exp(-pow((o - T * 0.95) / (0.16 + 0.05 * s), 2.0)) * exp(-0.5 * age) * 0.8; // where the stern's corners tear it
    float beside = smoothstep(0.02, 0.5, b) * (1.0 - smoothstep(0.55, 1.12, (o - vWide.y * 0.9) / max(a - vWide.y * 0.9, 0.12) + lumps * 0.7)) * exp(-0.65 * b / v) * 0.95 * (1.0 - 0.3 * behind);
    float top = smoothstep(0.35, 0.95, h / max(high, 0.02)) * smoothstep(0.1, 0.28, high) * exp(-0.5 * age);
    vec2 boil = texture2D(uWaves, p * 0.43 + vec2(0.0, uTime * 0.05)).ab;
    float much = clamp(max(prop * (0.72 + 0.55 * boil.y), vStir.x * max(max(beside, seam), top * 0.8)), 0.0, 1.0) * edge;
    vec2 torn = p + wSwell * 0.5;
    float web = texture2D(uWaves, torn * 0.31).a * 0.55 + texture2D(uWaves, torn * 0.87 + 0.3).a * 0.45, grain = texture2D(uWaves, torn * 2.3 + vec2(0.0, uTime * 0.1)).a;
    float foam = smoothstep(1.0 - much, 1.0 - much + 0.42, web * 0.72 + grain * 0.33) * smoothstep(0.03, 0.2, much);
    float flat1 = length(vViewPosition) * 0.0015 / max(abs(normalize(vWPos - cameraPosition).y), 0.03);
    foam = mix(foam, 0.6 * much, smoothstep(0.04, 0.22, flat1)); // too fine to be seen from afar: what is left is how much there is
    float milk = max(prop, vStir.x * beside * 0.7) * edge * 0.55; // the fine bubbles under it
    // it is torn up by small steep waves as well
    vec4 chop = texture2D(uWaves, p * 0.23 + vec2(uTime * 0.11, -uTime * 0.07)), fine1 = texture2D(uWaves, p * 0.71 - vec2(uTime * 0.16, uTime * 0.09));
    float rough1 = clamp(0.9 * much + 0.35 * smoothstep(0.02, 0.25, length(wSwell)), 0.0, 1.0);
    wSlope += (chop.xy * 2.0 - 1.0 + (fine1.xy * 2.0 - 1.0) * 0.7) * (rough1 * 0.55 + prop * 0.5) + wSwell;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.25, 0.21), milk);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.78, 0.77) * (0.5 + 0.4 * web + 0.35 * boil.y), foam * 0.94);
    wFoam = max(wFoam, foam);
    diffuseColor.a = max(max(foam, milk), smoothstep(0.003, 0.05, length(wSwell) + rough1 * 0.1)) * edge;
    if (diffuseColor.a < 0.006) discard;
  }`;
