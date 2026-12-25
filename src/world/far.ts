// What the game knows of the WHOLE city while the solids of far tiles are not read (loading by
// distance): which roads a wall closes, how high bridge decks lie and how much room is under them
// (`facts`), the ground as a coarse grid, and per tile the map of what is in the way beside the
// roads (`ways`). A joined world also has the map data of all tiles in a few files (`map-<n>.json`),
// because hundreds of small requests take longer than the rest of the start. All of it is worked out from the solid triangles of a tile and its neighbours.
//
// tools/far.mjs writes it into the folder `far/` of a joined world; a world without it is surveyed
// at the start of the game by the same code, which takes some seconds in a large one. Pure.
import type { Bounds, GroundAt, Manifest, RoadLine, TileData } from '../core/types';
import { cutOutlines } from './dressing/plan';
import { shelterOutlines } from './dressing/place-kit';
import { HeightField, sampleTile, type HeightTile } from './heightgrid';
import { RoadNetwork, makeBlocked, type RoadFact } from './roads';
import type { TileSpot } from './tiles/rules';
import type { Triangles } from './tiles/solids';

export const FAR_VERSION = 2;
/** Metres between two heights of the coarse ground. */
const STEP = 10;

/** What has to be read of a tile to survey it and its neighbours. */
export interface FarSource extends TileSpot {
  data: TileData | null;
  heights: HeightTile;
  walls: Triangles | null;
}

export interface FarTile {
  id: string;
  facts: RoadFact[];
  /** Squares of a metre that are in the way, two bits each (routing/obstacles.ts). */
  ways: Uint8Array;
  /** Centimetres, rows from north to south. */
  coarse: Int16Array;
}

/** Outlines of buildings that are drawn as bus shelters instead: they are no walls. */
export function sheltersOf(tiles: readonly { data: TileData | null }[]): number[][] {
  return [...shelterOutlines(tiles.map(({ data }) => ({ points: (data?.points ?? []).filter((p) => !p.modelled), buildings: data?.buildings ?? [] }))).values()];
}

/** Those that touch a tile. */
export function near(rings: readonly number[][], t: TileSpot, size: number): number[][] {
  return rings.filter((r) => r[0]! > t.x0 - 20 && r[0]! < t.x0 + size + 20 && r[1]! > t.z0 - 20 && r[1]! < t.z0 + size + 20);
}

/** Surveys the tiles in `own`; `round` = they and all their neighbours, in the order of the manifest. */
export function survey(round: readonly FarSource[], own: ReadonlySet<string>, size: number): FarTile[] {
  const field = new HeightField();
  for (const t of round) field.add(t.heights);
  const shelters = sheltersOf(round);
  const data = round.flatMap((t) => t.data ?? []);
  const blocked = makeBlocked(data);
  const net = new RoadNetwork(data.flatMap((t) => t.roads), blocked);
  net.readStructures(round.flatMap((t) => (t.walls ? [{ vertices: t.walls.vertices, indices: cutOutlines(t.walls.vertices, t.walls.indices, near(shelters, t, size)) }] : [])), field.groundAt);
  const facts = net.facts();
  const n = size / STEP + 1;
  return round.filter((t) => own.has(t.id)).map((t) => {
    const coarse = new Int16Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) coarse[j * n + i] = Math.round(sampleTile(t.heights, t.x0 + i * STEP, t.z0 + j * STEP)! * 100);
    return { id: t.id, facts: (t.data?.roads ?? []).flatMap((r, k) => (facts.get(r) ?? []).map((f): RoadFact => [k, ...f])), ways: blocked.obstacles!.pack(t.x0, t.z0, size), coarse };
  });
}

/** Surveys a world in blocks of `block` x `block` tiles, so that only a part of it has to be in memory. */
export async function* surveyWorld(tiles: readonly TileSpot[], size: number, load: (id: string) => Promise<FarSource>, block = 4): AsyncGenerator<FarTile> {
  const at = (v: number): number => Math.floor(Math.round(v / size) / block);
  const blocks = new Map<string, TileSpot[]>();
  for (const t of [...tiles].sort((a, b) => at(a.z0) - at(b.z0) || at(a.x0) - at(b.x0))) {
    const key = `${at(t.x0)}_${at(t.z0)}`;
    blocks.set(key, [...(blocks.get(key) ?? []), t]);
  }
  const held = new Map<string, Promise<FarSource>>();
  for (const own of blocks.values()) {
    // two rings of neighbours: a long tunnel (the southbound Rheinufertunnel) reaches further than one, and was put on the wrong storey with one
    const round = tiles.filter((t) => own.some((o) => Math.abs(o.x0 - t.x0) < size * 2.5 && Math.abs(o.z0 - t.z0) < size * 2.5));
    const wanted = new Set(round.map((t) => t.id));
    for (const id of held.keys()) if (!wanted.has(id)) held.delete(id);
    for (const id of wanted) if (!held.has(id)) held.set(id, load(id));
    yield* survey(await Promise.all(round.map((t) => held.get(t.id)!)), new Set(own.map((t) => t.id)), size);
  }
}

/** The map data of a tile without what only the bake needs (colours of the houses, entrances). */
export function slimMap(data: TileData): TileData {
  const { buildings, entrances, credit, ...rest } = data as TileData & { entrances?: unknown; credit?: unknown };
  return { ...rest, buildings: buildings.map(({ id, fn, h, ring }) => ({ id, fn, h, ring })) };
}

/** The files of `far/` that hold more than one tile. `<id>.bin` = `ways`. */
export function packFar(tiles: readonly Omit<FarTile, 'ways'>[]): { 'facts.json': string; 'heights.bin': Uint8Array } {
  const length = tiles[0]?.coarse.length ?? 0;
  const heights = new Int16Array(length * tiles.length);
  tiles.forEach((t, k) => heights.set(t.coarse, k * length));
  return { 'facts.json': JSON.stringify(Object.fromEntries(tiles.map((t) => [t.id, t.facts]))), 'heights.bin': new Uint8Array(heights.buffer) };
}

/** The houses of a tile in a quarter of the room their text takes. */
interface PackedHouses {
  x: number;
  z: number;
  /** Ids one after another, a line each. */
  ids: Uint8Array;
  kinds: string[];
  kind: Uint8Array;
  /** Centimetres. */
  h: Int32Array;
  /** Numbers in the outline of each house, and the outlines in decimetres from the tile's corner. */
  size: Uint16Array;
  ring: Int16Array;
}

type House = TileData['buildings'][number];
const HOUSE_KEYS = 'fn,h,id,ring';

/** Null when something would not come back exactly as it was. */
export function packHouses(list: readonly House[], at: { x0: number; z0: number }): PackedHouses | null {
  const [x, z] = [at.x0 * 10, at.z0 * 10];
  if (!Number.isInteger(x) || !Number.isInteger(z)) return null;
  const kinds: string[] = [];
  const kind = new Uint8Array(list.length);
  const h = new Int32Array(list.length);
  const size = new Uint16Array(list.length);
  const ring = new Int16Array(list.reduce((n, b) => n + b.ring.length, 0));
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (Object.keys(b).sort().join() !== HOUSE_KEYS || typeof b.h !== 'number' || b.id.includes('\n') || b.ring.length > 0xffff) return null;
    let k = kinds.indexOf(b.fn);
    if (k < 0) k = kinds.push(b.fn) - 1;
    if (k > 0xff) return null;
    kind[i] = k;
    h[i] = Math.round(b.h * 100);
    if (h[i]! / 100 !== b.h) return null;
    size[i] = b.ring.length;
    for (let j = 0; j < b.ring.length; j++) {
      const from = j % 2 ? z : x;
      const d = Math.round(b.ring[j]! * 10);
      ring[n] = d - from;
      if ((ring[n++]! + from) / 10 !== b.ring[j]) return null;
    }
  }
  return { x, z, ids: new TextEncoder().encode(list.map((b) => b.id).join('\n')), kinds, kind, h, size, ring };
}

export function unpackHouses(p: PackedHouses): House[] {
  const ids = p.kind.length ? new TextDecoder().decode(p.ids).split('\n') : [];
  let n = 0;
  return ids.map((id, i) => {
    const ring = new Array<number>(p.size[i]!);
    for (let j = 0; j < ring.length; j++) ring[j] = (p.ring[n++]! + (j % 2 ? p.z : p.x)) / 10;
    return { id, fn: p.kinds[p.kind[i]!]!, h: p.h[i]! / 100, ring };
  });
}

const OPEN = '"buildings":[';

/**
 * Reads a file `map-<n>.json`. The houses are more than half of a city's map, and only those round the
 * player are asked for: their text stays as it came and is read when somebody wants a tile's `buildings`.
 */
export function readMaps(file: ArrayBuffer, squareOf: (id: string) => Bounds | undefined): Map<string, TileData> {
  const bytes = new Uint8Array(file);
  const plain = new TextDecoder('latin1').decode(bytes); // one character per byte
  const text = new TextDecoder();
  const out = new Map<string, TileData>();
  for (let at = 1; at < plain.length - 1; ) {
    const open = plain.indexOf(OPEN, at);
    if (open < 0) return wholeMaps(text.decode(bytes), squareOf);
    const from = open + OPEN.length;
    const end = plain[from] === ']' ? from : plain.indexOf('}]}', from) + 1;
    // the houses do not stand last (another order than `slimMap` writes): read as usual
    if (end < from || plain[end + 1] !== '}' || plain.slice(from, end).includes('}],"')) return wholeMaps(text.decode(bytes), squareOf);
    const [[id, data]] = Object.entries(JSON.parse(`{${text.decode(bytes.subarray(at, from))}]}}`) as Record<string, TileData>) as [[string, TileData]];
    let houses: Uint8Array | null = bytes.slice(from, end);
    let packed: PackedHouses | null = null;
    const square = squareOf(id);
    let last: WeakRef<TileData['buildings']> | null = null;
    Object.defineProperty(data, 'buildings', {
      enumerable: true,
      get: () => {
        let list = last?.deref();
        if (list) return list;
        if (packed) list = unpackHouses(packed);
        else {
          list = JSON.parse(`[${text.decode(houses!)}]`) as TileData['buildings'];
          packed = square ? packHouses(list, square) : null;
          if (packed) houses = null;
        }
        last = new WeakRef(list);
        return list;
      },
    });
    if (square) data.square = square;
    out.set(id, data);
    at = end + 3; // "]}," to the name of the next tile
  }
  return out;
}

function wholeMaps(file: string, squareOf: (id: string) => Bounds | undefined): Map<string, TileData> {
  const out = new Map(Object.entries(JSON.parse(file) as Record<string, TileData>));
  for (const [id, data] of out) {
    const square = squareOf(id);
    if (square) data.square = square;
  }
  return out;
}

export class Far {
  private field = new HeightField();
  private facts = new Map<string, RoadFact[]>();
  /** Map data by tile, until the start is over. */
  readonly maps = new Map<string, TileData>();
  /** Only in a world that was surveyed just now; otherwise they are read tile by tile. */
  readonly ways = new Map<string, Uint8Array>();
  /** Height of the far ground, to a few decimetres. */
  readonly groundAt: GroundAt = this.field.groundAt;

  constructor(private size: number) {}

  add(t: TileSpot, facts: RoadFact[], coarse: Int16Array): void {
    const samples = this.size / STEP + 1;
    const heights = new Float32Array(coarse.length);
    for (let i = 0; i < heights.length; i++) heights[i] = coarse[i]! / 100;
    this.field.add({ x0: t.x0, z0: t.z0, size: this.size, samples, heights });
    this.facts.set(t.id, facts);
  }

  /** The facts by road, for RoadNetwork.applyFacts. */
  factsOf(id: string, roads: readonly RoadLine[]): [RoadLine, RoadFact][] {
    return (this.facts.get(id) ?? []).flatMap((f): [RoadLine, RoadFact][] => (roads[f[0]] ? [[roads[f[0]]!, f]] : []));
  }

  /** The folder `far/` of a world, or null when it has none that fits its tiles. */
  static async read(base: string, m: Manifest, get: (url: string) => Promise<Response>): Promise<Far | null> {
    const entry = m.far;
    if (!entry || entry.version !== FAR_VERSION) return null;
    const place = new Map(entry.tiles.map((id, k) => [id, k]));
    if (m.tiles.some((t) => !place.has(t.id))) return null;
    const far = new Far(m.tileSize);
    const squares = new Map(m.tiles.map((t) => [t.id, { x0: t.x0, x1: t.x0 + m.tileSize, z0: t.z0, z1: t.z0 + m.tileSize }]));
    const [facts, heights] = await Promise.all([get(`${base}/${entry.path}/facts.json`).then((r) => r.json() as Promise<Record<string, RoadFact[]>>), get(`${base}/${entry.path}/heights.bin`).then((r) => r.arrayBuffer()),
      ...Array.from({ length: entry.maps ?? 0 }, async (_, n) => {
        for (const [id, data] of readMaps(await (await get(`${base}/${entry.path}/map-${n}.json`)).arrayBuffer(), (id) => squares.get(id))) far.maps.set(id, data);
      }),
    ]);
    const n = (m.tileSize / STEP + 1) ** 2;
    for (const t of m.tiles) far.add(t, facts[t.id] ?? [], new Int16Array(heights, place.get(t.id)! * n * 2, n));
    return far;
  }
}
