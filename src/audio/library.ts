// The tapes that come with the game: `public/radio/playlist.json`, plus a private
// tape where there is one (`public/radio/private/`, never in Git, not in a build unless asked for).
import type { Station, Track } from './playlist';
import { dataUrl } from '../core/base';

export interface TrackEntry {
  file: string;
  title: string;
  artist: string;
  /** Page the licence was checked on. Missing for private files. */
  source?: string;
  licence?: string;
  licenceUrl?: string;
  /** Recordings of other artists in the track, with their licence. */
  uses?: string;
}
interface StationEntry extends Omit<Station, 'tracks'> {
  tracks: TrackEntry[];
}
interface PlaylistFile {
  stations: StationEntry[];
}

export const OWN = 'eigene';
/** The player's own tape before a folder is chosen. */
export const emptyOwnTape = (): Station => ({ id: OWN, slot: 'KASSETTE', name: 'Eigene Kassette', tracks: [] });

/** The private tape is looked for in development and in a build made with VITE_PRIVATE_RADIO=1. */
const PRIVATE = import.meta.env.DEV || import.meta.env.VITE_PRIVATE_RADIO === '1';

async function readList(url: string): Promise<PlaylistFile | null> {
  try {
    const res = await fetch(url);
    // the dev server answers unknown addresses with the game's own page
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return null;
    return (await res.json()) as PlaylistFile;
  } catch {
    return null;
  }
}

function toStation(base: string, s: StationEntry): Station {
  const tracks: Track[] = s.tracks.map((t) => ({
    id: t.file,
    title: t.title,
    artist: t.artist,
    // encodeURI, not encodeURIComponent: the dev server finds "&" and "," only when they stay as they are
    open: () => Promise.resolve({ url: base + encodeURI(t.file), release: () => {} }),
  }));
  return { id: s.id, slot: s.slot, name: s.name, tracks };
}

/** All tapes, the player's own (still empty) one last; and the credits of the bundled music. */
export async function loadLibrary(root = dataUrl('/radio/')): Promise<{ stations: Station[]; credits: TrackEntry[] }> {
  const [bundled, own] = await Promise.all([readList(`${root}playlist.json`), PRIVATE ? readList(`${root}private/playlist.json`) : null]);
  const stations = [
    ...(bundled?.stations ?? []).map((s) => toStation(root, s)),
    ...(own?.stations ?? []).map((s) => toStation(`${root}private/`, s)),
  ].filter((s) => s.tracks.length > 0);
  stations.push(emptyOwnTape());
  return { stations, credits: (bundled?.stations ?? []).flatMap((s) => s.tracks) };
}
