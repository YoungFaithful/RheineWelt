// Who is at a market, and where: behind every counter somebody who sells, customers before it, people with mugs round the
// standing tables, groups that talk, and others who stroll along the lanes. Pure, no three.js; the same every time.
import { compassToHeading } from '../../core/coords';
import type { GroundAt } from '../../core/types';
import { HUT, KINDS as STALLS, parts, reachOf, type MarketPlace } from './plan';
import type { MoveName } from './people/moves';
import { KINDS, type Person } from './people/person';
import type { WearName } from './people/wear';

const CHILD = 'teen_fips';
const ADULTS = KINDS.filter((k) => k !== CHILD);
/** Older men, who wear flat caps and hats. */
const OLD = ['man_senior', 'man_vest', 'man_argyle'];

/** Who has only a jumper or a thin jacket on: he always wears something over it. */
const THIN = ['man_senior', 'man_sweater', 'man_vest', 'man_argyle', 'woman_cardigan', 'woman_blazer', 'woman_pink'];

const COATS = [0x23262c, 0x2c2a28, 0x3a2f28, 0x4a3a2a, 0x6e5638, 0x8a7452, 0x2b3444, 0x34465c, 0x4a2226, 0x3c4a36, 0x4d5258, 0x7b7a76, 0x1c1d21, 0xa08a68, 0x5a2a28, 0x27414a, 0x2f3238, 0x5c5a56, 0x3a3f4a, 0x24302c];
/** Children wear the bright ones. */
const BRIGHT = [0xb23a30, 0x2f5a94, 0xc99a34, 0x3f7a4a, 0x8a3a62, 0x3a8090];
const FELT = [0x2a2c30, 0x3a332c, 0x4c4338, 0x33393c, 0x57524a, 0x2b2622];
const LEGS = [0x22252b, 0x2a3346, 0x39465c, 0x2b2724, 0x3a3430, 0x1c1d20];
const KNIT = [0x8e2a26, 0xcfc4ae, 0x2f456a, 0x3d5a40, 0xa87a34, 0x6a2f44, 0x8f8d88, 0xd8d2c4, 0x1f2a3c, 0x6e4a34, 0x45484d, 0x24262a, 0x6e6a62];

export function folk(m: MarketPlace, standAt: GroundAt, lights: readonly { x: number; z: number }[]): Person[] {
  let seed = 1 + [...m.id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 100000, 7);
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
  const out: { p: Person; rank: number }[] = [];
  const taken: { x: number; z: number; r: number }[] = [];
  // nobody stands in a hut, in a table, in the tree
  const huts = m.huts.map((h) => ({ x: h.x, z: h.z, a: compassToHeading(h.to), hx: h.w / 2 + 0.3, hz: HUT.half + 0.35 }));
  const free = (x: number, z: number, r: number): boolean =>
    taken.every((t) => Math.hypot(t.x - x, t.z - z) > r + t.r) &&
    huts.every((h) => {
      const [dx, dz, c, s] = [x - h.x, z - h.z, Math.cos(h.a), Math.sin(h.a)];
      return Math.abs(c * dx - s * dz) > h.hx || Math.abs(s * dx + c * dz) > h.hz;
    });
  for (const p of parts({ ...m, huts: [] })) taken.push({ x: p.x, z: p.z, r: reachOf(m, p) });
  for (const k of m.keepClear ?? []) taken.push({ x: k[0], z: k[1], r: k[2] });

  const warmth = (x: number, z: number): Person['warm'] => {
    let [wx, wz, sum] = [0, 0, 0];
    for (const l of lights) {
      const [dx, dz] = [l.x - x, l.z - z];
      const d = Math.hypot(dx, dz) || 0.1;
      const k = 1 / (1 + 0.22 * d * d);
      [wx, wz, sum] = [wx + (dx / d) * k, wz + (dz / d) * k, sum + k];
    }
    return [wx, 0.35 * sum + 0.1, wz, Math.min(1.5, 0.12 + 1.15 * sum)];
  };
  /** Most go bare-headed; about a third in a knitted cap. */
  function headgear(kind: string): WearName[] {
    const r = rnd();
    if (OLD.includes(kind)) return r < 0.28 ? ['flat'] : r < 0.4 ? ['hat'] : r < 0.55 ? ['cap'] : [];
    if (r < 0.012) return ['santa'];
    if (r < (kind === CHILD ? 0.4 : 0.25)) return ['cap'];
    if (r < (kind === CHILD ? 0.75 : 0.34)) return ['bobble'];
    if (r < 0.43 || kind === CHILD) return ['hood'];
    return r < 0.5 && kind.startsWith('woman') ? ['muffs'] : [];
  }
  function over(kind: string): WearName[] {
    const r = rnd();
    return r < 0.45 ? ['parka'] : r < 0.75 || THIN.includes(kind) ? ['coat'] : [];
  }
  /** Hardly anybody comes to a market with empty hands. */
  function bags(kind: string, move: MoveName): WearName[] {
    const r = rnd();
    if (r < (kind.startsWith('woman') ? 0.42 : 0.14)) return ['satchel'];
    if (r < (kind.startsWith('woman') ? 0.5 : 0.32)) return ['rucksack'];
    return r < 0.78 && (move === 'walk' || move === 'bag' || move === 'idle' || move === 'listen') ? ['shopper'] : [];
  }
  /** Felt and tweed are dark, wool may be any colour. */
  const woolFor = (wear: readonly string[]): number => pick(wear.includes('flat') || wear.includes('hat') ? FELT : KNIT);
  const add = (x: number, z: number, heading: number, move: MoveName, rank: number, more: Partial<Person> = {}): void => {
    const child = more.kind === CHILD;
    const kind = more.kind ?? pick(ADULTS);
    const wear: WearName[] = [];
    wear.push(...headgear(kind));
    if (rnd() < 0.6 && !wear.includes('hood')) wear.push('scarf');
    if (!child) wear.push(...over(kind));
    if (move === 'cup' || move === 'drink') wear.push('mug');
    if (!child) wear.push(...bags(kind, move));
    out.push({
      rank,
      p: {
        x, z, y: standAt(x, z) ?? 0, heading, kind, move, size: child ? 0.68 + rnd() * 0.14 : 0.95 + rnd() * 0.08, pace: 0.85 + rnd() * 0.3, phase: rnd(),
        top: pick(child ? BRIGHT : COATS), legs: pick(LEGS), scarf: woolFor(wear), wear, warm: warmth(x, z), ...more,
      },
    });
    taken.push({ x, z, r: 0.24 });
  };
  const face = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

  m.huts.forEach((h) => {
    const a = compassToHeading(h.to);
    const at = (lx: number, lz: number): [number, number] => [h.x + Math.cos(a) * lx + Math.sin(a) * lz, h.z - Math.sin(a) * lx + Math.cos(a) * lz];
    const goods = STALLS[h.kind].goods;
    const drink = goods === 'drink';
    for (const lx of h.w > 3.3 ? [-h.w * 0.22, h.w * 0.24] : [(rnd() - 0.5) * 0.8]) {
      const [x, z] = at(lx, -0.05);
      const wear: WearName[] = ['apron', ...(rnd() < 0.06 ? (['santa'] as const) : rnd() < 0.3 ? (['cap'] as const) : [])];
      add(x, z, a + (rnd() - 0.5) * 0.5, pick(['talk', 'listen', 'idle'] as const), 0, { wear, warm: [-Math.sin(a) * 0.6, 0.8, -Math.cos(a) * 0.6, 1.3] });
    }
    const front = drink || goods === 'food' ? 4 : 3;
    for (let i = 0; i < front; i++) {
      if (rnd() < 0.1) continue;
      const [x, z] = at((i - (front - 1) / 2) * (h.w / front) + (rnd() - 0.5) * 0.2, -(HUT.half + 0.86 + rnd() * 0.18));
      if (!free(x, z, 0.2)) continue;
      const child = !drink && rnd() < (goods === 'toys' || goods === 'sweet' ? 0.3 : 0.12);
      add(x, z, a + Math.PI + (rnd() - 0.5) * 0.7, pick(['idle', 'cold', 'talk', 'listen'] as const), rnd(), child ? { kind: CHILD } : {});
    }
    // those who wait, or have got their mug and stay near
    for (let i = 0; i < (drink ? 6 : goods === 'food' ? 4 : 3); i++) {
      const [x, z] = at((rnd() - 0.5) * (h.w + 0.8), -(HUT.half + 1.7 + rnd() * 0.9));
      if (!free(x, z, 0.24)) continue;
      add(x, z, a + (drink ? rnd() * 6.28 : Math.PI + (rnd() - 0.5) * 1.2), drink ? pick(['cup', 'drink', 'cup', 'talk'] as const) : pick(['cold', 'idle', 'listen', 'talk'] as const), rnd());
    }
  });
  for (let i = 0; i < m.tables.length; i += 2) {
    const [tx, tz] = [m.tables[i]!, m.tables[i + 1]!];
    const n = 3 + Math.floor(rnd() * 3);
    const turn = rnd() * 6;
    for (let k = 0; k < n; k++) {
      const t = turn + (k / n) * 2 * Math.PI + (rnd() - 0.5) * 0.3;
      const [x, z] = [tx + Math.sin(t) * 0.74, tz + Math.cos(t) * 0.74];
      add(x, z, face(x, z, tx, tz) + (rnd() - 0.5) * 0.4, pick(['cup', 'drink', 'talk', 'cup', 'listen'] as const), rnd());
    }
  }
  // round the carousel: parents and children who watch
  for (const c of [m.carousel]) {
    if (!c) continue;
    for (let i = 0; i < 12; i++) {
      const t = rnd() * 2 * Math.PI;
      const [x, z] = [c.x + Math.sin(t) * (c.r + 0.9 + rnd() * 0.5), c.z + Math.cos(t) * (c.r + 0.9 + rnd() * 0.5)];
      if (free(x, z, 0.24)) add(x, z, face(x, z, c.x, c.z) + (rnd() - 0.5) * 0.4, pick(['idle', 'cold', 'listen'] as const), rnd(), i % 3 === 0 ? { kind: CHILD } : {});
    }
  }
  for (const lane of m.lanes ?? []) {
    const points: { x: number; y: number; z: number; s: number }[] = [];
    let s = 0;
    for (let i = 0; i + 1 < lane.at.length; i += 2) {
      const [x, z] = [lane.at[i]!, lane.at[i + 1]!];
      const last = points.at(-1);
      // a point every two metres, so that the feet follow the ground
      const n = last ? Math.max(1, Math.round(Math.hypot(x - last.x, z - last.z) / 2)) : 1;
      for (let k = 1; k <= n; k++) {
        const [px, pz] = last ? [last.x + ((x - last.x) * k) / n, last.z + ((z - last.z) * k) / n] : [x, z];
        if (last) s += Math.hypot(px - points.at(-1)!.x, pz - points.at(-1)!.z);
        points.push({ x: px, z: pz, y: standAt(px, pz) ?? 0, s });
      }
    }
    // small groups that stand in the lane and talk
    for (let i = 0; i < s / 4; i++) {
      // at the edge: the middle belongs to those who walk
      const k0 = 1 + Math.floor(rnd() * (points.length - 1));
      const [q, o] = [points[k0]!, points[k0 - 1]!];
      const long = Math.max(0.01, q.s - o.s);
      const off = (rnd() < 0.5 ? -1 : 1) * (lane.w * 0.5 + 0.1 + rnd() * 0.6);
      const [cx, cz] = [q.x - ((q.z - o.z) / long) * off, q.z + ((q.x - o.x) / long) * off];
      if (!free(cx, cz, 0.75)) continue;
      const n = 2 + Math.floor(rnd() * 2.5);
      const turn = rnd() * 6;
      for (let k = 0; k < n; k++) {
        const t = turn + (k / n) * 2 * Math.PI;
        const [x, z] = [cx + Math.sin(t) * 0.45, cz + Math.cos(t) * 0.45];
        add(x, z, face(x, z, cx, cz) + (rnd() - 0.5) * 0.5, pick(['talk', 'cup', 'cold', 'listen', 'drink'] as const), rnd(), k === 2 && rnd() < 0.5 ? { kind: CHILD } : {});
      }
    }
    const walkers = Math.round(s * (lane.walkers ?? 0.7));
    for (let i = 0; i < walkers; i++) {
      const from = ((i + rnd() * 0.8) / walkers) * s;
      const back = i % 2 === 0;
      const side = 0.25 + rnd() * Math.max(0.1, lane.w * 0.3);
      const q = points.find((p) => p.s >= (back ? s - from : from)) ?? points[0]!;
      const child = rnd() < 0.12;
      out.push({ rank: rnd(), p: { ...stroller(child), x: q.x, y: q.y, z: q.z, warm: warmth(q.x, q.z), path: { points, length: s, side, from, back } } });
    }
  }
  function stroller(child: boolean): Person {
    const kind = child ? CHILD : pick(ADULTS);
    const move = rnd() < 0.3 ? 'bag' : 'walk';
    const wear: WearName[] = [...headgear(kind), ...(rnd() < 0.6 ? (['scarf'] as const) : []), ...(child ? [] : [...over(kind), ...bags(kind, move)])];
    return { x: 0, y: 0, z: 0, heading: 0, kind, move, size: child ? 0.76 : 0.95 + rnd() * 0.08, pace: 0.55 + rnd() * 0.25, phase: rnd(), top: pick(child ? BRIGHT : COATS), legs: pick(LEGS), scarf: woolFor(wear), wear, warm: [0, 1, 0, 0] };
  }
  // with fewer people (quality) the ones who sell stay longest
  return out.sort((a, b) => a.rank - b.rank).map((o) => o.p);
}
