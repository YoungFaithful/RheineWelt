// How a figure moves its legs and its head: rules without three.js (tests/unit/people.test.ts).

export type Gait = 'idle' | 'walk' | 'run' | 'sprint';

/** Metres per second each clip covers on the ground at normal speed, for this figure's leg length. */
export type NaturalSpeeds = Record<Exclude<Gait, 'idle'>, number>;

/** Below this a figure stands. */
const STANDS = 0.12;
/** Changes of gait as shares of the slower clip's own speed: up at the first, back at the second. */
const TO_RUN = [1.55, 1.35] as const;
const TO_SPRINT = [1.22, 1.1] as const;

/** The gait for a speed over ground. Close to a change the present gait stays, so the legs do not flicker. */
export function gaitFor(speed: number, now: Gait, natural: NaturalSpeeds): Gait {
  if (speed < STANDS) return 'idle';
  const fast = now === 'run' || now === 'sprint';
  if (speed < natural.walk * TO_RUN[fast ? 1 : 0]) return 'walk';
  return speed < natural.run * TO_SPRINT[now === 'sprint' ? 1 : 0] ? 'run' : 'sprint';
}

/** How fast the clip must play so that the planted foot stays where it is. */
export function gaitRate(speed: number, gait: Gait, natural: NaturalSpeeds): number {
  return gait === 'idle' ? 1 : speed / natural[gait];
}

export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A head turns this far at most; somebody further round is not followed at all. */
export const HEAD = { yaw: 1.15, pitch: 0.4, giveUp: 2.1 };

/**
 * Where the head turns for something at `dx, dy, dz` from the eyes, for a body with this heading.
 * Radians: yaw positive to the left, pitch positive up. Zero when it is behind the back.
 */
export function headTurn(dx: number, dy: number, dz: number, heading: number): { yaw: number; pitch: number } {
  const yaw = wrapAngle(Math.atan2(-dx, -dz) - heading);
  if (Math.abs(yaw) > HEAD.giveUp) return { yaw: 0, pitch: 0 };
  const pitch = Math.atan2(dy, Math.max(0.3, Math.hypot(dx, dz)));
  return { yaw: Math.max(-HEAD.yaw, Math.min(HEAD.yaw, yaw)), pitch: Math.max(-HEAD.pitch, Math.min(HEAD.pitch, pitch)) };
}
