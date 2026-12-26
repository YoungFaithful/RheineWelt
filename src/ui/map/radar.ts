// The small round map at the bottom left. It turns so that the direction the camera looks along
// points up. The ground is painted once into an off-screen picture (streets, water, green,
// railway); per frame that picture is only moved and turned, and the few symbols are put on top.
import type { Events, PursuitView } from '../../core/events';
import type { Bounds } from '../../core/types';
import { h, show } from '../dom';
import { FONT, INK, LAND } from '../look';
import { stickToRim, toPicture, type MapView } from './geometry';
import { Painter } from './paint';
import { drawPursuit } from './pursuit';
import { drawRivals } from './rivals';
import { strokeRoute, type MapState } from './state';
import { RANGE, rangeFor } from './range';
import { COLORS, COURSE, drawPlayer, drawStar, drawSymbol, KINDS, MANY_KINDS, spread, type SymbolKind } from './symbols';

const SIZE = 208; // CSS pixels of the canvas
const R = 98; // of the visible ground
const RIM = R - 13; // where symbols outside the radar stick
/** How strongly the legs of a race beyond the next point are drawn. */
const LEGS = [0.75, 0.5, 0.3];
/** Painted ground: pixels per metre, the longest side in metres before only a part is painted at a time, and the least from the player to its edge. In a race the map reaches farther: more ground, coarser. */
const GROUND = { usual: { scale: 1.6, most: 1500, margin: RANGE.fast + 15 }, race: { scale: 0.8, most: 3000, margin: RANGE.race + 15 } };

/** The symbols that stay during a race. */
const RACING: readonly SymbolKind[] = ['goal', 'way', 'car'];

export interface Radar {
  el: HTMLElement;
  /** For the debug hook: what the last picture showed and what it cost. */
  debugState(): Record<string, unknown>;
}

export function createRadar(events: Events, state: MapState): Radar {
  const canvas = document.createElement('canvas');
  const el = h('div', { id: 'radar' }, canvas);
  const g = canvas.getContext('2d')!;
  let painter: Painter | null = null;
  let ground: { canvas: HTMLCanvasElement; view: Bounds; of: (typeof GROUND)['usual'] } | null = null;
  /** A race runs or is counted down. */
  const groundNow = (): (typeof GROUND)['usual'] => (state.course ? GROUND.race : GROUND.usual);
  let range = RANGE.foot;
  /** 0 … 1: how far the picture has gone over to the tunnel he is in. */
  let below = 0;
  let last = '';
  let drawn: { kind: SymbolKind; x: number; y: number; stuck: boolean; star?: boolean }[] = [];
  let routes: string[] = [];
  let rivals: ReturnType<typeof drawRivals> = [];
  const cost = { pictures: 0, skipped: 0, total: 0, worst: 0, groundMs: 0, groundPainted: 0 };

  // Always on screen. Out of the way only while something has the whole screen (the pause; the
  // arcade and the full map: style.ts and below), or when a talk or a list would lie on top of
  // it because the window is narrow.
  const covers = { talk: false, list: false, pause: false };
  const NARROW = 1180; // CSS pixels: below this the box of a talk reaches the radar
  const update = (): void => show(el, !(covers.pause || ((covers.talk || covers.list) && window.innerWidth < NARROW)));
  const cover = (what: keyof typeof covers, on: boolean): void => {
    covers[what] = on;
    update();
  };
  window.addEventListener('resize', update);
  events.on('dialogue.show', () => cover('talk', true));
  events.on('dialogue.hide', () => cover('talk', false));
  events.on('menu.show', () => cover('list', true));
  events.on('menu.hide', () => cover('list', false));
  events.on('game.paused', ({ paused }) => cover('pause', paused));
  let police: PursuitView | null = null;
  let policeVersion = 0;
  events.on('pursuit.view', ({ view }) => {
    police = view;
    policeVersion++;
  });
  let arcade = false;
  events.on('arcade.start', (a) => (arcade = a.world !== true));
  events.on('arcade.close', () => (arcade = false));

  function paintGround(x: number, z: number): void {
    const { data } = state;
    if (!data) return;
    const t = performance.now();
    painter ??= new Painter(data);
    const b = data.bounds;
    const of = groundNow();
    /** The whole area, or as much as fits around the player. */
    const span = (lo: number, hi: number, at: number): [number, number] => (hi - lo + 2 * of.margin <= of.most ? [lo - of.margin, hi + of.margin] : [at - of.most / 2, at + of.most / 2]);
    const [x0, x1] = span(b.x0, b.x1, x);
    const [z0, z1] = span(b.z0, b.z1, z);
    const c = ground?.canvas ?? document.createElement('canvas');
    c.width = Math.round((x1 - x0) * of.scale);
    c.height = Math.round((z1 - z0) * of.scale);
    const p = c.getContext('2d')!;
    painter.paintHatch(p, c.width, c.height);
    p.scale(of.scale, of.scale);
    p.translate(-x0, -z0);
    painter.paint(p, of.scale, { x0, x1, z0, z1 }, { simple: true, main: of === GROUND.race });
    ground = { canvas: c, view: { x0, x1, z0, z1 }, of };
    cost.groundMs = performance.now() - t;
    cost.groundPainted++;
  }
  // while loading, not in the first picture of the game
  events.on('area.ready', () => {
    const b = state.data!.bounds;
    paintGround((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
    const dpr = resize();
    g.drawImage(ground!.canvas, 0, 0, SIZE, SIZE);
    for (const k of KINDS) for (const size of [18, 21]) drawSymbol(g, k, 20, 20, size, dpr);
    void createImageBitmap(canvas).then((picture) => picture.close()); // makes the browser really paint all of it now
  });

  /**
   * Returns the canvas pixels per CSS pixel. A canvas has whole pixels only: with a page zoom the
   * ratio is a fraction (1.8 at 90 % on a Retina screen), and comparing the whole width with the
   * fraction found them different in every picture, set the width again — which empties a canvas —
   * and the radar stayed empty whenever nothing moved. Any emptying asks for a new picture.
   */
  function resize(): number {
    const px = Math.round(SIZE * Math.min(2, window.devicePixelRatio || 1));
    if (canvas.width !== px) {
      canvas.width = canvas.height = px;
      last = '';
    }
    return px / SIZE;
  }
  // the browser may take a canvas's picture away under memory pressure: draw again then
  canvas.addEventListener('contextrestored', () => (last = ''));

  /** True when the player comes close to the edge of the painted part and there is more beyond it. */
  function outgrown(x: number, z: number): boolean {
    if (!ground || !state.data || ground.of !== groundNow()) return true;
    const { view: v } = ground;
    const { margin } = ground.of;
    const b = state.data.bounds;
    return (x - v.x0 < margin - 1 && v.x0 > b.x0) || (v.x1 - x < margin - 1 && v.x1 < b.x1) || (z - v.z0 < margin - 1 && v.z0 > b.z0) || (v.z1 - z < margin - 1 && v.z1 < b.z1);
  }

  function draw(): void {
    const { me } = state;
    if (!me || !state.data) return;
    const wanted = rangeFor(me, state.legs);
    range += (wanted - range) * (state.course ? 0.015 : 0.04); // per picture: a soft zoom
    if (Math.abs(wanted - range) < 0.3) range = wanted;
    below = Math.max(0, Math.min(1, below + (state.underground ? 0.05 : -0.05)));
    const dpr = resize();
    const now = `${me.x.toFixed(1)} ${me.z.toFixed(1)} ${me.view.toFixed(3)} ${me.heading.toFixed(2)} ${me.car.x.toFixed(0)} ${me.car.z.toFixed(0)} ${range.toFixed(1)} ${below.toFixed(2)} ${state.version} ${policeVersion} ${dpr}${state.field.map((r) => ` ${r.x.toFixed(0)},${r.z.toFixed(0)}`).join('')}`;
    if (now === last) {
      cost.skipped++;
      return;
    }
    last = now;
    if (outgrown(me.x, me.z)) paintGround(me.x, me.z);

    const m = SIZE / 2;
    const view: MapView = { cx: me.x, cz: me.z, scale: R / range, up: me.view, ox: m, oy: m };
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, SIZE, SIZE);
    g.save();
    g.beginPath();
    g.arc(m, m, R, 0, 7);
    g.clip();
    if (ground) {
      const { view: v, canvas: c } = ground;
      g.globalAlpha = 0.86; // slightly see-through
      g.translate(m, m);
      g.rotate(me.view);
      g.scale(view.scale, view.scale);
      g.drawImage(c, v.x0 - me.x, v.z0 - me.z, v.x1 - v.x0, v.z1 - v.z0);
      if (below > 0 && painter) {
        // in a tunnel: the town above fades back, the tunnel comes forward
        g.globalAlpha = 0.72 * below;
        g.fillStyle = '#0a0d12';
        g.fillRect(-range * 1.1, -range * 1.1, range * 2.2, range * 2.2);
        g.globalAlpha = below;
        g.translate(-me.x, -me.z);
        painter.paintInside(g, 1 / view.scale, { x0: me.x - range, x1: me.x + range, z0: me.z - range, z1: me.z + range });
      }
      g.globalAlpha = 1;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    routes = [];
    if (state.course) strokeRoute(g, [{ dashed: false, points: state.course.map((p) => toPicture(view, p.x, p.z)) }], COURSE, 8);
    // what comes after the next point, ever paler
    for (let i = state.legs.length - 1; i >= 0; i--) {
      g.globalAlpha = LEGS[i] ?? LEGS[LEGS.length - 1]!;
      strokeRoute(g, [{ dashed: false, points: state.legs[i]!.map((p) => toPicture(view, p.x, p.z)) }], COLORS.goal, 4.5);
    }
    g.globalAlpha = 1;
    for (const r of state.routes()) {
      strokeRoute(g, r.track.pieces().map((c) => ({ dashed: c.dashed, points: c.points.map((p) => toPicture(view, p.x, p.z)) })), r.color, 4.5);
      routes.push(r.id);
    }
    g.restore();

    // the rim, dark with a light line
    g.beginPath();
    g.arc(m, m, R + 1, 0, 7);
    g.strokeStyle = INK;
    g.lineWidth = 6;
    g.stroke();
    g.beginPath();
    g.arc(m, m, R + 1, 0, 7);
    g.strokeStyle = LAND;
    g.lineWidth = 1.6;
    g.stroke();

    // stops: those in sight, and the nearest one on the rim; everything of the game always shows
    const at = (k: { kind: SymbolKind; x: number; z: number; star?: boolean }): { kind: SymbolKind; x: number; y: number; star?: boolean } => ({ kind: k.kind, ...toPicture(view, k.x, k.z), ...(k.star && { star: true }) });
    // the many places of jobs only within the circle, not on its rim
    const near = (k: { x: number; z: number }): boolean => Math.hypot(k.x - me.x, k.z - me.z) < (range * RIM) / R;
    // in a race only what belongs to it: shops and stops would lie on the course
    const racing = state.course !== null;
    const list = spread(state.marks().filter((k) => (racing ? RACING.includes(k.kind) : !MANY_KINDS.includes(k.kind) || near(k))).map(at), 17);
    const stops = (racing ? [] : state.data.marks).filter((k) => k.kind === 'stop').map((k) => ({ ...at(k), d: Math.hypot(k.x - me.x, k.z - me.z) }));
    stops.sort((a, b) => a.d - b.d).forEach((s, i) => (i === 0 || s.d < (range * RIM) / R) && list.push(s));
    drawn = [];
    for (const k of list.reverse()) {
      const p = stickToRim(k, { x: m, y: m }, RIM);
      drawSymbol(g, k.kind, p.x, p.y, p.stuck ? 18 : 21, dpr);
      if (k.star) drawStar(g, p.x, p.y, p.stuck ? 18 : 21);
      drawn.push({ kind: k.kind, ...p, ...(k.star && { star: true }) });
    }
    if (police) drawPursuit(g, view, police, RIM);
    rivals = drawRivals(g, view, state.field, RIM);
    // north: always on the rim, above the symbols
    const n = toPicture({ ...view, cx: 0, cz: 0, scale: R }, 0, -1);
    g.beginPath();
    g.arc(n.x, n.y, 8.5, 0, 7);
    g.fillStyle = INK;
    g.fill();
    g.fillStyle = LAND;
    g.font = `600 13px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', n.x, n.y + 0.5);
    drawPlayer(g, m, m, me.view - me.heading, 20);
  }

  events.on('player.moved', () => {
    if (el.hidden || arcade) return;
    const before = cost.skipped;
    const t = performance.now();
    draw();
    if (cost.skipped !== before) return;
    const ms = performance.now() - t;
    cost.pictures++;
    cost.total += ms;
    cost.worst = Math.max(cost.worst, ms);
  });

  return {
    el,
    debugState: () => ({
      visible: !el.hidden && !arcade,
      range,
      up: state.me?.view ?? 0,
      marks: drawn,
      routes,
      rivals,
      legs: state.legs.length,
      below,
      cost: { ...cost, meanMs: cost.pictures ? cost.total / cost.pictures : 0 },
    }),
  };
}
