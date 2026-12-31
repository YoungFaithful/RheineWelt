// Builds one designed house front into a Form, in the front's own frame (plan.ts): x from its middle, y above its
// pavement, z out into the street. The pictures and materials are those of the avenue (../boulevard/look.ts).
import { rnd } from '../riverside/look';
import type { Paint } from '../riverside/shape';
import type { Form } from '../boulevard/form';
import { awning, buildThing } from '../boulevard/fronts';
import { letters } from '../boulevard/goods';
import { paint, POLISHED, quarter } from '../boulevard/look';
import { SKIN, signOf, type BayData, type Front, type GlassTower, type LookData, type Surface, type ThingKind } from './plan';

const S = SKIN;
const at = (s: Surface): Paint => paint(s[0], s[1]);
const flat = (f: Form, x0: number, x1: number, y0: number, y1: number, z: number, p: Paint, glow = 0): void => {
  if (x1 - x0 > 0.001 && y1 - y0 > 0.001) f.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], p, glow);
};
const slab = (f: Form, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, p: Paint, skip = 'b'): void => f.block(x0, x1, z0, z1, [y0, y0], [y1, y1], p, skip);
const seedOf = (id: string): number => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7);

/** A window in the hole x0..x1, y0..y1 of a wall at `z`: reveals, glass, bars every `every` metres. */
function window_(f: Form, x0: number, x1: number, y0: number, y1: number, z: number, deep: number, st: LookData, n: number): void {
  const [trim, frame] = [at(st.trim), paint('plain', st.frame)];
  const inner = z - deep;
  f.quad([x0, y0, z], [x0, y0, inner], [x0, y1, inner], [x0, y1, z], trim);
  f.quad([x1, y0, inner], [x1, y0, z], [x1, y1, z], [x1, y1, inner], trim);
  f.quad([x0, y0, z], [x1, y0, z], [x1, y0, inner], [x0, y0, inner], trim);
  f.quad([x0, y1, inner], [x1, y1, inner], [x1, y1, z], [x0, y1, z], trim);
  const panes = Math.max(1, Math.round((x1 - x0) / 1.25));
  for (let k = 0; k < panes; k++) {
    const [a, b] = [x0 + ((x1 - x0) * k) / panes, x0 + ((x1 - x0) * (k + 1)) / panes];
    const r = rnd(n, k, 3);
    // most panes mirror, a few rooms have their lamps on, some blinds are half down
    flat(f, a, b, y0, y1, inner, paint('panes', r > 0.8 ? '#cfd8dc' : '#ffffff'), 0);
    f.quad([a, y0, inner + 0.004], [b, y0, inner + 0.004], [b, y1, inner + 0.004], [a, y1, inner + 0.004], paint('panes'), r > 0.93 ? 0.6 : POLISHED, quarter(Math.floor(rnd(n, k, 4) * 4)));
    if (rnd(n, k, 5) > 0.8) flat(f, a + 0.04, b - 0.04, y1 - (y1 - y0) * (0.2 + 0.4 * rnd(n, k, 6)), y1, inner + 0.02, paint('stucco', '#d8d4ca', 0.5));
    if (k) flat(f, a - 0.035, a + 0.035, y0, y1, inner + 0.04, frame);
  }
  flat(f, x0, x0 + 0.06, y0, y1, inner + 0.045, frame), flat(f, x1 - 0.06, x1, y0, y1, inner + 0.045, frame);
  flat(f, x0, x1, y0, y0 + 0.07, inner + 0.045, frame), flat(f, x0, x1, y1 - 0.06, y1, inner + 0.045, frame);
}

/** The wall above the ground floor, `y0` … `y1`. */
function storeys(f: Form, w: number, y0: number, y1: number, o: Front): void {
  const st = o.style;
  const [wall, trim] = [at(st.wall), at(st.trim)];
  const top = y1 - (st.attic?.high ?? 0);
  const n = Math.max(1, o.storeys);
  const coping = st.cornice > 0 ? 0.45 : 0.3;
  const high = (top - y0 - coping) / n;
  const m = Math.max(1, Math.round(w / st.axis));
  const bay = w / m;
  const deep = st.deep ?? 0.2;
  const seed = seedOf(o.id);
  const [ribbon, blind] = [st.open >= 1, st.open <= 0];
  const oriel = o.oriel ? o.oriel.at - w / 2 : null;
  // what stands behind the oriel is left out
  const hidden = (x: number): boolean => oriel !== null && Math.abs(x - oriel) < o.oriel!.r - 0.2;
  for (let s = 0; s < n; s++) {
    const [a, b] = [y0 + s * high, y0 + (s + 1) * high];
    const [p, q] = [a + st.sill, b - st.head];
    if (ribbon) {
      flat(f, -w / 2, w / 2, a, p, S, st.panel ? at(st.panel) : wall);
      flat(f, -w / 2, w / 2, q, b, S, wall);
      flat(f, -w / 2, -w / 2 + 0.25, p, q, S, wall), flat(f, w / 2 - 0.25, w / 2, p, q, S, wall);
      for (let i = 0; i < m; i++) window_(f, Math.max(-w / 2 + 0.25, -w / 2 + i * bay), Math.min(w / 2 - 0.25, -w / 2 + (i + 1) * bay), p, q, S, deep, st, seed + s * 31 + i);
    } else if (blind) flat(f, -w / 2, w / 2, a, b, S, wall);
    else {
      const half = (bay * st.open) / 2;
      for (let i = 0; i < m; i++) {
        const [x0, x1] = [-w / 2 + i * bay, -w / 2 + (i + 1) * bay];
        const mid = (x0 + x1) / 2;
        flat(f, x0, mid - half, a, b, S, wall), flat(f, mid + half, x1, a, b, S, wall);
        flat(f, mid - half, mid + half, q, b, S, wall);
        flat(f, mid - half, mid + half, a, p, S, wall);
        if (st.panel) flat(f, mid - half, mid + half, a + 0.16, p - 0.1, S + 0.015, at(st.panel));
        if (!hidden(mid)) window_(f, mid - half, mid + half, p, q, S, deep, st, seed + s * 31 + i);
        else flat(f, mid - half, mid + half, p, q, S, wall);
        if (st.ledge) slab(f, mid - half - 0.1, mid + half + 0.1, S, S + 0.12, p - 0.09, p, trim);
      }
    }
    if (st.band) slab(f, -w / 2, w / 2, S, S + st.band, a - 0.11, a + 0.11, trim);
  }
  if (st.pier) for (let i = 0; i <= m; i++) {
    const x = -w / 2 + i * bay;
    const [a, b] = [Math.max(-w / 2, x - st.pier.width / 2), Math.min(w / 2, x + st.pier.width / 2)];
    if (!hidden(x)) slab(f, a, b, S, S + st.pier.out, y0, top - coping, at(st.pier.face ?? st.wall), 'bu');
  }
  if (oriel !== null && o.oriel!.glass) glassTower(f, oriel, o.oriel!.r, y0, top, o.oriel!.glass, st, seed);
  else if (oriel !== null) rounded(f, oriel, o.oriel!.r, y0, top - coping, high, n, st, seed);
  // coping or cornice, and what closes the new wall at its ends
  if (st.cornice > 0) {
    slab(f, -w / 2, w / 2, 0, S + st.cornice * 0.5, top - coping, top - coping + 0.22, trim);
    slab(f, -w / 2, w / 2, 0, S + st.cornice, top - coping + 0.22, top + 0.05, trim);
  } else {
    flat(f, -w / 2, w / 2, top - coping, top, S, wall);
    slab(f, -w / 2, w / 2, 0, S + 0.06, top, top + 0.09, paint('brushed', '#8d9195'));
  }
  for (const e of [-1, 1]) f.quad([(e * w) / 2, y0, e > 0 ? S : 0], [(e * w) / 2, y0, e > 0 ? 0 : S], [(e * w) / 2, top, e > 0 ? 0 : S], [(e * w) / 2, top, e > 0 ? S : 0], wall);
  if (st.attic) {
    const { high: h, back, roof } = st.attic;
    const z = S - back;
    const metal = paint('brushed', st.frame);
    flat(f, -w / 2, w / 2, top + 0.05, top + h - 0.2, z, paint('panes', '#dfe8ec'), POLISHED);
    for (let x = -w / 2; x <= w / 2 + 0.01; x += w / Math.max(1, Math.round(w / 1.4))) slab(f, x - 0.035, x + 0.035, z, z + 0.08, top + 0.05, top + h - 0.2, metal);
    flat(f, -w / 2, w / 2, top + h - 0.6, top + h - 0.5, z + 0.09, metal);
    slab(f, -w / 2, w / 2, z - 0.1, S + 0.55, top + h - 0.2, top + h, paint('brushed', roof), '');
    slab(f, -w / 2, w / 2, z, S, top - 0.02, top + 0.05, trim, '');
    for (const x of [-w / 2 + 0.01, w / 2 - 0.01]) f.quad([x, top, z], [x, top, S], [x, top + h - 0.2, S], [x, top + h - 0.2, z], wall);
  }
  if (o.screen) glassRoof(f, w, top, o.screen, oriel === null ? null : [oriel - o.oriel!.r, oriel + o.oriel!.r], st);
  if (o.gables) {
    const gw = w / o.gables.n;
    for (let i = 0; i < o.gables.n; i++) {
      const mid = -w / 2 + (i + 0.5) * gw;
      const half = Math.min(gw * 0.4, 4);
      const [foot, peak] = [top + 0.05, top + 0.05 + o.gables.high];
      f.tri([mid - half, foot, S + 0.02], [mid + half, foot, S + 0.02], [mid, peak, S + 0.02], wall);
      f.tri([mid + half, foot, 0], [mid - half, foot, 0], [mid, peak, 0], wall);
      // the two slopes and their stone edge
      for (const e of [-1, 1]) {
        const x = mid + e * half;
        f.quad([x, foot, 0], [x, foot, S + 0.14], [mid, peak, S + 0.14], [mid, peak, 0], trim);
        f.quad([x, foot, S + 0.14], [x - e * 0.3, foot, S + 0.14], [mid, peak - 0.45, S + 0.14], [mid, peak, S + 0.14], trim);
      }
      for (const x of [-0.7, 0.7]) window_(f, mid + x - 0.4, mid + x + 0.4, top + 0.5, top + 0.5 + Math.min(1.8, o.gables.high * 0.3), S + 0.05, 0.02, st, seed + i);
      f.ball(mid, top + o.gables.high + 0.3, S - 0.1, 0.22, trim);
    }
  }
}

/** Glass against the sky: without the rooms and curtains of the picture of panes. */
const CLEAR = paint('plain', '#dcebee');

/** A glass roof leaning out over the wall's top: panes on slanting arms, a rail below and above; `gap` is left out (a tower stands there). */
function glassRoof(f: Form, w: number, y: number, high: number, gap: readonly [number, number] | null, st: LookData): void {
  const steel = paint('brushed', st.frame);
  const [z0, z1] = [S - 0.5, S + 0.75];
  const spans = gap ? [[-w / 2, gap[0]], [gap[1], w / 2]] as const : [[-w / 2, w / 2]] as const;
  for (const [x0, x1] of spans) {
    const n = Math.max(1, Math.round((x1 - x0) / 1.5));
    for (let i = 0; i < n; i++) {
      const [a, b] = [x0 + ((x1 - x0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n];
      const corner = [[a, y + 0.35, z0], [b, y + 0.35, z0], [b, y + high, z1], [a, y + high, z1]] as const;
      f.quad(corner[0], corner[1], corner[2], corner[3], CLEAR, POLISHED);
      f.quad(corner[1], corner[0], corner[3], corner[2], CLEAR, POLISHED);
    }
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      f.rod([x, y + 0.3, z0 + 0.04], [x, y + high, z1 + 0.04], 0.04, steel, 4);
      if (i % 2 === 0) f.rod([x, y, S - 0.05], [x, y + high * 0.55, (z0 + z1) / 2 + 0.05], 0.05, steel, 4);
    }
    for (const t of [0.05, 0.5, 1]) f.rod([x0, y + 0.3 + (high - 0.3) * t, z0 + (z1 - z0) * t + 0.05], [x1, y + 0.3 + (high - 0.3) * t, z0 + (z1 - z0) * t + 0.05], t === 0.5 ? 0.08 : 0.04, steel, 5);
  }
}

/** A round stair tower all of glass, over a porch of dark metal. */
function glassTower(f: Form, x: number, r: number, y0: number, top: number, g: GlassTower, st: LookData, seed: number): void {
  const N = 12;
  const y1 = top + g.over;
  const metal = paint('brushed', st.frame);
  const p = (k: number, out = 0): [number, number] => {
    const t = (k / N) * Math.PI;
    return [x - Math.cos(t) * (r + out), S + Math.sin(t) * (r + out) * 0.75];
  };
  const ring = (a: number, b: number, out: number): void => {
    for (let k = 0; k < N; k++) {
      const [c, d] = [p(k, out), p(k + 1, out)];
      f.quad([c[0], a, c[1]], [d[0], a, d[1]], [d[0], b, d[1]], [c[0], b, c[1]], metal);
    }
  };
  const rows = Math.max(1, Math.round((y1 - 0.5 - y0) / 1.1));
  const tall = (y1 - 0.5 - y0) / rows;
  for (let s = 0; s < rows; s++) {
    const [a, b] = [y0 + s * tall, y0 + (s + 1) * tall];
    for (let k = 0; k < N; k++) {
      const [c, d] = [p(k), p(k + 1)];
      f.quad([c[0], a, c[1]], [d[0], a, d[1]], [d[0], b, d[1]], [c[0], b, c[1]], paint('plain', rnd(seed, s, k) > 0.6 ? '#93a5ab' : '#7f9299'), POLISHED);
    }
    ring(a - 0.04, a + 0.04, 0.03);
  }
  for (let k = 0; k <= N; k += 2) f.rod([p(k, 0.02)[0], y0, p(k, 0.02)[1]], [p(k, 0.02)[0], y1 - 0.5, p(k, 0.02)[1]], 0.03, metal, 4);
  ring(y1 - 0.5, y1, 0.05);
  for (let k = 0; k < N; k++) {
    const [c, d] = [p(k, 0.05), p(k + 1, 0.05)];
    f.tri([x, y1 + 0.35, S], [c[0], y1, c[1]], [d[0], y1, d[1]], metal);
  }
  // what of it stands higher than the wall is closed behind
  f.quad([x + r, top, S], [x - r, top, S], [x - r, y1, S], [x + r, y1, S], metal);
  f.tri([x + r, y1, S], [x - r, y1, S], [x, y1 + 0.35, S], metal);
  const [wide, front] = [r + 0.35, S + r * 0.75 + 0.25];
  slab(f, x - wide, x + wide, 0, front, y0 - 0.75, y0 + 0.02, metal, 'b');
  if (g.porch) letters(f, signOf({ name: g.porch })!, x, y0 - 0.38, front + 0.02, 0.36, wide * 2 - 0.4, '#e6e8e8', 0.2);
}

/** A half round bay with ribbon windows. */
function rounded(f: Form, x: number, r: number, y0: number, y1: number, high: number, n: number, st: LookData, seed: number): void {
  const N = 10;
  const p = (k: number, out = 0): [number, number] => {
    const t = (k / N) * Math.PI;
    return [x - Math.cos(t) * (r + out), S + Math.sin(t) * (r + out) * 0.75];
  };
  const face = (k: number, a: number, b: number, q: Paint, glow = 0, out = 0): void => {
    const [c, d] = [p(k, out), p(k + 1, out)];
    f.quad([c[0], a, c[1]], [d[0], a, d[1]], [d[0], b, d[1]], [c[0], b, c[1]], q, glow);
  };
  const wall = at(st.wall);
  for (let s = 0; s < n; s++) {
    const a = y0 + s * high;
    const [w0, w1] = [a + st.sill, a + high - st.head];
    for (let k = 0; k < N; k++) {
      face(k, a, w0, wall), face(k, w1, a + high, wall);
      const [l, r] = [p(k), p(k + 1)];
      f.quad([l[0], w0, l[1]], [r[0], w0, r[1]], [r[0], w1, r[1]], [l[0], w1, l[1]], paint('panes'), rnd(seed, s, k) > 0.92 ? 0.6 : POLISHED, quarter(k % 4));
      const c = p(k, 0.02);
      f.rod([c[0], w0, c[1]], [c[0], w1, c[1]], 0.03, paint('plain', st.frame), 4);
      face(k, w0 - 0.08, w0, at(st.trim), 0, 0.06), face(k, w1, w1 + 0.08, at(st.trim), 0, 0.06);
    }
  }
  for (let k = 0; k < N; k++) {
    const [c, d] = [p(k, 0.12), p(k + 1, 0.12)];
    face(k, y1, y1 + 0.3, at(st.trim), 0, 0.12);
    f.tri([x, y1 + 0.3, S], [c[0], y1 + 0.3, c[1]], [d[0], y1 + 0.3, d[1]], at(st.trim));
    f.tri([x, y0, S], [d[0], y0, d[1]], [c[0], y0, c[1]], at(st.trim));
  }
}

/** A pane of the ground floor at z = `z`, with its frame; what is behind it is `inside`. */
function pane(f: Form, x0: number, x1: number, y0: number, y1: number, frame: Paint, inside: Paint, glow: number, every = 1.6): void {
  const n = Math.max(1, Math.round((x1 - x0) / every));
  // glass takes one picture of a pane from bar to bar: laid by the metre it repeats like tiles
  if (glow === POLISHED) for (let k = 0; k < n; k++) {
    const [a, b] = [x0 + ((x1 - x0) * k) / n, x0 + ((x1 - x0) * (k + 1)) / n];
    f.quad([a, y0, 0.04], [b, y0, 0.04], [b, y1, 0.04], [a, y1, 0.04], inside, glow, quarter(k % 4));
  }
  else flat(f, x0, x1, y0, y1, 0.04, inside, glow);
  for (let k = 0; k <= n; k++) {
    const x = x0 + ((x1 - x0) * k) / n;
    slab(f, x - 0.035, x + 0.035, 0.04, 0.14, y0, y1, frame);
  }
  slab(f, x0, x1, 0.04, 0.15, y0, y0 + 0.08, frame), slab(f, x0, x1, 0.04, 0.15, y1 - 0.08, y1, frame);
  if (y1 - y0 > 2.4) slab(f, x0, x1, 0.04, 0.12, y1 - 0.7, y1 - 0.64, frame);
}

const ROOM: Partial<Record<BayData['kind'], [Surface, number]>> = {
  shop: [['shelves', '#cfc8bc'], 0.3], cafe: [['wood', '#6b4a30'], 0.35], glass: [['panes', '#8d9ba6'], POLISHED], door: [['wood', '#3a3430'], 0.1], window: [['panes', '#b9c3c9'], POLISHED], portal: [['wood', '#4a3a2c'], 0.2],
};

function ground(f: Form, w: number, o: Front): void {
  const g = o.ground;
  const stone = at(g.wall);
  const metal = paint('brushed', g.frame);
  const sum = g.bays.reduce((n, b) => n + b.w, 0);
  const foot = -0.6;
  // the shops end here; over them there may be a row of windows
  const shops = g.high - (g.upper ?? 0);
  let x = -w / 2;
  g.bays.forEach((b, i) => {
    const wide = (b.w / sum) * w;
    const [x0, x1] = [x, x + wide];
    x = x1;
    const mid = (x0 + x1) / 2;
    const name = signOf(b);
    const post = b.kind === 'wall' ? 0 : Math.min(0.28, wide * 0.1);
    const board = name ? 0.85 : 0.35;
    const head = shops - board;
    // posts at both ends, the board over the opening, a ledge over it
    if (post) for (const [a, c] of [[x0, x0 + post], [x1 - post, x1]] as const) slab(f, a, c, 0, S + 0.04, foot, head, stone, 'bu');
    slab(f, x0, x1, 0, S + 0.02, head, shops, b.board ? paint('stucco', b.board, 0.8) : stone);
    slab(f, x0, x1, 0, S + 0.12, shops - 0.1, shops + 0.08, at(o.style.trim));
    if (name) letters(f, name, mid, head + board / 2 - 0.05, S + 0.06, 0.52, wide - 0.5, b.ink ?? '#2a2622', 0.3);
    const [a, c] = [x0 + post, x1 - post];
    const room = ROOM[b.kind];
    const inside = room ? paint(room[0][0], room[0][1], room[0][0] === 'shelves' ? 2.2 : undefined) : stone;
    if (b.kind === 'wall') flat(f, x0, x1, foot, head, S, stone);
    else if (b.kind === 'gate') {
      // a roller shutter before the yard or the car park
      flat(f, a, c, 0, head, 0.1, paint('brushed', '#8d9093'));
      for (let y = 0.2; y < head; y += 0.18) slab(f, a, c, 0.1, 0.13, y, y + 0.03, paint('brushed', '#6c7073'));
    } else if (b.kind === 'window') {
      flat(f, a, c, foot, 0.9, S, stone), flat(f, a, c, head - 0.35, head, S, stone);
      pane(f, a, c, 0.9, head - 0.35, metal, inside, room![1], 1.2);
      slab(f, a, c, 0.04, S + 0.1, 0.82, 0.9, at(o.style.trim));
    } else if (b.kind === 'door') {
      const half = Math.min(0.9, (c - a) / 2 - 0.02);
      flat(f, a, mid - half, foot, head, S, stone), flat(f, mid + half, c, foot, head, S, stone);
      flat(f, mid - half, mid + half, Math.min(head, 3), head, S, stone);
      pane(f, mid - half, mid + half, 0.02, Math.min(head, 3), paint('wood', g.frame), inside, room![1], half);
      for (const e of [-1, 1]) f.rod([mid + e * 0.12, 0.85, 0.2], [mid + e * 0.12, 1.45, 0.2], 0.022, paint('brushed', '#d9ae55'), 6);
    } else if (b.kind === 'portal') {
      // the way in between two round pillars, deep and dark; under a glass tower it is open
      pane(f, a, c, 0.02, head - 0.1, metal, inside, room![1], 1.5);
      if (!o.oriel?.glass) for (const t of [1 / 3, 2 / 3]) slab(f, a + (c - a) * t - 0.3, a + (c - a) * t + 0.3, 0.1, S + 0.05, 0, head, stone, 'bu');
    } else {
      const sill = b.kind === 'cafe' ? 0.12 : 0.45;
      slab(f, a, c, 0, S, foot, sill, paint('granite', '#55524f'), 'bu');
      pane(f, a, c, sill, head, metal, inside, room![1], b.kind === 'glass' ? 1.4 : 2);
      // the shop's door in the middle of its window
      if (b.kind !== 'glass' && c - a > 2.6) {
        const at0 = i % 2 ? mid + (c - a) / 2 - 1.3 : mid - (c - a) / 2 + 0.2;
        pane(f, at0, at0 + 1.1, 0.02, Math.min(head, 2.7), paint('brushed', g.frame), paint('wood', '#2a2622'), 0.15, 1.1);
        f.rod([at0 + 0.9, 0.85, 0.2], [at0 + 0.9, 1.35, 0.2], 0.02, paint('brushed', '#c9ccce'), 6);
      }
    }
    if (g.upper) {
      const [y0, y1] = [shops + 0.12, g.high - 0.3];
      flat(f, x0, x1, y1, g.high, S, stone), flat(f, x0, x1, shops, y0, S, stone);
      if (b.kind === 'wall') flat(f, x0, x1, y0, y1, S, stone);
      else {
        flat(f, x0, a, y0, y1, S, stone), flat(f, c, x1, y0, y1, S, stone);
        window_(f, a, c, y0, y1, S, o.style.deep ?? 0.2, o.style, seedOf(o.id) + 977 + i);
      }
    }
    if (b.canopy) {
      const steel = paint('brushed', o.style.frame);
      const y = shops + 0.12;
      f.block(a, c, S, S + 1.15, [y + 0.12, y + 0.12], [y + 0.16, y + 0.16], CLEAR, 'b', POLISHED);
      for (let k = 0; k <= 4; k++) f.rod([a + ((c - a) * k) / 4, y + 0.09, S], [a + ((c - a) * k) / 4, y + 0.09, S + 1.15], 0.025, steel, 4);
      for (const e of [a, c]) f.rod([e, y - 0.55, S], [e, y + 0.08, S + 1.1], 0.035, steel, 5);
      f.rod([a, y + 0.1, S + 1.12], [c, y + 0.1, S + 1.12], 0.035, steel, 5);
    }
    if (b.awning) awning(f, a, c, head - 0.02, S + 0.03, b.awning, false, 1.1, 0.5);
  });
  for (const e of [-1, 1]) f.quad([(e * w) / 2, foot, e > 0 ? S : 0], [(e * w) / 2, foot, e > 0 ? 0 : S], [(e * w) / 2, g.high, e > 0 ? 0 : S], [(e * w) / 2, g.high, e > 0 ? S : 0], stone);
  // the pavement meets the wall
  slab(f, -w / 2, w / 2, 0, S + 0.06, foot, 0.04, paint('granite', '#6a6764'), 'u');
}

/** The whole front. */
export function buildStreetFront(f: Form, o: Front): void {
  const w = o.frame.long;
  ground(f, w, o);
  storeys(f, w, o.ground.high, o.high, o);
  const l = o.lettering;
  if (l) letters(f, signOf({ name: l.text, real: l.real })!, (l.at ?? w / 2) - w / 2, l.y, S + 0.08, l.size, w - 1, l.ink, 0.2);
}

/** A thing on the pavement, its foot at the form's nought; the wall runs along x. Tables and tubs are the avenue's. */
export function buildStreetThing(f: Form, kind: ThingKind, n: number): void {
  const metal = paint('brushed', '#5d6266');
  if (kind === 'table' || kind === 'tub') buildThing(f, { kind, x: 0, y: 0, z: 0, turn: 0, of: '', n });
  else if (kind === 'bollard') f.turned(0, 0, [[0.06, 0], [0.05, 0.85], [0.07, 0.88], [0, 0.93]], 8, paint('plain', '#1e2022'));
  else if (kind === 'rack') for (let i = 0; i < 4; i++) {
    const x = -0.75 + i * 0.5;
    for (const z of [-0.3, 0.3]) f.rod([x, 0, z], [x, 0.75, z], 0.02, metal, 5);
    f.rod([x, 0.75, -0.3], [x, 0.75, 0.3], 0.02, metal, 5);
  } else if (kind === 'bench') {
    for (const x of [-0.75, 0.75]) f.box(x, 0, 0, 0.07, 0.45, 0.5, metal);
    for (let i = 0; i < 4; i++) f.box(0, 0.45, -0.18 + i * 0.13, 1.8, 0.04, 0.1, paint('wood', '#8a6440'), '');
    for (let i = 0; i < 3; i++) f.box(0, 0.6 + i * 0.12, -0.27, 1.8, 0.09, 0.04, paint('wood', '#8a6440'), '');
  } else {
    // a low concrete bed with grasses and small leaves
    f.box(0, 0, 0, 3.2, 0.5, 1.2, paint('granite', '#8d8b86'));
    f.box(0, 0.5, 0, 2.95, 0.03, 0.95, paint('stucco', '#3d3024'));
    for (let i = 0; i < 46; i++) {
      const [x, z] = [-1.35 + 2.7 * rnd(n, i, 1), -0.38 + 0.76 * rnd(n, i, 2)];
      if (i % 3) for (let k = 0; k < 3; k++) f.rod([x, 0.5, z], [x + (rnd(i, k, 3) - 0.5) * 0.3, 0.85 + 0.35 * rnd(i, k, 4), z + (rnd(i, k, 5) - 0.5) * 0.3], 0.008, paint('plain', i % 2 ? '#b8a266' : '#6f7d45'), 3);
      else f.ball(x, 0.62, z, 0.16, paint('leaf', '#4b6338', 0.3), 0, [1, 0.8, 1], 7);
    }
  }
}

/** A glazed bridge `long` m long: x from its middle, y from its floor, z across. */
export function buildSkybridge(f: Form, long: number, half: number, high: number): void {
  const [steel, pane] = [paint('brushed', '#c9cdcf'), paint('panes')];
  const [x0, x1] = [-long / 2, long / 2];
  f.block(x0, x1, -half, half, [0, 0], [0.45, 0.45], steel, '');
  f.block(x0, x1, -half - 0.12, half + 0.12, [high - 0.3, high - 0.3], [high, high], steel, '');
  const n = Math.round(long / 1.5);
  for (const z of [-half + 0.06, half - 0.06]) {
    const e = Math.sign(z);
    for (let i = 0; i < n; i++) {
      const [a, b] = [x0 + (long * i) / n, x0 + (long * (i + 1)) / n];
      const [l, r] = e > 0 ? [a, b] : [b, a];
      f.quad([l, 0.45, z], [r, 0.45, z], [r, high - 0.3, z], [l, high - 0.3, z], pane, POLISHED, quarter(i % 4));
      f.box(a, 0.45, z, 0.07, high - 0.75, 0.1, steel);
    }
    f.box(x1, 0.45, z, 0.07, high - 0.75, 0.1, steel);
    f.box(0, 1.5, z, long, 0.05, 0.08, steel);
  }
}
