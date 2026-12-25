// Reference implementation of the placement rule sheet (docs/research/assets/street/placement-rules.md).
// Pure functions: map data in, list of { model, x, z, r } out. r = heading (0: front looks north, positive turns left).
export const face = (dx, dz) => Math.atan2(-dx, -dz);                     // front (-z) towards the direction (dx, dz)
export const hash = (a, b = 0) => { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return h - Math.floor(h); };
const CAR = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'primary_link', 'secondary_link', 'tertiary_link']);
export const isCarRoad = (r) => CAR.has(r.class);
export function nearestOnRoads(x, z, roads, max = 40) {
  let best = null; for (const r of roads) for (let i = 0; i + 3 < r.line.length; i += 2) { const [ax, az, bx, bz] = r.line.slice(i, i + 4), dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)), px = ax + t * dx, pz = az + t * dz, d = Math.hypot(x - px, z - pz); if (d < max && (!best || d < best.d)) best = { d, px, pz, road: r, ux: dx / Math.sqrt(l), uz: dz / Math.sqrt(l) }; } return best;
}
/** keeps a post at least `gap` behind the kerb of the nearest carriageway */
export function behindKerb(x, z, n, gap = 0.5) { const want = n.road.width / 2 + 0.15 + gap; if (n.d >= want || n.d < 0.01) return [x, z]; const k = want / n.d; return [n.px + (x - n.px) * k, n.pz + (z - n.pz) * k]; }
const DIRECT = { fire_hydrant: ['decal-hydrant', 'hydrant-sign'], post_box: ['post-box'], advertising_column: ['litfass'], clock: ['clock'], bollard: ['bollard-redwhite'], picnic_table: ['picnic-table'], grit_bin: ['grit-bin'], street_cabinet: ['cabinet-power'], fountain: ['fountain'], cycle_barrier: ['cycle-barrier'], small_pitch: ['play-table-tennis'], stop_sign: ['sign-stop'], give_way_sign: ['sign-give-way'], gate: ['gate-field'] };
/** the state survey's canopy outline (function 51009_1610) gives a shelter its true place and long axis */
function canopy(x, z, buildings) { const b = buildings?.find((k) => k.fn === '51009_1610' && Math.hypot(k.ring[0] - x, k.ring[1] - z) < 6); if (!b) return null; const r = b.ring, n = r.length / 2; let cx = 0, cz = 0, L = 0, dx = 1, dz = 0; for (let i = 0; i < n; i++) { cx += r[2 * i] / n; cz += r[2 * i + 1] / n; const j = (i + 1) % n, ex = r[2 * j] - r[2 * i], ez = r[2 * j + 1] - r[2 * i + 1], l = Math.hypot(ex, ez); if (l > L) { L = l; dx = ex / l; dz = ez / l; } } return { x: cx, z: cz, dx, dz }; }
export function fromMap(points, roads, lampModels, buildings) {
  const cars = roads.filter(isCarRoad), paths = roads.filter((r) => !isCarRoad(r)), out = [];
  for (const p of points) {
    if (p.underground) continue; let [x, z] = p.place ?? [p.x, p.z]; const c = nearestOnRoads(x, z, cars), w = nearestOnRoads(x, z, paths, 15); const toRoad = c ? face(c.px - x, c.pz - z) : 0, near = w && (!c || w.d < c.d - c.road.width / 2) ? face(w.px - x, w.pz - z) : toRoad, dir = p.dir === undefined ? null : (-p.dir * Math.PI) / 180; const put = (model, r, ox = 0, oz = 0) => out.push({ model, x: x + ox, z: z + oz, r, id: p.id });
    if (c && c.d < c.road.width / 2 + 0.65 && !['fire_hydrant', 'crossing'].includes(p.kind)) [x, z] = behindKerb(x, z, c);
    if (p.kind === 'lamp') { const main = c && ['primary', 'secondary', 'tertiary'].includes(c.road.class) && c.d < 14; put(lampModels?.[p.id]?.model ?? (main ? 'lamp-led-street' : c && c.d < 12 ? 'lamp-led-side' : 'lamp-park'), toRoad); }
    else if (p.kind === 'bench') put(p.colour === 'lime' ? 'bench-lime' : p.material === 'concrete' ? 'bench-concrete' : p.material === 'metal' ? 'bench-street' : p.material === 'wood' ? 'bench-classic' : 'bench-modern', dir ?? near);
    else if (p.kind === 'bin') put(p.waste ? 'bin-city' : 'bin-green-single', near);
    else if (p.kind === 'bus_stop' || p.kind === 'tram_stop') { put('stop-sign', toRoad + Math.PI / 2); const u = c ?? { ux: 1, uz: 0 }, has = points.some((o) => o.kind === 'shelter' && Math.hypot(o.x - p.x, o.z - p.z) < 14); if (p.bin === 'yes' && !points.some((o) => o.kind === 'bin' && Math.hypot(o.x - p.x, o.z - p.z) < 10)) put('bin-green-pole', toRoad, u.ux * 1.2, u.uz * 1.2); if (p.shelter === 'yes' && !has) { const k = c ? 1.6 / (c.d || 1) : 0; put('shelter', toRoad, u.ux * 4 + (c ? (x - c.px) * k : 0), u.uz * 4 + (c ? (z - c.pz) * k : 0)); } }
    else if (p.kind === 'shelter') { const k = canopy(p.x, p.z, buildings); if (k) { x = k.x; z = k.z; const n = nearestOnRoads(x, z, cars); let nx = -k.dz, nz = k.dx; if (n && nx * (n.px - x) + nz * (n.pz - z) < 0) { nx = -nx; nz = -nz; } put('shelter', face(nx, nz)); } else put('shelter', toRoad); }
    else if (p.kind === 'recycling') { const u = c ?? { ux: 1, uz: 0 }; ['recycling-glass', 'recycling-glass', p.paper === false ? null : 'recycling-paper', 'recycling-clothes'].forEach((m, i) => m && put(m, near, u.ux * (i * 1.9 - 2.8), u.uz * (i * 1.9 - 2.8))); }
    else if (p.kind === 'bicycle_parking') { const n = Math.min(12, Math.ceil((p.capacity ?? 6) / 2)), u = c ?? { ux: 1, uz: 0 }; for (let i = 0; i < n; i++) { const ox = u.ux * (i - (n - 1) / 2), oz = u.uz * (i - (n - 1) / 2); put('bike-stand', toRoad, ox, oz); if (hash(x + i, z) < 0.6) put(['bicycle-city', 'bicycle-basket', 'bicycle-sport'][Math.floor(hash(z, i) * 3)], toRoad + (hash(i, x) < 0.5 ? Math.PI : 0) + 0.06 * (hash(i, 9) - 0.5), ox + u.ux * 0.2, oz + u.uz * 0.2); } }
    else if (p.kind === 'traffic_signal') { if (c) { const k = p.side === 'backward' ? -1 : 1, o = c.road.width / 2 + 0.6; if (c.d < o) { x = c.px - k * c.uz * o; z = c.pz + k * c.ux * o; } } put(hash(x, z) < 0.5 ? 'traffic-light-red' : 'traffic-light-green', c ? face(-c.ux, -c.uz) * 1 + (p.side === 'backward' ? Math.PI : 0) : 0); }
    else if (p.kind === 'info_board') put(p.type === 'guidepost' || p.type === 'route_marker' ? 'guidepost' : 'info-board', near);
    else if (p.kind === 'vending_machine') put(p.vending === 'parking_tickets' ? 'parking-meter' : 'ticket-machine', toRoad + Math.PI);
    else for (const m of DIRECT[p.kind] ?? []) put(m, toRoad);
  }
  return out;
}
const EDGE = [['wall-brick', 2.8, 'wall-pier-brick'], ['fence-railing', 2, 'fence-railing-post'], ['fence-picket', 2, 'fence-picket-post'], ['wall-render', 2.8, 'wall-pier-brick'], ['hedge', 2, null], ['hedge', 2, null]];
/** rule-based dressing of one straight piece of a residential street; rings = building outlines */
export function dressResidential(road, i, rings, taken = [], pave = 2.0) {
  const [ax, az, bx, bz] = road.line.slice(i, i + 4), L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, out = [], free = (x, z, r) => !taken.some((t) => Math.hypot(t.x - x, t.z - z) < r);
  const at = (s, o) => [ax + ux * s - uz * o, az + uz * s + ux * o], add = (model, s, o, r, e = {}) => { const [x, z] = at(s, o); out.push({ model, x, z, r, ...e }); };
  for (const side of [1, -1]) {
    const inner = road.width / 2, edge = inner + 0.15 + pave, toRoad = face(side * uz, -side * ux), along = face(ux, uz); let done = 0;
    const plots = []; rings.forEach((ring, k) => { let s0 = 1e9, s1 = -1e9, o0 = 1e9; for (let j = 0; j < ring.length; j += 2) { const x = ring[j] - ax, z = ring[j + 1] - az, s = x * ux + z * uz, o = side * (-x * uz + z * ux); s0 = Math.min(s0, s); s1 = Math.max(s1, s); o0 = Math.min(o0, o); } if (s1 - s0 > 5 && s1 - s0 < 40 && o0 > edge + 1.2 && o0 < edge + 14 && s1 > 0 && s0 < L) plots.push({ s0: Math.max(0.5, s0 - 1.5), s1: Math.min(L - 0.5, s1 + 1.5), o: o0, k }); });
    plots.sort((a, b) => a.s0 - b.s0);
    for (const p of plots) {
      const a = Math.max(p.s0, done), len = p.s1 - a; if (len < 4) continue; done = p.s1; const h = hash(p.k, 3), [id, l, post] = EDGE[Math.floor(h * EDGE.length)], gate = a + len * (0.35 + 0.3 * hash(p.k, 5));
      const run = (s, e) => { const n = Math.floor((e - s) / l); for (let q = 0; q < n; q++) { const s2 = side > 0 ? s + q * l : s + (q + 1) * l; add(id, s2, side * (edge + 0.15), toRoad); if (post && !(post.includes('pier') && q)) add(post, s + q * l, side * (edge + 0.15), toRoad); } if (post && n) add(post, s + n * l, side * (edge + 0.15), toRoad); };
      run(a, gate - 0.6); run(gate + 0.6, p.s1); if (id !== 'hedge') add('gate-garden', gate, side * (edge + 0.15), toRoad);
      const bin = gate + 1.6; ['wheelie-rest', 'wheelie-paper', 'wheelie-bio', 'wheelie-yellow'].forEach((m, q) => { if (hash(p.k, q + 20) < 0.7) add(m, bin + q * 0.62, side * (p.o - 0.5), toRoad + 0.15 * (hash(q, p.k) - 0.5)); });
      if (hash(p.k, 31) < 0.3) add(['bicycle-city', 'bicycle-basket', 'bicycle-sport'][p.k % 3], gate - 1.8, side * (edge - 0.28), along + (p.k % 2 ? Math.PI : 0)); if (hash(p.k, 33) < 0.3) add('cabinet-small', a + 0.6, side * (edge - 0.02), toRoad);
      for (let s = a; s < p.s1; s += 2.2 + 3 * hash(s, p.k)) add(hash(s, 1) < 0.35 ? 'weeds' : 'grass-tuft', s, side * (edge - 0.02), s, { s: 0.45 + 0.6 * hash(s, 2) }); if (hash(p.k, 40) < 0.5) add('decal-moss', a + len / 2, side * (edge - 0.1), along + Math.PI / 2);
      add('decal-valve', gate, side * (inner + 1.2), 0);
    }
    for (let s = 9 + side * 4; s < L; s += 27) add('decal-drain', s, side * (inner - 0.27), toRoad); const m = 40 + 14 * side; if (m < L && free(...at(m, side * (edge - 0.3)), 2)) add('cabinet-power', m, side * (edge - 0.1), toRoad);
    for (let s = 6 + 5 * side; s < L; s += 14 + 9 * hash(s, side)) add('decal-leaves', s, side * (inner - 0.5 + 1.2 * hash(s, 8)), s); 
  }
  return [...out, ...dressWear(road, i)];
}
const MAIN = new Set(['primary', 'secondary', 'tertiary']);
/** street-name posts at junctions of differently named streets; give-way and zone-30 signs where a side street meets a main road */
export function dressJunctions(roads) {
  const cars = roads.filter((r) => isCarRoad(r) && r.class !== 'service'), at = new Map(), out = [];
  for (const r of cars) for (let i = 0; i < r.line.length; i += 2) { const k = r.line[i] + ',' + r.line[i + 1]; if (!at.has(k)) at.set(k, []); for (const j of [i - 2, i + 2]) if (j >= 0 && j < r.line.length) { const dx = r.line[j] - r.line[i], dz = r.line[j + 1] - r.line[i + 1], l = Math.hypot(dx, dz); if (l > 0.5) at.get(k).push({ r, ux: dx / l, uz: dz / l }); } }
  for (const [k, arms] of at) {
    if (arms.length < 3 || new Set(arms.map((a) => a.r.name)).size < 2) continue; const [x, z] = k.split(',').map(Number), a = arms[0], b = arms.find((o) => o.r.name !== a.r.name && Math.abs(a.ux * o.uz - a.uz * o.ux) > 0.5); if (!b) continue;
    const s = Math.abs(a.ux * b.uz - a.uz * b.ux), ka = (b.r.width / 2 + 0.7) / s, kb = (a.r.width / 2 + 0.7) / s, px = x + a.ux * ka + b.ux * kb, pz = z + a.uz * ka + b.uz * kb;
    out.push({ model: 'sign-street-post', x: px, z: pz, r: 0, blades: [a, b].filter((o) => o.r.name).map((o, i) => ({ name: o.r.name, h: i ? 2.55 : 2.85, r: Math.atan2(-o.uz, o.ux) })) });
    if (!arms.some((o) => MAIN.has(o.r.class))) continue;               // inside a 30 zone: right before left, no signs
    for (const m of arms) { if (MAIN.has(m.r.class)) continue; const w = Math.max(...arms.filter((o) => MAIN.has(o.r.class)).map((o) => o.r.width)) / 2, d = w + 5, o = m.r.width / 2 + 0.65; if (m.r.oneway) continue;
      out.push({ model: 'sign-give-way', x: x + m.ux * d + m.uz * o, z: z + m.uz * d - m.ux * o, r: face(m.ux, m.uz) }); if ((m.r.maxspeed ?? 30) <= 30) out.push({ model: 'sign-zone-30', x: x + m.ux * (d + 3) - m.uz * o, z: z + m.uz * (d + 3) + m.ux * o, r: face(-m.ux, -m.uz) }); }
  }
  return out;
}
/** how many kinds of objects stand within a stretch: compare with docs/research/quality-bar.md */
export const kinds = (items, x, z, d = 25) => { const k = new Set(items.filter((i) => Math.hypot(i.x - x, i.z - z) < d).map((i) => i.model.replace(/-(post|city|sport|basket|rest|paper|bio|yellow)$/, ''))); const decals = items.filter((i) => /^(decal|weeds|grass)/.test(i.model) && Math.hypot(i.x - x, i.z - z) < d).length; return { kinds: [...k].filter((i) => !/^(decal|kerb|weeds|grass)/.test(i)), wear: decals }; };
const RUN = { panel: ['fence-panel', 2.5, 'fence-panel-post'], railing: ['fence-railing', 2, 'fence-railing-post'], picket: ['fence-picket', 2, 'fence-picket-post'], chain: ['fence-chainlink', 2.5, 'fence-chainlink-post'], park: ['railing-park', 2, 'railing-park-post'], brick: ['wall-brick', 2.8, null], render: ['wall-render', 2.8, null], hedge: ['hedge', 2, null] };
/** mapped fences, walls, hedges and rows of bollards; hedge = the vegetation kit's 2 m piece */
export function fromLines(lines) {
  const out = [];
  for (const w of lines) {
    if (w.kind === 'bollard_row') { let s = 0; for (let i = 0; i + 3 < w.line.length; i += 2) { const [ax, az, bx, bz] = w.line.slice(i, i + 4), L = Math.hypot(bx - ax, bz - az); for (; s <= L; s += 1.5) out.push({ model: w.material === 'wood' ? 'bollard-wood' : 'bollard-steel', x: ax + ((bx - ax) * s) / L, z: az + ((bz - az) * s) / L, r: face(bx - ax, bz - az) }); s -= L; } continue; }
    const k = w.kind === 'hedge' ? 'hedge' : w.kind === 'wall' ? (hash(w.line[0], w.line[1]) < 0.5 ? 'brick' : 'render') : w.kind !== 'fence' ? null : w.type === 'railing' ? ((w.height ?? 1) <= 1.05 && w.material === 'metal' ? 'park' : 'railing') : w.material === 'wood' ? 'picket' : (w.height ?? 1.2) >= 1.5 ? 'panel' : 'chain'; if (!k) continue; const [id, l, post] = RUN[k];
    for (let i = 0; i + 3 < w.line.length; i += 2) { const [ax, az, bx, bz] = w.line.slice(i, i + 4), L = Math.hypot(bx - ax, bz - az); if (L < 0.3) continue; const n = Math.max(1, Math.round(L / l)), ux = (bx - ax) / L, uz = (bz - az) / L, r = Math.atan2(-uz, ux), sx = L / n / l; for (let q = 0; q < n; q++) { const e = (q * L) / n; out.push({ model: id, x: ax + ux * e, z: az + uz * e, r, sx }); if (post) out.push({ model: post, x: ax + ux * e, z: az + uz * e, r }); } if (post && i + 5 > w.line.length) out.push({ model: post, x: bx, z: bz, r }); }
  }
  return out;
}
/** covers, cracks, repairs and stains on any carriageway; every road needs this */
export function dressWear(road, i) {
  const [ax, az, bx, bz] = road.line.slice(i, i + 4), L = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / L, uz = (bz - az) / L, out = [], add = (model, s, o, r, e = {}) => out.push({ model, x: ax + ux * s - uz * o, z: az + uz * s + ux * o, r, ...e });
  for (let s = 14; s < L; s += 45) add('decal-manhole', s, 0.6, s); for (let s = 5; s < L; s += 12 + 14 * hash(s, 4)) { const k = Math.floor(hash(s, 6) * 4); add(['decal-crack-long', 'decal-crack-cross', 'decal-patch', 'decal-stain'][k], s, (hash(s, 7) - 0.5) * road.width * 0.55, face(ux, uz) + Math.PI / 2, { s: 0.7 + 0.7 * hash(s, 9) }); }
  return out;
}
