// What the game may ask of the physics beside walking and driving: is there something between two
// points, which floor is here, and solid boxes that move (a patrol car). Player owns the physics;
// this is the only door (docs/contracts/runtime.md).
import type { MovingBox, PlayerBody, Vec3 } from '../core/types';
import { floorNear } from './floor';
import { G_BUILDING, G_CAR, G_GROUND, G_OBJECT, G_WALKER, RAPIER, groups, type Physics } from './physics';

export function createBody(physics: Physics): PlayerBody {
  const boxes = new Map<string, RAPIER.RigidBody>();
  /** Where each was asked for the last time, and seconds from then to the next. */
  const last = new Map<string, { x: number; z: number; heading: number; dt: number }>();
  const clear = (a: Vec3, b: Vec3, what: number): boolean => {
    const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    return d < 0.01 || physics.castRay(a.x, a.y, a.z, (b.x - a.x) / d, (b.y - a.y) / d, (b.z - a.z) / d, d, what) === null;
  };
  return {
    sees: (a, b) => clear(a, b, G_BUILDING | G_OBJECT | G_GROUND),
    walks: (a, b) => clear(a, b, G_BUILDING | G_OBJECT),
    floorAt: (x, z, y) => floorNear(physics, x, z, y),
    underRoof: (p) => physics.castRay(p.x, p.y, p.z, 0, 1, 0, 60, G_BUILDING) !== null || physics.foliage.covers(p.x, p.y, p.z),
    moveBox(id: string, b: MovingBox | null, dt: number): void {
      let body = boxes.get(id);
      if (!b) {
        if (body) physics.world.removeRigidBody(body);
        boxes.delete(id);
        last.delete(id);
        return;
      }
      const turn = { x: 0, y: Math.sin(b.heading / 2), z: 0, w: Math.cos(b.heading / 2) };
      const p = body?.translation();
      const was = last.get(id);
      const step = Math.min(Math.max(dt, 1 / 120), 0.1);
      last.set(id, { x: b.x, z: b.z, heading: b.heading, dt: step });
      // new, or put somewhere else: there at once; otherwise it moves there, so that it pushes nothing with a jerk
      if (!body || !p || Math.hypot(p.x - b.x, p.z - b.z) > 3) {
        if (body) physics.world.removeRigidBody(body);
        body = physics.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicVelocityBased().setTranslation(b.x, b.y, b.z).setRotation(turn));
        physics.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setFriction(0.3).setCollisionGroups(groups(G_CAR, b.soft ? G_WALKER : G_CAR | G_WALKER)), body);
        boxes.set(id, body);
        return;
      }
      // it goes to where the box will be the next time, going on as it does now: aimed at where it is now, the
      // solid would always be one picture behind the car that is drawn
      const s = 1 / step;
      const on = was && Math.hypot(b.x - was.x, b.z - was.z) < 3 ? 1 / was.dt : 0;
      const [mx, mz, turning] = was ? [(b.x - was.x) * on, (b.z - was.z) * on, Math.atan2(Math.sin(b.heading - was.heading), Math.cos(b.heading - was.heading)) * on] : [0, 0, 0];
      const q = body.rotation();
      const off = b.heading - 2 * Math.atan2(q.y, q.w);
      body.setLinvel({ x: (b.x - p.x) * s + mx, y: (b.y - p.y) * s, z: (b.z - p.z) * s + mz }, true);
      body.setAngvel({ x: 0, y: Math.atan2(Math.sin(off), Math.cos(off)) * s + turning, z: 0 }, true);
    },
  };
}
