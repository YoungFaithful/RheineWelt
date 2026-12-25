// No signal, sign post or lamp of the street kit stands inside a carriageway: a small made-up street, so that it
// is plain what is lane, what is kerb and where the drawing has a hole.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { KerbLine, PointObject, RoadLine } from '../../src/core/types';
import type { StreetCatalogue } from '../../src/world/dressing/catalogue';
import { placeKit } from '../../src/world/dressing/place-kit';
import { Site, type SiteTile } from '../../src/world/dressing/site';
import { Surface, SurfaceMap } from '../../src/world/dressing/surface-map';

const kit = JSON.parse(readFileSync(join(import.meta.dirname, '../../public/models/street/street.json'), 'utf8')) as StreetCatalogue;

/** Streets as `roads.glb` has them: flat rectangles [kind, x0, z0, x1, z1]. */
type Piece = [kind: string, x0: number, z0: number, x1: number, z1: number];
function glb(pieces: Piece[]): ArrayBuffer {
  const at = pieces.map(([, x0, z0, x1, z1]) => [x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z0, x1, 0, z1, x0, 0, z1]);
  const json = {
    nodes: pieces.map(([kind], mesh) => ({ mesh, name: kind, extras: { kind } })),
    meshes: pieces.map((_, i) => ({ primitives: [{ attributes: { POSITION: i } }] })),
    accessors: pieces.map((_, bufferView) => ({ bufferView, componentType: 5126, count: 6 })),
    bufferViews: pieces.map((_, i) => ({ byteOffset: i * 72, byteLength: 72 })),
  };
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const out = new ArrayBuffer(28 + text.length + pieces.length * 72);
  new DataView(out).setUint32(12, text.length, true);
  new Uint8Array(out, 20, text.length).set(new TextEncoder().encode(text));
  new Float32Array(out, 28 + text.length).set(at.flat());
  return out;
}

const road = (more: Partial<RoadLine> = {}): RoadLine => ({ id: 'w1', class: 'secondary', width: 8, line: [0, 50, 100, 50], oneway: true, ...more }) as RoadLine;
/** A kerb line with the pavement on its right-hand side, looking along it. */
const kerb = (line: number[]): KerbLine => ({ id: 'k', part: 0, road: 'w1', class: 'secondary', behind: 'pavement', line, depth: line.filter((_, i) => i % 2 === 0).map(() => 3), top: [], drops: [] }) as unknown as KerbLine;
const signal = (x: number, z: number): PointObject => ({ id: 's', kind: 'traffic_signal', x, z }) as PointObject;
const lamp = (x: number, z: number): PointObject => ({ id: 'l', kind: 'lamp', x, z }) as PointObject;

function town(pieces: Piece[], points: PointObject[], kerbs: KerbLine[], roads = [road()]): Site {
  const surface = new SurfaceMap({ x0: 0, z0: 0, x1: 100, z1: 100 });
  surface.add(glb(pieces));
  const tile: SiteTile = { id: '0_0', points, invented: [], barriers: [], roads, buildings: [], trees: [], shrubs: [] };
  return new Site([tile], kerbs, surface, () => 0);
}
const place = (site: Site) => placeKit(site, kit, new Map(), { plots: false, wear: false });

/** An 8 m lane from west to east, z 46 to 54, with a pavement of 3 m to the south (the driver's right). */
const LANE: Piece[] = [['road_asphalt', 0, 46, 100, 54], ['kerb', 0, 54, 100, 54.15], ['pave_slabs', 0, 54.15, 100, 57]];
const SOUTH = kerb([0, 54, 100, 54]);
const FOOT = { x: 50, z: 50, hx: 0.1, hz: 0.1, r: 0 };

describe('posts and carriageways', () => {
  it('reads the made-up kerb the way it is meant: the pavement lies to the south', () => {
    const k = town(LANE, [], [SOUTH]).kerbs.nearest(50, 50, 6)!;
    expect(k.p.nz).toBeCloseTo(1);
  });

  it.each([['signal', signal(50, 50)], ['lamp', lamp(50, 50)]])('a %s mapped on the lane is moved behind the kerb', (_, p) => {
    const { placed, stats } = place(town(LANE, [p], [SOUTH]));
    expect(placed).toHaveLength(1);
    expect(placed[0]!.z).toBeGreaterThan(54.5);
    expect(placed[0]!.z).toBeLessThan(55.5);
    expect(Math.abs(placed[0]!.x - 50)).toBeLessThan(1);
    expect(stats.moved[p.kind]).toBe(1);
  });

  it('a hole in the drawn lane is no free ground: the ramp at the Stadttor', () => {
    // the lane is not drawn for 4 m; the signal is mapped in the middle of the hole
    const holed: Piece[] = [['road_asphalt', 0, 46, 48, 54], ['road_asphalt', 52, 46, 100, 54], ...LANE.slice(1)];
    const site = town(holed, [signal(50, 50)], [SOUTH]);
    expect(site.surface.at(50, 50)).toBe(Surface.none);
    expect(site.onRoad(50, 50, 0)).toBe(true);
    const { placed } = place(site);
    expect(placed).toHaveLength(1);
    expect(placed[0]!.z).toBeGreaterThan(54.5);
  });

  it('beside the mapped width undrawn ground is free', () => {
    expect(town([['road_asphalt', 0, 46, 40, 54]], [], []).onRoad(60, 54.5, 0.5)).toBe(false);
  });

  it('the rule behind every search: to the nearest kerb, or left out with none within 6 m', () => {
    const anywhere = (): boolean => true;
    expect(town(LANE, [], [SOUTH]).offLanes(FOOT, anywhere)).toMatchObject({ x: 50, moved: true });
    expect(town(LANE, [], [SOUTH]).offLanes(FOOT, anywhere)!.z).toBeCloseTo(54.75);
    expect(town(LANE, [], [SOUTH]).offLanes({ ...FOOT, z: 56 }, anywhere)).toEqual({ x: 50, z: 56, moved: false });
    expect(town(LANE, [], []).offLanes(FOOT, anywhere)).toBeNull();
    expect(town(LANE, [], [SOUTH]).offLanes({ ...FOOT, z: 47.5 }, anywhere)).toBeNull(); // 6.5 m from the kerb
    expect(town(LANE, [], [SOUTH]).offLanes(FOOT, () => false)).toBeNull();
  });

  it('a lamp with lane all round it and no kerb within 6 m is dropped', () => {
    const { placed, stats } = place(town([['road_asphalt', 0, 0, 100, 100]], [lamp(50, 50)], []));
    expect(placed).toEqual([]);
    expect(stats.dropped['lamp']).toBe(1);
  });

  it('rails stay rails under a footbridge drawn over them', () => {
    const rails: Piece = ['ballast', 0, 46, 100, 54];
    const bridge: Piece = ['path_paving', 45, 40, 55, 60];
    for (const pieces of [[rails, bridge], [bridge, rails]]) {
      const site = town(pieces, [], [], []);
      expect(site.surface.at(50, 50)).toBe(Surface.track);
      expect(site.surface.at(50, 42)).toBe(Surface.path);
      expect(site.offLanes(FOOT, () => true)).toBeNull();
    }
  });
});
