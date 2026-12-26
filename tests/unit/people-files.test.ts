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
});

function library(answers: (() => unknown)[]) {
  const l = new FigureLibrary('');
  const loadAsync = vi.fn(async () => answers[Math.min(loadAsync.mock.calls.length, answers.length) - 1]!());
  (l as unknown as { loader: unknown }).loader = { loadAsync };
  return { l, loadAsync };
}
const broken = (status?: number) => () => {
  throw Object.assign(new Error('no file'), status ? { response: { status } } : {});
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
