// Fences, walls, guard rails, railings and gates (docs/contracts/world.md, `barriers/`). Behind the
// switch `barriers`; hedges by rule go to the vegetation, bollards stay with the street furniture.
import type { BarrierLine, GroundAt, Manifest, MapPoint } from '../../core/types';
import { type BarrierFile, type BarrierPlan, handOver, planBarriers } from './plan';

import type { BarrierLayer } from './layer';

export type { BarrierLayer };

export class Barriers {
  private constructor(
    private files: Map<string, BarrierFile>,
    private plans = new Map<string, BarrierPlan>(),
  ) {}

  static async load(base: string, manifest: Manifest): Promise<Barriers | null> {
    const entry = manifest.barriers;
    if (!entry) return null;
    const here = entry.tiles.filter((id) => manifest.tiles.some((t) => t.id === id));
    const files = await Promise.all(
      here.map(async (id) => {
        const r = await fetch(`${base}/${entry.path}/${id}.json`);
        if (!r.ok) throw new Error(`barriers of ${id}: ${r.status}`);
        return [id, (await r.json()) as BarrierFile] as const;
      }),
    );
    return new Barriers(new Map(files));
  }

  /** The tile's lists without what this module draws itself, and with its hedges. */
  take<T extends { id: string; barriers: BarrierLine[]; points: MapPoint[] }>(layer: T): T {
    const f = this.files.get(layer.id);
    return f ? handOver(layer, f) : layer;
  }

  plan(id: string, groundAt: GroundAt): BarrierPlan | null {
    const f = this.files.get(id);
    if (!f) return null;
    const plan = planBarriers(f, groundAt);
    this.plans.set(id, plan);
    return plan;
  }

  /** The picture of everything planned so far. */
  draw(textures: string, anisotropy: number): Promise<BarrierLayer> {
    return drawBarriers([...this.plans.values()], textures, anisotropy);
  }
}

/** The picture of what was planned; loading by distance plans and draws tile by tile (tiles/things.ts). */
export async function drawBarriers(plans: BarrierPlan[], textures: string, anisotropy: number): Promise<BarrierLayer> {
  const { BarrierLayer } = await import('./layer');
  return BarrierLayer.create(plans, textures, anisotropy);
}
