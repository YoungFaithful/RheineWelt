// The worn plastic film over the timetable in the case (switch `timetableFilm`): yellowed, wavy, scratched, and on some cases what
// is left of stickers somebody picked off. Painted once into the picture a near case has anyway, so it costs no draw call, no
// texture and no shader program. Where the remains lie is decided without a canvas (`wearOf`): never on something printed.
import { seedOf } from '../street-wear/rule';
import { seeded } from '../weather/forecast';
import type { BoardSheet } from './board';

/** Pixels of the board to a metre. */
const METRE = 512 / 0.29;
/** Of the cases with a timetable, so many had stickers. */
const STUCK = 0.35;

export interface Remains {
  /** Middle, size and turn of the sticker that was there. */
  x: number;
  y: number;
  w: number;
  h: number;
  turn: number;
  colour: string;
  /** How much of its paper is left, 0..1. */
  left: number;
  seed: number;
}
export interface Wear {
  seed: number;
  /** 0 = nearly new, 1 = many summers old. */
  age: number;
  remains: Remains[];
}
type Box = [x0: number, y0: number, x1: number, y1: number];

/** What is printed, with a little air. */
export function printed(b: BoardSheet): Box[] {
  return b.texts.filter((t) => t.text).map((t) => {
    const w = Math.min(t.room, t.text.length * t.size * 0.62);
    const x = t.align === 'right' ? t.x - w : t.align === 'center' ? t.x - w / 2 : t.x;
    return [x - 4, t.y - t.size * 0.6 - 3, x + w + 4, t.y + t.size * 0.6 + 3];
  });
}
/** Half width and half height of a turned sticker, with the glue round it. */
export const reach = (r: Pick<Remains, 'w' | 'h' | 'turn'>): [number, number] => {
  const [c, s] = [Math.abs(Math.cos(r.turn)), Math.abs(Math.sin(r.turn))];
  return [(r.w * c + r.h * s) / 2 + 4, (r.w * s + r.h * c) / 2 + 4];
};

const COLOURS = ['#b8322a', '#1f5f9e', '#1d1d20', '#e0b21c', '#2f7d4a', '#d9d7cf', '#c2527f'];

/** The same stop has the same film at every visit. */
export function wearOf(id: string, b: BoardSheet): Wear {
  const seed = Math.floor(seedOf(`film ${id}`) * 1e9); // seedOf: 0..1
  const r = seeded(seed);
  const wear: Wear = { seed, age: 0.3 + 0.7 * r(), remains: [] };
  if (r() >= STUCK) return wear;
  const full = printed(b);
  const want = 1 + Math.floor(r() * 3);
  for (let i = 0; i < 260 && wear.remains.length < want; i++) {
    // big ones first; what finds no room gets smaller, down to 2 cm
    const w = (0.075 - 0.055 * (i / 260)) * METRE * (0.8 + 0.4 * r());
    const s: Remains = { x: r() * b.w, y: 60 + r() * (b.h - 70), w, h: w * (0.45 + 0.5 * r()), turn: (r() - 0.5) * 0.7, colour: COLOURS[Math.floor(r() * COLOURS.length)]!, left: 0.35 + 0.5 * r(), seed: Math.floor(r() * 1e9) };
    const [rx, ry] = reach(s);
    const free = (q: Box): boolean => s.x + rx < q[0] || s.x - rx > q[2] || s.y + ry < q[1] || s.y - ry > q[3];
    const apart = (o: Remains): boolean => Math.hypot(o.x - s.x, o.y - s.y) > (o.w + s.w) * 0.6;
    if (s.x - rx * 0.4 > 0 && s.x + rx * 0.4 < b.w && s.y + ry * 0.6 < b.h && full.every(free) && wear.remains.every(apart)) wear.remains.push(s);
  }
  return wear;
}

/** The sheet of all stops further off, as yellow as the films are on average: no jump in colour when one comes near. */
export function paintAged(c: Pen, { w, h }: { w: number; h: number }): void {
  c.globalCompositeOperation = 'multiply';
  c.fillStyle = 'rgba(238, 217, 150, .4)';
  c.fillRect(0, 0, w, h);
  c.globalCompositeOperation = 'source-over';
}

type Pen = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** A torn patch: uneven all round, with small teeth. */
function torn(c: Pen, x: number, y: number, rx: number, ry: number, r: () => number): void {
  const waves = [2, 3, 5].map((k) => [k, r() * 6.3, 0.3 / k] as const);
  c.beginPath();
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * 2 * Math.PI;
    const k = 0.8 + waves.reduce((n, [f, p, m]) => n + Math.sin(a * f + p) * m, 0) + (r() - 0.5) * 0.16;
    c.lineTo(x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k);
  }
  c.closePath();
}

/** `gloss`: how rough the film is at each place, grey 255 = as the bare sheet; goes into the fourth channel of the picture. */
export function paintFilm(c: Pen, gloss: Pen, b: BoardSheet, wear: Wear): void {
  const { w, h } = b;
  const r = seeded(wear.seed + 1);
  const { age } = wear;
  // ---- yellow, stronger to one side and in clouds. Multiplied: letters stay as dark against the paper as they were
  c.globalCompositeOperation = 'multiply';
  const sun = r() < 0.5 ? 0 : w;
  const g = c.createLinearGradient(sun, 0, w - sun, h * (0.5 + 0.5 * r()));
  g.addColorStop(0, `rgba(236, 208, 128, ${0.2 + 0.32 * age})`);
  g.addColorStop(1, `rgba(243, 228, 172, ${0.14 + 0.26 * age})`);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  const cloud = (pen: Pen, x: number, y: number, size: number, rgb: string, alpha: number): void => {
    const q = pen.createRadialGradient(x, y, 0, x, y, size);
    q.addColorStop(0, `rgba(${rgb}, ${alpha})`);
    q.addColorStop(1, `rgba(${rgb}, 0)`);
    pen.fillStyle = q;
    pen.fillRect(x - size, y - size, size * 2, size * 2);
  };
  for (let i = 0; i < 9; i++) cloud(c, r() * w, r() * h, 70 + r() * 170, i % 3 ? '214, 178, 92' : '196, 170, 120', (0.12 + 0.18 * r()) * age);
  // dirt that gathers along the frame, most of all below, where water stood
  for (const [x, y, x1, y1, a] of [[0, h, 0, h - 60, 0.5], [0, 0, 0, 26, 0.3], [0, 0, 20, 0, 0.3], [w, 0, w - 20, 0, 0.3]] as const) {
    const q = c.createLinearGradient(x, y, x1, y1);
    q.addColorStop(0, `rgba(120, 104, 72, ${a * age})`);
    q.addColorStop(1, 'rgba(120, 104, 72, 0)');
    c.fillStyle = q;
    c.fillRect(0, 0, w, h);
  }
  c.globalCompositeOperation = 'source-over';
  // ---- it does not lie flat: soft waves from top to bottom, light beside dark, and one or two creases from a corner
  gloss.fillStyle = `rgb(${Math.round(105 + 60 * age)}, 0, 0)`;
  gloss.fillRect(0, 0, w, h);
  for (let i = 0; i < 9; i++) cloud(gloss, r() * w, r() * h, 60 + r() * 140, i % 2 ? '215, 0, 0' : '70, 0, 0', 0.55);
  const wave = (points: [number, number][], wide: number, light: number, dark: number): void => {
    for (const [off, colour, a] of [[0, '255, 253, 240', light], [wide * 0.8, '92, 78, 44', dark]] as const) for (let k = 3; k >= 1; k--) {
      c.strokeStyle = `rgba(${colour}, ${a / 3})`;
      c.lineWidth = (wide * k) / 3;
      c.lineCap = 'round';
      c.beginPath();
      points.forEach(([x, y]) => c.lineTo(x + off, y));
      c.stroke();
    }
  };
  for (let i = 0; i < 3; i++) {
    // a bulge of some length anywhere, not a fold from top to bottom
    const [x, y, len, lean, phase] = [r() * w, r() * h * 0.7, h * (0.2 + 0.35 * r()), (r() - 0.5) * 170, r() * 6];
    const [wide, swing] = [18 + 26 * r(), 4 + 10 * r()];
    for (let k = 0; k <= 20; k++) {
      const [px, py, a] = [x + (lean * k) / 20 + Math.sin(phase + k * 0.3) * swing, y + (len * k) / 20, Math.sin((k / 20) * Math.PI)];
      cloud(c, px, py, wide, '255, 253, 240', 0.035 * a);
      cloud(c, px + wide * 0.9, py + 4, wide * 0.8, '92, 78, 44', 0.042 * a);
    }
  }
  for (let i = 0; i < 1 + Math.round(age); i++) {
    const [left, low] = [r() < 0.5, r() < 0.6];
    const [x, y, len, steep] = [left ? 0 : w, low ? h : 0, 50 + 80 * r(), 0.5 + 0.9 * r()];
    wave([0, 1, 2, 3].map((k) => [x + ((left ? 1 : -1) * len * k) / 3, y + (low ? -1 : 1) * len * steep * (1 - k / 3) + (k % 3 ? 3 * r() : 0)]), 3, 0.65, 0.42);
  }
  // ---- fine scratches
  for (let i = 0; i < 10 + 22 * age; i++) {
    const [x, y, a, l] = [r() * w, r() * h, r() * 3.14, 14 + 60 * r()];
    c.strokeStyle = `rgba(255, 254, 246, ${0.14 + 0.2 * r()})`;
    c.lineWidth = 0.8;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + (Math.cos(a) * l) / 2 + 4 * r(), y + (Math.sin(a) * l) / 2, x + Math.cos(a) * l, y + Math.sin(a) * l);
    c.stroke();
  }
  for (const s of wear.remains) remains(c, gloss, s);
}

/** Glue with dust in it where the sticker was, its white paper core in shreds, and a little of the printed skin on that. */
function remains(c: Pen, gloss: Pen, s: Remains): void {
  const r = seeded(s.seed);
  const [hw, hh] = [s.w / 2, s.h / 2];
  for (const p of [c, gloss]) {
    p.save();
    p.translate(s.x, s.y);
    p.rotate(s.turn);
    p.beginPath();
    p.roundRect(-hw, -hh, s.w, s.h, Math.min(hw, hh) * 0.18);
    p.clip();
  }
  // the glue has caught dust unevenly, most at the rim
  c.fillStyle = 'rgba(128, 116, 90, .13)';
  c.fillRect(-hw, -hh, s.w, s.h);
  for (let i = 0; i < 26; i++) {
    const rim = i % 2;
    const [x, y] = rim ? (r() < 0.5 ? [(r() * 2 - 1) * hw, r() < 0.5 ? -hh : hh] : [r() < 0.5 ? -hw : hw, (r() * 2 - 1) * hh]) : [(r() * 2 - 1) * hw, (r() * 2 - 1) * hh];
    c.fillStyle = `rgba(92, 82, 60, ${0.08 + 0.12 * r()})`;
    torn(c, x, y, 4 + r() * hw * 0.4, 3 + r() * hh * 0.35, r);
    c.fill();
  }
  for (let i = 0; i < 70; i++) {
    c.fillStyle = `rgba(66, 58, 44, ${0.12 + 0.3 * r()})`;
    c.fillRect((r() - 0.5) * s.w, (r() - 0.5) * s.h, 0.8 + 1.4 * r(), 0.8 + 1.2 * r());
  }
  gloss.fillStyle = 'rgb(235, 0, 0)';
  gloss.fillRect(-hw, -hh, s.w, s.h);
  // picked from one corner: what is left sits at the opposite edges
  const from = [r() < 0.5 ? -1 : 1, r() < 0.5 ? -1 : 1] as const;
  const shreds = 3 + Math.round(3 * s.left);
  for (let i = 0; i < shreds; i++) {
    const along = i % 2;
    const [x, y] = [-from[0] * hw * (along ? 0.85 : 1.7 * r() - 0.8), -from[1] * hh * (along ? 1.7 * r() - 0.8 : 0.85)];
    const [rx, ry] = [hw * (0.25 + 0.5 * s.left * r()), hh * (0.28 + 0.55 * s.left * r())];
    c.save();
    // thin torn paper first, thicker paper on it, the printed skin on top: each a little smaller
    c.fillStyle = 'rgba(226, 218, 198, .5)';
    torn(c, x, y, rx * 1.18, ry * 1.2, r);
    c.fill();
    c.shadowColor = 'rgba(50, 42, 26, .5)';
    c.shadowBlur = 2;
    c.shadowOffsetY = 1;
    c.fillStyle = i % 3 ? '#e6e1d2' : '#d9d2bf';
    torn(c, x, y, rx, ry, r);
    c.fill();
    c.shadowColor = 'transparent';
    c.clip();
    for (let k = 0; k < 9; k++) {
      c.strokeStyle = k % 2 ? 'rgba(255, 253, 244, .6)' : 'rgba(150, 138, 110, .35)';
      c.lineWidth = 0.8;
      const [fx, fy, a] = [x + (r() * 2 - 1) * rx, y + (r() * 2 - 1) * ry, r() * 3.14];
      c.beginPath();
      c.moveTo(fx, fy);
      c.lineTo(fx + Math.cos(a) * 9, fy + Math.sin(a) * 6);
      c.stroke();
    }
    if (i % 3 !== 2) {
      c.fillStyle = s.colour;
      torn(c, x - from[0] * rx * 0.4, y - from[1] * ry * 0.4, rx * 0.85, ry * 0.8, r);
      c.fill();
      c.fillStyle = 'rgba(232, 222, 196, .3)'; // bleached by the sun
      c.fill();
    }
    c.restore();
  }
  // strokes of the finger nail
  for (let i = 0; i < 7; i++) {
    const [x, y] = [from[0] * hw * (0.9 * r() - 0.1), from[1] * hh * (0.9 * r() - 0.1)];
    c.strokeStyle = `rgba(240, 233, 210, ${0.2 + 0.25 * r()})`;
    c.lineWidth = 0.7 + 1 * r();
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x - from[0] * hw * (0.25 + 0.3 * r()), y - from[1] * hh * 0.25 * r());
    c.stroke();
  }
  for (const p of [c, gloss]) p.restore();
}
