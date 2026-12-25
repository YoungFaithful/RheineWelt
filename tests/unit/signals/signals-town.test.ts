// The lights of the real tiles: every junction's plan, and half an hour of traffic that obeys it.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PointObject } from '../../../src/core/types';
import { initPhysics } from '../../../src/player/physics';
import { SignalPlan, phaseAt } from '../../../src/signals/plan';
import { clearOf } from '../../../src/traffic';
import { gapBetween } from '../../../src/traffic/bodies';
import { KINDS } from '../../../src/traffic/kinds';
import { Lanes } from '../../../src/traffic/lanes';
import { TrafficSim, type Surroundings } from '../../../src/traffic/sim';
import { rng } from '../helpers';
import { loadTown } from '../town';

let town: ReturnType<typeof loadTown>;
let plan: SignalPlan;
const CROSS_LEAST = Math.SQRT1_2;
beforeAll(async () => {
  await initPhysics();
  town = loadTown();
  plan = new SignalPlan(town.net, town.tiles.flatMap((t) => t.points ?? []).filter((p: PointObject) => p.kind === 'traffic_signal'));
}, 300_000);

describe('traffic lights in the real town', () => {
  it('every junction: arms that cross are never open together', () => {
    for (const j of plan.junctions) {
      console.log(`(${j.x.toFixed(0)}, ${j.z.toFixed(0)}) ${j.posts.length} posts, cycle ${j.cycle}: ${j.arms.map((a) => `${a.road.name ?? a.road.class} [${a.ux.toFixed(1)}, ${a.uz.toFixed(1)}] stage ${a.stage} line ${a.line.toFixed(0)}`).join('; ')}`);
      expect(j.stages.length).toBeLessThan(5);
      for (const a of j.arms) {
        for (const b of j.arms) {
          if (Math.abs(a.ux * b.ux + a.uz * b.uz) >= CROSS_LEAST) continue;
          for (let t = 0; t < j.cycle; t += 0.5) expect(phaseAt(a, t) !== 'red' && phaseAt(b, t) !== 'red').toBe(false);
        }
      }
    }
    expect(plan.junctions.length).toBeGreaterThan(5);
  });

  it('traffic flows: nobody over the line at red, hardly a contact, no jam', { timeout: 400_000 }, () => {
    const lanes = new Lanes(town.net, town.world.manifest.bounds, clearOf(town.physics(), town.standAt));
    const contacts = [0, 0];
    for (const lit of [false, true]) {
      const touched = new Set<string>();
      let [metres, seconds, over, passed, stuck] = [0, 0, 0, 0, 0];
      for (const [seed, x, z] of [[5, 420, -880], [6, 640, -875], [7, 320, -300]] as const) {
        const env: Surroundings = { x, z, budget: 20, people: [], bodies: [], sees: () => false };
        const sim = new TrafficSim(lanes, KINDS, town.standAt, new Set(), rng(seed));
        plan.now = 0;
        if (lit) sim.lights = plan;
        sim.fill(env);
        for (let t = 0; t < 600 * 20; t++) {
          const before = sim.vehicles.map((v) => ({ v, front: v.s + v.nose, q: v.path.passed.filter((p) => p.s > v.s + v.nose).slice(0, 3) }));
          plan.now += 0.05;
          sim.step(0.05, env);
          for (const { v, front, q } of before) {
            metres += v.s + v.nose - front;
            seconds += 0.05;
            for (const p of q) {
              const e = v.path.edges.find((k) => k.to === p.node);
              const line = e && plan.lineBefore(p.node, e.ux, e.uz);
              if (!e || !line || front > p.s - line + 0.3 || v.s + v.nose <= p.s - line + 0.3) continue;
              passed++;
              if (plan.at(p.node, e.ux, e.uz)!.light === 'red') over++;
            }
          }
          stuck = Math.max(stuck, ...sim.vehicles.map((v) => v.waited));
          if (t % 10) continue;
          const list = sim.vehicles.map((v) => v.body());
          list.forEach((a, i) => list.slice(i + 1).forEach((b, k) => {
            if (Math.hypot(a.x - b.x, a.z - b.z) > 12 || gapBetween(a, b) >= 0.2) return;
            const [p, q] = [sim.vehicles[i]!, sim.vehicles[i + 1 + k]!];
            if (!touched.has(`${p.id} ${q.id}`)) console.log(`contact, lights ${lit}, ${seed} at ${(t / 20).toFixed(0)} s: ${[p, q].map((v) => `${v.kind.id} (${v.x.toFixed(0)}, ${v.z.toFixed(0)}) ${v.v.toFixed(1)} m/s heading ${v.heading.toFixed(1)} ${v.reason}`).join(' | ')}`);
            touched.add(`${p.id} ${q.id}`);
          }));
        }
      }
      console.log(`lights ${lit}: mean ${((metres / seconds) * 3.6).toFixed(1)} km/h, ${passed} over a line, ${over} of them at red, longest wait ${stuck.toFixed(0)} s, ${touched.size} contacts`);
      contacts[+lit] = touched.size;
      if (!lit) continue;
      expect(over).toBe(0);
      expect(passed).toBeGreaterThan(50);
      // two do touch now and then in half an hour, without lights as well
      expect(contacts[1]).toBeLessThanOrEqual(contacts[0]! + 2);
      expect(metres / seconds).toBeGreaterThan(1.5);
    }
  });
});
