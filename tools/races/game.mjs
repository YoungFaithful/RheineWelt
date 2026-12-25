// The game's own modules in node, and the files of a joined world. No browser, no port.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'vite';
import { alias } from '../region.mjs';

/** Loads modules of src/ through vite; `cache` = a folder outside the repo, so that nothing is written into node_modules. */
export async function gameModules(cache, paths) {
  const vite = await createServer({ configFile: false, root: process.cwd(), resolve: { alias: alias(process.cwd()) }, cacheDir: `${cache}/vite`, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  const out = {};
  for (const p of paths) Object.assign(out, await vite.ssrLoadModule(p));
  await vite.close();
  return out;
}

/** The race line as the game builds it (lineOf in src/game/street/index.ts): it is told how wide the carriageway is. */
export function lineOn(Line, net, shared = null) { // `shared`: one table of widths for all lines, for the search: much faster, a few centimetres less exact
  return class extends Line {
    constructor(corners, closed) {
      const seen = shared ?? new Map();
      super(corners, closed, (x, z) => {
        const key = `${Math.round(x / 12)},${Math.round(z / 12)}`;
        if (!seen.has(key)) seen.set(key, Math.max(2.4, (net.nearestRoad(x, z, { for: 'car', maxDistance: 15 })?.width ?? 6) / 2 - 0.2));
        return seen.get(key);
      });
    }
  };
}

export const bytes = (f) => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
export const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
export const has = existsSync;
export const size = (f) => (existsSync(f) ? statSync(f).size : 0);
