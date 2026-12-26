// Only for pictures, never while playing (`Markets.photo`): what a photograph of a stall shows and a player hardly sees.
// Same shapes and same material as the rest of the market, so it needs no shader of its own.
import { compassToHeading } from '../../core/coords';
import { GOLD, IRON, RED, WARM, type Into } from './hut';
import { HUT, KINDS, type Goods, type Hut, type MarketPlace } from './plan';
import { rgb, type Rgb } from './shape';

const PAPER = rgb(0xf4eedd);
const BASKET = rgb(0x9a6c38);
/** What lies heaped in the baskets, and how large a piece is. */
const HEAP: Record<Goods, { colours: number[]; r: number }> = {
  drink: { colours: [0xd9781a, 0xc9651a], r: 0.036 }, // oranges
  food: { colours: [0xc98a3c, 0xb8742c, 0xd8a058], r: 0.045 }, // rolls
  nuts: { colours: [0x6d3414, 0x54260e, 0x7d4320], r: 0.02 },
  sweet: { colours: [0x7d4320, 0xe9d9b8, 0x5a2a10, 0xb8322a], r: 0.028 },
  honey: { colours: [0xe8b040, 0xd9a531], r: 0.03 },
  toys: { colours: [0xe0c090, 0xc02a22, 0x2b4f8c, 0x2f6b45], r: 0.028 },
  pots: { colours: [0x7f8fa3, 0xb06a3c, 0xd8cdb4], r: 0.036 },
  balls: { colours: [0xc02a22, 0xd9a531, 0xc9ced6, 0x2b4f8c], r: 0.034 },
  candles: { colours: [0xe8d9a8, 0xd9a531, 0xb8322a], r: 0.024 },
  knit: { colours: [0x8e2a26, 0xcfc4ae, 0x2f456a, 0x3d5a40], r: 0.045 },
};

const paler = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const WOOL_WHITE = rgb(0xe9e0cc);
/** A folded piece of knitwear, its round fold to the front: ribs, and on some a band of little stars. Foot at (x, y), front at z. */
export function folded(l: Into['l'], x: number, y: number, z: number, w: number, h: number, colour: Rgb, band: boolean): void {
  const side = [[0.012, 0], [0.003, 0.25], [0, 0.5], [0.003, 0.76], [0.014, 0.97], [0.035, 1.04], [0.056, 1.05], [0.077, 1.04], [0.13, 0.96]] as const;
  const n = 18;
  for (let i = 0; i < n; i++) {
    const [x0, x1] = [x - w / 2 + (i * w) / n, x - w / 2 + ((i + 1) * w) / n];
    for (let k = 0; k + 1 < side.length; k++) {
      const [[za, ya], [zb, yb]] = [side[k]!, side[k + 1]!];
      const star = band && (k === 5 ? i % 4 !== 0 && i % 4 !== 2 : k === 4 || k === 6 ? i % 4 === 2 : k === 2 && i % 2 === 0);
      l.quad([x1, y + ya * h, z + za], [x0, y + ya * h, z + za], [x0, y + yb * h, z + zb], [x1, y + yb * h, z + zb], star ? WOOL_WHITE : i % 2 ? paler(colour, 0.72) : colour, 0.5);
    }
  }
  l.box(x, y + h * 0.48, z + 0.072, w - 0.002, h * 0.9, 0.112, paler(colour, 0.85), 0.45);
}
/** A knitted cap with a turned-up brim and a pompom, lying on the counter. */
export function capOn(l: Into['l'], x: number, y: number, z: number, colour: Rgb): void {
  l.turned(x, z, [[0.074, y], [0.08, y + 0.012], [0.08, y + 0.038], [0.074, y + 0.046], [0.074, y + 0.07], [0.055, y + 0.105], [0.022, y + 0.125], [0, y + 0.128]], 14, (r, k) => paler(r < 3 ? WOOL_WHITE : colour, k % 2 ? 1 : 0.72), 0.5);
  l.ball(x, y + 0.145, z, 0.028, WOOL_WHITE, 0.55);
}
/** A scarf over the front beam: stripes at the end, fringe below. `top` is its upper edge. */
export function scarfHung(l: Into['l'], x: number, top: number, z: number, long: number, colour: Rgb): void {
  const [w, n] = [0.1, 10];
  for (let i = 0; i < n; i++) {
    const at = x - w / 2 + ((i + 0.5) * w) / n;
    const out = z + 0.004 * Math.sin(i * 1.3);
    l.box(at, top - long / 2, out, w / n, long, 0.018, i % 2 ? paler(colour, 0.74) : colour, 0.55);
    for (const [k, y] of [0.06, 0.1].entries()) l.box(at, top - long + y, out - 0.002, w / n, 0.018, 0.018, paler(WOOL_WHITE, k ? 0.8 : 1), 0.55);
    l.box(at, top - long - 0.025, out, 0.005, 0.05, 0.006, colour, 0.5);
  }
}

type Put = (x: number, y: number, z: number, i: number) => void;
/** One thing on a shelf, of real shape: its foot at (x, y, z). */
function ware(l: Into['l'], goods: Goods, rnd: () => number): Put {
  const pick = (list: readonly number[]): Rgb => rgb(list[Math.floor(rnd() * list.length)]!);
  const [skin, black, white] = [rgb(0xeec9a0), rgb(0x1c1a1a), rgb(0xf2ead8)];
  const mug: Put = (x, y, z) => {
    const c = pick([0xb3261f, 0x23508a, 0xf2ead8, 0x2f6b45]);
    l.turned(x, z, [[0.034, y], [0.038, y + 0.004], [0.04, y + 0.09], [0.036, y + 0.09], [0.034, y + 0.02], [0, y + 0.02]], 9, c, 0.6);
    l.turned(x, z, [[0.0405, y + 0.055], [0.0408, y + 0.066]], 9, white, 0.7);
    for (let k = 0; k < 5; k++) {
      const t = -1.2 + k * 0.6;
      l.box(x + 0.04 + Math.cos(t) * 0.022, y + 0.047 + Math.sin(t) * 0.027, z - 0.012, 0.011, 0.018, 0.009, c, 0.55);
    }
  };
  const bottle: Put = (x, y, z) => {
    const c = pick([0x3d1420, 0x23402a, 0x6d3a14, 0x1f3326]);
    l.turned(x, z, [[0.034, y], [0.036, y + 0.15], [0.03, y + 0.18], [0.013, y + 0.215], [0.013, y + 0.27], [0, y + 0.27]], 9, c, 0.5);
    l.turned(x, z, [[0.0365, y + 0.05], [0.0368, y + 0.125]], 9, white, 0.7);
    l.turned(x, z, [[0.0372, y + 0.095], [0.0374, y + 0.11]], 9, RED, 0.7);
    l.turned(x, z, [[0.0145, y + 0.235], [0.0145, y + 0.275], [0, y + 0.276]], 8, pick([0x9c1518, 0xc9a24a]), 0.7);
  };
  switch (goods) {
    case 'drink': return (x, y, z, i) => (i % 7 < 4 ? mug : bottle)(x, y, z, i);
    case 'balls': return (x, y, z) => {
      const r = 0.036 + rnd() * 0.02;
      const c = pick([0xc02a22, 0xd9a531, 0xc9ced6, 0x2f6b45, 0x2b4f8c, 0xb0407a]);
      l.ball(x, y + r, z, r, c, 0.8);
      l.turned(x, z, [[r * 0.99, y + r * 0.94], [r * 1.015, y + r], [r * 0.99, y + r * 1.06]], 10, white, 0.9);
      l.turned(x, z, [[0.011, y + r * 1.93], [0.011, y + r * 1.93 + 0.014], [0, y + r * 1.93 + 0.015]], 6, GOLD, 0.9);
      l.box(x, y + r * 1.93 + 0.022, z, 0.012, 0.014, 0.003, GOLD, 0.9);
    };
    case 'toys': return (x, y, z, i) => {
      const c = pick([0xc02a22, 0x2f6b45, 0x2b4f8c, 0xd9a531]);
      if (i % 3 === 0) {
        // a nutcracker: boots, breeches, coat with buttons, beard, tall hat
        for (const k of [-1, 1]) {
          l.turned(x + k * 0.018, z, [[0.015, y + 0.012], [0.014, y + 0.05], [0.017, y + 0.075]], 7, white, 0.6);
          l.box(x + k * 0.018, y + 0.012, z - 0.006, 0.026, 0.024, 0.042, black, 0.4);
          l.turned(x + k * 0.05, z, [[0.012, y + 0.08], [0.014, y + 0.14]], 7, c, 0.6);
        }
        l.turned(x, z, [[0.034, y + 0.07], [0.032, y + 0.1], [0.04, y + 0.145], [0.012, y + 0.155]], 10, c, 0.65);
        for (let k = 0; k < 3; k++) l.box(x, y + 0.09 + k * 0.02, z - 0.039, 0.007, 0.007, 0.004, GOLD, 1);
        l.turned(x, z, [[0.022, y + 0.152], [0.026, y + 0.175], [0.024, y + 0.2]], 9, skin, 0.7);
        l.box(x, y + 0.158, z - 0.022, 0.028, 0.026, 0.012, white, 0.7);
        for (const k of [-1, 1]) l.box(x + k * 0.009, y + 0.184, z - 0.025, 0.005, 0.005, 0.003, black, 0);
        l.turned(x, z, [[0.03, y + 0.196], [0.03, y + 0.2], [0.025, y + 0.203], [0.028, y + 0.255], [0, y + 0.256]], 9, black, 0.4);
        l.turned(x, z, [[0.0265, y + 0.206], [0.0268, y + 0.215]], 9, GOLD, 0.9);
      } else if (i % 3 === 1) {
        // an angel with a candle
        l.turned(x, z, [[0.045, y], [0.03, y + 0.06], [0.018, y + 0.12], [0.012, y + 0.128]], 10, white, 0.75);
        l.turned(x, z, [[0.0455, y + 0.004], [0.044, y + 0.012]], 10, GOLD, 0.9);
        l.ball(x, y + 0.146, z, 0.02, skin, 0.75);
        l.turned(x, z + 0.004, [[0.021, y + 0.146], [0.018, y + 0.162], [0, y + 0.169]], 8, rgb(0xb8863a), 0.7);
        for (const k of [-1, 1]) l.flat(x + k * 0.03, y + 0.105, z + 0.02, [[-0.022 * k, -0.02], [0.02 * k, -0.026], [0.034 * k, 0.034], [-0.014 * k, 0.018]], 0.004, GOLD, 0.8);
        l.turned(x + 0.03, z - 0.018, [[0.004, y + 0.09], [0.004, y + 0.125], [0, y + 0.126]], 5, c, 0.7);
      } else {
        // a turned tree
        for (let k = 0; k < 4; k++) l.turned(x, z, [[0.052 - k * 0.011, y + 0.03 + k * 0.038], [0.008, y + 0.075 + k * 0.038]], 10, k % 2 ? rgb(0xe0c090) : rgb(0x2f6b45), 0.65);
        l.turned(x, z, [[0.026, y], [0.026, y + 0.01], [0.007, y + 0.012], [0.007, y + 0.04]], 8, rgb(0xb77a3a), 0.6);
      }
    };
    case 'honey': return (x, y, z) => {
      l.turned(x, z, [[0.034, y], [0.038, y + 0.008], [0.038, y + 0.075], [0.03, y + 0.086]], 9, pick([0xd98a1a, 0xb8620f, 0xe8b040, 0x8a4210]), 0.75);
      l.turned(x, z, [[0.0385, y + 0.022], [0.0388, y + 0.06]], 9, white, 0.7);
      l.turned(x, z, [[0.034, y + 0.084], [0.034, y + 0.103], [0, y + 0.104]], 9, pick([0xc9a24a, 0xa3201c, 0xe9dfc6]), 0.7);
    };
    case 'candles': return (x, y, z) => {
      const [h, r] = [0.07 + rnd() * 0.14, 0.022 + rnd() * 0.012];
      l.turned(x, z, [[r, y], [r, y + h * 0.95], [r * 0.85, y + h], [0, y + h * 0.985]], 9, pick([0xe8d9a8, 0xb8322a, 0xd9a531, 0xefe9dc, 0x3f6b45, 0xc98a5a]), 0.65);
      l.box(x, y + h + 0.008, z, 0.003, 0.018, 0.003, black, 0);
      l.turned(x, z, [[r + 0.012, y], [r + 0.016, y + 0.006], [0, y + 0.004]], 9, rgb(0x8a6a3a), 0.5);
    };
    case 'pots': return (x, y, z, i) => {
      const [g, c] = [0.8 + rnd() * 0.5, pick([0x7f8fa3, 0xb06a3c, 0xd8cdb4, 0x4f6b72, 0x8a4a2c, 0x5b7a94])];
      const jug = i % 3 === 0;
      l.turned(x, z, jug ? [[0.03, y], [0.052 * g, y + 0.05 * g], [0.044 * g, y + 0.1 * g], [0.026 * g, y + 0.13 * g], [0.032 * g, y + 0.155 * g], [0.024 * g, y + 0.15 * g]] : [[0.024, y], [0.03, y + 0.012], [0.062 * g, y + 0.06 * g], [0.058 * g, y + 0.06 * g], [0.02, y + 0.018], [0, y + 0.018]], 10, c, 0.55);
      if (jug) for (let k = 0; k < 5; k++) l.box(x + 0.04 * g + Math.sin((k / 4) * Math.PI) * 0.03, y + (0.06 + k * 0.021) * g, z, 0.011, 0.024, 0.01, c, 0.5);
    };
    case 'sweet': return (x, y, z, i) => {
      const r = 0.055;
      const heart = [[0, r * 0.55], [r * 0.5, r], [r, r * 0.6], [r * 0.85, -r * 0.1], [0, -r], [-r * 0.85, -r * 0.1], [-r, r * 0.6], [-r * 0.5, r]] as const;
      l.flat(x, y + r, z, heart.slice().reverse(), 0.012, pick([0x6b3516, 0x7d4320, 0x5a2a10]), 0.6);
      const icing = pick([0xfff3e0, 0xf3b7c2, 0xffd97a]);
      heart.forEach((p, k) => {
        const q = heart[(k + 1) % heart.length]!;
        for (let e = 0; e < 3; e++) l.drop(x + (p[0] + ((q[0] - p[0]) * e) / 3) * 0.86, y + r + (p[1] + ((q[1] - p[1]) * e) / 3) * 0.86, z - 0.007, 0.0045, icing, 0.8);
      });
      if (i % 2) for (let k = 0; k < 4; k++) l.box(x - 0.022 + k * 0.015, y + r + 0.012 + 0.006 * Math.sin(k * 2), z - 0.013, 0.012, 0.005, 0.003, icing, 0.8);
    };
    case 'nuts': return (x, y, z, i) => {
      const c = pick([0xc0261f, 0xf0e2c0, 0xd9a531]);
      l.turned(x, z, [[0.004, y], [0.042, y + 0.13], [0.038, y + 0.13]], 9, (_, k) => (k % 2 ? c : white), 0.65);
      for (let k = 0; k < 7; k++) l.ball(x + Math.sin(k * 2.4) * 0.022, y + 0.132 + (k % 2) * 0.008, z + Math.cos(k * 2.4) * 0.022, 0.013, i % 2 ? rgb(0x6d3414) : rgb(0x7d4320), 0.5);
    };
    case 'knit': return (x, y, z, i) => {
      const c = pick([0x8e2a26, 0xcfc4ae, 0x2f456a, 0x3d5a40, 0xa87a34, 0x6a2f44, 0x6e6a62]);
      if (i % 2) {
        // a cap on a stand
        l.turned(x, z, [[0.05, y + 0.03], [0.053, y + 0.05], [0.05, y + 0.056], [0.05, y + 0.085], [0.03, y + 0.115], [0, y + 0.122]], 11, (r, k) => (r === 0 || k % 2 ? c : [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7]), 0.55);
        l.ball(x, y + 0.133, z, 0.02, white, 0.6);
        l.turned(x, z, [[0.03, y], [0.012, y + 0.008], [0.012, y + 0.04]], 7, rgb(0xb77a3a), 0.5);
      } else for (let k = 0; k < 4; k++) {
        // folded scarves, each with a round fold in front
        const d = pick([0x8e2a26, 0xcfc4ae, 0x2f456a, 0x3d5a40, 0xa87a34]);
        l.box(x, y + 0.014 + k * 0.028, z + 0.01, 0.105 - (k % 2) * 0.008, 0.024, 0.1, d, 0.5);
        l.box(x, y + 0.014 + k * 0.028, z - 0.044, 0.1, 0.016, 0.012, d, 0.6);
      }
    };
    case 'food': return (x, y, z, i) => {
      if (i % 3 === 0) return bottle(x, y, z, i);
      if (i % 3 === 1) for (let k = 0; k < 5; k++) l.turned(x, z, [[0.028, y + k * 0.012], [0.058, y + 0.012 + k * 0.012], [0.056, y + 0.013 + k * 0.012]], 10, white, 0.6); // plates
      else l.turned(x, z, [[0.045, y], [0.047, y + 0.1], [0.049, y + 0.1], [0.049, y + 0.108], [0, y + 0.112]], 10, pick([0xb9b6ae, 0xc9c4ba, 0x8c1916]), 0.55); // a tin
    };
  }
}

/** In the hut's frame, after the hut itself. */
export function dressHut({ s, l }: Into, h: Hut, number: number): void {
  let seed = number * 131 + 17;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (list: readonly number[]): Rgb => rgb(list[Math.floor(rnd() * list.length)]!);
  const goods = KINDS[h.kind].goods;
  const { colours, r } = HEAP[goods];
  const half = h.w / 2 - 0.3;

  // three boards before the painted back wall, full of things that have a shape
  const put = ware(l, goods, rnd);
  l.gain = 1.7;
  for (const y of [1.02, 1.456, 1.909]) {
    l.box(0, y - 0.012, 0.86, h.w - 0.16, 0.024, 0.2, rgb(0x6d4422), 0.55);
    const n = Math.floor((h.w - 0.35) / 0.118);
    for (let i = 0; i <= n; i++) put(-(h.w - 0.35) / 2 + (i * (h.w - 0.35)) / n + (rnd() - 0.5) * 0.02, y, 0.82 + (rnd() - 0.5) * 0.03, i);
  }
  // and a row of them right in front, on a step of the counter
  l.box(0, 1.345, -0.92, 2 * half + 0.2, 0.02, 0.2, rgb(0x8a5a30), 0.5);
  l.gain = 1;
  // baskets with a heap, on the counter's front edge
  for (const at of [-0.86, 0.02, 0.88]) {
    const [x, z] = [at * half, -1.5];
    l.turned(x, z, [[0.1, 1.05], [0.135, 1.13], [0.125, 1.13], [0.1, 1.09], [0, 1.09]], 12, (_, k) => (k % 2 ? BASKET : rgb(0x7a5228)), 0.55);
    for (let i = 0; i < 26; i++) {
      const [t, q] = [i * 2.4, 0.105 * Math.sqrt(i / 26)];
      l.ball(x + Math.sin(t) * q, 1.12 + (0.105 - q) * 0.75 + rnd() * 0.012, z + Math.cos(t) * q, r * (0.8 + rnd() * 0.35), pick(colours), 0.6);
    }
  }
  for (let i = 0; i < 9; i++) if (i % 3) put(-half + (i * 2 * half) / 8, 1.355, -0.9, i);
  // price cards on little sticks
  for (let i = 0; i < 7; i++) {
    const x = -half + ((i + 0.5) * 2 * half) / 7;
    l.box(x, 1.17, -1.37 + 0.1 * (i % 3), 0.004, 0.2, 0.004, BASKET, 0.4);
    l.box(x, 1.28, -1.37 + 0.1 * (i % 3), 0.085, 0.055, 0.004, PAPER, 0.7);
    l.box(x, 1.285, -1.373 + 0.1 * (i % 3), 0.055, 0.008, 0.002, IRON, 0);
    l.box(x, 1.268, -1.373 + 0.1 * (i % 3), 0.035, 0.008, 0.002, RED, 0.2);
  }
  // little bags of clear foil with a ribbon, what is sold ready packed
  if (goods !== 'drink' && goods !== 'food') for (let i = 0; i < 9; i += 3) {
    const [x, z] = [-half + (i * 2 * half) / 8, -0.9];
    l.turned(x, z, [[0.04, 1.355], [0.05, 1.41], [0.046, 1.46], [0.012, 1.495], [0.035, 1.54], [0, 1.53]], 8, pick(colours), 0.75);
    l.turned(x, z, [[0.015, 1.488], [0.018, 1.496], [0.015, 1.504]], 8, i % 2 ? RED : GOLD, 0.9);
  }
  // hanging in the opening: dried slices of orange, cinnamon, small stars and bells, each on its thread
  const n = Math.round(h.w / 0.17);
  for (let i = 0; i <= n; i++) {
    const [x, y] = [-half - 0.1 + (i * 2 * (half + 0.1)) / n, 2.14 - rnd() * 0.22];
    l.box(x, (y + 2.4) / 2, -1.24, 0.004, 2.4 - y, 0.004, IRON, 0.1);
    const what = i % 4;
    if (what === 0) l.turned(x, -1.24, [[0.04, y - 0.05], [0.032, y - 0.03], [0.014, y], [0, y + 0.005]], 10, GOLD, 1.1);
    else if (what === 1) for (let k = 0; k < 3; k++) l.box(x + (k - 1) * 0.013, y - 0.04, -1.24, 0.011, 0.11, 0.011, rgb(0x7a3f1c), 0.6);
    else l.turned(x, -1.24, [[0, y - 0.04], [0.036, y - 0.012], [0.036, y], [0, y + 0.03]], 10, what === 2 ? rgb(0xd9781a) : RED, 0.8);
  }
  // the seller's own things: cash box, roll of paper, thermos flask, a cloth
  l.box(half * 0.86, 1.11, -0.98, 0.26, 0.11, 0.2, rgb(0x2f4a3a), 0.5);
  l.box(half * 0.86, 1.17, -0.98, 0.1, 0.015, 0.02, rgb(0xb9b6ae), 0.6);
  l.turned(-half * 0.9, -0.93, [[0.045, 1.05], [0.045, 1.28], [0.035, 1.3], [0.035, 1.36], [0, 1.36]], 14, rgb(0x8c1916), 0.5);
  l.box(-half * 0.6, 1.06, -0.92, 0.3, 0.012, 0.2, PAPER, 0.6);
  // crates and a sack against the side wall
  const side = (number % 2 ? 1 : -1) * (h.w / 2 + 0.22);
  for (let k = 0; k < 2; k++) for (let b = 0; b < 3; b++) s.box(side, 0.07 + k * 0.32 + b * 0.09, 0.35, 0.32, 0.07, 0.46, rgb(b % 2 ? 0x9a7444 : 0x8a6638), 0.05);
  s.turned(side, -0.2, [[0.15, 0], [0.18, 0.14], [0.15, 0.36], [0.05, 0.44], [0.08, 0.5], [0, 0.5]], 14, rgb(0xa08a62), 0.06);
  // needles: twigs bristle out of the garlands
  const needles = (x: number, y: number, z: number): void => {
    for (let k = 0; k < 16; k++) {
      const [t, long] = [rnd() * 6.28, 0.05 + rnd() * 0.075];
      const [dx, dy] = [Math.cos(t) * long, Math.sin(t) * long];
      const tone = 0.7 + rnd() * 0.8;
      const [ox, oy, oz] = [x + (rnd() - 0.5) * 0.08, y + (rnd() - 0.5) * 0.08, z - 0.05 - rnd() * 0.05];
      l.tri([ox + dy * 0.07, oy - dx * 0.07, oz], [ox - dy * 0.07, oy + dx * 0.07, oz], [ox + dx, oy + dy, oz - 0.03], [0.018 * tone, 0.07 * tone, 0.026 * tone], 0.6);
      l.tri([ox - dy * 0.07, oy + dx * 0.07, oz], [ox + dy * 0.07, oy - dx * 0.07, oz], [ox + dx, oy + dy, oz - 0.03], [0.018 * tone, 0.07 * tone, 0.026 * tone], 0.6);
    }
  };
  for (let i = 0; i <= 60; i++) needles(-h.w / 2 - 0.2 + (i * (h.w + 0.4)) / 60, 2.42 - Math.abs(Math.sin((i / 60) * Math.PI * 4)) * 0.13, -(HUT.half + HUT.front) - 0.02);
  for (let i = 0; i <= 52; i++) needles(-h.w / 2 + (i * h.w) / 52, 0.96 - Math.abs(Math.sin((i / 52) * Math.PI * 3)) * 0.12, -1.22 - 0.03);
  // a candle in a glass at the end of the counter
  l.turned(half * 0.5, -1.5, [[0.032, 1.05], [0.036, 1.13], [0, 1.1]], 12, WARM, 2.2);
}

/** What stands and lies about between the stalls. */
export function dressPlace(m: MarketPlace, put: (x: number, z: number, heading?: number) => void, { s, l, bulb }: Into): void {
  let seed = 4711;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const steel = rgb(0xa9aaa8);
  // a gas heater at every other table
  for (let i = 0; i + 1 < m.tables.length; i += 4) {
    put(m.tables[i]! + 0.95, m.tables[i + 1]! + 0.5);
    s.turned(0, 0, [[0.24, 0], [0.24, 0.62], [0.05, 0.7], [0.035, 0.72], [0.035, 1.95], [0.1, 1.97], [0.1, 2.17], [0.42, 2.2], [0.3, 2.28], [0, 2.32]], 14, steel, 0.1);
    l.turned(0, 0, [[0.104, 1.99], [0.104, 2.15]], 14, rgb(0xff7a2a), 3.5);
  }
  // a power box behind every fifth stall, and its cables along the back walls
  m.huts.forEach((h, i) => {
    const a = compassToHeading(h.to);
    const back = (lx: number, lz: number): void => put(h.x + Math.cos(a) * lx + Math.sin(a) * lz, h.z - Math.sin(a) * lx + Math.cos(a) * lz, a);
    back(0, HUT.half + 0.16);
    for (let k = 0; k < 6; k++) s.box(-h.w / 2 + ((k + 0.5) * h.w) / 6, 0.025, 0.03 * Math.sin(k * 1.9 + i), h.w / 6 + 0.04, 0.03, 0.03, IRON);
    if (i % 5) return;
    back(h.w * 0.3, HUT.half + 0.3);
    s.box(0, 0.55, 0, 0.5, 0.9, 0.3, rgb(0xb9612a), 0.05);
    s.box(0, 0.05, 0, 0.56, 0.1, 0.36, IRON);
  });
  for (const lane of m.lanes ?? []) for (let i = 0; i + 3 < lane.at.length; i += 2) {
    const [ax, az, bx, bz] = [lane.at[i]!, lane.at[i + 1]!, lane.at[i + 2]!, lane.at[i + 3]!];
    const long = Math.hypot(bx - ax, bz - az);
    const [ux, uz, heading] = [(bx - ax) / long, (bz - az) / long, Math.atan2(-(bx - ax), -(bz - az))];
    const spot = (along: number, across: number, turn = 0): void => put(ax + ux * along - uz * across, az + uz * along + ux * across, heading + turn);
    // a rubber ramp over the cables, right across the lane
    if (long > 12) {
      spot(long * 0.42, 0);
      for (let k = 0; k < 6; k++) {
        const x = (k - 2.5) * 0.8;
        s.quad([x + 0.4, 0.035, 0.2], [x + 0.4, 0.085, 0.07], [x - 0.4, 0.085, 0.07], [x - 0.4, 0.035, 0.2], IRON);
        s.quad([x - 0.4, 0.035, -0.2], [x - 0.4, 0.085, -0.07], [x + 0.4, 0.085, -0.07], [x + 0.4, 0.035, -0.2], IRON);
        s.box(x, 0.08, 0, 0.78, 0.014, 0.14, k % 2 ? rgb(0xc9a021) : IRON);
      }
    }
    // a drain in the setts every twelve metres
    for (let d = 5; d < long; d += 12) {
      spot(d, 0.6);
      s.box(0, 0.036, 0, 0.44, 0.012, 0.44, rgb(0x15130f));
      for (let k = 0; k < 7; k++) s.box(-0.18 + k * 0.06, 0.045, 0, 0.026, 0.012, 0.4, rgb(0x4a4642));
    }
    // napkins, leaves, corks, a crushed cup
    for (let k = 0; k < long * 7; k++) {
      spot(rnd() * long, (rnd() - 0.5) * (lane.w + 2.4), rnd() * 6.28);
      const [what, r] = [rnd(), 0.012 + rnd() * 0.03];
      const colour = what < 0.5 ? rgb(rnd() < 0.5 ? 0x6b4420 : 0x7a5a26) : what < 0.8 ? PAPER : rgb(0x8c7a60);
      const y = 0.042 + rnd() * 0.012;
      if (what < 0.5) s.tri([-r, y, r], [r, y, r * 0.7], [0, y + 0.012, -r * 1.7], colour, 0.04);
      s.quad([-r, y, r], [r, y, r], [r * 0.9, y + 0.01, -r], [-r * 1.1, y, -r], colour, 0.04);
    }
  }
  // a pram beside the second table
  if (m.tables.length >= 4) {
    put(m.tables[2]! - 1.05, m.tables[3]! + 0.3, 0.7);
    const navy = rgb(0x24304a);
    for (const [x, z] of [[-0.24, -0.34], [0.24, -0.34], [-0.24, 0.34], [0.24, 0.34]] as const) {
      for (let k = 0; k < 14; k++) {
        const [t, u] = [(k / 14) * 2 * Math.PI, ((k + 1) / 14) * 2 * Math.PI];
        for (const n of [-1, 1]) s.strip([x, 0.14 + Math.sin(t) * 0.12, z + Math.cos(t) * 0.12], [x, 0.14 + Math.sin(u) * 0.12, z + Math.cos(u) * 0.12], [n, 0, 0], 0.035, IRON, 0.03);
      }
      s.strip([x * 0.95, 0.16, z], [x * 0.7, 0.55, z * 0.3], [Math.sign(x), 0, 0], 0.025, steel, 0.1);
    }
    s.box(0, 0.66, 0, 0.4, 0.24, 0.8, navy, 0.12);
    s.box(0, 0.8, -0.14, 0.38, 0.07, 0.5, rgb(0xb9a98a), 0.2);
    // the hood, a quarter of a barrel over the head end
    for (let k = 0; k < 6; k++) {
      const at = (i: number, x: number): [number, number, number] => [x, 0.78 + Math.sin((i / 6) * 1.75) * 0.34, 0.4 - (1 - Math.cos((i / 6) * 1.75)) * 0.34];
      s.quad(at(k, -0.2), at(k, 0.2), at(k + 1, 0.2), at(k + 1, -0.2), navy, 0.12);
      s.quad(at(k, 0.2), at(k, -0.2), at(k + 1, -0.2), at(k + 1, 0.2), navy, 0.3);
    }
    for (const x of [-0.19, 0.19]) s.strip([x, 0.6, 0.38], [x, 1.02, 0.66], [Math.sign(x), 0, 0], 0.025, steel, 0.1);
    s.box(0, 1.02, 0.66, 0.42, 0.03, 0.03, IRON, 0.1);
  }
  // rows of bulbs along the houses round the square
  for (const [ax, az, bx, bz, high] of m.fronts ?? []) {
    const long = Math.hypot(bx - ax, bz - az);
    put(ax, az, Math.atan2(-(bz - az), bx - ax));
    const n = Math.round(long / 0.4);
    for (let i = 0; i <= n; i++) bulb((i * long) / n, high - Math.abs(Math.sin((i / n) * Math.PI * (long / 5))) * 0.22, 0.45, i % 2 === 0, WARM, 0.045);
  }
}
