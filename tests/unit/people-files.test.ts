// Files of the people pack that do not arrive at the first request.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FigureLibrary } from '../../src/people/library';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function library(answers: (() => unknown)[]) {
  const l = new FigureLibrary('');
  const loadAsync = vi.fn(async () => answers[Math.min(loadAsync.mock.calls.length, answers.length) - 1]!());
  (l as unknown as { loader: unknown }).loader = { loadAsync };
  return { l, loadAsync };
}
/** Without a status: the line broke, as `fetch` reports it. */
const broken = (status?: number) => () => {
  throw status ? Object.assign(new Error('no file'), { response: { status } }) : new TypeError('Failed to fetch');
};
const there = () => ({ scene: 'there' });

it('a file that fails is asked for again, after longer and longer pauses, and everybody waiting gets it', async () => {
  const { l, loadAsync } = library([broken(), broken(503), there]);
  const both = Promise.all([l.file('a.far.glb'), l.file('a.far.glb')]);
  await vi.advanceTimersByTimeAsync(900);
  expect(loadAsync).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(200);
  expect(loadAsync).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2000);
  expect((await both).map((g) => g?.scene)).toEqual(['there', 'there']);
  expect(loadAsync).toHaveBeenCalledTimes(3);
});

it('a file the server does not have is not asked for again', async () => {
  const { l, loadAsync } = library([broken(404)]);
  expect(await l.file('a.far.glb')).toBeNull();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(loadAsync).toHaveBeenCalledTimes(1);
});

it('a page of text instead of the model is not asked for again', async () => {
  // what the dev server answers for a file that is missing: 200 and its start page, read by the real loader
  const fetched = vi.fn(async () => new Response('<!doctype html><title>x</title>', { status: 200, headers: { 'content-type': 'text/html' } }));
  vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('ProgressEvent', Event); // node has none, the loader makes some
  let got: unknown = 'waiting';
  void new FigureLibrary('http://game').file('a.far.glb').then((g) => (got = g));
  await vi.waitFor(() => expect(got).toBeNull());
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetched).toHaveBeenCalledTimes(1);
});

it('a file that keeps failing counts as missing after four requests, and nobody waits longer', async () => {
  const { l, loadAsync } = library([broken(500)]);
  let got: unknown = 'waiting';
  void l.file('a.far.glb').then((g) => (got = g));
  await vi.advanceTimersByTimeAsync(6900);
  expect(got).toBe('waiting');
  await vi.advanceTimersByTimeAsync(200);
  expect(got).toBeNull();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(loadAsync).toHaveBeenCalledTimes(4);
});
