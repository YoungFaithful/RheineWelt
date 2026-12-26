// Draws what stands still on an instrument panel: plate, faces, rims, marks, numbers, prints. The one drawing for the
// display while playing and for the cabins. Needles, lamps and running figures are the caller's: `angleOf`, `needleShape`,
// `drawSign` and `drawField` give him their places and shapes.
import type { Cluster, Dial, Disc, Field, Needle, Print, Sign } from './format';

const RAD = Math.PI / 180;
const FACES = { grotesque: 'Helvetica, Arial, sans-serif', narrow: "'Barlow UI', 'Arial Narrow', sans-serif", wide: 'Verdana, Helvetica, Arial, sans-serif', oblique: 'Helvetica, Arial, sans-serif' } as const;
const WEIGHT = { grotesque: '500', narrow: '600', wide: '500', oblique: 'italic 600' } as const;
type G = CanvasRenderingContext2D;

/** Degrees at which this value stands; a little beyond both ends is allowed, as on a real one. */
export function angleOf(d: Pick<Dial, 'scale' | 'least' | 'most' | 'from' | 'to'>, value: number): number {
  const s: readonly (readonly [number, number])[] = d.scale ?? [[d.least, d.from], [d.most, d.to]];
  const [first, last] = [s[0]!, s[s.length - 1]!];
  const over = (last[0] - first[0]) * 0.02;
  const v = Math.max(first[0] - over, Math.min(last[0] + over, value));
  let i = 1;
  while (i < s.length - 1 && v > s[i]![0]) i++;
  const [a, b] = [s[i - 1]!, s[i]!];
  return a[1] + ((b[1] - a[1]) * (v - a[0])) / (b[0] - a[0]);
}

/** The outline of a needle that points to the right, axle at 0, shares of the radius. */
export function needleShape(n: Needle): [number, number][] {
  const upper: [number, number][] = n.tail < 0 ? [[-n.tail, n.wide / 2]] : [[-n.tail, n.wide * 0.4], [0, n.wide / 2]];
  upper.push([n.long - n.tip, n.tip / 2]);
  return [...upper, [n.long, 0], ...upper.map(([x, y]): [number, number] => [x, -y]).reverse()];
}

export interface Still {
  /** Points of the canvas per metre. */
  scale: number;
  /** As it looks with the lamps on. */
  night?: boolean;
}

/** The size of the canvas for it, points. */
export const canvasSize = (c: Cluster, scale: number): [number, number] => [Math.ceil(c.size[0] * scale), Math.ceil(c.size[1] * scale)];

/** The still part, its middle in the middle of the canvas. Outside of the outline nothing is drawn. */
export function drawStill(g: G, c: Cluster, { scale, night = false }: Still): void {
  g.save();
  g.translate(g.canvas.width / 2, g.canvas.height / 2);
  g.scale(scale, scale);
  outline(g, c);
  g.fillStyle = night ? scaled(c.plate, 0.6) : c.plate;
  g.fill();
  for (const p of c.patches ?? []) {
    g.beginPath();
    g.roundRect(p.x - p.wide / 2, -p.y - p.high / 2, p.wide, p.high, p.round ?? 0);
    // the ground of a crystal field is part of that screen and glows with it
    const screen = c.fields.some((f) => f.ground === p.colour) && !dark(p.colour);
    g.fillStyle = !night ? p.colour : screen ? c.night.fields : brightness(p.colour) > 450 ? scaled(p.colour, 0.35) : p.colour;
    g.fill();
  }
  for (const d of c.discs) drawDisc(g, c, d, night);
  for (const d of c.dials) drawScale(g, c, d, night);
  for (const p of c.prints ?? []) put(g, c, p, night ? c.night.figures : p.colour ?? '#e8e8e4');
  g.restore();
}

/** The path of the panel's edge, metres, y down as on a canvas. */
export function outline(g: G, c: Cluster): void {
  const [w, h] = [c.size[0] / 2, c.size[1] / 2];
  g.beginPath();
  if (c.outline.kind === 'tubes') {
    for (const d of c.discs) {
      const r = d.r + (d.rim?.wide ?? 0);
      g.moveTo(d.x + r, -d.y);
      g.arc(d.x, -d.y, r, 0, Math.PI * 2);
    }
    return;
  }
  const { kind, round } = c.outline;
  if (kind === 'box') return g.roundRect(-w, -h, 2 * w, 2 * h, round);
  const low = Math.min(0.012, h);
  g.moveTo(-w, h - low);
  g.lineTo(-w, -h + round);
  g.bezierCurveTo(-w, -h + round * 0.4, -w * 0.72, -h, 0, -h);
  g.bezierCurveTo(w * 0.72, -h, w, -h + round * 0.4, w, -h + round);
  g.lineTo(w, h - low);
  g.arcTo(w, h, w - low, h, low);
  g.lineTo(-w + low, h);
  g.arcTo(-w, h, -w, h - low, low);
  g.closePath();
}

function drawDisc(g: G, c: Cluster, d: Disc, night: boolean): void {
  const { r } = d;
  const lit = night && c.night.lit === 'face' && !dark(d.face);
  /** Round, or with its lower part cut off. */
  const edge = (more: number): void => {
    const cut = d.flat === undefined ? Math.PI / 2 : Math.asin(d.flat);
    g.beginPath();
    g.arc(0, 0, r + more, Math.PI - cut, cut + Math.PI * 2);
    g.closePath();
  };
  g.save();
  g.translate(d.x, -d.y);
  edge(0);
  g.fillStyle = lit ? c.night.figures : night && !dark(d.face) ? scaled(d.face, 0.3) : d.face;
  g.fill();
  // the shade of the tube on the face
  const shade = g.createRadialGradient(0, r * 0.06, r * 0.72, 0, 0, r);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, night && !lit ? 'rgba(0,0,0,.65)' : 'rgba(0,0,0,.4)');
  g.fillStyle = shade;
  g.fill();
  if (d.rim) {
    const { colour, wide, shiny } = d.rim;
    if (shiny) {
      const shine = g.createLinearGradient(-r * 0.5, -r, r * 0.4, r);
      const dim = night ? 0.45 : 1;
      for (const [at, light] of [[0, 1], [0.3, 0.72], [0.52, 0.34], [0.7, 0.6], [1, 0.9]] as const) shine.addColorStop(at, scaled(colour, light * dim));
      g.strokeStyle = shine;
    } else g.strokeStyle = night ? scaled(colour, 0.5) : colour;
    g.lineWidth = wide;
    edge(wide / 2);
    g.stroke();
  }
  g.restore();
}

function drawScale(g: G, c: Cluster, d: Dial, night: boolean): void {
  const { x, y, r } = d;
  const lit = night && c.night.lit === 'face';
  g.save();
  g.translate(x, -y);
  const figures = night && !lit ? c.night.figures : d.figures;
  const ticks = night && !lit ? c.night.figures : d.ticks;
  /** At this value, that share of the radius out. */
  const on = (v: number, k: number): [number, number] => {
    const a = angleOf(d, v) * RAD;
    return [Math.cos(a) * r * k, -Math.sin(a) * r * k];
  };
  const mark = (v: number, inner: number, outer: number, wide: number, colour: string): void => {
    g.strokeStyle = colour;
    g.lineWidth = wide * r;
    g.beginPath();
    g.moveTo(...on(v, inner));
    g.lineTo(...on(v, outer));
    g.stroke();
  };
  const bow = (from: number, to: number, k: number, wide: number, colour: string): void => {
    const [a, b] = [-angleOf(d, from) * RAD, -angleOf(d, to) * RAD];
    g.strokeStyle = colour;
    g.lineWidth = wide * r;
    g.beginPath();
    g.arc(0, 0, r * k, a, b, b < a);
    g.stroke();
  };
  for (const b of d.bands ?? []) bow(b.from, b.to, (b.in + b.out) / 2, b.out - b.in, b.colour ?? ticks);
  if (d.line) bow(d.least, d.most, d.line, 0.012, ticks);
  const [bold, thin] = d.bold ?? [0.026, 0.013];
  const n = Math.round((d.most - d.least) / d.step);
  for (let i = 0; i <= n; i++) {
    const v = d.least + i * d.step;
    mark(v, d.long, d.edge, bold, ticks);
    if (i < n) for (let k = 1; k < d.fine; k++) mark(v + (k / d.fine) * d.step, d.half && k * 2 === d.fine ? (d.long + d.short) / 2 : d.short, d.edge, thin, ticks);
  }
  for (const m of d.marks ?? []) mark(m.at, m.in, m.out, m.wide, m.colour);
  const labels = d.labels ?? Array.from({ length: n + 1 }, (_, i): [number, string] => [d.least + i * d.step, String(+(d.least + i * d.step).toFixed(2))]);
  const number = (v: number, text: string, size: number, out: number): void => {
    const [px, py] = on(v, out);
    print(g, c, text, px, -py, size * r, figures, 'center', d.turned ? 90 - angleOf(d, v) : 0);
  };
  for (const [v, text] of labels) number(v, text, d.size, d.out);
  for (const v of d.minor?.at ?? []) number(v, String(v), d.minor!.size, d.minor!.out);
  for (const p of d.prints ?? []) put(g, c, p, night && !lit ? c.night.figures : p.colour ?? d.figures);
  g.restore();
}

function put(g: G, c: Cluster, p: Print, colour: string): void {
  if (!p.sign) return print(g, c, p.text, p.x, p.y, p.high, colour, p.align);
  g.save();
  g.translate(p.x, -p.y);
  g.scale(p.high / 2, p.high / 2);
  g.strokeStyle = g.fillStyle = colour;
  drawSign(g, p.sign);
  g.restore();
}

function scaled(hex: string, by: number): string {
  return `rgb(${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * by)).join(',')})`;
}

/** Letters `high` metres high. Browsers draw no letters below a pixel, so they are made large and shrunk. */
function print(g: G, c: Pick<Cluster, 'type'>, text: string, x: number, y: number, high: number, colour: string, align: CanvasTextAlign = 'center', turned = 0): void {
  g.save();
  g.translate(x, -y);
  g.rotate(turned * RAD);
  g.scale(high / 72, high / 72); // capitals are 0.72 of the size
  g.font = `${WEIGHT[c.type]} 100px ${FACES[c.type]}`;
  g.fillStyle = colour;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.fillText(text, 0, 36);
  g.restore();
}

/** Running figures into a canvas of their own that has the field's shape. */
export function drawField(g: G, f: Field, text: string, night?: string): void {
  const { width: w, height: h } = g.canvas;
  g.clearRect(0, 0, w, h);
  g.fillStyle = f.ground;
  g.fillRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  if (f.kind === 'crystal') {
    // on a dark ground the figures shine, a light one shines behind dark figures
    const own = dark(f.ground);
    if (night && !own) {
      g.globalAlpha = 0.85;
      g.fillStyle = night;
      g.fillRect(0, 0, w, h);
      g.globalAlpha = 1;
    }
    g.fillStyle = night && own ? night : f.figures;
    const size = Math.min(h * 0.98, (w * 1.6) / Math.max(2, text.length));
    g.font = `600 ${size}px 'Barlow UI', 'Arial Narrow', sans-serif`;
    g.fillText(text, w / 2, h / 2 + size * 0.35);
    return;
  }
  const one = w / text.length;
  [...text].forEach((t, i) => {
    const last = f.last && i === text.length - 1 ? f.last : null;
    const drum = g.createLinearGradient(0, 0, 0, h);
    const ground = last?.ground ?? f.ground;
    drum.addColorStop(0, scaled(ground, 0.45));
    drum.addColorStop(0.5, ground);
    drum.addColorStop(1, scaled(ground, 0.45));
    g.fillStyle = drum;
    g.fillRect(i * one + one * 0.04, 0, one * 0.92, h);
    g.fillStyle = last ? last.figures : night ?? f.figures;
    g.font = `500 ${h * 0.92}px Helvetica, Arial, sans-serif`;
    g.fillText(t, (i + 0.5) * one, h * 0.83, one * 0.8);
  });
}
const brightness = (hex: string): number => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
const dark = (hex: string): boolean => brightness(hex) < 300;

/** A warning sign in its usual plain form, within −1 … 1 each way, y down, in the canvas' present colours. */
export function drawSign(g: G, sign: Sign): void {
  g.lineWidth = 0.17;
  g.lineJoin = g.lineCap = 'round';
  const line = (...p: [number, number][]): void => {
    g.beginPath();
    p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  const ring = (x: number, y: number, r: number, a = 0, b = Math.PI * 2): void => {
    g.beginPath();
    g.arc(x, y, r, a, b);
    g.stroke();
  };
  const word = (text: string, size: number): void => {
    g.save();
    g.scale(size / 100, size / 100);
    g.font = '700 100px Helvetica, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillText(text, 0, 36);
    g.restore();
  };
  const cheeks = (): void => [-1, 1].forEach((x) => ring(0, 0, 0.92, x > 0 ? -0.7 : Math.PI - 0.7, x > 0 ? 0.7 : Math.PI + 0.7));
  switch (sign) {
    case 'left':
    case 'right': {
      const s = sign === 'left' ? 1 : -1;
      g.beginPath();
      for (const [x, y] of [[-0.95, 0], [-0.05, -0.75], [-0.05, -0.32], [0.9, -0.32], [0.9, 0.32], [-0.05, 0.32], [-0.05, 0.75]] as const) g.lineTo(x * s, y);
      g.closePath();
      g.fill();
      break;
    }
    case 'beam':
    case 'lights':
    case 'fogRear': {
      const s = sign === 'fogRear' ? -1 : 1;
      g.save();
      g.scale(s, 1);
      g.beginPath();
      g.arc(0.12, 0, 0.62, -Math.PI / 2, Math.PI / 2);
      g.quadraticCurveTo(-0.12, 0, 0.12, -0.62);
      g.closePath();
      if (sign === 'beam') g.fill();
      g.stroke();
      for (const y of [-0.5, -0.17, 0.17, 0.5]) line([-0.2, y], [-0.95, y + (sign === 'lights' ? 0.25 : 0)]);
      if (sign === 'fogRear') line([-0.6, -0.75], [-0.45, -0.35], [-0.7, 0], [-0.45, 0.4], [-0.6, 0.75]);
      g.restore();
      break;
    }
    case 'brake':
      ring(0, 0, 0.6);
      cheeks();
      line([0, -0.32], [0, 0.1]);
      g.fillRect(-0.09, 0.24, 0.18, 0.17);
      break;
    case 'pads':
      ring(0, 0, 0.58);
      g.setLineDash([0.22, 0.2]);
      cheeks();
      g.setLineDash([]);
      break;
    case 'abs':
      ring(0, 0, 0.66);
      cheeks();
      word('ABS', 0.52);
      break;
    case 'stability':
      ring(0, 0, 0.72);
      line([0, -0.4], [0.42, 0.34], [-0.42, 0.34], [0, -0.4]);
      break;
    case 'oil':
      line([-0.5, -0.12], [0.25, -0.12], [0.92, -0.42], [0.35, 0.5], [-0.5, 0.5], [-0.5, -0.12], [-0.92, -0.32]);
      line([-0.12, -0.12], [-0.12, -0.45]);
      line([-0.36, -0.45], [0.12, -0.45]);
      break;
    case 'battery':
      g.strokeRect(-0.85, -0.38, 1.7, 0.98);
      g.fillRect(-0.62, -0.66, 0.36, 0.26);
      g.fillRect(0.26, -0.66, 0.36, 0.26);
      line([-0.6, 0.1], [-0.22, 0.1]);
      line([0.22, 0.1], [0.6, 0.1]);
      line([0.41, -0.09], [0.41, 0.29]);
      break;
    case 'engine':
      line([-0.6, -0.35], [0.35, -0.35], [0.55, -0.05], [0.9, -0.05], [0.9, 0.5], [0.4, 0.6], [-0.3, 0.6], [-0.6, 0.3], [-0.6, -0.35]);
      line([-0.1, -0.35], [-0.1, -0.65]);
      line([-0.4, -0.65], [0.2, -0.65]);
      line([-0.6, 0], [-0.92, 0]);
      break;
    case 'fuel':
      g.fillRect(-0.62, -0.75, 0.85, 1.5);
      line([0.23, 0], [0.5, 0.1], [0.5, 0.5], [0.72, 0.5], [0.72, -0.3], [0.42, -0.6]);
      g.globalCompositeOperation = 'destination-out';
      g.fillRect(-0.45, -0.55, 0.5, 0.42);
      g.globalCompositeOperation = 'source-over';
      break;
    case 'water':
      line([0, -0.85], [0, 0.15]);
      g.beginPath();
      g.arc(0, 0.3, 0.24, 0, Math.PI * 2);
      g.fill();
      for (const y of [-0.7, -0.4, -0.1]) line([0, y], [0.35, y]);
      for (const x of [-1, 1]) line([x * 0.9, 0.6], [x * 0.6, 0.45], [x * 0.35, 0.65]);
      line([-0.5, 0.9], [-0.17, 0.78], [0.17, 0.92], [0.5, 0.8]);
      break;
    case 'glow':
      line([-0.95, 0.45], [-0.6, 0.45]);
      for (const x of [-0.35, 0, 0.35]) ring(x, 0, 0.3, Math.PI * 0.75, Math.PI * 2.25);
      line([0.6, 0.45], [0.95, 0.45]);
      break;
    case 'airbag':
      ring(0.42, -0.1, 0.42);
      g.beginPath();
      g.arc(-0.25, -0.65, 0.2, 0, Math.PI * 2);
      g.fill();
      line([-0.35, -0.3], [-0.3, 0.35], [0.35, 0.5], [0.45, 0.9]);
      break;
    case 'belt':
      g.beginPath();
      g.arc(0, -0.65, 0.24, 0, Math.PI * 2);
      g.fill();
      line([-0.55, 0.8], [-0.4, -0.2], [0.4, -0.2], [0.55, 0.8]);
      line([0.5, -0.3], [-0.5, 0.75]);
      break;
    case 'washer':
      line([-0.9, -0.2], [-0.6, 0.7], [0.6, 0.7], [0.9, -0.2]);
      line([-0.7, -0.4], [0, -0.7], [0.7, -0.4]);
      line([0, 0.4], [0, -0.45]);
  }
}
