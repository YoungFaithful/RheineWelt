// The one place that plans ways for the player: to the goal of the race or job, and to the
// way-point of the map. It decides when a way has to be planned again; radar, full map and the
// arrows on the ground only show what it says (`route.changed`).
import type { Events } from '../../core/events';
import type { Movement, RoadApi, RouteResult, Vec3 } from '../../core/types';
import { measure } from '../lines';
import { PROFILES } from './profiles';
import { RouteTrack, type Ground, type TrackPoint } from './track';

export type GoalId = 'goal' | 'way';
export type Reason = 'new' | 'vehicle' | 'left' | 'moved' | 'near';

/** Seconds between two plans for the same goal while on the way … */
const AGAIN = 1;
/** … and between any two, so that a frame never follows another one with a search. */
const PAUSE = 0.1;
/** Metres to go after a plan before leaving it counts. */
const SETTLE = 8;
/** A goal that moves (a person, a car) is planned for again after this many metres, or this share of what is left. */
const GOAL_MOVED = { metres: 4, share: 0.08 };

/** So near to the way a goal brings with it that way is taken, metres. */
const ON_WAY = 40;

/** What is left of a way that is known already, as a route; null = he is not near it. */
export function alongWay(way: readonly TrackPoint[], me: Ground, target: Ground): RouteResult | null {
  let best = { away: ON_WAY, i: -1, at: me };
  for (let i = 0; i + 1 < way.length; i++) {
    const [a, b] = [way[i]!, way[i + 1]!];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const k = Math.max(0, Math.min(1, ((me.x - a.x) * dx + (me.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const at = { x: a.x + dx * k, z: a.z + dz * k, ...(a.y != null && { y: a.y }) };
    const away = Math.hypot(at.x - me.x, at.z - me.z);
    if (away < best.away) best = { away, i, at };
  }
  if (best.i < 0) return null;
  const points = [best.at, ...way.slice(best.i + 1)].map((p) => ({ y: null, ...p }));
  const last = points[points.length - 1]!;
  const length = measure(points);
  return { parts: [{ profile: 'car', across: false, points, length }], points, length, startGap: best.away, endGap: Math.hypot(last.x - target.x, last.z - target.z), startClear: true, endClear: true } as RouteResult;
}

export interface Plan {
  target: Ground;
  /** The way there where it is not the player's to choose: that of a bus or tram line. */
  way?: readonly TrackPoint[] | null;
  /** Where the goal was, where the player was, how he moved and when (seconds) at the last plan; null = not planned yet. */
  made: { target: Ground; from: Ground; use: Movement; at: number; /** False = the houses round the goal were not read yet. */ known?: boolean } | null;
  route: RouteResult | null;
  track: RouteTrack | null;
  /** Metres between player and way. */
  off: number;
}

/** Why a way has to be planned again now, or null. */
export function reasonToPlan(plan: Plan, me: Ground, use: Movement, now: number, known = true): Reason | null {
  const { made } = plan;
  if (!made) return 'new';
  if (made.use !== use) return 'vehicle';
  if (now - made.at < AGAIN) return null;
  if (made.known === false && known) return 'near';
  const moved = Math.hypot(plan.target.x - made.target.x, plan.target.z - made.target.z);
  if (moved > Math.max(GOAL_MOVED.metres, GOAL_MOVED.share * (plan.track?.left() ?? 0))) return 'moved';
  if (plan.off > PROFILES[use].offRoute && Math.hypot(me.x - made.from.x, me.z - made.from.z) > SETTLE) return 'left';
  return null;
}

export class Navigation {
  private plans: Record<GoalId, Plan | null> = { goal: null, way: null };
  private me: (Ground & { y?: number }) | null = null;
  private use: Movement = 'walk';
  private now = 0;
  private lastPlan = -Infinity;
  /** For the debug hook: how many plans, why, and what they cost. */
  private readonly count = { plans: 0, worstMs: 0, totalMs: 0, reasons: { new: 0, vehicle: 0, left: 0, moved: 0, near: 0 } as Record<Reason, number> };

  constructor(
    private roads: RoadApi,
    private events: Events,
  ) {
    events.on('player.moved', (p) => {
      this.me = { x: p.x, z: p.z, ...(p.floor !== undefined && { y: p.floor }) };
      this.use = p.movement ?? (p.mode === 'car' ? 'car' : 'walk');
      for (const plan of [this.plans.goal, this.plans.way]) if (plan?.track) plan.off = plan.track.follow(p);
    });
    events.on('streets.closed', () => this.again());
    events.on('waypoint.changed', ({ target }) => this.set('way', target));
  }

  /** The goal of the race or job; null = none. May be called every frame with the same goal, also one that moves. */
  setGoal(target: (Vec3 & { way?: readonly TrackPoint[] | null }) | null): void {
    this.set('goal', target, target?.way);
  }

  /** The streets have changed: every way is planned anew. */
  private again(): void {
    for (const plan of [this.plans.goal, this.plans.way]) if (plan) plan.made = null;
  }

  get(id: GoalId): Plan | null {
    return this.plans[id];
  }

  /** Once per frame: at most one search. */
  update(dt: number): void {
    this.now += dt;
    if (!this.me || this.now - this.lastPlan < PAUSE) return;
    for (const id of ['goal', 'way'] as const) {
      const plan = this.plans[id];
      const why = plan && reasonToPlan(plan, this.me, this.use, this.now, this.known(plan));
      if (why) return this.plan(id, plan, why);
    }
  }

  private known(plan: Plan): boolean {
    return this.roads.knows?.(plan.target.x, plan.target.z) ?? true;
  }

  private set(id: GoalId, target: Ground | null, way: Plan['way'] = null): void {
    const old = this.plans[id];
    if (!target) {
      if (!old) return;
      this.plans[id] = null;
      this.events.emit('route.changed', { id, route: null, track: null, use: this.use });
      return;
    }
    // the same goal, perhaps walking about; one that is somewhere else at once is a new goal
    if (old && Math.hypot(old.target.x - target.x, old.target.z - target.z) < 15) {
      if (old.target.x !== target.x || old.target.z !== target.z) old.target = { x: target.x, z: target.z };
      return;
    }
    const plan: Plan = { target: { x: target.x, z: target.z }, way, made: null, route: null, track: null, off: 0 };
    this.plans[id] = plan;
    if (this.me) this.plan(id, plan, 'new'); // at once: the map is open and the game stands still
  }

  private plan(id: GoalId, plan: Plan, why: Reason): void {
    const me = this.me!;
    const t = performance.now();
    plan.route = (plan.way && alongWay(plan.way, me, plan.target)) || this.roads.route(me, plan.target, { for: this.use });
    const ms = performance.now() - t;
    plan.track = RouteTrack.of(plan.route);
    plan.off = plan.track.follow(me);
    plan.made = { target: plan.target, from: { x: me.x, z: me.z }, use: this.use, at: this.now, known: this.known(plan) };
    this.lastPlan = this.now;
    this.count.plans++;
    this.count.reasons[why]++;
    this.count.totalMs += ms;
    this.count.worstMs = Math.max(this.count.worstMs, ms);
    this.events.emit('route.changed', { id, route: plan.route, track: plan.track, use: this.use });
  }

  debugState(): Record<string, unknown> {
    const show = (p: Plan | null): unknown => p && { target: p.target, use: p.made?.use, length: p.track?.length, left: p.track?.left(), off: p.off, parts: p.route?.parts.map((q) => ({ profile: q.profile, across: q.across, length: q.length })), points: p.track?.points };
    return { ...this.count, goal: show(this.plans.goal), way: show(this.plans.way) };
  }
}
