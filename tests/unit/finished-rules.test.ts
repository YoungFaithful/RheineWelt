// Files of finished tiles are only right as long as the code that made them gives the same result. This notices when it changes.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { expect, it } from 'vitest';
import { RULES } from '../../src/world/finished';

const src = join(import.meta.dirname, '../../src');
const STEPS = ['world/mend/index.ts', 'world/drives/tile.ts', 'world/ground-picture.ts'];

/** The steps and all they import, types apart. */
function files(): string[] {
  const seen = new Set<string>();
  const go = (path: string): void => {
    if (seen.has(path)) return;
    seen.add(path);
    for (const [, names, from] of readFileSync(path, 'utf8').matchAll(/^(?:import|export) (?!type )([^;]*?)from '(\.[^']+)'/gm)) {
      const list = names!.replace(/[{}]/g, '').split(',').filter((n) => n.trim());
      if (list.length && list.every((n) => n.trim().startsWith('type '))) continue;
      const to = join(dirname(path), from!);
      go([`${to}.ts`, `${to}/index.ts`, to].find((p) => existsSync(p) && p.endsWith('.ts'))!);
    }
  };
  for (const f of STEPS) go(join(src, f));
  // how the steps are put together
  return [...seen, join(src, 'world/tiles/plan.ts')].sort();
}
/** Comments and the breaking of lines make no difference. */
const bare = (code: string): string => code.replace(/^\s*(\/\/|\/?\*).*$/gm, '').replace(/\s+/g, ' ');

it('pavements, drives and ground are worked out as when the finished tiles were made', () => {
  const sum = createHash('sha256').update(files().map((f) => `${relative(src, f)}\n${bare(readFileSync(f, 'utf8'))}`).join('\n')).digest('hex').slice(0, 16);
  expect(
    { rules: RULES, sum },
    'The code behind the finished tiles has changed. Run `node tools/bake/finished_ground.mjs --check --tiles=…` on a few tiles (docs/dev/baked-ground.md): if they come out the same, put the new sum here; if not, raise RULES in src/world/finished/index.ts as well.',
  ).toEqual({ rules: 1, sum: '90e7eb4c52a594e6' });
});
