import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { UserConfig } from 'vite';
import { defineConfig } from 'vitest/config';
import { REGION, alias } from './tools/region.mjs';

// PORT lets a second copy of the repository (a worktree) run its own server next to the main one.
const port = Number(process.env.PORT) || 5174;

// The owner's private tape (public/radio/private/) must never get into a published build.
let outDir = '';
let publicDir = '';
let root = '';
// A whole city in public/world-full (`pnpm world:get --full`, about 7 GB) is not copied: only then this file copies
// public/ itself, without it. In every other build Vite copies as always, and not at all where the caller said so
// (tools/perf/lib.mjs links the folders).
let copies = false;
/** Copies as Vite does: links are followed, the copy holds files. */
function copyDir(from: string, to: string) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const a = join(from, name);
    if (a === join(publicDir, 'world-full') || a === join(publicDir, 'world-ready') || (a === join(publicDir, 'radio/private') && process.env.VITE_PRIVATE_RADIO !== '1')) continue;
    if (statSync(a).isDirectory()) copyDir(a, join(to, name));
    else copyFileSync(a, join(to, name));
  }
}
const withoutPrivateRadio = {
  name: 'without-private-radio',
  apply: 'build' as const,
  config(c: UserConfig) {
    copies = c.build?.copyPublicDir !== false && existsSync(resolve(c.root ?? '.', 'public/world-full'));
    return copies ? { build: { copyPublicDir: false } } : undefined;
  },
  configResolved(c: { root: string; publicDir: string; build: { outDir: string } }) {
    root = c.root;
    publicDir = c.publicDir;
    outDir = resolve(c.root, c.build.outDir); // an absolute --outDir stays as it is
  },
  closeBundle(error?: Error) {
    if (copies && !error) copyDir(publicDir, outDir);
    for (const name of ['world-full', 'world-ready']) rmSync(join(outDir, name), { recursive: true, force: true }); // a local link for trying out, hundreds of MB
    if (process.env.VITE_PRIVATE_RADIO !== '1') rmSync(join(outDir, 'radio/private'), { recursive: true, force: true });
    // for `pnpm preview`: a link, if the city is one that world:get unpacked here. A build to publish needs those folders uploaded beside it.
    for (const name of ['world-full', 'world-ready']) {
      const city = copies && !error && existsSync(join(publicDir, name)) ? realpathSync(join(publicDir, name)) : '';
      if (city.startsWith(join(realpathSync(root), 'worlds') + sep) && !lstatSync(join(outDir, name), { throwIfNoEntry: false })) symlinkSync(city, join(outDir, name), process.platform === 'win32' ? 'junction' : 'dir');
    }
  },
};

export default defineConfig({
  plugins: [withoutPrivateRadio],
  resolve: { alias: alias(import.meta.dirname) },
  server: {
    port,
    strictPort: true,
    host: '127.0.0.1',
    // other agents' worktrees, pictures and tools must not reload the game in the browser
    watch: { ignored: ['**/.claude/**', '**/docs/**', '**/tests/**', '**/tools/**', '**/data/**', '**/test-results/**', '**/dist/**', '**/worlds/**', '**/public/{world,world-full,world-ready,overview}/**'] },
  },
  preview: { port, strictPort: true, host: '127.0.0.1' },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  test: {
    include: ['tests/unit/**/*.test.ts', `regions/${REGION}/tests/unit/**/*.test.ts`],
    environment: 'node',
    testTimeout: 120000,
  },
});
