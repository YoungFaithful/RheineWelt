// Pictures of a detailed tile, unpacked away from the main thread.
import { limitFetch } from '../../core/fetch-limit';
import type { TileData } from '../../core/types';
import type { Field } from '../fields/data';
import { mapFields } from '../fields/map';
import { paintFields } from '../fields/paint';
import { read, serve } from '../files';
import { turn, until } from '../give-up';
import { useBundles, type BundleSpec } from '../bundles';
import type { Drive } from '../drives/plan';
import { painted } from '../ground-picture';
import { layGround } from './ground-paint';
import type { StreetFiles } from '../mend';
import { CLASS_N, readClasses, readColours, type ReadPicture } from '../vegetation/ground-info';
import { pave } from '../canal-street/ground';
import { paveShops } from '../shop-rows/ground';
import { inSquare } from '../shop-rows/plan';
import { openPlan } from './baked';
import { makePlan, mendedStreets, type Plan, type PlanRequest } from './plan';

limitFetch();

export interface PictureRequest extends Omit<PlanRequest, 'url'> {
  ticket: number;
  /** The bundles of the world, if it has any (src/world/bundles.ts). */
  bundles?: { base: string; spec: BundleSpec };
  /** Folder of the tile. */
  url: string;
  surface: boolean;
  /** Only the ground classes (for the whole world at the start). */
  classesOnly: boolean;
  /** The ground picture at half its width and height. */
  half?: boolean;
  /** Farm fields that reach into it, and where it lies (switch `fields`). */
  farm?: { fields: Field[]; x0: number; z0: number; size: number; paint: boolean };
  /** The file of the tile's ground plan from the join tool (baked.ts). With `tidy`, `surface` carries distances and directions too. */
  baked?: string;
  /** Only the mended streets, which a baked plan leaves to be made when they are needed. */
  streetsOnly?: boolean;
}

export interface PictureAnswer {
  drives?: Drive[];
  /** With the pictures: where the ground is paved and which way the stones lie (`laidIn`). */
  laid?: { classes: Uint8Array; angle: Uint8Array };
  /** With the pictures: the streets with their pavements mended (src/world/mend/). */
  streets?: StreetFiles;
  /** With the pictures of a baked plan: the tile has streets that are still to be mended (`streetsOnly`). */
  unmended?: boolean;
  ticket: number;
  error?: string;
  classes?: Uint8Array;
  colours?: Uint8Array;
  /** The ground picture in strips from its first row on: as a whole it takes the graphics card longer than a picture lasts. */
  photo?: ImageBitmap[];
  surface?: ImageBitmap;
  /** Instead of `surface` where there are fields: fields/map.ts. */
  fieldMap?: Uint8Array;
  /** Are the fields painted into the photo? Goes with `fieldMap`. */
  painted?: boolean;
}

const STRIPS = 8;
/** Metres of a tile. */
const TILE = 500;
const plain = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } as const;

const canvas = new OffscreenCanvas(CLASS_N, CLASS_N);
const g = canvas.getContext('2d', { willReadFrequently: true })!;
const pixels: ReadPicture = (source, n) => {
  canvas.width = canvas.height = n;
  g.drawImage(source, 0, 0, n, n);
  return g.getImageData(0, 0, n, n).data;
};

/** The ground picture while fields are painted into it. */
let field: OffscreenCanvasRenderingContext2D | null = null;

const blob = async (url: string, signal?: AbortSignal): Promise<Blob> => (await read(url, signal)).blob();

const room = (n: number): OffscreenCanvasRenderingContext2D => new OffscreenCanvas(n, n).getContext('2d', { willReadFrequently: true })!;

/** The two pictures of a tile with the region's ground laid over them; without any they stay the files they are. */
async function overlaid(q: PictureRequest, photo: Blob | null, surface: Blob | null, signal: AbortSignal): Promise<[ImageBitmapSource | null, ImageBitmapSource | null]> {
  if (!q.paint) return [photo, surface];
  const { areas } = (await (await read(`${q.url}/data.json`, signal)).json()) as { areas: { id: string; rings: number[][] }[] };
  const [p, s] = await Promise.all([photo, surface].map(async (b) => {
    if (!b) return null;
    const bitmap = await createImageBitmap(b, plain);
    const c = room(bitmap.width);
    c.drawImage(bitmap, 0, 0);
    bitmap.close();
    return c;
  }));
  // only the classes are asked for: a small stand-in for the picture
  layGround(q.paint.ground, q.paint.tile, areas, p ?? room(8), s ?? null, room);
  return [p?.canvas ?? null, s?.canvas ?? null];
}

/** A tile is asked for twice, first its classes and then its pictures: the plan of the last few is kept. One whose askers have all given up is ended. */
const plans = new Map<string, { plan: Promise<Plan>; users: number; stop: AbortController }>();
/** More than the nine tiles of the start, whose classes are all asked for before their pictures. */
const KEPT = 12;

/** The classes of `surface.png`. */
async function classesOf(q: PictureRequest, signal: AbortSignal): Promise<Uint8Array> {
  const upright = await createImageBitmap((await overlaid(q, null, await blob(`${q.url}/surface.png`, signal), signal))[1]!, plain);
  const classes = readClasses(pixels, upright);
  upright.close();
  return classes;
}

/** A plan of the join tool may be older than the rows of shops in its square. */
async function shopsPaved(p: Plan, { url, reasons }: PictureRequest, signal: AbortSignal): Promise<Plan> {
  if (!reasons || !inSquare(reasons.x0, reasons.z0, TILE)) return p;
  const d = (await (await read(`${url}/data.json`, signal)).json()) as TileData;
  paveShops(p.ground, { roads: d.roads ?? [], areas: d.areas ?? [], buildings: d.buildings ?? [], pois: d.pois }, reasons.x0, reasons.z0, TILE / CLASS_N);
  return p;
}

/** The plan of the join tool where there is one that fits, else made here. */
function planOf(q: PictureRequest, signal: AbortSignal): Promise<Plan> {
  let entry = plans.get(q.url);
  if (!entry) {
    const stop = new AbortController();
    const here = (): Promise<Plan> => makePlan(q, () => classesOf(q, stop.signal), stop.signal);
    const plan = q.baked
      ? read(q.baked, stop.signal)
          .then(openPlan)
          .then((p) => shopsPaved(p, q, stop.signal))
          .catch((e: unknown) => {
            stop.signal.throwIfAborted();
            console.warn(`world: baked ground plan of ${q.url} not used: ${e instanceof Error ? e.message : String(e)}`);
            return here();
          })
      : here();
    const { pave: at } = q;
    const laid = at ? plan.then((p) => (pave(p.ground, at.x0, at.z0, TILE / CLASS_N), p)) : plan;
    const made = (entry = { plan: laid, users: 0, stop });
    plans.set(q.url, made);
    laid.then(() => (made.users = Infinity), () => plans.get(q.url) === made && plans.delete(q.url)); // may be tried again
    if (plans.size > KEPT) plans.delete(plans.keys().next().value!);
  }
  const mine = entry;
  mine.users++;
  return until(mine.plan, signal).catch((e: unknown) => {
    if (signal.aborted && --mine.users === 0) {
      mine.stop.abort(e);
      if (plans.get(q.url) === mine) plans.delete(q.url);
    }
    throw e;
  });
}

async function work(q: PictureRequest, signal: AbortSignal): Promise<PictureAnswer> {
  if (q.bundles) useBundles(q.bundles.base, q.bundles.spec);
  if (q.streetsOnly) {
    const made = await mendedStreets(q, signal);
    return { ticket: q.ticket, ...(made && { streets: made }) };
  }
  const planned = q.surface && (q.tidy || q.drives) ? planOf(q, signal) : null;
  planned?.catch(() => undefined); // told where it is awaited
  // the region's ground on the photo asks the classes of the file; the plan has its own
  const files = await Promise.all([q.surface && (!planned || q.paint) ? blob(`${q.url}/surface.png`, signal) : null, q.classesOnly ? null : blob(`${q.url}/ground.webp`, signal)]);
  const [photoFile, laidOver] = await overlaid(q, files[1], files[0], signal);
  const surfaceFile = planned ? null : laidOver;
  const upright = surfaceFile && (await createImageBitmap(surfaceFile, plain));
  const { ground: plan, drives, streets, baked } = (await planned) ?? { ground: null, drives: [], streets: null, baked: undefined };
  const unmended = !!baked && !!q.reasons?.streets;
  const classes = plan?.classes ?? readClasses(pixels, upright);
  upright?.close();
  // what is handed over is gone here: the plan keeps its own
  if (!photoFile) return { ticket: q.ticket, classes: plan ? classes.slice() : classes, ...(q.drives && { drives }) };
  await turn(signal);
  const flat = await createImageBitmap(photoFile, plain);
  const colours = readColours(pixels, flat, classes);
  const { width, height } = flat;
  flat.close();
  await turn(signal);
  // the graphics card wants the southern row first
  const whole = await createImageBitmap(photoFile, { ...plain, imageOrientation: 'flipY', ...(q.half && { resizeWidth: width >> 1, resizeHeight: height >> 1, resizeQuality: 'high' as const }) });
  const { farm } = q;
  const fieldMap = farm && (surfaceFile || plan) ? mapFields(farm.fields, farm.x0, farm.z0, farm.size, classes, plan?.angle && plan.distance ? { angle: plan.angle, distance: plan.distance } : null) : null;
  let source: ImageBitmap | OffscreenCanvas = whole;
  if (farm?.paint && fieldMap) {
    if (field?.canvas.width !== whole.width) field = new OffscreenCanvas(whole.width, whole.height).getContext('2d', { willReadFrequently: true })!;
    field.drawImage(whole, 0, 0);
    paintFields(field, farm.fields, farm.x0, farm.z0, farm.size);
    source = field.canvas;
  }
  const rows = Math.ceil(whole.height / STRIPS);
  const photo: ImageBitmap[] = [];
  for (let y = 0; y < whole.height; y += rows) photo.push(await createImageBitmap(source, 0, y, whole.width, Math.min(rows, whole.height - y), plain));
  whole.close();
  const laid = plan?.angle && { classes: (plan.drawn ?? classes).slice(), angle: plan.angle.slice() };
  if (fieldMap) return { ticket: q.ticket, colours, photo, fieldMap, painted: farm!.paint, ...(q.drives && { drives }), ...(laid && { laid }), ...(streets && { streets: { file: streets.file.slice(0), hide: streets.hide.slice() } }), ...(unmended && { unmended }) };
  const surface = plan ? await createImageBitmap(painted(plan, CLASS_N), { ...plain, imageOrientation: 'flipY' }) : surfaceFile ? await createImageBitmap(surfaceFile, { ...plain, imageOrientation: 'flipY' }) : undefined;
  return { ticket: q.ticket, colours, photo, ...(q.drives && { drives }), ...(surface && { surface }), ...(laid && { laid }), ...(streets && { streets: { file: streets.file.slice(0), hide: streets.hide.slice() } }), ...(unmended && { unmended }) };
}

serve(work, (a) => [...(a.photo ?? []), a.surface, a.classes, a.colours, a.fieldMap, a.laid?.classes, a.laid?.angle, a.streets?.file, a.streets?.hide]);
