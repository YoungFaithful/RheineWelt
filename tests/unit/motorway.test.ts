// Traffic on the motorway, driven without a picture on the pilot stretch (A57 with the Neuss-Süd junction).
import { appendFileSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gapBetween } from '../../src/traffic/bodies';
import type { Body, TrafficSim, Vehicle } from '../../src/traffic/sim';
import { createMotorway } from '../../src/traffic/motorway';
import { MOTOR_KINDS } from '../../src/traffic/motorway/kinds';
import { MotorwayNet, type NetFile } from '../../src/traffic/motorway/net';
import { FAST, MOST, MotorwaySim, gapBehind } from '../../src/traffic/motorway/sim';

const file = JSON.parse(readFileSync('tests/fixtures/motorway-pilot.json', 'utf8')) as NetFile;
const say = (...t: unknown[]): void => { if (process.env.OUT) appendFileSync(process.env.OUT, t.join(' ') + '\n'); };
const DT = 1 / 30;

function luck(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const [front, rear] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
function box(sim: MotorwaySim, i: number): Body {
  const k = MOTOR_KINDS[sim.kind[i]!]!;
  sim.spot(i, -k.front, front);
  sim.spot(i, k.rear, rear);
  const h = Math.atan2(-(front.x - rear.x), -(front.z - rear.z));
  sim.spot(i, 0, front);
  return { x: front.x, z: front.z, heading: h, halfLength: k.length / 2, halfWidth: k.width / 2, speed: sim.v[i]!, y: front.y };
}

/** Pairs whose bodies touch now. */
function touching(sim: MotorwaySim): string[] {
  const list: { i: number; b: Body }[] = [];
  for (let i = 0; i < MOST; i++) if (sim.alive[i]) list.push({ i, b: box(sim, i) });
  const out: string[] = [];
  for (let p = 0; p < list.length; p++) for (let q = p + 1; q < list.length; q++) {
    const [a, b] = [list[p]!, list[q]!];
    if (Math.abs(a.b.x - b.b.x) > 22 || Math.abs(a.b.z - b.b.z) > 22 || Math.abs(a.b.y! - b.b.y!) > 3) continue;
    if (gapBetween(a.b, b.b) < 0.05) {
      const of = (i: number): string => `${MOTOR_KINDS[sim.kind[i]!]!.id} line ${sim.line[i]} at ${sim.s[i]!.toFixed(0)} lane ${sim.lane[i]} ${(sim.v[i]! * 3.6).toFixed(0)} km/h`;
      out.push(`${of(a.i)} / ${of(b.i)}`);
    }
  }
  return out;
}

/** Its lane goes on for long: not one of a slip road, where one may pass on the right. */
function goesOn(sim: MotorwaySim, i: number): boolean {
  const l = sim.net.lines[sim.line[i]!]!;
  for (let s = sim.s[i]!; s < Math.min(l.length, sim.s[i]! + 1000); s += 50) {
    const c = sim.net.cut(l, s);
    if (sim.lane[i]! < l.lo[c]! || sim.lane[i]! >= l.hi[c]!) return false;
  }
  return true;
}

const make = (seed: number, leaving = 0): MotorwaySim => {
  const sim = new MotorwaySim(new MotorwayNet(file), MOTOR_KINDS, luck(seed));
  sim.leaving = leaving;
  return sim;
};

describe('motorway traffic', () => {
  it('asks for more room the faster somebody comes from behind', () => {
    const own = 110 / 3.6;
    const rows = [100, 130, 160, 190, 220, 250, 300, 350].map((k) => [k, gapBehind(own, k / 3.6)] as const);
    say('km/h behind a car at 110 -> free metres it demands:', rows.map(([k, g]) => `${k}: ${g.toFixed(0)}`).join(', '));
    say('... pulling out at 85:', [100, 130, 160, 190, 220, 250, 300, 350].map((k) => `${k}: ${gapBehind(85 / 3.6, k / 3.6).toFixed(0)}`).join(', '));
    for (let k = 1; k < rows.length; k++) expect(rows[k]![1]).toBeGreaterThan(rows[k - 1]![1]);
    for (const [k, g] of rows) if (k / 3.6 - own > FAST) expect(g / (k / 3.6 - own)).toBeGreaterThanOrEqual(12);
  });

  it.each([[0, 1], [0.2, 2]])('drives ten minutes by day without touching, lorries on the right; %s leave at the exits', (leaving, seed) => {
    const sim = make(seed, leaving);
    const me = { x: -8300, z: -700, vx: 0, vz: 0 };
    const touched = new Map<string, number>();
    let [wrong, lorriesLeft, seen, heavySeen, heavyRight, passes] = [0, 0, 0, 0, 0, 0];
    const lanes = new Map<number, { n: number; v: number; heavy: number }>();
    const before = new Map<string, number>();
    const crawls = new Map<string, number>();
    let took = 0;
    for (let t = 0; t < 600 / DT; t++) {
      const t0 = performance.now();
      sim.step(DT, me);
      took += performance.now() - t0;
      if (t % 6) continue;
      for (const w of touching(sim)) if (![...touched.keys()].some((k) => k.slice(0, 24) === w.slice(0, 24))) touched.set(w, t * DT);
      for (let i = 0; i < MOST; i++) {
        if (!sim.alive[i]) continue;
        const l = sim.net.lines[sim.line[i]!]!;
        if (l.link) continue;
        const c = sim.net.cut(l, sim.s[i]!);
        const right = l.hi[c]! - 1 - sim.lane[i]!;
        if (right < 0 || sim.lane[i]! < l.lo[c]!) wrong++;
        if (l.length < 1000) continue;
        const heavy = MOTOR_KINDS[sim.kind[i]!]!.heavy;
        if (sim.v[i]! < 14) crawls.set(`line ${l.id} from ${Math.floor(sim.s[i]! / 200) * 200} lane ${sim.lane[i]}`, (crawls.get(`line ${l.id} from ${Math.floor(sim.s[i]! / 200) * 200} lane ${sim.lane[i]}`) ?? 0) + 1);
        seen++;
        if (heavy) {
          heavySeen++;
          if (right === 0) heavyRight++;
          if (l.hi[c]! - l.lo[c]! > 2 && right === l.hi[c]! - l.lo[c]! - 1) lorriesLeft++;
        }
        if (l.hi[c]! - l.lo[c]! === 3) {
          const m = lanes.get(right) ?? { n: 0, v: 0, heavy: 0 };
          m.n++;
          m.v += sim.v[i]! * 3.6;
          if (heavy) m.heavy++;
          lanes.set(right, m);
        }
        // passing on the right: it was behind one in the next lane to the left and is now ahead
        for (let j = 0; j < MOST; j++) {
          if (!sim.alive[j] || sim.line[j] !== sim.line[i] || Math.abs(sim.s[j]! - sim.s[i]!) > 60) continue;
          const key = `${sim.seed[i]} ${sim.seed[j]}`;
          const d = sim.s[i]! - sim.s[j]!;
          const was = before.get(key);
          before.set(key, d);
          if (was !== undefined && was < 0 && d >= 0 && sim.lane[i]! > sim.lane[j]! && sim.v[j]! > 17 && goesOn(sim, i)) {
            passes++;
            say(`  right pass at ${(t * DT).toFixed(0)} s, line ${sim.line[i]} at ${sim.s[i]!.toFixed(0)}: lane ${sim.lane[i]} ${(sim.v[i]! * 3.6).toFixed(0)} km/h past lane ${sim.lane[j]} ${(sim.v[j]! * 3.6).toFixed(0)}, signals ${sim.turning[i]} ${sim.turning[j]}`);
          }
        }
      }
    }
    say(`${leaving} leave; ten minutes: made ${sim.count.made}, gone ${sim.count.gone}, no slot ${sim.count.full}, changes ${sim.count.changes}, forced ${sim.count.forced}, on the road at the end ${sim.alive.reduce((n, a) => n + a, 0)}`);
    say('under 50 km/h, seconds of a vehicle:', [...crawls].sort((a, b) => b[1] - a[1]).slice(0, 9).map(([k, n]) => `${k}: ${(n / 5).toFixed(0)}`).join('; '));
    say(`touching ${touched.size}:`, [...touched].slice(0, 12).join('\n   '));
    say(`wrong lane ${wrong}; lorries: ${(100 * heavyRight / heavySeen).toFixed(0)} % of the time in the last lane, in the left of three ${lorriesLeft}; share of lorries ${(100 * heavySeen / seen).toFixed(0)} %; passed on the right ${passes}`);
    for (const [r, m] of [...lanes].sort((a, b) => a[0] - b[0])) say(`  lane ${r} from the right: ${(m.v / m.n).toFixed(0)} km/h, share ${(100 * m.n / [...lanes.values()].reduce((n, k) => n + k.n, 0)).toFixed(0)} %, lorries ${(100 * m.heavy / m.n).toFixed(0)} %`);
    say(`step ${(took / (600 / DT)).toFixed(3)} ms; ${(sim.bytes / 1e6).toFixed(2)} MB with the net`);
    expect(touched.size).toBe(0);
    expect(wrong).toBe(0);
    expect(lorriesLeft).toBe(0);
    expect(sim.count.forced).toBe(0);
    expect(passes).toBeLessThan(4);
    // the three lanes: slow, quicker, quickest; nearly every lorry keeps to the right one or passes another
    expect(lanes.get(0)!.v / lanes.get(0)!.n).toBeLessThan(lanes.get(1)!.v / lanes.get(1)!.n);
    expect(lanes.get(1)!.v / lanes.get(1)!.n).toBeLessThan(lanes.get(2)!.v / lanes.get(2)!.n);
    expect(sim.count.full).toBe(0);
  }, 120_000);

  it('can be taken off the road for a race, and is seen by a rival far ahead', () => {
    const town = new Set<Vehicle>();
    const road = createMotorway(file, { enter: (v: Vehicle) => town.add(v), leave: (v: Vehicle) => town.delete(v) } as unknown as TrafficSim, () => true);
    const me = { x: -8300, z: -700 };
    const run = (seconds: number): number => {
      for (let t = 0; t < seconds / DT; t++) road.update(DT, me, null, [], false, 1);
      return town.size + road.far.length;
    };
    const usual = run(10);
    expect(usual).toBeGreaterThan(40);
    const there = road.far.find((v) => Math.hypot(v.x - me.x, v.z - me.z) > 600)!;
    expect(road.near(there.x, there.z, 5).some((b) => Math.hypot(b.x - there.x, b.z - there.z) < 1)).toBe(true);
    road.setShare(0);
    expect(town.size + road.far.length).toBe(0);
    expect(run(20)).toBe(0);
    road.setShare(0.45);
    const light = run(5);
    expect(light).toBeGreaterThan(usual * 0.15);
    expect(light).toBeLessThan(usual * 0.8);
    road.setShare(null);
    expect(run(5)).toBeGreaterThan(light);
    say(`usual ${usual}, light ${light} vehicles (halves of trains counted)`);
  }, 60_000);

  it('leaves the lane that roadworks close and comes back behind them', () => {
    const own = structuredClone(file);
    own.lines[0]!.lanes.splice(2, 0, [517.2, 0, 3, 60], [706.2, 0, 2, 60], [1336.2, 0, 3, 60], [1396.2, 0, 3, 0]);
    const sim = new MotorwaySim(new MotorwayNet(own), MOTOR_KINDS, luck(5));
    const me = { x: -8700, z: -1230, vx: 0, vz: 0 };
    let [inside, closed, touched, sum] = [0, 0, 0, 0];
    for (let t = 0; t < 300 / DT; t++) {
      sim.step(DT, me);
      if (t % 6) continue;
      touched += touching(sim).length;
      for (let i = 0; i < MOST; i++) {
        if (!sim.alive[i] || sim.line[i] !== 0 || sim.s[i]! < 720 || sim.s[i]! > 1330) continue;
        inside++;
        sum += sim.v[i]! * 3.6;
        if (sim.lane[i]! > 1) closed++;
      }
    }
    say(`roadworks: ${inside} seen inside, ${closed} on the closed lane, ${(sum / inside).toFixed(0)} km/h, forced ${sim.count.forced}, touching ${touched}`);
    expect(inside).toBeGreaterThan(200);
    expect([closed, sim.count.forced]).toEqual([0, 0]);
    expect(touched).toBe(0);
    expect(sum / inside).toBeLessThan(85);
  }, 60_000);

  it('is quiet at night, with more lorries among them', () => {
    const at = (hour: number): { n: number; heavy: number } => {
      const sim = make(3);
      sim.hour = hour;
      let [n, heavy] = [0, 0];
      for (let t = 0; t < 120 / DT; t++) {
        sim.step(DT, { x: -8300, z: -700, vx: 0, vz: 0 });
        if (t % 300) continue;
        for (let i = 0; i < MOST; i++) if (sim.alive[i]) [n, heavy] = [n + 1, heavy + (MOTOR_KINDS[sim.kind[i]!]!.heavy ? 1 : 0)];
      }
      return { n: n / 12, heavy: heavy / n };
    };
    const [day, night] = [at(16), at(2)];
    say(`at four in the afternoon ${day.n.toFixed(0)} vehicles, ${(100 * day.heavy).toFixed(0)} % lorries; at two at night ${night.n.toFixed(0)}, ${(100 * night.heavy).toFixed(0)} %`);
    expect(night.n).toBeLessThan(day.n * 0.6);
    expect(night.heavy).toBeGreaterThan(day.heavy);
  }, 60_000);

  it('gives way to a car that comes at 300 km/h', () => {
    // a robot in the left lane: 300 km/h if it can, brakes for what is ahead of it as late as a good driver does
    const all: { hard: number; slowed: number; cut: number; time: number; low: number }[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const sim = make(seed);
      const l = sim.net.lines[seed % 2]!;
      const p = { x: 0, y: 0, z: 0 };
      // the stretch on which its lane is the left one throughout
      const [from, to, lane] = l.id === 0 ? [30, 2700, 0] : [60, 3070, 0];
      let [s, v, hard, slowed, time, cut, low] = [from, 300 / 3.6, 0, 0, 0, 0, 999];
      let ahead = -1;
      sim.net.at(l, s, 0, p);
      for (let t = 0; t < 20 / DT; t++) sim.step(DT, { x: p.x, z: p.z, vx: 0, vz: 0 });
      while (s < to) {
        const side = sim.net.sideOf(l, s, lane);
        let [gap, his, who] = [Infinity, 0, -1];
        for (let i = 0; i < MOST; i++) {
          if (!sim.alive[i] || sim.line[i] !== l.id || sim.s[i]! < s) continue;
          sim.spot(i, 0, p);
          const q = { x: 0, y: 0, z: 0 };
          sim.net.at(l, sim.s[i]!, sim.net.sideOf(l, sim.s[i]!, lane), q);
          if (Math.hypot(p.x - q.x, p.z - q.z) > 2.6) continue;
          const g = sim.s[i]! - s - sim.length[i]! / 2 - 2.3;
          if (g < gap) [gap, his, who] = [g, sim.v[i]!, i];
        }
        const closing = v - his;
        const takes = closing > 0 ? closing ** 2 / (2 * Math.max(0.5, gap - 8 - 0.3 * his)) : 0;
        if (who >= 0 && who !== ahead && sim.turning[who] && takes > 5) cut++;
        ahead = who;
        hard = Math.max(hard, takes);
        const a = takes > 3.5 ? -Math.min(10, takes) : gap < 8 + 0.6 * his && closing > -1 ? -2 : v < 300 / 3.6 ? 4 : 0;
        v = Math.max(0, Math.min(300 / 3.6, v + a * DT));
        s += v * DT;
        time += DT;
        if (v < 250 / 3.6) slowed += DT;
        low = Math.min(low, v * 3.6);
        sim.net.at(l, s, side, p);
        const q = { x: 0, y: 0, z: 0 };
        sim.net.at(l, s + 1, side, q);
        sim.guest(0, p.x, p.y, p.z, (q.x - p.x) * v, (q.z - p.z) * v, 4.6, 1.9);
        sim.step(DT, { x: p.x, z: p.z, vx: (q.x - p.x) * v, vz: (q.z - p.z) * v });
      }
      all.push({ hard, slowed: slowed / time, cut, time, low });
    }
    for (const r of all) say(`300 km/h: hardest braking asked ${r.hard.toFixed(1)} m/s2, under 250 km/h ${(100 * r.slowed).toFixed(0)} % of ${r.time.toFixed(0)} s, slowest ${r.low.toFixed(0)}, cut off ${r.cut}`);
    expect(all.reduce((n, r) => n + r.cut, 0)).toBe(0);
    expect(Math.max(...all.map((r) => r.hard))).toBeLessThan(9);
  }, 120_000);
});
