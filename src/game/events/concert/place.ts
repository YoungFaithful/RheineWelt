// Where the hall and the arena's front lie in the world, without three.js. Numbers: content/concert/hall.json.
import hall from '@region/content/concert/hall.json';

export interface Stand {
  x: number;
  y: number;
  z: number;
  /** The game's heading: radians, 0 = north, positive to the left. */
  heading: number;
}

const TURN = -(hall.place.stageBearing * Math.PI) / 180;
const [COS, SIN] = [Math.cos(TURN), Math.sin(TURN)];

/** From the hall's frame (plan.ts) into the world. */
export function toWorld(x: number, y: number, z: number): [number, number, number] {
  return [hall.place.x + x * COS + z * SIN, hall.place.floor + y, hall.place.z - x * SIN + z * COS];
}
export function toHall(x: number, y: number, z: number): [number, number, number] {
  const [dx, dz] = [x - hall.place.x, z - hall.place.z];
  return [dx * COS - dz * SIN, y - hall.place.floor, dx * SIN + dz * COS];
}
/** The heading of somebody who looks along (dx, dz). */
export const headingOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);
/** The same for a direction in the hall's frame. */
export const headingInHall = (dx: number, dz: number): number => headingOf(dx * COS + dz * SIN, -dx * SIN + dz * COS);

// The front with the doors: `t` metres along it from its first corner, `n` metres out from the wall.
const { from, to } = hall.front;
const LONG = Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!);
const [UX, UZ] = [(to[0]! - from[0]!) / LONG, (to[1]! - from[1]!) / LONG];
export const FRONT_LENGTH = LONG;
export const onFront = (t: number, n: number): { x: number; z: number } => ({ x: from[0]! + UX * t - UZ * n, z: from[1]! + UZ * t + UX * n });
/** Compass degrees and the game's heading of somebody who looks away from the wall. */
export const OUT = { to: ((Math.atan2(-UZ, -UX) * 180) / Math.PI + 360) % 360, heading: headingOf(-UZ, UX) };

export interface Gate {
  t: number;
  x: number;
  z: number;
}
/** Where one buys the ticket and goes in: one step before the door. */
export const GATES: readonly Gate[] = hall.front.gates.map((t) => ({ t, ...onFront(t, 1.6) }));
/** Where one stands who comes out: beside the queue. */
export const outAt = (g: Gate): { x: number; z: number; heading: number } => ({ ...onFront(g.t + 2.6, 3), heading: OUT.heading });

/** The gate within reach of somebody on foot. */
export function gateNear(x: number, z: number, reach = 3.2): Gate | null {
  let [best, far]: [Gate | null, number] = [null, reach];
  for (const g of GATES) {
    const d = Math.hypot(g.x - x, g.z - z);
    if (d < far) [best, far] = [g, d];
  }
  return best;
}
