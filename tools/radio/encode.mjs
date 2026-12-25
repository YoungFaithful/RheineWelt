// Makes the bundled tapes: compresses the originals into public/radio/ and writes public/radio/playlist.json.
// Usage: FFMPEG=/path/to/ffmpeg node tools/radio/encode.mjs [folder with the originals]
// Every track here must be CC0 or CC BY, checked on the page named in `source` (see CREDITS.md).
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_DATA } from '../paths.mjs';

const IN = process.argv[2] ?? `${GAME_DATA}/assets/audio/originals`;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../public/radio');
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';

const BY3 = ['CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/'];
const BY25 = ['CC BY 2.5', 'https://creativecommons.org/licenses/by/2.5/'];
const BY4 = ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'];
const CC0 = ['CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'];

// original file, artist, title, page the licence was checked on, licence, what of other artists is in it (CREDITS.md)
const TAPES = [
  {
    id: 'boombap', slot: 'TAPE 1', name: 'Boom Bap',
    tracks: [
      ['robbero-mr-wozzie.mp3', 'Robbero', 'Mr. Wozzie', 'https://ccmixter.org/files/Robbero/51883', BY3, '"Mysterium" and "Nocturnal" by Doxent Zsigmond (CC BY 3.0)'],
      ['robbero-this-beat.mp3', 'Robbero feat. Donnie Ozone', 'This Beat', 'https://ccmixter.org/files/Robbero/48909', BY3, 'vocals "This Beat" by Donnie Ozone (CC BY 3.0)'],
      ['robbero-unknown-things.mp3', 'Robbero', 'Unknown Things', 'https://ccmixter.org/files/Robbero/53070', BY3, '"Fading Things" by charlie_charles (CC BY 3.0)'],
      ['robbero-spheres.mp3', 'Robbero', 'Spheres', 'https://ccmixter.org/files/Robbero/43483', BY3, '"Spheres" by Doxent Zsigmond (CC BY 3.0)'],
      ['reiswerk-bounce.mp3', 'Reiswerk feat. Duco', 'Bounce', 'https://ccmixter.org/files/Reiswerk/53117', BY3, 'vocals "Bounce!" by Duco feat. NorbertSN, Freefade (CC BY 3.0)'],
      ['macleod-griphop.mp3', 'Kevin MacLeod', 'Griphop', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100413', BY4],
      ['macleod-got-funk.mp3', 'Kevin MacLeod', 'Got Funk', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1200005', BY4],
    ],
  },
  {
    id: 'feierabend', slot: 'CD-R', name: 'Feierabend',
    tracks: [
      ['bff-night-owl.flac', 'Broke For Free', 'Night Owl', 'https://archive.org/details/DirectionlessEP', BY3],
      ['lfm-chillin-with-a-drink.mp3', 'Loyalty Freak Music', "Chillin' with a drink at the club", 'https://loyaltyfreakmusic.com/music/to-chill-and-stay-awake/', CC0],
      ['lfm-sunglasses.mp3', 'Loyalty Freak Music', 'Sunglasses', 'https://loyaltyfreakmusic.com/music/instrumental-rb-beats-to-sing-or-rap-on/', CC0],
      ['robbero-dirtbag.mp3', 'Robbero feat. Brad Sucks', 'Dirtbag', 'https://ccmixter.org/files/Robbero/59244', BY25, 'vocals "Dirtbag" by Brad Sucks (CC BY 2.5)'],
      ['macleod-semi-funk.mp3', 'Kevin MacLeod', 'Semi-Funk', 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100083', BY4],
      ['purrplecat-lets-go-shopping.mp3', 'Purrple Cat', "Let's Go Shopping", 'https://purrplecat.itch.io/up-all-night', BY4],
      ['purrplecat-this-feeling.mp3', 'Purrple Cat', 'This Feeling', 'https://purrplecat.itch.io/indigo-dreams', BY4],
      ['purrplecat-saturday-morning.mp3', 'Purrple Cat', 'Saturday Morning', 'https://purrplecat.itch.io/indigo-dreams', BY4],
    ],
  },
];

// near-silent beginnings and ends are cut: on a radio they sound like a fault
const CUT = 'silenceremove=start_periods=1:start_threshold=-36dB:start_silence=0.05,areverse';
const LOUDNESS = `${CUT},${CUT},loudnorm=I=-16:TP=-1.5:LRA=11`;

/** Two passes: measure, then only turn the whole track up or down. */
function encode(from, to, tags) {
  const measure = execFileSync('/bin/sh', ['-c', '"$0" -hide_banner -nostats -i "$1" -vn -af "$2" -f null - 2>&1', FFMPEG, from, `${LOUDNESS}:print_format=json`], { encoding: 'utf8' });
  const m = JSON.parse(measure.slice(measure.lastIndexOf('{'), measure.lastIndexOf('}') + 1));
  const set = `${LOUDNESS}:linear=true:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}`;
  execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', from, '-map', '0:a:0', '-map_metadata', '-1', ...Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]), '-af', set, '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '104k', '-abr', '1', to]);
}

let bytes = 0;
const stations = TAPES.map(({ tracks, ...tape }) => {
  mkdirSync(join(OUT, tape.id), { recursive: true });
  return {
    ...tape,
    tracks: tracks.map(([original, artist, title, source, [licence, licenceUrl], uses]) => {
      const file = `${tape.id}/${original.replace(/\.[^.]+$/, '')}.mp3`;
      encode(join(IN, original), join(OUT, file), { artist, title, copyright: `${licence} ${licenceUrl}`, comment: source });
      const size = statSync(join(OUT, file)).size;
      bytes += size;
      console.log(`${(size / 1e6).toFixed(1)} MB  ${file}`);
      return { file, artist, title, source, licence, licenceUrl, ...(uses && { uses }) };
    }),
  };
});
writeFileSync(join(OUT, 'playlist.json'), `${JSON.stringify({ stations }, null, 2)}\n`);
console.log(`${(bytes / 1e6).toFixed(1)} MB in all`);
