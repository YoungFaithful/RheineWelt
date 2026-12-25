// Where the large folders outside the repository lie; the JavaScript half of tools/game_paths.py (same rules, same result).
//   import { GAME_DATA, GAME_RAW, GAME_WORLD, GAME_AREA_WORLD } from './paths.mjs'
//   node tools/paths.mjs                       prints the table: name, folder, where the value came from
//   eval "$(node tools/paths.mjs --sh)"        sets the four variables in a shell script
//
// Each value is looked up in this order: the process environment, <repo>/.env.local, ~/.config/rheinewelt/paths.env,
// the default inside the repository. GAME_PATHS_FILE=<file> is read instead of the two files. paths.example.env explains
// the variables. AREA_HOME, AREA_WORLD, AREA_LIVE and BAKE_RAW are not among them: some bake tools behave differently as
// soon as those exist, so they are given per run and never read from a file.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGION } from './region.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DEFAULTS = { // in this order: a value may name HOME and the variables above it
  GAME_DATA: 'data', // working data of the bake tools: layers, landmarks, assets, full/ ...
  GAME_RAW: '$GAME_DATA/raw', // downloaded state files of the first square kilometre
  GAME_WORLD: `worlds/${REGION}/world`, // the baked centre, four tiles
  GAME_AREA_WORLD: 'data/world-full', // the baked larger world
};

/** NAME=value lines; an `export` in front, quotes around the value and lines starting with # are allowed. */
function read(file) {
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = /^("[^"]*"|'[^']*')$/.test(m[2]) ? m[2].slice(1, -1) : m[2];
  }
  return out;
}

const one = process.env.GAME_PATHS_FILE;
const files = one ? [one] : [join(ROOT, '.env.local'), join(homedir(), '.config/rheinewelt/paths.env')].filter((f) => statSync(f, { throwIfNoEntry: false })?.isFile());
const sources = [['environment', process.env], ...files.map((f) => [f, read(f)]), ['default', DEFAULTS]];
const known = { HOME: homedir() };
const from = {}; // where each value was found
for (const name of Object.keys(DEFAULTS)) {
  const [where, values] = sources.find(([, s]) => s[name]);
  from[name] = where;
  known[name] = resolve(ROOT, values[name].replace(/^~(?=\/|$)/, '$HOME').replace(/\$(?:\{(\w+)\}|(\w+))/g, (_, a, b) => {
    if (!((a ?? b) in known)) throw new Error(`game paths: $${a ?? b} is not known here (HOME and the variables before this one are)`);
    return known[a ?? b];
  }));
}
export const { GAME_DATA, GAME_RAW, GAME_WORLD, GAME_AREA_WORLD } = known;

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sh = process.argv.includes('--sh');
  for (const [name, where] of Object.entries(from)) console.log(sh ? `${name}='${known[name].replaceAll("'", "'\\''")}'` : `${name.padEnd(16)} ${known[name]}  (${where})`);
}
