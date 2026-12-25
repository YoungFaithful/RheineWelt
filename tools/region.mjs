// The region the game is built for: the folder regions/<REGION>/ (regions/README.md). The environment variable REGION
// picks another one. Whoever starts a Vite server of its own (configFile: false) passes `alias(root)` to it.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const REGION = process.env.REGION || 'de-0211-duesseldorf';

/** The folder of the region, absolute if `root` (the repository) is. */
export function regionDir(root) {
  const dir = join(root, 'regions', REGION);
  if (!existsSync(join(dir, 'region.json'))) throw new Error(`no region "${REGION}": ${join(dir, 'region.json')} is missing`);
  return dir;
}

/** What `@region/…` in the code stands for: `resolve.alias` of Vite. */
export const alias = (root) => ({ '@region': regionDir(root) });
