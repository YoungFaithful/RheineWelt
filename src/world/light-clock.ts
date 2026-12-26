// The light clock on the shaft of the Rheinturm: from the foot upward, lamps in one line for the units and the tens of the
// seconds, the minutes and the hours. The lamps are part of the landmark's glass (tools/bake/landmarks/city.py, clock_lamp): each
// carries its place in the line, 0 to 61, and the shader lights as many of a group as its digit says. No light, no geometry.
import * as THREE from 'three';

/** Lowest lamp of each group, in the order of `digits`; also written out in the shader (landmarks.ts). */
export const FIRST = [5, 17, 26, 36, 44, 54] as const;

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
