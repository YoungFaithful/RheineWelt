// Fences, walls, guard rails, railings and gates (docs/contracts/world.md, `barriers/`). Behind the
// switch `barriers`; hedges by rule go to the vegetation, bollards stay with the street furniture.
import { isStand } from '../stops';
import type { BarrierLine, GroundAt, Manifest, MapPoint } from '../../core/types';
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import { warmLater } from '../../core/warm';
import { nowhere } from '../weather/warm';
import { type BarrierFile, type BarrierPlan, handOver, inUse, planBarriers, withoutLoneGates } from './plan';
import type { BarrierLayer } from './layer';

export type { BarrierLayer };

// Walls and noise barriers are coloured copies that cast shadows: where the start has none, the first tile with one would bring their
// shader. Here and not in `load`, which a world that comes tile by tile does not call.
if (isOn('barriers')) warmLater('barriers', () => {
  const mesh = new THREE.InstancedMesh(nowhere({ normal: 3, color: 3 }), new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true }), 1);
  mesh.setColorAt(0, new THREE.Color());
  mesh.userData.shadow = 'both';
  return mesh;
});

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
        return [id, inUse(id, (await r.json()) as BarrierFile)] as const;
      }),
    );
    return new Barriers(new Map(files));
  }

  /** The tile's lists without what this module draws itself, and with its hedges. */
  take<T extends { id: string; barriers: BarrierLine[]; points: MapPoint[] }>(layer: T): T {
    const f = this.files.get(layer.id);
    return f ? handOver(layer, f) : layer;
  }

  /** `left`: what is left of the tile's hedges by rule. */
  plan(id: string, groundAt: GroundAt, left?: readonly (readonly number[])[]): BarrierPlan | null {
    const f = this.files.get(id);
    if (!f) return null;
    const plan = planBarriers(left ? withoutLoneGates(f, left) : f, groundAt, undefined, isStand);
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
