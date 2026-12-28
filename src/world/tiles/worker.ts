// Pictures of a detailed tile, unpacked away from the main thread.
import type { Field } from '../fields/data';
import { mapFields } from '../fields/map';
import { paintFields } from '../fields/paint';
import { read, serve } from '../files';
import type { Drive } from '../drives/plan';
import { painted } from '../ground-picture';
import type { StreetFiles } from '../mend';
import { CLASS_N, readClasses, readColours, type ReadPicture } from '../vegetation/ground-info';
import { planTile, type Plan, type PlanQuestion } from './plan';

export interface PictureRequest extends PlanQuestion {
  ticket: number;
  surface: boolean;
  /** Only the ground classes (for the whole world at the start). */
  classesOnly: boolean;
  /** The ground picture at half its width and height. */
  half?: boolean;
  /** Farm fields that reach into it, and where it lies (switch `fields`). */
  farm?: { fields: Field[]; x0: number; z0: number; size: number; paint: boolean };
}

export interface PictureAnswer {
  drives?: Drive[];
  /** With the pictures: where the ground is paved and which way the stones lie (`laidIn`). */
  laid?: { classes: Uint8Array; angle: Uint8Array };
  /** With the pictures: the streets with their pavements mended (src/world/mend/). */
  streets?: StreetFiles;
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

const blob = async (url: string): Promise<Blob> => (await read(url)).blob();

/** A tile is asked for twice, first its classes and then its pictures: the plan of the last few is kept. */
const plans = new Map<string, Promise<Plan>>();
const KEPT = 6;

function planOf(q: PictureRequest): Promise<Plan> {
  const there = plans.get(q.url);
  if (there) return there;
  const made = planTile(q, async (url) => {
    const upright = await createImageBitmap(await blob(url), plain);
    const classes = readClasses(pixels, upright);
    upright.close();
    return classes;
  });
  plans.set(q.url, made);
  made.catch(() => plans.delete(q.url)); // may be tried again
  if (plans.size > KEPT) plans.delete(plans.keys().next().value!);
  return made;
}

async function work(q: PictureRequest): Promise<PictureAnswer> {
  const planned = q.surface && (q.tidy || q.drives) ? planOf(q) : null;
  const [surfaceFile, photoFile] = await Promise.all([q.surface && !planned ? blob(`${q.url}/surface.png`) : null, q.classesOnly ? null : blob(`${q.url}/ground.webp`)]);
  const upright = surfaceFile && (await createImageBitmap(surfaceFile, plain));
  const { ground: plan, drives, streets: mended } = (await planned) ?? { ground: null, drives: [], streets: null };
  const classes = plan?.classes ?? readClasses(pixels, upright);
  upright?.close();
  // what is handed over is gone here: the plan keeps its own
  if (!photoFile) return { ticket: q.ticket, classes: plan ? classes.slice() : classes, ...(q.drives && { drives }) };
  const streets = await mended?.();
  const flat = await createImageBitmap(photoFile, plain);
  const colours = readColours(pixels, flat, classes);
  const { width, height } = flat;
  flat.close();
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
  if (fieldMap) return { ticket: q.ticket, colours, photo, fieldMap, painted: farm!.paint, ...(q.drives && { drives }), ...(laid && { laid }), ...(streets && { streets: { file: streets.file.slice(0), hide: streets.hide.slice() } }) };
  const surface = plan ? await createImageBitmap(painted(plan, CLASS_N), { ...plain, imageOrientation: 'flipY' }) : surfaceFile ? await createImageBitmap(surfaceFile, { ...plain, imageOrientation: 'flipY' }) : undefined;
  return { ticket: q.ticket, colours, photo, ...(q.drives && { drives }), ...(surface && { surface }), ...(laid && { laid }), ...(streets && { streets: { file: streets.file.slice(0), hide: streets.hide.slice() } }) };
}

serve(work, (a) => [...(a.photo ?? []), a.surface, a.classes, a.colours, a.fieldMap, a.laid?.classes, a.laid?.angle, a.streets?.file, a.streets?.hide]);
