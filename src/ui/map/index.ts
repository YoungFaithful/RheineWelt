// The map screen (M, touchpad or Share): the whole area, north up. The ground is painted once
// into an off-screen picture; names, routes and symbols are drawn on top of it. When the view
// rests, the visible part is painted again in full sharpness. Names of businesses come from
// src/core/names.ts only.
import type { PadSymbol } from '../../core/controller';
import { explored, uncovered } from '../../core/explored';
import { isOn } from '../../core/switches';
import type { Events } from '../../core/events';
import type { Bounds, WorldApi } from '../../core/types';
import { h, show } from '../dom';
import type { Prompts } from '../prompts';
import { symbol } from '../symbols';
import { Cover } from './cover';
import type { MapData, MapMark } from './data';
import { toGround, toPicture, type Ground, type MapView, type Point } from './geometry';
import { FONT, INK, SHEET, ink, land } from '../look';
import { joinStreets, layoutLabels, PLACE_FONT, STREET_FONT, wrapPlaces, type Labels, type PlaceLabel, type Street } from './labels';
import { Painter } from './paint';
import { inTheOpen, Pieces } from './pieces';
import { createRadar, type Radar } from './radar';
import { MapState, metres, strokeRoute } from './state';
import { COURSE, MANY_KINDS, RACE_KINDS, TOWN_KINDS, drawPlayer, drawStar, drawSymbol, KINDS, spread, sprite, SYMBOLS, type SymbolKind } from './symbols';

export interface MapScreen {
  el: HTMLElement;
  radar: Radar;
  readonly isOpen: boolean;
  /** `jump` = opened to pick a place to jump to: click, Space or cross jump instead of setting the way-point. */
  open(jump?: boolean): void;
  close(): void;
  /** Controller: moves the view by screen pixels, zooms around the middle. */
  pan(right: number, down: number): void;
  zoomBy(factor: number): void;
  /** Controller: the next or previous kind of the legend, the next or previous symbol of that kind. */
  kind(step: 1 | -1): void;
  jump(step: 1 | -1): void;
  /** Controller: sets the way-point at the crosshair, or clears it when it lies there. */
  mark(): void;
  /** Controller: closes the map and jumps to the crosshair. */
  jumpHere(): void;
  debugState(): Record<string, unknown>;
}

const BASE_SCALE = 3; // pixels per metre of the prepared picture …
const BASE_SIDE = 4096; // … and its longest side at most
const MAX_ZOOM = 8;
const START_ZOOM = 1.6;
const PIECE = 500; // metres of it painted at a time
const JUMP_ZOOM = 2.4;
/** Hatched land shown around the area when zoomed out, metres. */
const BORDER = 130;
/** A click this close to a symbol means the symbol, pixels. */
const SNAP = 15;
/** Businesses of the map data show from here on; before that they would cover the streets. */
const BUSINESS_ZOOM = 1.25;
/** … and the many places of jobs from here on. */
const JOBS_ZOOM = 0.35;
const ALWAYS: SymbolKind[] = ['way', 'goal', 'car', 'race', 'circuit', 'checkpoint', 'speedtrap', 'duel', 'drift', 'garage', 'dealer', 'tuner', 'delivery', 'taxi', 'ambulance', 'line', 'flucht', 'air', 'camp', 'jump', 'trail', 'event', 'shop', 'stop'];
/** Beyond the world. With the cover "not explored" would promise that one can go there. */
const BEYOND = isOn('mapFog') ? { edge: 'hier endet die Karte', click: 'Hier endet die Karte.' } : { edge: 'noch nicht erkundet', click: 'Dieses Gebiet ist noch nicht erkundet.' };

type LegendKind = SymbolKind | 'me';
/** A symbol on the picture: `x, y` pixels, `ground` where it stands in the world. */
type Shown = Omit<MapMark, 'x' | 'z'> & Point & { ground: Ground };

export function createMap(events: Events, world: WorldApi, onClose: () => void, prompts: Prompts): MapScreen {
  const state = new MapState(events, world);
  const radar = createRadar(events, state);

  const canvas = document.createElement('canvas');
  const help = h('div', { class: 'panel', id: 'map-help' });
  const legendRows = h('div', { class: 'rows' });
  const legend = h('div', { class: 'panel', id: 'map-legend' }, h('div', { class: 'title' }, 'Legende'), legendRows);
  const wayText = h('div', { class: 'panel', id: 'map-way' });
  const note = h('div', { class: 'panel', id: 'map-note' });
  const credit = h('div', { id: 'map-credit' }, 'Kartendaten © OpenStreetMap-Mitwirkende, Geobasis NRW');
  const el = h('div', { id: 'map', class: 'screen' }, canvas, legend, wayText, note, help, credit);
  show(el, false);
  show(note, false);
  const g = canvas.getContext('2d')!;

  let painter: Painter | null = null;
  let base: HTMLCanvasElement | null = null;
  /** What is still to paint of `base`. */
  let pieces: Pieces | null = null;
  let painting = false;
  let sharp: { canvas: HTMLCanvasElement; cx: number; cz: number; zoom: number } | null = null;
  let streets: Street[] = [];
  let places: PlaceLabel[] = [];
  let labels: Labels | null = null;
  /** The names of places the player knows, and what they were picked from. */
  let shownLabels: (Labels & { from: Labels; version: number }) | null = null;
  /** Over what he has not seen yet; null = the whole map is known. */
  let cover: Cover | null = null;
  let drawMs = 0;

  let isOpen = false;
  let jumping = false;
  let cx = 0;
  let cz = 0;
  let zoom = START_ZOOM;
  let frame = 0;
  let settle = 0;
  let noteTimer = 0;
  let last = 0;
  const held = new Set<string>();
  /** The mouse points; keys and controller use the crosshair in the middle. */
  let mouse: Point | null = null;
  let selected: LegendKind = 'me';
  /** The symbol the view last jumped to. */
  let jumpedTo: string | null = null;

  prompts.follow(drawHelp);
  function drawHelp(): void {
    const s = (...names: PadSymbol[]): Node[] => names.map((n) => symbol(n, prompts.settings.labels));
    const item = (...parts: (Node | string)[]): HTMLElement => h('span', {}, ...parts);
    help.replaceChildren(
      ...(prompts.device === 'pad'
        ? [
            ...(jumping ? [item(...s('cross'), 'hierhin springen')] : [item(...s('cross'), 'Wegpunkt setzen / löschen'), ...(isOn('mapJump') ? [item(...s('square'), 'hierhin springen')] : [])]),
            item(...s('LS'), 'verschieben'),
            item(...s('L2', 'R2'), 'Zoom'),
            item(...s('up', 'down'), 'Legende'),
            item(...s('left', 'right'), 'voriges / nächstes'),
            item(...s('circle'), 'schließen'),
          ]
        : [
            ...(jumping ? [item('Klick oder Leertaste: hierhin springen')] : [item('Klick oder Leertaste: Wegpunkt setzen / löschen'), ...(isOn('mapJump') ? [item('J: hierhin springen')] : [])]),
            item('Ziehen oder W A S D: verschieben'),
            item('Mausrad oder + / −: Zoom'),
            item('Tab: Legende, Q / E: voriges / nächstes'),
            item('M oder Esc: schließen'),
          ]),
    );
    if (prompts.device === 'pad') mouse = null;
    redraw();
  }

  events.on('area.ready', () => {
    const data = state.data!;
    const b = data.bounds;
    painter = new Painter(data);
    if (isOn('mapFog')) cover = new Cover(b, redraw);
    const scale = Math.min(BASE_SCALE, BASE_SIDE / Math.max(b.x1 - b.x0, b.z1 - b.z0));
    const picture = document.createElement('canvas');
    picture.width = (b.x1 - b.x0) * scale;
    picture.height = (b.z1 - b.z0) * scale;
    const c = picture.getContext('2d')!;
    c.scale(scale, scale);
    c.translate(-b.x0, -b.z0);
    base = picture;
    // a whole city takes seconds: painted piece by piece while the machine has time, the rest when the map is opened
    const parts: Bounds[] = [];
    const step = Math.ceil(PIECE * scale);
    for (let i = 0; i < picture.width; i += step) {
      for (let j = 0; j < picture.height; j += step) {
        // whole pixels, so that no seam is seen
        parts.push({ x0: b.x0 + i / scale, z0: b.z0 + j / scale, x1: b.x0 + (i + step) / scale, z1: b.z0 + (j + step) / scale });
      }
    }
    pieces = new Pieces(parts, (part) => {
      c.save();
      c.beginPath();
      c.rect(part.x0, part.z0, part.x1 - part.x0, part.z1 - part.z0);
      c.clip();
      painter!.paint(c, scale, part, { lit });
      c.restore();
      sharp = null; // painted before this came to light
    }, explored);
    // with the cover it is only known after the save is read what lies in the open
    if (!isOn('mapFog')) paintOn();
  });
  const lit = (part: Bounds): boolean => inTheOpen(explored(), part);
  /** Paints what is due while the machine has time. */
  function paintOn(): void {
    if (painting || !pieces?.waiting) return;
    painting = true;
    requestIdleCallback((idle) => {
      while (idle.timeRemaining() > 8 && pieces!.next());
      painting = false;
      paintOn();
    });
  }
  if (isOn('mapFog')) {
    let started = false;
    events.on('game.start', () => {
      started = true;
      paintOn();
    });
    events.on('player.moved', () => started && paintOn());
  }
  /** What is still missing for the first look at the map. */
  function complete(data: MapData): void {
    while (pieces?.next());
    if (streets.length || places.length) return;
    streets = joinStreets(data.streets);
    places = wrapPlaces(data.places);
  }

  // ---------------------------------------------------------------- view
  const width = (): number => canvas.clientWidth;
  const height = (): number => canvas.clientHeight;
  const view = (): MapView => ({ cx, cz, scale: zoom, up: 0, ox: width() / 2, oy: height() / 2 });

  function clampView(): void {
    const b = state.data?.bounds ?? world.bounds;
    const fit = Math.min(width() / (b.x1 - b.x0 + 2 * BORDER), height() / (b.z1 - b.z0 + 2 * BORDER));
    zoom = Math.min(MAX_ZOOM, Math.max(fit, zoom));
    // the crosshair can reach every place, but not leave the area
    cx = Math.min(b.x1, Math.max(b.x0, cx));
    cz = Math.min(b.z1, Math.max(b.z0, cz));
  }

  /** Zooming out gives an overview: no more empty land beside the area than needed. */
  function fillView(): void {
    const b = state.data?.bounds ?? world.bounds;
    const middle = (at: number, lo: number, hi: number, half: number): number => (hi - lo < 2 * half ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, at)));
    cx = middle(cx, b.x0 - BORDER, b.x1 + BORDER, width() / 2 / zoom);
    cz = middle(cz, b.z0 - BORDER, b.z1 + BORDER, height() / 2 / zoom);
  }

  function redraw(): void {
    if (isOpen && !frame) frame = requestAnimationFrame(tick);
  }

  /** The view moved: draw now, sharpen when it rests. */
  function moved(): void {
    clampView();
    clearTimeout(settle);
    settle = window.setTimeout(sharpen, 120);
    redraw();
  }

  function zoomBy(factor: number, sx = width() / 2, sy = height() / 2): void {
    const at = toGround(view(), sx, sy);
    zoom *= factor;
    clampView();
    cx = at.x - (sx - width() / 2) / zoom;
    cz = at.z - (sy - height() / 2) / zoom;
    if (factor < 1) fillView();
    moved();
  }

  function tick(now: number): void {
    frame = 0;
    if (!isOpen) return;
    if (held.size) {
      const step = (Math.min(50, now - last) * 0.7) / zoom;
      cx += (Number(held.has('right')) - Number(held.has('left'))) * step;
      cz += (Number(held.has('down')) - Number(held.has('up'))) * step;
      jumpedTo = null;
      moved();
    }
    last = now;
    draw();
  }

  /** Paints the visible part once more with the exact number of pixels. */
  function sharpen(): void {
    if (!isOpen || !painter) return;
    const dpr = window.devicePixelRatio || 1;
    const c = sharp?.canvas ?? document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    const s = c.getContext('2d')!;
    s.scale(dpr, dpr);
    s.translate(width() / 2, height() / 2);
    s.scale(zoom, zoom);
    s.translate(-cx, -cz);
    const from = toGround(view(), 0, 0);
    const to = toGround(view(), width(), height());
    painter.paint(s, zoom, { x0: from.x, z0: from.z, x1: to.x, z1: to.z }, { lit });
    sharp = { canvas: c, cx, cz, zoom };
    redraw();
  }

  // ---------------------------------------------------------------- symbols
  /** Stops, shops and the like of the map data, where the player has been. */
  const town = (): MapMark[] => (state.data?.marks ?? []).filter((m) => uncovered(m.x, m.z));

  /** All symbols of a kind, the nearest to the player first. */
  function all(kind: LegendKind): (Ground & { id: string })[] {
    const me = state.me;
    if (kind === 'me') return me ? [{ id: 'me', x: me.x, z: me.z }] : [];
    const list = [...state.marks(), ...town()].filter((m) => m.kind === kind);
    return me ? list.sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z)) : list;
  }

  /** The symbols on the picture right now, the most important first. */
  function visible(): Shown[] {
    const v = view();
    const put = (m: MapMark): Shown => ({ id: m.id, kind: m.kind, label: m.label, ...(m.star && { star: true }), ...toPicture(v, m.x, m.z), ground: { x: m.x, z: m.z } });
    const inside = (m: Shown): boolean => m.x > -20 && m.y > -20 && m.x < width() + 20 && m.y < height() + 20;
    const list = spread(state.marks().filter((m) => zoom >= JOBS_ZOOM || !MANY_KINDS.includes(m.kind) || m.kind === selected).map(put).filter(inside), 22);
    const others = town().filter((m) => zoom >= BUSINESS_ZOOM || ALWAYS.includes(m.kind) || m.kind === selected);
    return [...list, ...others.map(put).filter(inside)];
  }

  const pointer = (): Point => mouse ?? { x: width() / 2, y: height() / 2 };
  function symbolAt(p: Point, list = visible()): Shown | null {
    let best: Shown | null = null;
    let d = SNAP;
    for (const m of list) {
      const e = Math.hypot(m.x - p.x, m.y - p.y);
      if (e >= d) continue;
      best = m;
      d = e;
    }
    return best;
  }

  // ---------------------------------------------------------------- way-point
  function say(text: string): void {
    note.textContent = text;
    show(note, true);
    clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => show(note, false), 2600);
  }

  /** The symbol or the spot there; outside the area, and where the player has not been (`anywhere`: also there), it says so and returns null. */
  function placeAt(p: Point, anywhere = false): Ground | null {
    const to = symbolAt(p)?.ground ?? toGround(view(), p.x, p.y);
    if ((state.data?.explored ?? []).some((r) => to.x >= r.x0 && to.x <= r.x1 && to.z >= r.z0 && to.z <= r.z1)) {
      if (anywhere || uncovered(to.x, to.z)) return to;
      say('Hier warst du noch nicht. Fahr hin, dann kennt es die Karte.');
      return null;
    }
    say(BEYOND.click);
    return null;
  }

  function jumpTo(p: Point): void {
    const to = placeAt(p, jumping); // the cheat goes everywhere
    if (!to) return;
    onClose();
    events.emit('map.jump', { x: to.x, z: to.z });
  }

  /** One button: sets the way-point, moves it, or clears it when it lies there already. */
  function markAt(p: Point): void {
    if (jumping) return jumpTo(p);
    const way = state.waypoint && toPicture(view(), state.waypoint.x, state.waypoint.z);
    if (way && Math.hypot(way.x - p.x, way.y - p.y) < SNAP) return clearWay();
    const to = placeAt(p);
    if (!to) return;
    state.setWaypoint(to);
    changed();
  }

  function clearWay(): void {
    if (!state.waypoint) return;
    state.setWaypoint(null);
    changed();
  }

  function changed(): void {
    const { waypoint, way, me } = state;
    show(wayText, waypoint !== null);
    if (waypoint && me) wayText.textContent = `Wegpunkt: ${metres(way ? way.left() : Math.hypot(waypoint.x - me.x, waypoint.z - me.z))}`;
    drawLegend();
    redraw();
  }

  // ---------------------------------------------------------------- legend
  let shownKinds: LegendKind[] = [];
  function drawLegend(): void {
    const racing = RACE_KINDS.some((k) => all(k).length > 0);
    shownKinds = (['me', ...KINDS] as LegendKind[]).filter((k) => all(k).length > 0 && !(racing && k !== 'me' && TOWN_KINDS.includes(k)));
    if (!shownKinds.includes(selected)) selected = 'me';
    const lastRace = shownKinds.filter((k) => (RACE_KINDS as readonly LegendKind[]).includes(k)).pop();
    legendRows.replaceChildren(
      ...shownKinds.flatMap((k) => {
        const n = all(k).length;
        const row = h('div', { class: `row${k === selected ? ' on' : ''}` }, legendPicture(k), h('span', { class: 'label' }, k === 'me' ? 'Du' : SYMBOLS[k].title), h('span', { class: 'count' }, n > 1 ? String(n) : ''));
        row.dataset.kind = k;
        row.addEventListener('click', () => {
          select(k);
          jump(1);
        });
        // what the star means, right below the races; nothing to choose
        return k === lastRace && state.marks().some((m) => m.star) ? [row, h('div', { class: 'row star' }, starPicture(), h('span', { class: 'label' }, 'Besondere Strecke'))] : [row];
      }),
    );
    legendRows.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }

  function select(k: LegendKind): void {
    if (k !== selected) jumpedTo = null;
    selected = k;
    legendRows.querySelectorAll<HTMLElement>('.row').forEach((r) => r.classList.toggle('on', r.dataset.kind === k));
    legendRows.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    redraw();
  }

  function kind(step: 1 | -1): void {
    const n = shownKinds.length;
    if (n) select(shownKinds[(shownKinds.indexOf(selected) + step + n) % n]!);
  }

  function jump(step: 1 | -1): void {
    const list = all(selected);
    if (!list.length) return;
    const i = list.findIndex((m) => m.id === jumpedTo);
    const to = list[i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length]!;
    cx = to.x;
    cz = to.z;
    zoom = Math.max(zoom, JUMP_ZOOM);
    mouse = null; // the crosshair is on it now
    jumpedTo = to.id;
    moved();
  }

  // ---------------------------------------------------------------- drawing
  function draw(): void {
    const from = performance.now();
    drawAll();
    drawMs = performance.now() - from;
  }

  function drawAll(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = width();
    const hgt = height();
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hgt * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hgt * dpr);
    }
    const { data } = state;
    if (!base || !data || !painter) return;
    complete(data);
    const v = view();
    const at = (p: Ground): Point => toPicture(v, p.x, p.z);
    const b = data.bounds;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    painter.paintHatch(g, w, hgt, -cx * zoom, -cz * zoom);
    const corner = toPicture(v, b.x0, b.z0);
    if (sharp && sharp.cx === cx && sharp.cz === cz && sharp.zoom === zoom && sharp.canvas.width === canvas.width) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(sharp.canvas, 0, 0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    } else {
      g.imageSmoothingQuality = 'high';
      g.drawImage(base, corner.x, corner.y, (b.x1 - b.x0) * zoom, (b.z1 - b.z0) * zoom);
    }
    const grid = explored();
    if (cover && grid && !grid.all) g.drawImage(cover.get(grid), corner.x, corner.y, (b.x1 - b.x0) * zoom, (b.z1 - b.z0) * zoom);
    drawBorder(v, w, hgt);

    if (labels?.zoom !== zoom) labels = layoutLabels(g, zoom, places, streets);
    drawNames(at, w, hgt, known(labels));
    if (state.course) strokeRoute(g, [{ dashed: false, points: state.course.map(at) }], COURSE, 10);
    for (const r of state.routes()) {
      strokeRoute(g, r.track.pieces().map((c) => ({ dashed: c.dashed, points: c.points.map(at) })), r.color, 6);
    }

    const list = visible();
    for (const m of [...list].reverse()) {
      const size = ALWAYS.includes(m.kind) ? 28 : 22;
      drawSymbol(g, m.kind, m.x, m.y, size, dpr);
      if (m.star) drawStar(g, m.x, m.y, size);
    }
    if (state.me) {
      const p = at(state.me);
      drawPlayer(g, p.x, p.y, -state.me.heading, 27);
    }
    if (!mouse) drawCrosshair(w / 2, hgt / 2);
    const hit = drag ? null : symbolAt(pointer(), list);
    if (hit) drawLabel(hit.label, hit.x, hit.y - 22);
    drawScale(w);
  }

  /** The edge of the area, and on each side of it the words for what lies beyond. */
  function drawBorder(v: MapView, w: number, hgt: number): void {
    const { explored } = state.data!;
    const x0 = Math.min(...explored.map((r) => r.x0));
    const x1 = Math.max(...explored.map((r) => r.x1));
    const z0 = Math.min(...explored.map((r) => r.z0));
    const z1 = Math.max(...explored.map((r) => r.z1));
    const a = toPicture(v, x0, z0);
    const c = toPicture(v, x1, z1);
    g.strokeStyle = land(0.5);
    g.lineWidth = 2;
    g.setLineDash([9, 7]);
    for (const r of explored) {
      const p = toPicture(v, r.x0, r.z0);
      g.strokeRect(p.x, p.y, (r.x1 - r.x0) * zoom, (r.z1 - r.z0) * zoom);
    }
    g.setLineDash([]);
    g.font = `600 17px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = land(0.75);
    const midX = Math.min(w - 110, Math.max(110, (Math.max(0, a.x) + Math.min(w, c.x)) / 2));
    const midY = Math.min(hgt - 60, Math.max(60, (Math.max(0, a.y) + Math.min(hgt, c.y)) / 2));
    if (a.y > 34) g.fillText(BEYOND.edge, midX, Math.max(a.y / 2, a.y - 60));
    if (hgt - c.y > 110) g.fillText(BEYOND.edge, midX, c.y + 26); // above the help line
    if (a.x > 190) g.fillText(BEYOND.edge, Math.max(a.x / 2, a.x - 78), midY);
    if (w - c.x > 190) g.fillText(BEYOND.edge, Math.min((w + c.x) / 2, c.x + 78), midY);
  }

  /** The names where the player has been; picked again only when the grid or the zoom has changed. */
  function known(all: Labels): Labels {
    const version = explored()?.version ?? 0;
    if (!cover) return all;
    if (shownLabels?.from !== all || shownLabels.version !== version) {
      const { zoom } = all;
      shownLabels = { from: all, version, zoom, streets: all.streets.filter((l) => l.glyphs.every((c) => uncovered(c.x, c.z))), places: all.places.filter((l) => uncovered(l.x, l.z)) };
    }
    return shownLabels;
  }

  function drawNames(at: (p: Ground) => Point, w: number, hgt: number, { streets, places }: Labels): void {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    // all outlines first, so that no letter is cut by the outline of the next
    for (const pass of ['strokeText', 'fillText'] as const) {
      g.font = `600 ${STREET_FONT}px ${FONT}`;
      g.strokeStyle = ink(0.94);
      g.fillStyle = '#ffffff';
      g.lineWidth = 3.4;
      for (const l of streets) {
        for (const c of l.glyphs) {
          const p = at(c);
          if (p.x < -20 || p.y < -20 || p.x > w + 20 || p.y > hgt + 20) continue;
          g.save();
          g.translate(p.x, p.y);
          g.rotate(c.angle);
          g[pass](c.ch, 0, 0);
          g.restore();
        }
      }
      for (const l of places) {
        const size = l.look === 'district' ? 21 : PLACE_FONT;
        g.font = `600 ${size}px ${FONT}`;
        g.fillStyle = l.look === 'water' ? '#a8dcff' : l.look === 'green' ? '#a9dcae' : '#ffe2a3';
        const p = at(l);
        l.lines.forEach((t, i) => g[pass](t, p.x, p.y + (l.below ?? 0) + (i - (l.lines.length - 1) / 2) * size * 1.15));
      }
    }
  }

  function drawCrosshair(x: number, y: number): void {
    for (const [color, lw] of [[INK, 5], [SHEET, 2]] as const) {
      g.strokeStyle = color;
      g.lineWidth = lw;
      g.lineCap = 'butt';
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        g.moveTo(x + dx * 9, y + dy * 9);
        g.lineTo(x + dx * 21, y + dy * 21);
      }
      g.stroke();
    }
  }

  function drawLabel(text: string, x: number, y: number): void {
    g.font = `600 16px ${FONT}`;
    const tw = g.measureText(text).width;
    const lx = Math.min(width() - tw / 2 - 14, Math.max(tw / 2 + 14, x));
    g.fillStyle = ink(0.94);
    g.beginPath();
    g.roundRect(lx - tw / 2 - 10, y - 26, tw + 20, 26, 4);
    g.fill();
    g.fillStyle = SHEET;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, lx, y - 12.5);
  }

  function drawScale(w: number): void {
    const m = [20, 50, 100, 200, 500, 1000].find((n) => n * zoom >= 70) ?? 1000;
    const len = m * zoom;
    const x = w - 30 - len;
    g.fillStyle = ink(0.94);
    g.beginPath();
    g.roundRect(x - 12, 18, len + 24, 40, 4);
    g.fill();
    g.strokeStyle = g.fillStyle = SHEET;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, 44);
    g.lineTo(x, 49);
    g.lineTo(x + len, 49);
    g.lineTo(x + len, 44);
    g.stroke();
    g.font = `600 14px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(len > 130 ? `${m} m · Norden oben` : `${m} m`, x + len / 2, 32);
  }

  // ---------------------------------------------------------------- mouse and keys
  let drag: { x: number; y: number; far: boolean } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return clearWay();
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, far: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) {
      if (prompts.device === 'pad') return; // a bumped table; the pad keeps its crosshair
      mouse = { x: e.offsetX, y: e.offsetY };
      return redraw();
    }
    if (!drag.far && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; // still a click
    cx -= (e.clientX - drag.x) / zoom;
    cz -= (e.clientY - drag.y) / zoom;
    drag = { x: e.clientX, y: e.clientY, far: true };
    jumpedTo = null;
    moved();
  });
  canvas.addEventListener('pointerup', (e) => {
    const click = drag && !drag.far;
    drag = null;
    if (!click) return;
    mouse = { x: e.offsetX, y: e.offsetY };
    markAt(mouse);
  });
  canvas.addEventListener('pointercancel', () => (drag = null));
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const pixels = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomBy(Math.exp(-Math.max(-120, Math.min(120, pixels)) * 0.0025), e.offsetX, e.offsetY);
    },
    { passive: false },
  );
  window.addEventListener('resize', () => isOpen && moved());

  const PAN: Record<string, string> = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
  // before everybody else: while the map is open its keys must not reach the game
  window.addEventListener(
    'keydown',
    (e) => {
      if (!isOpen || e.metaKey || e.ctrlKey || e.altKey) return;
      e.stopImmediatePropagation();
      const pan = PAN[e.code];
      if (pan) {
        e.preventDefault();
        mouse = null;
        if (!held.size) last = performance.now();
        held.add(pan);
        redraw();
      } else if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') zoomBy(1.25);
      else if (e.key === '-' || e.code === 'NumpadSubtract') zoomBy(0.8);
      else if (e.code === 'Tab') {
        e.preventDefault();
        kind(e.shiftKey ? -1 : 1);
      } else if (e.code === 'KeyE') jump(1);
      else if (e.code === 'KeyQ') jump(-1);
      else if (e.repeat) return;
      else if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        markAt(pointer());
      } else if (e.code === 'KeyJ') {
        if (jumping || isOn('mapJump')) jumpTo(pointer()); // a tool, see the switch mapJump
      }
      else if (e.code === 'Backspace' || e.code === 'Delete') clearWay();
      else if (e.code === 'KeyM' || e.code === 'Escape') onClose();
    },
    { capture: true },
  );
  window.addEventListener('keyup', (e) => PAN[e.code] && held.delete(PAN[e.code]!));
  window.addEventListener('blur', () => held.clear());

  return {
    el,
    radar,
    get isOpen() {
      return isOpen;
    },
    open(jump = false) {
      if (isOpen) return;
      isOpen = true;
      jumping = jump;
      drawHelp();
      show(el, true);
      show(note, false);
      zoom = START_ZOOM;
      mouse = null;
      jumpedTo = null;
      if (state.me) {
        cx = state.me.x;
        cz = state.me.z;
      }
      changed();
      moved();
    },
    close() {
      isOpen = false;
      held.clear();
      drag = null;
      show(el, false);
    },
    pan(right, down) {
      if (!right && !down) return;
      cx += right / zoom;
      cz += down / zoom;
      mouse = null;
      jumpedTo = null;
      moved();
    },
    zoomBy: (factor) => zoomBy(factor),
    kind,
    jump,
    mark: () => {
      mouse = null;
      markAt(pointer());
    },
    jumpHere: () => {
      // the map's own jump is a tool (switch mapJump); opened to pick a place (a cheat) it always jumps
      if (!jumping && !isOn('mapJump')) return;
      mouse = null;
      jumpTo(pointer());
    },
    debugState: () => ({
      open: isOpen,
      jumping,
      cx,
      cz,
      zoom,
      /** Script milliseconds of the last picture. */
      drawMs,
      legend: shownKinds,
      selected,
      waypoint: state.waypoint,
      /** The drawn route to the way-point: metres and corner points. */
      way: state.way && { length: state.way.length, left: state.way.left(), points: state.way.points.length },
      routes: state.routes().map((r) => r.id),
      course: state.course?.length ?? 0,
      marks: state.marks().map((m) => ({ id: m.id, kind: m.kind })),
      radar: radar.debugState(),
    }),
  };
}

function starPicture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 48;
  drawStar(c.getContext('2d')!, 24 - 48 * 0.36, 24 + 48 * 0.36, 48);
  return c;
}

function legendPicture(k: LegendKind): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const size = 24;
  c.width = c.height = size * 2;
  const g = c.getContext('2d')!;
  if (k === 'me') drawPlayer(g, size, size, 0, 38);
  else g.drawImage(sprite(k, size, 2), 0, 0);
  return c;
}
