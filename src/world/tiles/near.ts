// Files of a tile that only somebody near it needs (loading by distance): heights, solid triangles,
// plants, fences, ground classes. Read a ring ahead of the tiles that come in, forgotten behind the
// player. They are kept as read; what is made from them is
// in things.ts.
//
// `now` is for the player who gets somewhere before the files do (a jump across the city): it reads
// them at once while everything waits, so that no solid is ever missing. Only the ground classes
// cannot be had that way, they come with `load`.
import { parseBuildingCollision, type HeightTile } from '../heightgrid';
import { breathe } from './pace';
import type { Triangles } from './solids';
import type { InventedFurniture, KerbLine, Manifest, PointObject, StreetEdges } from '../../core/types';
import type { Levels } from '../levels';
import type { BarrierFile } from '../barriers/plan';
import { parseShrubs, parseTrees, type ShrubRecord, type TreeRecord } from '../layers';

type Entry = Manifest['tiles'][number];

export interface NearFiles {
  heights: HeightTile;
  /** Houses, bridges and landmarks as solid triangles. */
  walls: Triangles | null;
  /** Raised pavements and kerbs of the real streets, and which ground they hide. */
  road: { solid: Triangles; hide: Uint8Array } | null;
  /** What is in the way beside the roads (`far/`, routing/obstacles.ts). */
  ways: Uint8Array | null;
  trees: TreeRecord[];
  shrubs: ShrubRecord[];
  invented: PointObject[];
  fences: BarrierFile | null;
  kerbs: KerbLine[];
  /** How the ground was laid even (switch `levelStreets`). */
  levels?: Levels;
  /** Ground classes; null = the tile has none, or it was read in a hurry (`whole` tells). */
  classes: Uint8Array | null;
  whole: boolean;
}

export interface NearWhat {
  fences: boolean;
  /** The simple street furniture keeps away from kerbs; the street kit reads them itself. */
  kerbs: boolean;
  classes(t: Entry): Promise<Uint8Array | null>;
  /** `ways` lie in the folder `far/`, or here when the world was surveyed just now. */
  ways: ReadonlyMap<string, Uint8Array> | null;
  /** Told when a tile's files are there and when they are forgotten. */
  come(id: string, files: NearFiles): void;
  gone(id: string): void;
}

/** Tiles read at the same time: each asks for some files, and a browser refuses to hold thousands of requests at once. */
const AT_ONCE = 12;

/** Reads a file while everything waits. */
function readNow(url: string): ArrayBuffer {
  const q = new XMLHttpRequest();
  q.open('GET', url, false);
  // a window may not ask for bytes this way: every byte as one letter instead
  q.overrideMimeType('text/plain; charset=x-user-defined');
  q.send();
  if (q.status !== 200) throw new Error(`${url}: ${q.status}`);
  const text = q.responseText;
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 255;
  return out.buffer;
}

/** Kept for every tile near by: the numbers of the corners take half the room where they fit. */
function triangles(file: ArrayBuffer): Triangles {
  const t = parseBuildingCollision(file);
  return t.vertices.length / 3 > 0xffff ? t : { vertices: t.vertices.slice(), indices: Uint16Array.from(t.indices) };
}

async function read(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}`);
  return r.arrayBuffer();
}

const text = new TextDecoder();
const json = <T>(b: ArrayBuffer | null): T | null => (b ? (JSON.parse(text.decode(b)) as T) : null);

export class NearStore {
  private known = new Map<string, NearFiles>();
  private coming = new Map<string, Promise<NearFiles>>();
  private byId: Map<string, Entry>;
  private fenced: Set<string>;
  private streets: Set<string>;
  private built: Set<string>;
  private reading = 0;
  private queue: (() => void)[] = [];

  constructor(private base: string, private manifest: Manifest, private what: NearWhat) {
    this.byId = new Map(manifest.tiles.map((t) => [t.id, t]));
    this.fenced = new Set(what.fences ? manifest.barriers?.tiles : []);
    this.built = new Set(manifest.roads?.tiles);
    this.streets = what.kerbs ? this.built : new Set();
  }

  /** Where each file lies; null = there is none. In the order `parse` takes them. */
  private urls(t: Entry): (string | null)[] {
    const { base, manifest: m } = this;
    const own = (name: string): string | null => (name in t.files ? `${base}/tiles/${t.id}/${name}` : null);
    const street = this.built.has(t.id) ? `${base}/${m.roads!.path}/${t.id}` : null;
    return [own('trees.bin'), own('shrubs.bin'), own('furniture.json'), this.fenced.has(t.id) ? `${base}/${m.barriers!.path}/${t.id}.json` : null, this.streets.has(t.id) ? `${base}/${m.roads!.path}/${t.id}/edges.json` : null,
      own('height.bin'), own('buildings_col.bin'), street && `${street}/collision.bin`, street && `${street}/terrain_hide.bin`, this.what.ways ? null : `${base}/${m.far!.path}/${t.id}.bin`];
  }

  private parse(t: Entry, files: (ArrayBuffer | null)[], classes: Uint8Array | null, whole: boolean): NearFiles {
    const there = this.known.get(t.id);
    if (there) return Object.assign(there, whole ? { classes, whole } : {}); // read in a hurry meanwhile
    const [trees, shrubs, furniture, fences, edges, height, walls, solid, hide, ways] = files;
    const made: NearFiles = {
      heights: this.heights(t, height ?? null),
      walls: walls ? triangles(walls) : null,
      road: solid && hide ? { solid: triangles(solid), hide: new Uint8Array(hide) } : null,
      ways: ways ? new Uint8Array(ways) : (this.what.ways?.get(t.id) ?? null),
      trees: trees ? parseTrees(trees, t.x0, t.z0) : [],
      shrubs: shrubs ? parseShrubs(shrubs, t.x0, t.z0) : [],
      invented: json<InventedFurniture>(furniture!)?.points ?? [],
      fences: json<BarrierFile>(fences!),
      kerbs: json<StreetEdges>(edges!)?.kerbs ?? [],
      classes, whole,
    };
    this.known.set(t.id, made);
    this.what.come(t.id, made);
    return made;
  }

  /** What is there of a tile already. */
  get(id: string): NearFiles | undefined {
    return this.known.get(id);
  }

  load(id: string): Promise<NearFiles> {
    const there = this.known.get(id);
    if (there?.whole) return Promise.resolve(there);
    let p = this.coming.get(id);
    if (!p) {
      p = this.fetch(this.byId.get(id)!).finally(() => this.coming.delete(id));
      p.catch(() => undefined); // told to whoever waits for it
      this.coming.set(id, p);
    }
    return p;
  }

  private async fetch(t: Entry): Promise<NearFiles> {
    if (this.reading >= AT_ONCE) await new Promise<void>((r) => this.queue.push(r));
    else this.reading++;
    try {
      const [classes, ...files] = await Promise.all([this.what.classes(t), ...this.urls(t).map((u) => (u === null ? null : read(u)))]);
      await breathe(); // several may arrive in the same picture
      return this.parse(t, files, classes, true);
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.reading--;
    }
  }

  now(id: string): NearFiles {
    const there = this.known.get(id);
    if (there) return there;
    const t = this.byId.get(id)!;
    return this.parse(t, this.urls(t).map((u) => (u === null ? null : readNow(u))), null, false);
  }

  /** Only the heights of a tile, at once, and nothing is kept. */
  heightsNow(id: string): HeightTile {
    const t = this.byId.get(id)!;
    return this.heights(t, readNow(`${this.base}/tiles/${id}/height.bin`));
  }

  private heights(t: Entry, file: ArrayBuffer | null): HeightTile {
    const { tileSize: size, samples } = this.manifest;
    const heights = new Float32Array(file ?? new ArrayBuffer(0));
    if (heights.length !== samples * samples) throw new Error(`tile ${t.id}: height.bin is missing or has the wrong size`);
    return { x0: t.x0, z0: t.z0, size, samples, heights };
  }

  /** Forgets every tile that is not `near`. */
  keep(near: (id: string) => boolean): void {
    for (const id of this.known.keys()) if (!near(id) && this.known.delete(id)) this.what.gone(id);
  }

  ids(): string[] {
    return [...this.known.keys()];
  }
}

/** What a survey of the world needs of a tile, when there is no folder `far/`. */
export async function readSolids(base: string, m: Manifest, t: Entry): Promise<{ heights: HeightTile; walls: Triangles | null }> {
  const own = (name: string): Promise<ArrayBuffer> | null => (name in t.files ? read(`${base}/tiles/${t.id}/${name}`) : null);
  const [height, walls] = await Promise.all([own('height.bin'), own('buildings_col.bin')]);
  if (!height) throw new Error(`tile ${t.id}: height.bin is missing`);
  return { heights: { x0: t.x0, z0: t.z0, size: m.tileSize, samples: m.samples, heights: new Float32Array(height) }, walls: walls && parseBuildingCollision(walls) };
}
