// Ground laid over a tile's aerial picture and class map while the worker unpacks them: an open yard in one calm tone instead
// of the shadows and patches of the day the picture was taken. The outlines are those of the tile's own map data, what to lay
// where is content of the region (content/ground/paint.json). Picture, class map and grass colours all come from the painted ones.
import { SURFACE_CLASSES, type SurfaceClass } from '../surfaces';

export interface GroundPaint {
  /** Id of an area in the tile's data.json, or an outline [x, z, ...] of its own. */
  area?: string;
  ring?: number[];
  /** Only where the class map says so already: a yard whose edge towards the lawn is right. */
  on?: SurfaceClass;
  class: SurfaceClass;
  /** Linear 0..1. */
  colour: [number, number, number];
}
type Canvas2D = OffscreenCanvasRenderingContext2D;
interface Area {
  id: string;
  rings: number[][];
}

const TILE = 500;
/** Slow light and dark patches, as a share, so that a yard is not one flat tone. */
const UNEVEN = 0.09;

const hash = (x: number, y: number): number => {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
};
/** 0..1, even steps between the points of a grid of whole numbers. */
export function patches(x: number, y: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = (x - i) ** 2 * (3 - 2 * (x - i));
  const v = (y - j) ** 2 * (3 - 2 * (y - j));
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
const srgb = (v: number): number => Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/** The tile's corner from its name, "column_row". */
const cornerOf = (id: string): [number, number] => id.split('_').map((v) => Number(v) * TILE) as [number, number];

function outline(area: Area, [x0, z0]: [number, number], perMetre: number): Path2D {
  const p = new Path2D();
  for (const r of area.rings) {
    for (let k = 0; k + 1 < r.length; k += 2) p[k ? 'lineTo' : 'moveTo']((r[k]! - x0) * perMetre, (r[k + 1]! - z0) * perMetre);
    p.closePath();
  }
  return p;
}

/** Both pictures upright (first row north). `room` gives an empty canvas of that size. */
export function layGround(paint: GroundPaint[], tile: string, areas: Area[], photo: Canvas2D, classes: Canvas2D | null, room: (n: number) => Canvas2D): void {
  const at = cornerOf(tile);
  for (const p of paint) {
    // the border of a tile may cut an area into pieces of the same name
    const area: Area = { id: p.area ?? '', rings: p.ring ? [p.ring] : areas.filter((a) => a.id === p.area).flatMap((a) => a.rings) };
    if (!area.rings.length) continue;
    const n = photo.canvas.width;
    const only = p.on && classes ? classes.getImageData(0, 0, classes.canvas.width, classes.canvas.width).data : null;
    const side = classes?.canvas.width ?? 0;
    const ask = p.on ? SURFACE_CLASSES.indexOf(p.on) : 0;
    const mask = room(n);
    mask.fill(outline(area, at, n / TILE), 'evenodd');
    const cover = mask.getImageData(0, 0, n, n).data;
    const pixels = photo.getImageData(0, 0, n, n);
    const d = pixels.data;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const o = (j * n + i) * 4;
        const a = cover[o + 3]! / 255;
        if (!a || (only && only[(Math.floor((j * side) / n) * side + Math.floor((i * side) / n)) * 4] !== ask)) continue;
        const x = at[0] + (i * TILE) / n;
        const z = at[1] + (j * TILE) / n;
        const k = 1 + UNEVEN * (patches(x / 7, z / 7) + 0.6 * patches(x / 1.7, z / 1.7) - 0.8) * 2;
        for (let c = 0; c < 3; c++) d[o + c] = d[o + c]! * (1 - a) + srgb(p.colour[c]! * k) * a;
      }
    }
    photo.putImageData(pixels, 0, 0);
    if (!classes || p.on) continue;
    // the grey value is the class: no half-covered pixels
    const m = classes.canvas.width;
    const own = room(m);
    own.fill(outline(area, at, m / TILE), 'evenodd');
    const inside = own.getImageData(0, 0, m, m).data;
    const map = classes.getImageData(0, 0, m, m);
    const value = SURFACE_CLASSES.indexOf(p.class);
    const building = SURFACE_CLASSES.indexOf('building');
    const water = SURFACE_CLASSES.indexOf('water');
    for (let o = 0; o < inside.length; o += 4) {
      const is = map.data[o]!;
      if (inside[o + 3]! > 127 && is !== building && is !== water) map.data[o] = map.data[o + 1] = map.data[o + 2] = value;
    }
    classes.putImageData(map, 0, 0);
  }
}
