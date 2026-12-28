// The finished ground of a tile as a file: its class picture put in order (ground-plan.ts) and its drives (drives/). Pure.
import type { Drive } from '../drives/plan';
import type { GroundPlan } from '../ground-plan';
import { boxed, jsonOf, unboxed } from './bytes';

export interface FinishedGround {
  ground: GroundPlan;
  drives: Drive[];
}

const HEAD = 'RWG1';

export function packGround({ ground: g, drives }: FinishedGround): Uint8Array<ArrayBuffer> {
  return boxed(HEAD, [g.classes, g.drawn ? g.drawn.map((c, k) => c ^ g.classes[k]!) : new Uint8Array(0), g.angle, g.distance, new TextEncoder().encode(jsonOf(drives))]);
}

export function unpackGround(file: Uint8Array<ArrayBuffer>): FinishedGround {
  const [classes, other, angle, distance, drives] = unboxed(HEAD, file, 5).map((b) => b.slice()) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array];
  if (angle.length !== classes.length || distance.length !== classes.length || (other.length && other.length !== classes.length)) throw new Error('ground of unequal size');
  const drawn = other.length ? other.map((c, k) => c ^ classes[k]!) : null;
  return { ground: { classes, ...(drawn && { drawn }), angle, distance }, drives: JSON.parse(new TextDecoder().decode(drives)) as Drive[] };
}
