// What lies over the big map where the player has not been (switch `mapFog`): dim ground with the city's
// outline and the Rhine. One small picture of the whole world, painted again only when the grid of
// src/core/explored.ts has changed and the map is looked at; per frame it is drawn once.
import { CELL, type Explored } from '../../core/explored';
import type { Bounds } from '../../core/types';
import { shapeOf, type DistrictData } from '../district/lookup';

const LAND = '#0c2329';
const CITY = '#13323a';
const RHINE = '#1f4a63';
/** Longest side of the picture. */
const SIDE = 1500;

export class Cover {
  private picture = document.createElement('canvas');
  private alpha = document.createElement('canvas');
  private city: Path2D[] = [];
  private rhine: Path2D[] = [];
  private painted = -1;

  /** `onReady`: the outlines have come. */
  constructor(
    private bounds: Bounds,
    onReady: () => void,
  ) {
    void import('@region/content/districts.json').then((m) => {
      const data = m.default as unknown as DistrictData;
      this.city = data.districts.map(pathOf);
      this.rhine = data.waters.map(pathOf);
      this.painted = -1;
      onReady();
    }, (e: unknown) => console.warn('map: no outlines,', e));
  }

  /** The picture for `bounds`. */
  get(grid: Explored): HTMLCanvasElement {
    if (this.painted === grid.version) return this.picture;
    this.painted = grid.version;
    const b = this.bounds;
    const scale = SIDE / Math.max(b.x1 - b.x0, b.z1 - b.z0);
    const { picture } = this;
    picture.width = Math.round((b.x1 - b.x0) * scale);
    picture.height = Math.round((b.z1 - b.z0) * scale);
    const g = picture.getContext('2d')!;
    g.fillStyle = LAND;
    g.fillRect(0, 0, picture.width, picture.height);
    g.setTransform(scale, 0, 0, scale, -b.x0 * scale, -b.z0 * scale);
    g.lineWidth = 12; // closes the hairlines between the districts
    for (const [paths, color] of [[this.city, CITY], [this.rhine, RHINE]] as const) {
      g.fillStyle = g.strokeStyle = color;
      for (const p of paths) {
        g.fill(p, 'evenodd');
        g.stroke(p);
      }
    }
    // the uncovered cells are taken out; stretched from one pixel per cell, their edge is soft
    g.globalCompositeOperation = 'destination-out';
    g.imageSmoothingQuality = 'high';
    this.paintAlpha(grid);
    g.drawImage(this.alpha, grid.x * CELL, grid.z * CELL, grid.w * CELL, grid.h * CELL);
    return picture;
  }

  /** Paints `alpha`, one pixel per cell, evened out over the neighbours. */
  private paintAlpha(grid: Explored): void {
    const { w, h } = grid;
    this.alpha.width = w;
    this.alpha.height = h;
    const g = this.alpha.getContext('2d')!;
    const image = g.createImageData(w, h);
    const clamp = (v: number, n: number): number => Math.min(n - 1, Math.max(0, v));
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        let sum = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (grid.cell(clamp(i + di, w), clamp(j + dj, h))) sum += (2 - Math.abs(di)) * (2 - Math.abs(dj));
        image.data[(j * w + i) * 4 + 3] = (sum / 16) * 255;
      }
    }
    g.putImageData(image, 0, 0);
  }
}

function pathOf(a: Parameters<typeof shapeOf>[0]): Path2D {
  const path = new Path2D();
  for (const r of shapeOf(a).rings) {
    for (let i = 0; i < r.length; i += 2) path[i ? 'lineTo' : 'moveTo'](r[i]!, r[i + 1]!);
    path.closePath();
  }
  return path;
}
