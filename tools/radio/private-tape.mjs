// Writes the playlist for the owner's private tape: put audio files into public/radio/private/
// (sub-folders are fine), run `node tools/radio/private-tape.mjs`, restart `pnpm dev`.
// The folder is ignored by Git and left out of `pnpm build` unless VITE_PRIVATE_RADIO=1 is set.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../public/radio/private');
mkdirSync(dir, { recursive: true });

const files = readdirSync(dir, { recursive: true }).filter((f) => /\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i.test(f) && !basename(f).startsWith('.'));
const unusable = files.filter((f) => /[#?]/.test(f)); // cannot be part of a web address here
for (const f of unusable) console.log(`Ausgelassen, bitte ohne # und ? benennen: ${f}`);
const tracks = files
  .filter((f) => !unusable.includes(f))
  .sort()
  .map((f) => {
    // same rule as nameFromFile in src/audio/own-music.ts: "03 - Artist - Title.mp3"
    const name = basename(f).replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim().replace(/^\d{1,3}\s*[.)-]?\s+(?=\S)/, '');
    const [artist, ...rest] = name.split(/\s+[-–]\s+/);
    return { file: f.split(sep).join('/'), artist: rest.length ? artist : '', title: rest.length ? rest.join(' - ') : name };
  });
writeFileSync(join(dir, 'playlist.json'), `${JSON.stringify({ stations: [{ id: 'privat', slot: 'TAPE 2', name: 'Mixtape', tracks }] }, null, 2)}\n`);
console.log(`${tracks.length} Titel in ${dir}/playlist.json`);
