// Addresses of the files under public/: one helper builds them all, so that the game runs in a sub-folder too.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const FOLDERS = ['audio', 'brand', 'fonts', 'loading', 'models', 'overview', 'photo-fronts', 'radio', 'textures', 'vegetation', 'vendor', 'world', 'world-full'];
/** A string that starts with a folder of public/: '/models…', 'models/…' or url(models/…). 'audio/mpeg' is a kind of file, not an address. */
const ADDRESS = new RegExp(`(?:['"\`]|url\\(['"]?)(?:/(?:${FOLDERS.join('|')})(?![\\w-])|(?:audio/world|${FOLDERS.slice(1).join('|')})/)`, 'g');
const pastTheHelper = (code: string): string[] =>
  code.split('\n').filter((line) => !/^\s*(\/\/|\/?\*)/.test(line) && [...line.matchAll(ADDRESS)].some((m) => !line.slice(0, m.index).endsWith('dataUrl(')));

const withBase = async (base: string): Promise<(path: `/${string}`) => string> => {
  vi.stubEnv('BASE_URL', base);
  vi.resetModules();
  return (await import('../../src/core/base')).dataUrl;
};
afterEach(() => vi.unstubAllEnvs());

describe('addresses of data files', () => {
  it('stay as written by default and get the folder in front in a build with a base', async () => {
    expect((await withBase('/'))('/models/x.glb')).toBe('/models/x.glb');
    expect((await withBase('/game/'))('/models/x.glb')).toBe('/game/models/x.glb');
    expect((await withBase('./'))('/models/x.glb')).toBe('./models/x.glb');
  });

  it('are found by the search below', () => {
    for (const bad of ["load('/models/x.glb')", "load('/world')", 'load(`textures/${n}`)', "open('audio/world/')", '"url(fonts/x.woff2)"', 'a = dataUrl(\'/world\') + "/models/x"']) expect(pastTheHelper(bad), bad).toHaveLength(1);
    for (const good of ["load(dataUrl('/models/x.glb'))", 'url(${dataUrl(`/fonts/${n}.woff2`)})', "'audio/mpeg'", "isOn('overview')", "from './world/look'", "// '/world'"]) expect(pastTheHelper(good), good).toHaveLength(0);
  });

  it('all go through dataUrl() in src/', () => {
    const found = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts') && f !== join('core', 'base.ts'))
      .flatMap((f) => {
        const code = readFileSync(join('src', f), 'utf8');
        return [...pastTheHelper(code), ...(code.includes('BASE_URL') ? ['BASE_URL'] : [])].map((line) => `${f}: ${line.trim()}`);
      });
    expect(found).toEqual([]);
  });

  it('the search knows every folder of public/', () => {
    const there = readdirSync('public', { withFileTypes: true }).filter((e) => !e.isFile()).map((e) => e.name);
    expect(there.filter((name) => !FOLDERS.includes(name))).toEqual([]);
  });
});
