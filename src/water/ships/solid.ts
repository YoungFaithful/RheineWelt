// What is solid of a ship or a stage: one body that is moved along its way, with the hull's outline and the houses on it.
// It pushes the player's boat aside and never gives way; it is there only while the player is near.
import type { Physics } from '../../player/physics';
import { G_CAR, G_OBJECT, G_WALKER, RAPIER, groups, prism } from '../../player/physics';
import type { Built } from './parts';

/** Metres under the water down to which a hull reaches. */
const KEEL = 2.6;

export class Solid {
  private body: RAPIER.RigidBody;

  constructor(private physics: Physics, b: Pick<Built, 'solids' | 'outlines'>, at: { x: number; y: number; z: number; heading: number }) {
    const { world } = physics;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z).setRotation(turn(at.heading)));
    const add = (d: RAPIER.ColliderDesc, y0: number, y1: number, x: number, z: number): void =>
      void world.createCollider(d.setTranslation(x, (y0 + y1) / 2, z).setFriction(0.05).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setCollisionGroups(groups(G_OBJECT, G_WALKER | G_CAR)), this.body);
    for (const o of b.outlines) add(prism(o.plan, (o.y1 + KEEL) / 2, 0, 0), -KEEL, o.y1, 0, 0);
    for (const s of b.solids) add(RAPIER.ColliderDesc.cuboid((s.x1 - s.x0) / 2, (s.y1 + KEEL) / 2, (s.z1 - s.z0) / 2), -KEEL, s.y1, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2);
  }

  /** Where it is after the next step. */
  move(at: { x: number; y: number; z: number; heading: number }): void {
    this.body.setNextKinematicTranslation({ x: at.x, y: at.y, z: at.z });
    this.body.setNextKinematicRotation(turn(at.heading));
  }

  remove(): void {
    this.physics.world.removeRigidBody(this.body);
  }
}

const turn = (h: number): RAPIER.Rotation => ({ x: 0, y: Math.sin(h / 2), z: 0, w: Math.cos(h / 2) });

/**
 * Somebody who swims where a ship comes: out of its way to the nearer side, or null when it does not touch him. The bow wave carries him
 * off before the hull is there; nobody gets under a ship.
 */
export function aside(ship: { x: number; z: number; heading: number; length: number; beam: number }, p: { x: number; z: number }, dt: number): { x: number; z: number } | null {
  const [fx, fz] = [-Math.sin(ship.heading), -Math.cos(ship.heading)];
  const [dx, dz] = [p.x - ship.x, p.z - ship.z];
  const along = dx * fx + dz * fz;
  const across = -dx * fz + dz * fx;
  const room = ship.beam / 2 + 1.2;
  const ahead = along - ship.length / 2;
  if (Math.abs(across) >= room || ahead > 14 || along < -ship.length / 2 - 3) return null;
  const side = across < 0 ? -1 : 1;
  const step = Math.min(room - Math.abs(across), (ahead > 0 ? 1.6 : 5) * dt);
  return { x: p.x - fz * side * step, z: p.z + fx * side * step };
}
