// Files of a tile that only somebody near it needs (loading by distance): heights, solid triangles,
// plants, fences, ground classes. Read a ring ahead of the tiles that come in, forgotten behind the
// player. They are kept as read; what is made from them is
// in things.ts.
//
// `now` is for the player who gets somewhere before the files do (a jump across the city): it reads
// them at once while everything waits, so that no solid is ever missing. Only the ground classes
// cannot be had that way, they come with `load`.
import { parseBuildingCollision, type HeightTile } from '../heightgrid';
import { LEFT_BEHIND, resting, until } from '../give-up';
import { breathe, paced, type Steps } from './pace';
import type { Triangles } from './solids';
import type { InventedFurniture, KerbLine, Manifest, ParkingRow, PointObject, StreetEdges } from '../../core/types';
import type { Levels } from '../levels';
import type { FirmEdge } from '../railed-edge';
import type { EvenKerbs } from '../kerb-line';
import { type BarrierFile, inUse } from '../barriers/plan';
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
  parking?: ParkingRow[];
  /** The kerbs without their jags, and what moved with them (switch `realPavements`). */
  even?: EvenKerbs;
  /** How the ground was laid even (switch `levelStreets`). */
  levels?: Levels;
  /** Ground raised behind railings beside water. */
  firm?: FirmEdge;
  /** Ground classes; null = the tile has none, or it was read in a hurry (`whole` tells). */
  classes: Uint8Array | null;
  whole: boolean;
  /** Kerbs and ground are worked out (`NearWhat.ready`). */
  ready?: true;
}

export interface NearWhat {
  fences: boolean;
  /** The simple street furniture keeps away from kerbs; the street kit reads them itself. */
  kerbs: boolean;
  classes(t: Entry, signal: AbortSignal): Promise<Uint8Array | null>;
  /** Of those that wait to be read the lowest goes first. */
  rank?(id: string): number;
  /** `ways` lie in the folder `far/`, or here when the world was surveyed just now. */
  ways: ReadonlyMap<string, Uint8Array> | null;
  /** What takes long before `come`, in steps; left out where everything waits: `come` does it then. */
  ready(id: string, files: NearFiles): Steps<void>;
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

async function read(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const r = await fetch(url, signal && { signal });
  if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}`);
  return r.arrayBuffer();
}

const text = new TextDecoder();
const json = <T>(b: ArrayBuffer | null): T | null => (b ? (JSON.parse(text.decode(b)) as T) : null);

export class NearStore {
  private known = new Map<string, NearFiles>();
  private coming = new Map<string, { files: Promise<NearFiles>; stop: AbortController }>();
  private byId: Map<string, Entry>;
  private fenced: Set<string>;
  private streets: Set<string>;
  private built: Set<string>;
  private reading = 0;
  private queue: { id: string; go: () => void }[] = [];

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
    const [trees, shrubs, furniture, fences, edges, height, walls, solid, hide, ways] = files;
    const fenced = json<BarrierFile>(fences!);
    const { kerbs = [], parking = [] } = json<StreetEdges>(edges!) ?? {};
    return {
      heights: this.heights(t, height ?? null),
      walls: walls ? triangles(walls) : null,
      road: solid && hide ? { solid: triangles(solid), hide: new Uint8Array(hide) } : null,
      ways: ways ? new Uint8Array(ways) : (this.what.ways?.get(t.id) ?? null),
      trees: trees ? parseTrees(trees, t.x0, t.z0) : [],
      shrubs: shrubs ? parseShrubs(shrubs, t.x0, t.z0) : [],
      invented: json<InventedFurniture>(furniture!)?.points ?? [],
      fences: fenced && inUse(t.id, fenced),
      kerbs,
      parking,
      classes, whole,
    };
  }

  private keepFiles(t: Entry, made: NearFiles): NearFiles {
    const there = this.known.get(t.id);
    if (there) return Object.assign(there, made.whole ? { classes: made.classes, whole: true } : {}); // read in a hurry meanwhile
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
    const known = this.coming.get(id);
    if (known) return known.files;
    const stop = new AbortController();
    const files = this.fetch(this.byId.get(id)!, stop.signal).finally(() => this.coming.get(id)?.stop === stop && this.coming.delete(id));
    files.catch(() => undefined); // told to whoever waits for it
    this.coming.set(id, { files, stop });
    return files;
  }

  /** Stops reading the tiles that somebody has passed. */
  giveUp(passed: (id: string) => boolean): void {
    for (const [id, { stop }] of this.coming) {
      if (!passed(id)) continue;
      this.coming.delete(id); // asked for again, it is read again
      stop.abort(LEFT_BEHIND);
    }
  }

  /** Lets the next one in: the one that is needed first, not the one that has waited longest. */
  private next(): void {
    let first = 0;
    let least = Infinity;
    this.queue.forEach(({ id }, i) => {
      const r = this.what.rank?.(id) ?? 0;
      if (r < least) [first, least] = [i, r];
    });
    const [next] = this.queue.splice(first, 1);
    if (next) next.go();
    else this.reading--;
  }

  private async fetch(t: Entry, signal: AbortSignal): Promise<NearFiles> {
    if (this.reading >= AT_ONCE) {
      const entry = { id: t.id, go: (): void => undefined };
      const turn = new Promise<void>((r) => (entry.go = r));
      this.queue.push(entry);
      try {
        await until(turn, signal);
      } catch (e) {
        const n = this.queue.indexOf(entry);
        if (n >= 0) this.queue.splice(n, 1);
        else this.next(); // its turn had just come
        throw e;
      }
    } else this.reading++;
    const rest = resting(breathe, signal);
    try {
      const all = (): Promise<(ArrayBuffer | null)[]> => Promise.all(this.urls(t).map((u) => (u === null ? null : read(u, signal))));
      // read in a hurry already: only its classes are missing
      const [classes, some] = await Promise.all([this.what.classes(t, signal), this.known.has(t.id) ? null : all()]);
      await rest(); // several may arrive in the same picture
      const there = this.known.get(t.id);
      if (there) return Object.assign(there, { classes, whole: true }); // read in a hurry meanwhile
      const made = this.parse(t, some ?? (await all()), classes, true);
      await rest();
      await paced(this.what.ready(t.id, made), rest);
      return this.keepFiles(t, made);
    } finally {
      this.next();
    }
  }

  now(id: string): NearFiles {
    const there = this.known.get(id);
    if (there) return there;
    const t = this.byId.get(id)!;
    return this.keepFiles(t, this.parse(t, this.urls(t).map((u) => (u === null ? null : readNow(u))), null, false));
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
