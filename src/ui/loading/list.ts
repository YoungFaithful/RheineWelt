// The list of the pictures that pass by while the town loads: public/loading/<region>/list.json, an array of
// { file, caption, order }. The files lie beside it.

export interface LoadingPicture {
  file: string;
  /** A few words, in the players' language. */
  caption: string;
}

/** What of the list can be used, in its order. Anything else than plain file names of the folder is left out. */
export function pictureList(data: unknown): LoadingPicture[] {
  if (!Array.isArray(data)) return [];
  return (data as (Partial<LoadingPicture> & { order?: number } | null)[])
    .flatMap((p, i) => (typeof p?.file === 'string' && /^[\w-]+\.(webp|jpg|avif)$/.test(p.file) ? [{ file: p.file, caption: String(p.caption ?? ''), order: p.order ?? i }] : []))
    .sort((a, b) => a.order - b.order)
    .map(({ file, caption }) => ({ file, caption }));
}

/** Where this start begins: with the picture after the last one shown; with the first if there was none or it is gone. */
export const startAt = (list: readonly LoadingPicture[], last: string | null): number => (list.findIndex((p) => p.file === last) + 1) % Math.max(1, list.length);
