// The traffic lights in the running game (switch `signals`): one clock for the lamps, the cars, the
// bus and the cyclists. The lamps need the street kit (switch `streetKit`).
import type * as THREE from 'three';
import type { Player } from '../player/player';
import type { RoadGraph } from '../traffic/lanes';
import type { World } from '../world/world';
import { Lenses } from './lenses';
import { SignalPlan, phaseAt } from './plan';

export { phaseAt, walkAt, type Arm, type ArmAt, type Phase } from './plan';

export type SignalLights = ReturnType<typeof createSignals>;

export function createSignals(o: { scene: THREE.Scene; world: World; player: Player }) {
  const { world } = o;
  const plan = new SignalPlan(o.player.roadNetwork as unknown as RoadGraph, world.mapTiles.flatMap((t) => t.points ?? []).filter((p) => p.kind === 'traffic_signal'));
  let lenses: Lenses | null = null;
  return {
    /** Also what the simulation of the traffic asks (`sim.lights`), and trams: `phaseAt(plan.armAt(x, z, ux, uz), plan.now)`. */
    plan,
    /** Before the traffic's own update, with the same seconds. */
    update: (dt: number): void => void (plan.now += Math.max(0, dt)),
    draw(eye: THREE.Vector3, dt: number): void {
      if (!lenses && world.dressing) {
        lenses = new Lenses(world.dressing, plan);
        o.scene.add(lenses.mesh);
      }
      lenses?.update(eye, dt);
    },
    state: () => ({
      now: plan.now, lamps: lenses?.heads.length ?? 0, drawn: lenses?.mesh.count ?? 0,
      junctions: plan.junctions.map((j) => ({ x: j.x, z: j.z, cycle: j.cycle, stages: j.stages.length, arms: j.arms.map((a) => ({ road: a.road.name ?? a.road.class, stage: a.stage, phase: phaseAt(a, plan.now) })) })),
    }),
  };
}
