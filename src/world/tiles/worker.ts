// Pictures of a detailed tile, unpacked away from the main thread.
import { read, serve } from '../files';
import { CLASS_N, readClasses, readColours, type ReadPicture } from '../vegetation/ground-info';

export interface PictureRequest {
  ticket: number;
  /** Folder of the tile. */
  url: string;
  surface: boolean;
  /** Only the ground classes (for the whole world at the start). */
  classesOnly: boolean;
  /** The ground picture at half its width and height. */
  half?: boolean;
}

export interface PictureAnswer {
  ticket: number;
  error?: string;
  classes?: Uint8Array;
  colours?: Uint8Array;
  /** The ground picture in strips from its first row on: as a whole it takes the graphics card longer than a picture lasts. */
  photo?: ImageBitmap[];
  surface?: ImageBitmap;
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

const blob = async (url: string): Promise<Blob> => (await read(url)).blob();

async function work(q: PictureRequest): Promise<PictureAnswer> {
  const [surfaceFile, photoFile] = await Promise.all([q.surface ? blob(`${q.url}/surface.png`) : null, q.classesOnly ? null : blob(`${q.url}/ground.webp`)]);
  const upright = surfaceFile && (await createImageBitmap(surfaceFile, plain));
  const classes = readClasses(pixels, upright);
  upright?.close();
  if (!photoFile) return { ticket: q.ticket, classes };
  const flat = await createImageBitmap(photoFile, plain);
  const colours = readColours(pixels, flat, classes);
  const { width, height } = flat;
  flat.close();
  // the graphics card wants the southern row first
  const whole = await createImageBitmap(photoFile, { ...plain, imageOrientation: 'flipY', ...(q.half && { resizeWidth: width >> 1, resizeHeight: height >> 1, resizeQuality: 'high' as const }) });
  const rows = Math.ceil(whole.height / STRIPS);
  const photo: ImageBitmap[] = [];
  for (let y = 0; y < whole.height; y += rows) photo.push(await createImageBitmap(whole, 0, y, whole.width, Math.min(rows, whole.height - y), plain));
  whole.close();
  const surface = surfaceFile ? await createImageBitmap(surfaceFile, { ...plain, imageOrientation: 'flipY' }) : undefined;
  return { ticket: q.ticket, colours, photo, ...(surface && { surface }) };
}

serve(work, (a) => [...(a.photo ?? []), a.surface, a.classes, a.colours]);
