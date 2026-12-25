// Names on the full-screen map: street names bent along their streets, place names flat. Which
// ones fit is decided per zoom, independent of the panning, so nothing jumps while moving.
import type { MapPlace, MapStreet } from './data';

export const FONT = 'system-ui, sans-serif';
export const STREET_FONT = 12.5;
export const PLACE_FONT = 13.5;
const SAME_NAME = 420; // pixels between two labels of one street

/** A road name bent along its road: letters with position (world metres) and angle. */
export interface StreetLabel {
  glyphs: { ch: string; x: number; z: number; angle: number }[];
}
export interface PlaceLabel extends MapPlace {
  lines: string[];
}
export interface Street {
  name: string;
  rank: number;
  length: number;
  pts: [number, number][];
}
export interface Labels {
  zoom: number;
  streets: StreetLabel[];
  places: PlaceLabel[];
}

/** Joins the pieces of every named street to lines as long as possible. */
export function joinStreets(roads: readonly MapStreet[]): Street[] {
  const byName = new Map<string, MapStreet[]>();
  const hasStreet = new Set(roads.filter((r) => r.tier !== 'path').map((r) => r.name));
  for (const r of roads) {
    if (!r.name) continue;
    // a named pavement beside its street would write the name twice
    if (r.tier === 'path' && hasStreet.has(r.name)) continue;
    if (!byName.has(r.name)) byName.set(r.name, []);
    byName.get(r.name)!.push(r);
  }
  const out: Street[] = [];
  for (const [name, list] of byName) {
    const open = list.map((r) => {
      const pts: [number, number][] = [];
      for (let i = 0; i + 1 < r.line.length; i += 2) pts.push([r.line[i]!, r.line[i + 1]!]);
      return { pts, rank: r.rank };
    });
    while (open.length) {
      const { pts, rank } = open.pop()!;
      for (;;) {
        // the straightest continuation at either end
        let best: { i: number; atEnd: boolean; next: [number, number][]; turn: number } | null = null;
        for (const atEnd of [true, false]) {
          const line = atEnd ? pts : [...pts].reverse();
          const [p, q] = [line[line.length - 2]!, line[line.length - 1]!];
          open.forEach((o, i) => {
            for (const cand of [o.pts, [...o.pts].reverse()]) {
              if (Math.hypot(cand[0]![0] - q[0], cand[0]![1] - q[1]) > 0.15) continue;
              const turn = Math.abs(turnBetween(p, q, cand[1]!));
              if (turn < 1 && (!best || turn < best.turn)) best = { i, atEnd, next: cand, turn };
            }
          });
        }
        const b = best as { i: number; atEnd: boolean; next: [number, number][] } | null;
        if (!b) break;
        open.splice(b.i, 1);
        if (b.atEnd) pts.push(...b.next.slice(1));
        else pts.unshift(...b.next.slice(1).reverse());
      }
      let length = 0;
      for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
      out.push({ name, rank, length, pts });
    }
  }
  return out.sort((a, b) => a.rank - b.rank || b.length - a.length);
}

function turnBetween(a: [number, number], b: [number, number], c: [number, number]): number {
  const d = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
  return Math.atan2(Math.sin(d), Math.cos(d));
}

export function wrapPlaces(places: readonly MapPlace[]): PlaceLabel[] {
  return places.map((p) => ({ ...p, lines: twoLines(p.name) }));
}

function twoLines(text: string): string[] {
  const i = text.indexOf(' ', Math.floor(text.length / 3));
  return text.length > 15 && i > 0 ? [text.slice(0, i), text.slice(i + 1)] : [text];
}

const ROW = 1 << 20;
/** The square of 32 pixels a circle lies in, as one number. */
const squareOf = (a: { x: number; y: number }): number => Math.floor(a.x / 32) * ROW + Math.floor(a.y / 32);

/** Circles that are taken, sorted into squares so that a whole city stays quick. */
class Taken {
  private cells = new Map<number, { x: number; y: number; r: number }[]>();

  free(list: { x: number; y: number; r: number }[]): boolean {
    return list.every((a) => {
      const at = squareOf(a);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const cell = this.cells.get(at + i * ROW + j);
          if (cell?.some((b) => Math.hypot(a.x - b.x, a.y - b.y) <= a.r + b.r)) return false;
        }
      }
      return true;
    });
  }

  add(list: { x: number; y: number; r: number }[]): void {
    for (const a of list) {
      const key = squareOf(a);
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key)!.push(a);
    }
  }
}

/** Width in pixels up to the end of each letter; the font never changes. */
const widths = new Map<string, number[]>();
function endsOf(g: CanvasRenderingContext2D, s: Street): number[] {
  let ends = widths.get(s.name);
  if (!ends) widths.set(s.name, (ends = [...s.name].map((_, i) => g.measureText(s.name.slice(0, i + 1)).width)));
  return ends;
}

/** Metres along the line up to each of its points. */
const lengths = new WeakMap<Street, number[]>();
function alongOf(s: Street): number[] {
  let along = lengths.get(s);
  if (!along) {
    along = [0];
    for (let i = 1; i < s.pts.length; i++) along.push(along[i - 1]! + Math.hypot(s.pts[i]![0] - s.pts[i - 1]![0], s.pts[i]![1] - s.pts[i - 1]![1]));
    lengths.set(s, along);
  }
  return along;
}

/** Chooses which names fit at this zoom without covering each other. */
export function layoutLabels(g: CanvasRenderingContext2D, zoom: number, places: PlaceLabel[], streets: Street[]): Labels {
  const taken = new Taken(); // pixels, origin = world origin

  const shownPlaces: PlaceLabel[] = [];
  g.font = `700 ${PLACE_FONT}px ${FONT}`;
  for (const p of places) {
    if (zoom < p.zoom) continue;
    const spots = p.lines.flatMap((text, i) => {
      const w = g.measureText(text).width;
      const y = p.z * zoom + (p.below ?? 0) + (i - (p.lines.length - 1) / 2) * PLACE_FONT * 1.15;
      const n = Math.max(1, Math.ceil(w / 14));
      return Array.from({ length: n }, (_, k) => ({ x: p.x * zoom - w / 2 + (w * (k + 0.5)) / n, y, r: 9 }));
    });
    if (!taken.free(spots)) continue;
    taken.add(spots);
    shownPlaces.push(p);
  }

  g.font = `600 ${STREET_FONT}px ${FONT}`;
  const shown: StreetLabel[] = [];
  const middles = new Map<string, { x: number; y: number }[]>();
  for (const s of streets) {
    const ends = endsOf(g, s);
    const w = ends[ends.length - 1]!;
    if (s.length * zoom < w + 8) continue;
    const along = alongOf(s);
    const total = s.length * zoom;
    // the place on the picture, `d` pixels along the line
    const point = (d: number): { x: number; y: number } => {
      const m = d / zoom;
      let i = 0;
      while (i + 2 < along.length && along[i + 1]! < m) i++;
      const [a, b] = [s.pts[i]!, s.pts[i + 1]!];
      const t = (m - along[i]!) / (along[i + 1]! - along[i]! || 1);
      return { x: (a[0] + (b[0] - a[0]) * t) * zoom, y: (a[1] + (b[1] - a[1]) * t) * zoom };
    };
    const same = middles.get(s.name) ?? [];
    middles.set(s.name, same);
    const chars = [...s.name];
    const middle = total / 2;
    const step = Math.max(12, w / 6);
    for (let k = 0; ; k++) {
      // from the middle outwards
      const centre = middle + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step;
      if (Math.abs(centre - middle) > (total - w) / 2) break;
      const m = point(centre);
      if (same.some((o) => Math.hypot(o.x - m.x, o.y - m.y) < SAME_NAME)) continue;
      const from = point(centre - w / 2);
      const to = point(centre + w / 2);
      const flip = Math.abs(to.x - from.x) > 2 ? to.x < from.x : to.y > from.y; // read from the left, steep ones upwards
      const glyphs = chars.map((ch, i) => {
        const a = i ? ends[i - 1]! : 0;
        const b = ends[i]!;
        const pos = (o: number): { x: number; y: number } => point(centre + (flip ? w / 2 - o : o - w / 2));
        const p0 = pos(a - 2);
        const p1 = pos(b + 2);
        const p = pos((a + b) / 2);
        return { ch, x: p.x, y: p.y, angle: Math.atan2(p1.y - p0.y, p1.x - p0.x) };
      });
      const bend = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      const base = Math.atan2(flip ? from.y - to.y : to.y - from.y, flip ? from.x - to.x : to.x - from.x);
      if (glyphs.some((c, i) => bend(c.angle, base) > 0.7 || (i > 0 && bend(c.angle, glyphs[i - 1]!.angle) > 0.4))) continue;
      const spots = glyphs.map((c) => ({ x: c.x, y: c.y, r: 7.5 }));
      if (!taken.free(spots)) continue;
      taken.add(spots);
      same.push(m);
      shown.push({ glyphs: glyphs.map((c) => ({ ch: c.ch, x: c.x / zoom, z: c.y / zoom, angle: c.angle })) });
    }
  }
  return { zoom, streets: shown, places: shownPlaces };
}
