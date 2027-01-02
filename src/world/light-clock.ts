// The light clock on the shaft of the Rheinturm: from the foot upward, lamps in one line for the units and the tens of the
// seconds, the minutes and the hours. The lamps are part of the landmark's glass (tools/bake/landmarks/city.py, clock_lamp): each
// carries its place in the line of 62 portholes, and the shader lights as many of a group as its digit says. No light, no geometry.
// Between units and tens one porthole is left out, between two groups two, with a ring of red lamps: docs/dev/light-clock.md.
import * as THREE from 'three';
import { isOn } from '../core/switches';

/** Lowest lamp of each group, in the order of `digits`. */
export const FIRST = [11, 21, 28, 38, 45, 55] as const;
/** The same in worlds baked before the portholes were counted. */
const WAS = [5, 17, 26, 36, 44, 54] as const;
/** Lamps of each group: nine units, five or two tens. */
export const COUNT = [9, 5, 9, 5, 9, 2] as const;
/** The dark portholes between them: amber for the first second of a minute and for the first minute of an hour. */
export const BETWEEN = [20, 26, 27, 37, 43, 44, 54] as const;

const vec = (v: readonly number[]): string => `vec3(${v.map((n) => n.toFixed(1)).join(', ')})`;
const RULE = (first: readonly number[], between: string): string => /* glsl */ `
uniform vec3 uLampsLow, uLampsHigh;
float lampShows(float place) {
  vec3 up = place - ${vec(first.slice(0, 3))}, up2 = place - ${vec(first.slice(3))};
  if (any(lessThan(abs(up - (uLampsLow - 1.) * .5), uLampsLow * .5)) || any(lessThan(abs(up2 - (uLampsHigh - 1.) * .5), uLampsHigh * .5))) return 1.;
  return ${between};
}`;
const AMBER = `(uLampsLow.x + uLampsLow.y < .5 || uLampsLow.z + uLampsHigh.x < .5) && (any(lessThan(abs(place - ${vec(BETWEEN.slice(0, 3))}), vec3(.5))) || any(lessThan(abs(place - ${vec(BETWEEN.slice(3, 6))}), vec3(.5))) || abs(place - ${BETWEEN[6].toFixed(1)}) < .5) ? 2. : 0.`;
/** For both shaders of the landmarks' glass: what the lamp at a place shows now, 0 dark, 1 white, 2 amber. Without the switch `clockLamps` the places of the older models. */
export const lampRule = (): string => (isOn('clockLamps') ? RULE(FIRST, AMBER) : RULE(WAS, '0.'));
/** Side of the shaft the clock is on: towards the old town, 48 degrees anticlockwise from east. */
const SIDE = [Math.cos((48 * Math.PI) / 180), -Math.sin((48 * Math.PI) / 180)] as const;
/** A lens's corners say by a little more in the first pane coordinate where round its middle they lie (`lampsInPlace`): up to this much. */
const ROUND = 0.04;
const START = 0.004;
/** A lit lamp seen from afar is never smaller than a dot one can count, as glare makes it look: metres of radius for each metre away, and at most. */
export const DOT = { each: 0.0019, most: 0.95 } as const;
export const LAMP_GROWS = /* glsl */ `
if (abs(pane.x / 4096. - ${(4.25 + START + ROUND / 2).toFixed(4)}) < ${(ROUND / 2 + 0.001).toFixed(4)} && lampShows(floor(pane.y / 512. + .5)) > .5) {
  float round_ = (pane.x / 4096. - ${(4.25 + START).toFixed(4)}) * ${((2 * Math.PI) / ROUND).toFixed(4)}, more = clamp(-(modelViewMatrix * vec4(position, 1.)).z * ${DOT.each} - .36, 0., ${(DOT.most - 0.36).toFixed(2)});
  transformed += (cos(round_) * vec3(${(-SIDE[1]).toFixed(5)}, 0., ${SIDE[0].toFixed(5)}) + sin(round_) * vec3(0., 1., 0.) + .2 * vec3(${SIDE[0].toFixed(5)}, 0., ${SIDE[1].toFixed(5)})) * more / length(modelMatrix[0].xyz);
}`;

/** Digits now shown: seconds, tens of seconds, minutes | tens of minutes, hours, tens of hours. */
export const LAMPS = { low: { value: new THREE.Vector3() }, high: { value: new THREE.Vector3() } };

export function digits(hours: number, minutes: number, seconds: number): [number, number, number, number, number, number] {
  return [seconds % 10, Math.floor(seconds / 10), minutes % 10, Math.floor(minutes / 10), hours % 10, Math.floor(hours / 10)];
}

/** Minutes since midnight that every public clock shows. */
export const minuteOfDay = (): number => LAMPS.low.value.z + 10 * LAMPS.high.value.x + 60 * (LAMPS.high.value.y + 10 * LAMPS.high.value.z);

let driven = false;
/** Whether the game has a time of day (switch `clock`); without it the clock shows an hour of its own. */
export const isDriven = (): boolean => driven;

function set(hours: number, minutes: number, seconds: number): void {
  const d = digits(hours, minutes, seconds);
  LAMPS.low.value.set(d[0], d[1], d[2]);
  LAMPS.high.value.set(d[3], d[4], d[5]);
}

/** The game has a time of day: hours and minutes from it. The seconds tick as real ones, so that the eye can follow them. */
export function showTime(secondsOfDay: number, tick: number): void {
  driven = true;
  set(Math.floor(secondsOfDay / 3600) % 24, Math.floor(secondsOfDay / 60) % 60, Math.floor(tick) % 60);
}

/** Without a time of day in the game: runs from 21:47:36 on. */
export function runAlone(now: number): void {
  if (driven) return;
  const t = 78456 + Math.floor(now / 1000);
  set(Math.floor(t / 3600) % 24, Math.floor(t / 60) % 60, t % 60);
}

// ── worlds baked before the lamps were counted ──────────────────────────────────────────────────────────────────────
/** Heights of the red rings in those models and in the real one; metres above the yard at the foot. */
const RINGS = [[73, 79.45], [116, 118.65]] as const;
const FOOT = 34.7;
/** Height of a porthole. */
const heightOf = (place: number): number => 13 + 2.45 * place;
/** Radius of those models' shaft by height. */
const SHAFT = [[13, 7.99], [25, 7.55], [50, 6.75], [75, 6], [100, 5.35], [125, 4.8], [146, 4.35], [152, 4.3]] as const;

function radius(h: number): number {
  const k = Math.max(1, SHAFT.findIndex(([y]) => y >= h));
  const [a, b] = [SHAFT[k - 1]!, SHAFT[k]!];
  return a[1] + ((b[1] - a[1]) * (h - a[0])) / (b[0] - a[0]);
}

/** Writes into every corner of a detailed lens where round its middle it lies, so that the shader can let a lit lamp grow. */
function directions(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, isLamp: (i: number) => boolean, placeOf: (i: number) => number): void {
  const at = geometry.getAttribute('position');
  const pane = geometry.getAttribute('uv');
  const p = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    if (!isLamp(i)) continue;
    p.fromBufferAttribute(at, i).applyMatrix4(matrix);
    const turn = Math.atan2(p.y - FOOT - heightOf(placeOf(i)), p.z * SIDE[0] - p.x * SIDE[1]) / (2 * Math.PI);
    pane.setX(i, (4.25 + START + (turn < 0 ? turn + 1 : turn) * ROUND) * 4096);
  }
}

/** Light of the floodlights on the older models' shaft, as a share, by height: strong at the foot and under the bowl, and little between, where the lamps are to be read. */
const FLOOD = [[12, 1], [30, 0.62], [60, 0.34], [90, 0.26], [130, 0.26], [146, 0.5], [156, 1]] as const;

/** Dims the shaft where the clock is. For models of `lampsInPlace` before it has changed them; the pane's second coordinate is the light. */
function dim(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
  const at = geometry.getAttribute('position');
  const pane = geometry.getAttribute('uv');
  const p = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    if (Math.abs(pane.getX(i) / 4096 - 4) > 0.01) continue;
    p.fromBufferAttribute(at, i).applyMatrix4(matrix);
    const h = p.y - FOOT;
    if (h <= 12 || h >= 156 || Math.hypot(p.x, p.z) > 9) continue;
    const k = FLOOD.findIndex(([y]) => y >= h);
    const [a, b] = [FLOOD[k - 1]!, FLOOD[k]!];
    pane.setY(i, pane.getY(i) * (a[1] + ((b[1] - a[1]) * (h - a[0])) / (b[0] - a[0])));
  }
}

/**
 * Puts the lamps of an older model where the real ones are: the detailed one has a lens in all 62 portholes and only needs their
 * numbers, the simple one has the lamps alone, and they move. The red rings move between the groups. `matrix` = place of the mesh in
 * the landmark's frame. Returns whether it moved or numbered anything; not for a model that has it right.
 */
export function lampsInPlace(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): boolean {
  const at = geometry.getAttribute('position');
  const pane = geometry.getAttribute('uv');
  const isLamp = (i: number): boolean => Math.abs(pane.getX(i) / 4096 - 4.25) < 0.05;
  const placeOf = (i: number): number => Math.round((pane.getY(i) / 4096) * 8);
  const places = new Set<number>();
  for (let i = 0; i < at.count; i++) if (isLamp(i)) places.add(placeOf(i));
  if (places.has(14)) { // it was dark in those, and carries a number in every newer one
    if (places.has(0)) directions(geometry, matrix, isLamp, placeOf); // the detailed one: its lenses only need to grow
    return false;
  }
  if (!places.has(WAS[0])) return false;

  const back = matrix.clone().invert();
  const p = new THREE.Vector3();
  const lenses: [number, number][] = [];
  for (let i = 0; i < at.count; i++) {
    if (Math.abs(pane.getX(i) / 4096 - 4) > 0.01 || Math.abs(pane.getY(i) / 4096 - 0.05) > 0.01) continue;
    p.fromBufferAttribute(at, i).applyMatrix4(matrix);
    const place = Math.round((p.y - FOOT - 13) / 2.45);
    if (place < 0 || place > 61 || Math.abs(p.y - FOOT - heightOf(place)) > 0.45) continue;
    if (p.x * SIDE[0] + p.z * SIDE[1] > 0 && Math.abs(p.x * SIDE[1] - p.z * SIDE[0]) < 0.45) lenses.push([i, place]);
  }
  /** How far further out of the wall: seen from afar the few flat sides of the simple shaft cut into what lies close on them. */
  const out = lenses.length ? 0.05 : 0.45;
  /** Lifts a corner along the shaft. */
  const lift = (i: number, from: number, to: number): void => {
    p.fromBufferAttribute(at, i).applyMatrix4(matrix);
    const r = Math.hypot(p.x, p.z);
    const k = (r + radius(to) - radius(from) + out) / r;
    p.set(p.x * k, p.y + to - from, p.z * k).applyMatrix4(back);
    at.setXYZ(i, p.x, p.y, p.z);
  };
  for (let i = 0; i < at.count; i++) {
    if (isLamp(i)) {
      if (lenses.length) continue;
      const was = placeOf(i);
      const group = WAS.filter((first) => first <= was).length - 1;
      const place = was - WAS[group]! + FIRST[group]!;
      lift(i, heightOf(was), heightOf(place));
      pane.setY(i, (place / 8) * 4096);
    } else if (Math.abs(pane.getX(i) / 4096 - 6) < 0.05) {
      const h = p.fromBufferAttribute(at, i).applyMatrix4(matrix).y - FOOT;
      const ring = RINGS.find(([from]) => Math.abs(h - from) < 1.2);
      if (!ring) continue;
      lift(i, ring[0], ring[1]);
    }
  }
  for (const [i, place] of lenses) pane.setXY(i, 4.25 * 4096, (place / 8) * 4096);
  if (lenses.length) directions(geometry, matrix, isLamp, placeOf);
  dim(geometry, matrix);
  at.needsUpdate = pane.needsUpdate = true;
  return true;
}
