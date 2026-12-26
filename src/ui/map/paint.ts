// The ground of both maps: dark land in the tone of ../look.ts, water, green, blocks, streets as light bands. Painted from
// `MapData` into off-screen pictures, never per frame. Features are sorted into squares of 500 m,
// so that painting a part of a large area touches only that part.
import type { Bounds } from '../../core/types';
import type { AreaLook, MapData, Tier } from './data';

const CELL = 500;
/** Metres a house may reach out of its square. */
const LONGEST = 250;
const LAND = '#1b2f35';
const HATCH_LAND = '#0f2025';
const HATCH_LINE = '#1d343a';
const WATER = '#2c78b8';
const AREA: Record<AreaLook, string> = { built: '#20363c', park: '#3a6549', grass: '#437350', forest: '#2f5941', paved: '#31484e', sport: '#4c7859' };
const BLOCK = '#0f1d21';
const BLOCK_EDGE = '#2a4147';
const RAIL = '#0b1417';
const RAIL_TIES = '#8792a0';

interface Band {
  fill: string;
  edge: string;
  /** Narrowest width on the picture, pixels, so that streets stay visible from far away. */
  min: number;
}
/** Bottom to top. */
const BANDS: [Tier, Band][] = [
  ['path', { fill: '#66717f', edge: '#1b212a', min: 1 }],
  ['small', { fill: '#98a3b1', edge: '#171c24', min: 1.8 }],
  ['minor', { fill: '#c6ced8', edge: '#12171e', min: 3 }],
  ['major', { fill: '#f0e2b6', edge: '#12171e', min: 5 }],
];

class Cell {
  /** Extent of everything in it: a long line may reach out of its square. */
  x0 = Infinity;
  x1 = -Infinity;
  z0 = Infinity;
  z1 = -Infinity;
  /** One path each: two parks that overlap must not cut holes into each other. */
  areas = new Map<AreaLook, Path2D[]>();
  water: Path2D[] = [];
  streams: { path: Path2D; width: number }[] = [];
  /** By tier and width in metres. */
  ground = new Map<Tier, Map<number, Path2D>>();
  bridges = new Map<Tier, Map<number, Path2D>>();
  tunnels = new Map<number, Path2D>();
  rails = new Path2D();
  blocks = new Path2D();

  /** What lies in it, until it is painted for the first time: the shapes of a whole city would hold up the start. */
  raw: Pick<MapData, 'areas' | 'water' | 'streets' | 'tunnels' | 'rails' | 'blocks'> = { areas: [], water: [], streets: [], tunnels: [], rails: [], blocks: [] };

  /** Houses that are read when they are painted for the first time. */
  later: (() => (readonly number[])[]) | null = null;

  shape(simple: boolean): void {
    if (this.later && !simple) {
      // from here on the square reaches no further than its houses
      this.x0 = this.z0 = Infinity;
      this.x1 = this.z1 = -Infinity;
      for (const b of this.later()) {
        this.grow(b);
        outline(this.blocks, b);
      }
      this.later = null;
    }
    const { areas, water, streets, tunnels, rails, blocks } = this.raw;
    this.raw = { areas: [], water: [], streets: [], tunnels: [], rails: [], blocks: [] };
    const get = <K, V>(m: Map<K, V>, k: K, make: () => V): V => m.get(k) ?? (m.set(k, make()), m.get(k)!);
    const surface = (rings: readonly (readonly number[])[]): Path2D => {
      const path = new Path2D();
      for (const r of rings) trace(path, r, true);
      return path;
    };
    for (const a of areas) get(this.areas, a.look, () => []).push(surface(a.rings));
    for (const w of water) {
      if (w.rings) this.water.push(surface(w.rings));
      if (w.line) {
        const path = new Path2D();
        trace(path, w.line, false);
        this.streams.push({ path, width: w.width ?? 2 });
      }
    }
    for (const s of streets) trace(get(get(s.bridge ? this.bridges : this.ground, s.tier, () => new Map<number, Path2D>()), s.width, () => new Path2D()), s.line, false);
    for (const s of tunnels) trace(get(this.tunnels, s.width, () => new Path2D()), s.line, false);
    for (const r of rails) trace(this.rails, r, false);
    for (const b of blocks) outline(this.blocks, b);
  }

  grow(l: readonly number[]): void {
    for (let i = 0; i + 1 < l.length; i += 2) {
      this.x0 = Math.min(this.x0, l[i]!);
      this.x1 = Math.max(this.x1, l[i]!);
      this.z0 = Math.min(this.z0, l[i + 1]!);
      this.z1 = Math.max(this.z1, l[i + 1]!);
    }
  }
}

export interface PaintOptions {
  /** Without buildings, streets wider: the radar. */
  simple?: boolean;
  /** Without footpaths and driveways: seen from far they are only speckles. */
  main?: boolean;
  /** Leaves out what lies in squares for which this is false. */
  lit?: (part: Bounds) => boolean;
}

export class Painter {
  private cells = new Map<string, Cell>();
  private hatch: CanvasPattern | null = null;

  constructor(private data: MapData) {
    const cell = (l: readonly number[]): Cell => {
      const key = `${Math.floor(l[0]! / CELL)} ${Math.floor(l[1]! / CELL)}`;
      let c = this.cells.get(key);
      if (!c) this.cells.set(key, (c = new Cell()));
      c.grow(l);
      return c;
    };
    for (const a of data.areas) if (a.rings[0]?.length) cell(a.rings[0]).raw.areas.push(a);
    for (const w of data.water) {
      if (w.rings?.[0]?.length) cell(w.rings[0]).raw.water.push({ rings: w.rings, line: undefined });
      if (w.line?.length) cell(w.line).raw.water.push({ ...w, rings: undefined });
    }
    for (const r of data.streets) if (r.line.length) cell(r.line).raw.streets.push(r);
    for (const r of data.tunnels) if (r.line.length) cell(r.line).raw.tunnels.push(r);
    for (const r of data.rails) if (r.length) cell(r).raw.rails.push(r);
    for (const b of data.blocks) if (b.length) cell(b).raw.blocks.push(b);
    for (const { square: q, blocks } of data.later) {
      const c = new Cell();
      c.grow([q.x0 - LONGEST, q.z0 - LONGEST, q.x1 + LONGEST, q.z1 + LONGEST]);
      c.later = blocks;
      this.cells.set(`houses ${q.x0} ${q.z0}`, c);
    }
  }

  /** Diagonal lines for land nobody can go to yet; `c` in picture pixels. */
  paintHatch(c: CanvasRenderingContext2D, w: number, h: number, shiftX = 0, shiftY = 0): void {
    this.hatch ??= c.createPattern(hatchPicture(), 'repeat');
    const wrap = (v: number): number => ((v % HATCH) + HATCH) % HATCH;
    c.save();
    c.translate(wrap(shiftX) - HATCH, wrap(shiftY) - HATCH);
    c.fillStyle = this.hatch!;
    c.fillRect(0, 0, w + 2 * HATCH, h + 2 * HATCH);
    c.restore();
  }

  /** Paints the part `view` of the world; `c` is set up in world metres, `scale` = CSS pixels per metre. */
  paint(c: CanvasRenderingContext2D, scale: number, view: Bounds, { simple = false, main = false, lit }: PaintOptions = {}): void {
    const b = this.data.bounds;
    const cells = [...this.cells.values()].filter((k) => k.x1 > view.x0 - 20 && k.x0 < view.x1 + 20 && k.z1 > view.z0 - 20 && k.z0 < view.z1 + 20 && (!lit || lit(k)));
    for (const k of cells) k.shape(simple);
    const px = 1 / scale;
    c.save();
    c.beginPath();
    c.rect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    c.clip();
    c.lineJoin = c.lineCap = 'round';
    c.fillStyle = LAND;
    c.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    const fill = (paths: Path2D[] | undefined, color: string): void => {
      c.fillStyle = c.strokeStyle = color;
      c.lineWidth = 0.4; // closes the hairline where an area was cut at a tile border
      for (const path of paths ?? []) {
        c.fill(path, 'evenodd');
        c.stroke(path);
      }
    };
    const line = (path: Path2D, color: string, width: number): void => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke(path);
    };
    for (const look of Object.keys(AREA) as AreaLook[]) if (!simple || look !== 'built') for (const k of cells) fill(k.areas.get(look), AREA[look]);
    for (const k of cells) for (const s of k.streams) line(s.path, WATER, Math.max(s.width, 1.5 * px));
    for (const k of cells) fill(k.water, WATER);
    const streets = (which: 'ground' | 'bridges'): void => {
      const wide = simple ? 1.25 : 1;
      for (const [tier, band] of BANDS) {
        if (main && (tier === 'path' || tier === 'small')) continue;
        const width = (metres: number): number => Math.max((tier === 'path' ? Math.min(metres, 2) : metres) * wide, band.min * (simple ? 1.6 : 1) * px);
        for (const k of cells) for (const [w, p] of k[which].get(tier) ?? []) line(p, band.edge, width(w) + (tier === 'path' ? 1 : 2) * Math.max(0.5, 0.9 * px));
        for (const k of cells) for (const [w, p] of k[which].get(tier) ?? []) line(p, band.fill, width(w));
      }
    };
    streets('ground');
    this.paintTunnels(c, cells, px, simple ? 1.25 : 1, false);
    for (const k of cells) line(k.rails, RAIL, Math.max(2.2, 2.4 * px));
    c.lineCap = 'butt';
    c.setLineDash([5, 5]);
    for (const k of cells) line(k.rails, RAIL_TIES, Math.max(1.1, 1.2 * px));
    c.setLineDash([]);
    c.lineCap = 'round';
    if (!simple) {
      for (const k of cells) {
        c.fillStyle = BLOCK;
        c.fill(k.blocks, 'nonzero');
        line(k.blocks, BLOCK_EDGE, Math.max(0.25, 0.7 * px));
      }
    }
    c.lineCap = 'butt';
    streets('bridges');
    this.dimUnexplored(c);
    c.restore();
  }

  /** The roads under the ground: dashed from above; in full for somebody who is down there, over a darkened picture. */
  private paintTunnels(c: CanvasRenderingContext2D, cells: readonly Cell[], px: number, wide: number, inside: boolean): void {
    c.save();
    c.lineCap = inside ? 'round' : 'butt';
    const passes = inside ? ([['#0a0d12', 3], ['#c6ced8', 0]] as const) : ([['#8f9bab', 0]] as const);
    for (const [color, edge] of passes) {
      c.strokeStyle = color;
      if (!inside) c.setLineDash([Math.max(7, 5 * px), Math.max(6, 4 * px)]);
      for (const k of cells) for (const [w, path] of k.tunnels) {
        c.lineWidth = (inside ? Math.max(w * wide, 5 * px) : Math.max(w * 0.6, 1.8 * px)) + edge * px;
        c.stroke(path);
      }
    }
    c.restore();
  }

  /** The tunnels in `view` for somebody who is in one; `c` is set up in world metres, `px` = metres of a pixel. */
  paintInside(c: CanvasRenderingContext2D, px: number, view: Bounds): void {
    const cells = [...this.cells.values()].filter((k) => k.x1 > view.x0 && k.x0 < view.x1 && k.z1 > view.z0 && k.z0 < view.z1);
    for (const k of cells) k.shape(true);
    this.paintTunnels(c, cells, px, 1.25, true);
  }

  /** Drawn, but not built yet: under a dark veil with hatching. */
  private dimUnexplored(c: CanvasRenderingContext2D): void {
    const { bounds: b, explored } = this.data;
    const area = (r: Bounds): number => (r.x1 - r.x0) * (r.z1 - r.z0);
    if (explored.reduce((sum, r) => sum + area(r), 0) >= area(b) - 1) return;
    c.beginPath();
    for (const r of [b, ...explored]) c.rect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0);
    c.clip('evenodd');
    c.globalAlpha = 0.72;
    const m = c.getTransform();
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.paintHatch(c, c.canvas.width, c.canvas.height, m.e, m.f);
    c.globalAlpha = 1;
  }
}

const HATCH = 18;
function hatchPicture(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = HATCH;
  const g = c.getContext('2d')!;
  g.fillStyle = HATCH_LAND;
  g.fillRect(0, 0, HATCH, HATCH);
  g.strokeStyle = HATCH_LINE;
  g.lineWidth = 4;
  g.beginPath();
  for (const o of [-HATCH, 0, HATCH]) {
    g.moveTo(o - 4, HATCH + 4);
    g.lineTo(o + HATCH + 4, -4);
  }
  g.stroke();
  return c;
}

/** A closed ring. `closePath` takes many times as long as one more line, and a city has hundreds of thousands. */
function outline(path: Path2D, l: readonly number[]): void {
  trace(path, l, false);
  if (l.length) path.lineTo(l[0]!, l[1]!);
}

function trace(path: Path2D, l: readonly number[], closed: boolean): void {
  for (let i = 0; i + 1 < l.length; i += 2) {
    if (i) path.lineTo(l[i]!, l[i + 1]!);
    else path.moveTo(l[i]!, l[i + 1]!);
  }
  if (closed) path.closePath();
}
