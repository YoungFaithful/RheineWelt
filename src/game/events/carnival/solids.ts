// The solid side of the wagons: a box for each one near the player, so that he walks round them and not through them.
import { G_CAR, G_OBJECT, G_WALKER, RAPIER, groups, type Physics } from '../../../player/physics';

export interface SolidBox {
  id: number;
  x: number;
  /** The ground under it. */
  y: number;
  z: number;
  heading: number;
  halfWidth: number;
  halfLength: number;
  height: number;
}

export class Solids {
  private made = new Map<number, RAPIER.RigidBody>();

  constructor(private physics: Physics) {}

  update(boxes: readonly SolidBox[]): void {
    const { world } = this.physics;
    const wanted = new Set(boxes.map((b) => b.id));
    for (const [id, body] of this.made) {
      if (wanted.has(id)) continue;
      world.removeRigidBody(body);
      this.made.delete(id);
    }
    for (const b of boxes) {
      const at = { x: b.x, y: b.y + b.height / 2 + 0.1, z: b.z };
      const turn = { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) };
      const body = this.made.get(b.id);
      if (body) {
        body.setNextKinematicTranslation(at);
        body.setNextKinematicRotation(turn);
        continue;
      }
      const fresh = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(at.x, at.y, at.z).setRotation(turn));
      world.createCollider(RAPIER.ColliderDesc.cuboid(b.halfWidth, b.height / 2, b.halfLength).setFriction(0.3).setCollisionGroups(groups(G_OBJECT, G_WALKER | G_CAR)), fresh);
      this.made.set(b.id, fresh);
    }
  }

  clear(): void {
    this.update([]);
  }
}
