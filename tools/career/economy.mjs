// What a level of the career asks and pays, from the game's own data: which cars win its races, what an hour of play earns
// there (races and jobs), and what the cars and parts cost.
//   node tools/career/economy.mjs <cache folder> <world folder> [<world folder> ...] [--with <prices.json>]
// Times are worked out, not driven: rivals with the game's own Rival on the game's own line, the player's car with its own
// engine, drag, brakes and tyres, driven by somebody ordinary (DRIVER). Traffic, crashes and rain are left out.
import { existsSync, readdirSync } from 'node:fs';
import { gameModules, json, lineOn } from '../races/game.mjs';

const args = process.argv.slice(2), at = args.indexOf('--with');
/** Prices and car values to try out, by kind of car (a JSON file: {"suv_turbo": {"price": 119000, "grip": 1.2}}), in place of the game's. */
const TRY = at < 0 ? {} : json(args.splice(at, 2)[1]);
const [cache, ...worlds] = args;
if (!worlds.length) throw new Error('usage: node tools/career/economy.mjs <cache folder> <world folder> [...]');

/**
 * Set on what was measured in the running game (24 Dec 2026, Bonner Straße, 957 m; seconds). Rivals: three of the field of
 * class 1, leicht, mittel, schwer. Pilot: the test's slow line-follower in the Kombi, the slowest driver to reckon with.
 */
const MEASURED = { race: 'kurs-sprint-bonner-strasse', field: ['mini_retro', 'saloon_80s', 'roadster'], rivals: { 1: 50.5, 2: 44.5, 3: 39.5 }, pilot: 51.5 };
/** Worked-out times are too short by this much: dodging, the way across the road, a swept corner. `player`: halfway between the pilot and the bare sum. */
const SLOWER = { rival: 1.15, player: 1.17 };
/** Share of what tyres and brakes can do that an ordinary player uses; the rubber band of the field, evened out. */
const DRIVER = { tyres: 0.5, brakes: 0.6, form: 0.95 };
/** Seconds beside the driving itself: getting to the start, the lists, the countdown. */
const AROUND = { race: 100, job: 45 };
/** How an hour of races goes: share won; second and third places pay a half and a quarter; every third win is a repeat for half. */
const HOUR = { won: 0.6, lost: 0.35, repeats: 0.33 };

const G = await gameModules(cache, ['/src/world/roads.ts', '/src/game/street/races/line.ts', '/src/game/street/races/rival.ts', '/src/game/street/races/levels.ts', '/src/game/street/races/defs.ts',
  '/src/game/street/career/rules.ts', '/src/game/street/catalogue.ts', '/src/game/street/tuning.ts', '/src/vehicles/kinds.ts', '/src/vehicles/racer.ts', '/src/game/street/jobs/delivery.ts', '/src/game/street/jobs/taxi.ts', '/src/game/street/jobs/special.ts', '/src/game/street/jobs/ambulance.ts', '/src/game/street/jobs/line.ts', '/src/game/street/jobs/pay.ts', '/src/game/street/flucht/places.ts']);

for (const [id, o] of Object.entries(TRY)) { const p = G.kindOf(id).profile; for (const [k, v] of Object.entries({ power: o.power, pull: o.pull, grip: o.grip, maxSpeed: o.top && o.top / 3.6 })) if (v) p[k] = v; }
const priceOf = (k) => TRY[k.id]?.price ?? G.priceOf(k);
const stagePrice = (k, part, i) => { const s = G.PARTS[part].stages[i]; return Math.round((s.base + priceOf(k) * s.share) / 50) * 50; };

// ---- roads and lines
const tiles = new Map();
for (const w of worlds) for (const id of readdirSync(`${w}/tiles`)) if (!tiles.has(id) && existsSync(`${w}/tiles/${id}/data.json`)) tiles.set(id, json(`${w}/tiles/${id}/data.json`));
const data = [...tiles.values()];
const net = new G.RoadNetwork(data.flatMap((d) => d.roads), G.makeBlocked(data));
const Line = lineOn(G.Line, net);
const levels = G.levelsOf(G.RACES);
const finale = G.finaleOf(G.RACES, levels);
const races = G.RACES.map((d) => {
  const level = levels.get(d.id);
  const def = G.shaped(d, level, d.id === finale);
  const mid = def.via.map(([x, z]) => net.nearestRoad(x, z, { for: 'car', maxDistance: 40 }) ?? { x, z });
  const via = def.laps ? [...mid, mid[0]] : mid;
  const corners = via.slice(1).flatMap((b, i) => net.route(via[i], b, { for: 'car' }).points);
  const line = new Line(corners, !!def.laps);
  return { def, level, line, total: line.length * (def.laps ?? 1) };
}).filter((r) => r.total > 100);

// ---- how long a car takes
function rivalTime(r, kind) {
  const { tier, own } = r.def, p = G.kindOf(kind).profile, keen = (0.86 + tier * 0.03) * G.KEEN[own] * (r.def.first ? 0.86 : 1); // as paceOf in src/game/street/index.ts
  const v = new G.Rival('x', r.line, { top: p.maxSpeed * G.TOP[own], pull: (p.pull / p.mass) * 0.85 * keen, lateral: 5.2 * p.grip * keen, brake: 6.5 * keen, air: G.airOf(kind) }, { s: 8, side: 0 });
  v.form = DRIVER.form;
  let t = 0;
  for (; v.s < r.total && t < 900; t += 0.1) v.update(0.1, Infinity, []);
  return t * SLOWER.rival;
}
const MIN_RADIUS = G.MIN_RADIUS;
function playerTime(r, kind, tune) {
  const p = G.kindOf(kind).profile, pts = r.line.points, n = pts.length, STEP = G.SPACING;
  const engine = G.engineFactor(tune), side = 9.81 * p.grip * G.gripFactor(tune) * DRIVER.tyres, stops = Math.min(9.81 * p.grip, (p.brake * 240) / p.mass) * G.brakeFactor(tune) * DRIVER.brakes;
  const air = G.airOf(kind) ?? { more: 0, full: 1 }; // a racing car is pressed onto the road: more grip the faster it goes
  const limit = pts.map((q) => G.bendSpeed({ top: p.maxSpeed * 1.1, lateral: side, air }, Math.max(MIN_RADIUS, q.radius)));
  for (let pass = 0; pass < 2; pass++) for (let i = n - (r.line.closed ? 1 : 2); i >= 0; i--) limit[i] = Math.min(limit[i], Math.sqrt(limit[(i + 1) % n] ** 2 + 2 * G.gripAtSpeed(stops, air, limit[(i + 1) % n]) * STEP));
  const drag = p.power / p.maxSpeed ** 3, bottle = G.bottle(tune);
  let [s, v, t, nitro] = [8, 0, 0, bottle];
  for (; s < r.total && t < 900; t += 0.05) {
    const i = Math.min(n - 1, Math.round((s % r.line.length) / STEP)) % n;
    const blow = nitro > 0 && v > 12 && v < limit[i] * 0.8;
    nitro = blow ? nitro - 0.05 : Math.min(bottle, nitro + (0.05 * bottle) / G.NITRO.refill);
    const a = (Math.min(p.pull, p.power / Math.max(1, v)) * engine * (blow ? G.NITRO.boost : 1) - drag * v * v) / p.mass;
    v = Math.min(limit[i], v + a * 0.05);
    s += v * 0.05;
  }
  return t * SLOWER.player;
}

{
  const r = races.find((o) => o.def.id === MEASURED.race);
  const best = (own) => Math.min(...MEASURED.field.map((k) => rivalTime({ ...r, def: { ...r.def, tier: 1, own } }, k)));
  const none = { engine: 0, tyres: 0, brakes: 0, nitro: 0, paint: null };
  console.log(`Check, ${r.def.name}: rivals ${[1, 2, 3].map((l) => `${best(l).toFixed(1)} s (measured ${MEASURED.rivals[l]})`).join(', ')}; player in the Kombi ${playerTime(r, 'estate', none).toFixed(1)} s (slow pilot, measured ${MEASURED.pilot})`);
}

// ---- which car wins what
const CARS = [...G.KINDS.values()].filter((k) => k.group === 'car').map((k) => ({ k, euros: k.id === G.START.vehicle ? 0 : priceOf(k) })).sort((a, b) => a.euros - b.euros);
const stage = (n) => ({ engine: n, tyres: n, brakes: n, nitro: n, paint: null });
const partsOf = (k, n) => G.PART_ORDER.reduce((sum, part) => sum + Array.from({ length: n }, (_, i) => stagePrice(k, part, i)).reduce((a, b) => a + b, 0), 0);
const timed = (r) => r.def.type === 'checkpoint' || (['sprint', 'circuit', 'speedtrap'].includes(r.def.type) && r.def.rivals > 0);
for (const r of races.filter(timed)) {
  if (r.def.type === 'checkpoint') { r.beat = 1e9; const c = r.def.clock; r.beat = r.total / (c.pace * G.CLOCK[r.def.own]) + c.spare; }
  else {
    const field = Array.from({ length: r.def.rivals }, (_, i) => r.def.field[(i + 1) % r.def.field.length]); // as begin() in index.ts
    r.beat = Math.min(...field.map((k) => rivalTime(r, k)));
  }
}
const share = (level, kind, tune) => { const l = races.filter((r) => r.level === level && r.beat && r.def.type !== 'checkpoint'); return l.filter((r) => playerTime(r, kind, tune) < r.beat).length / l.length; };
const pct = (x) => `${Math.round(x * 100)}`.padStart(4);
const eur = (n) => n.toLocaleString('de-DE').padStart(8);
console.log(`Races timed: ${races.filter((r) => r.beat).length} of ${races.length}.\n\nRaces against rivals an ordinary driver wins, % (stock / all parts at stage 1 / 2 / 3), with prices in euros`);
console.log(`${'car'.padEnd(26)}   price  stage1  stage2  stage3 | ${[1, 2, 3, 4].map((l) => `level ${l}`.padEnd(17)).join('| ')}`);
for (const { k, euros } of CARS) console.log(`${k.name.padEnd(26)}${eur(euros)}${eur(partsOf(k, 1))}${eur(partsOf(k, 2))}${eur(partsOf(k, 3))} | ${[1, 2, 3, 4].map((l) => [0, 1, 2, 3].map((n) => pct(share(l, k.id, stage(n)))).join('')).join(' | ')}`);

// ---- what an hour earns
console.log('\nAn hour of play (races: 60 % won, a third of the wins repeats)');
const racing = {};
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
for (const level of [1, 2, 3, 4]) {
  const l = races.filter((r) => r.level === level && r.def.id !== finale);
  const prize = mean(l.map((r) => r.def.prize)), secs = mean(l.map((r) => (r.beat && r.def.type !== 'checkpoint' ? r.beat : r.total / 17) + AROUND.race));
  const each = prize * (HOUR.won * (1 - HOUR.repeats / 2) + (1 - HOUR.won) * HOUR.lost), hour = (3600 / secs) * each;
  racing[level] = hour;
  console.log(`level ${level}: ${l.length} races, ${(mean(l.map((r) => r.total)) / 1000).toFixed(1)} km, prize ${eur(Math.round(prize))} (${Math.min(...l.map((r) => r.def.prize))} to ${Math.max(...l.map((r) => r.def.prize))}), ${Math.round(secs)} s each with the way there: ${eur(Math.round(hour / 100) * 100)} an hour, ${eur(Math.round((hour * 0.625) / 100) * 100)} in 30 to 45 minutes`);
}

// ---- what an hour of jobs earns, beside the races of the level
/** m/s on the way in town traffic; share of the time left for the tip; state of ware, guest and patient. */
const WORK = { pace: 11, gentle: 10, left: 0.35, care: 0.8 };
/** Metres by road for one as the crow flies. */
const ROAD = 1.3;
const middle = (s) => ((s.near + s.far) / 2) * ROAD;
const JOBS = {
  ...Object.fromEntries([1, 2, 3].map((step) => [`delivery, step ${step}`, () => {
    const s = G.STEPS[step], m = middle(s), pays = Array(s.orders).fill(G.payOf(m, step));
    return [pays.reduce((a, p) => a + p + G.tipOf(p, WORK.left, WORK.care), 0) + G.bonusOf(pays), s.orders * (m / WORK.pace + 6) + AROUND.job];
  }])),
  'special delivery': () => [G.specialPay(1550 * ROAD, 1), (1550 * ROAD) / 9 + AROUND.job], // no hurry with it
  taxi: () => {
    const m = 1300 * ROAD, cents = G.meter(m) * G.factorOf(3); // a few fares in a row
    return [cents + G.fareTip(cents, WORK.left, WORK.care), 45 + m / WORK.pace + 12];
  },
  'taxi, across town': () => {
    const m = 4500 * ROAD, cents = G.meter(m) * G.factorOf(9);
    return [cents + G.fareTip(cents, WORK.left, WORK.care), 45 + m / WORK.pace + 12];
  },
  ...Object.fromEntries([1, 2, 3].map((shift) => [`ambulance, step ${shift}`, () => {
    const s = G.SHIFTS[shift], m = middle(s);
    return [s.patients * G.callPay(2 * m, shift, WORK.care), s.patients * ((2 * m) / WORK.gentle + 6) + AROUND.job];
  }])),
  // 420 m between stops, on time at two of three, by the timetable
  ...Object.fromEntries([['bus, short turn', 6], ['bus, whole line', 18]].map(([name, n]) => [name, () => {
    const cents = Array.from({ length: n }, (_, i) => G.stopPay(i ? 420 : 0, i ? (i % 3 ? 10 : 45) : null, false)).reduce((a, b) => a + b, 0);
    return [cents * G.moodFactor(WORK.care), (n - 1) * (420 / 6 + 14) + 14 + AROUND.job];
  }])),
};
console.log(`\n${'Jobs, euros an hour (share of racing)'.padEnd(40)}${[1, 2, 3, 4].map((l) => `level ${l}`.padStart(16)).join('')}   one round on level 1`);
for (const [name, round] of Object.entries(JOBS)) {
  const cells = [1, 2, 3, 4].map((l) => { G.payBy(() => G.JOB_PAY[l - 1]); const [cents, t] = round(); const hour = (cents * 36) / t; return `${eur(Math.round(hour / 100) * 100)} (${String(Math.round((100 * hour) / racing[l])).padStart(3)} %)`; });
  G.payBy(() => 1);
  const [cents, t] = round();
  console.log(`${name.padEnd(40)}${cells.join('')}   ${Math.round(cents / 100)} € in ${Math.round(t)} s`);
}
const prizes = [1, 2, 3, 4].map((l) => G.prizeOn(l, G.RACES, levels, finale));
const most = Math.max(...G.HEISTS.map((h) => h.pay)), gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) * ROAD;
for (const h of G.HEISTS) { // clean, with a full load; as payOf in flucht/getaway.ts
  const way = mean(h.homes.map((id) => gap(h.target, G.HOMES[id]) + gap(G.HOMES[id], G.YARDS[G.HOMES[id].yard]))) + gap(h.start, h.target), t = way / WORK.pace + h.inside + 15 + AROUND.job;
  const pays = prizes.map((p) => (p * G.RACES_WORTH * h.pay) / most);
  console.log(`${`getaway, ${h.name}`.padEnd(40)}${pays.map((p, i) => `${eur(Math.round((p * 36) / t) * 100)} (${String(Math.round((360000 * p) / t / racing[i + 1])).padStart(3)} %)`).join('')}   ${pays.map((p) => Math.floor(p / 10) * 10).join(' / ')} € in ${Math.round(t)} s`);
}
console.log(`finale: ${finale}`);
const end = races.find((r) => r.def.id === finale);
if (end?.beat) console.log(`Its field needs ${end.beat.toFixed(0)} s; the player (stock / stage 1 / 2 / 3): ${['coupe_biturbo', 'coupe_six', 'gt_track', 'wedge_v10', 'suv_turbo', 'gt_sixties', 'flat_twelve'].map((id) => `${G.kindOf(id).name} ${[0, 1, 2, 3].map((n) => playerTime(end, id, stage(n)).toFixed(0)).join(' ')}`).join(', ')}`);
console.log('\nCheckpoint races alone, % in time');
for (const id of ['estate', 'hatch_2000', 'coupe_biturbo', 'gt_track']) console.log(`${G.kindOf(id).name.padEnd(26)}${[1, 2, 3, 4].map((l) => { const c = races.filter((r) => r.level === l && r.def.type === 'checkpoint'); return ` | level ${l} (${c.length}):` + [0, 1, 2, 3].map((n) => pct(c.filter((r) => playerTime(r, id, stage(n)) < r.beat).length / (c.length || 1))).join(''); }).join('')}`);
