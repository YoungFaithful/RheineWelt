// "Eigene Kassette": the player's own audio files, read on this computer only.
// Nothing is uploaded or copied; the game keeps at most a handle to the chosen folder.
import type { Track } from './playlist';

const AUDIO: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg; codecs=opus',
};
const MAX_FILES = 3000;
const MAX_DEPTH = 5;

// Folder access as Chrome has it; not part of TypeScript's DOM types.
interface DirHandle {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<DirHandle | FileHandle>;
  queryPermission?(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'read' }): Promise<PermissionState>;
}
interface FileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
}
type Picker = (o: { id: string; mode: 'read' }) => Promise<DirHandle>;
const picker = (): Picker | null => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker?.bind(window) ?? null;

/** "Artist - Title.mp3" becomes artist and title; leading track numbers are dropped. */
export function nameFromFile(file: string): { artist: string; title: string } {
  const base = file.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const clean = base.replace(/^\d{1,3}\s*[.)-]?\s+(?=\S)/, '');
  const [artist, ...rest] = clean.split(/\s+[-–]\s+/);
  return rest.length ? { artist: artist as string, title: rest.join(' - ') } : { artist: '', title: clean };
}

function playable(name: string): boolean {
  if (name.startsWith('.')) return false;
  const type = AUDIO[name.split('.').pop()?.toLowerCase() ?? ''];
  return !!type && document.createElement('audio').canPlayType(type) !== '';
}

function toTrack(path: string, name: string, getFile: () => Promise<File>): Track {
  return {
    id: path,
    ...nameFromFile(name),
    async open() {
      const url = URL.createObjectURL(await getFile());
      return { url, release: () => URL.revokeObjectURL(url) };
    },
  };
}

async function readFolder(dir: DirHandle, path = '', depth = 0, out: Track[] = []): Promise<Track[]> {
  for await (const entry of dir.values()) {
    if (out.length >= MAX_FILES) break;
    if (entry.kind === 'directory') {
      if (depth < MAX_DEPTH) await readFolder(entry, `${path}${entry.name}/`, depth + 1, out);
    } else if (playable(entry.name)) out.push(toTrack(path + entry.name, entry.name, () => entry.getFile()));
  }
  return out;
}

export interface OwnFolder {
  name: string;
  tracks: Track[];
}

/** True where the browser can remember a folder (Chrome, Edge). Safari and Firefox cannot. */
export const canRemember = (): boolean => picker() !== null;

/** Opens the folder dialog. Call from a click. Null when the player cancels. */
export async function chooseFolder(): Promise<OwnFolder | null> {
  const pick = picker();
  if (!pick) return chooseFiles(true);
  let dir: DirHandle;
  try {
    dir = await pick({ id: 'kassette', mode: 'read' });
  } catch (err) {
    if ((err as DOMException).name === 'AbortError') return null;
    throw err;
  }
  await remember(dir);
  return { name: dir.name, tracks: await readFolder(dir) };
}

/** The ordinary file dialog, for a whole folder or for single files. Works everywhere, lasts for this visit. */
export function chooseFiles(folder: boolean): Promise<OwnFolder | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (folder) input.webkitdirectory = true;
    else input.accept = 'audio/*,' + Object.keys(AUDIO).map((e) => `.${e}`).join(',');
    input.addEventListener('cancel', () => resolve(null));
    input.addEventListener('change', () => resolve(fromFiles([...(input.files ?? [])])));
    input.click();
  });
}

function fromFiles(files: File[]): OwnFolder {
  const good = files.filter((f) => playable(f.name)).slice(0, MAX_FILES);
  const root = good[0]?.webkitRelativePath.split('/')[0];
  return {
    name: root || 'Einzelne Dateien',
    // without the folder's own name, so a track has the same id however the folder was opened
    tracks: good.map((f) => toTrack(f.webkitRelativePath.split('/').slice(1).join('/') || f.name, f.name, () => Promise.resolve(f))),
  };
}

/**
 * The folder from last time. Without a click it only opens if the browser still allows it;
 * `needsClick` then carries its name, and calling again with `ask` from a click asks the player.
 */
export async function reopenFolder(ask = false): Promise<{ folder: OwnFolder | null; needsClick: string | null }> {
  const dir = await recall();
  if (!dir) return { folder: null, needsClick: null };
  let state = (await dir.queryPermission?.({ mode: 'read' })) ?? 'granted';
  if (state === 'prompt' && ask) state = (await dir.requestPermission?.({ mode: 'read' })) ?? 'denied';
  if (state !== 'granted') return { folder: null, needsClick: dir.name };
  return { folder: { name: dir.name, tracks: await readFolder(dir) }, needsClick: null };
}

// ---- the handle lives in IndexedDB (localStorage cannot hold it)
function handles<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const open = indexedDB.open('suedwaerts.radio', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handles');
    open.onerror = () => resolve(null);
    open.onsuccess = () => {
      const db = open.result;
      const req = work(db.transaction('handles', mode).objectStore('handles'));
      const done = (result: T | null): void => {
        resolve(result);
        db.close();
      };
      req.onsuccess = () => done(req.result);
      req.onerror = () => done(null);
    };
  });
}
const remember = (dir: DirHandle): Promise<unknown> => handles('readwrite', (s) => s.put(dir, 'folder')).catch(() => null);
const recall = (): Promise<DirHandle | null> => (canRemember() ? handles<DirHandle>('readonly', (s) => s.get('folder') as IDBRequest<DirHandle>).catch(() => null) : Promise.resolve(null));
