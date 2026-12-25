// Decoded sounds of places left behind go again; what plays, and what belongs to the player's own car, stays.
import { afterEach, expect, it, vi } from 'vitest';
import type { Mixer } from '../../src/audio/mixer';
import { SoundBank } from '../../src/audio/world/bank';

const node = (): object => ({ connect: (to: unknown) => to, disconnect: () => undefined, gain: { value: 0, setTargetAtTime: () => undefined }, playbackRate: { value: 1, setTargetAtTime: () => undefined }, start: () => undefined, stop: () => undefined });

afterEach(() => vi.unstubAllGlobals());

it('keeps few sounds of places, the last used ones and those that play', async () => {
  const sources: { onended?: () => void }[] = [];
  const ctx = {
    currentTime: 0,
    createGain: node,
    createBufferSource: () => (sources.push(node() as { onended?: () => void }), sources.at(-1)),
    // 20 s of stereo: 7.7 MB
    decodeAudioData: async () => ({ length: 960_000, numberOfChannels: 2, duration: 20 }),
  };
  const sound = (id: string, group: string, loop: boolean): object => ({ id, group, kind: 'x', files: { ogg: id, m4a: id }, loop, length: 20, volume: 1 });
  const sounds = [...Array.from({ length: 8 }, (_, i) => sound(`bed${i}`, 'place', true)), sound('engine', 'vehicle', true)];
  vi.stubGlobal('Audio', class { canPlayType = (): string => 'maybe'; });
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ sounds }), arrayBuffer: async () => new ArrayBuffer(8) }));
  const bank = await SoundBank.open({ ctx, effects: node() } as unknown as Mixer);
  await bank.load('engine');
  await bank.load('bed0');
  const voice = bank.loop('bed0')!;
  for (let i = 1; i < 8; i++) {
    ctx.currentTime += 60;
    await bank.load(`bed${i}`);
  }
  expect(bank.ready('engine')).toBe(true);
  expect(bank.ready('bed0')).toBe(true);
  expect([1, 2, 3, 4, 5, 6, 7].filter((i) => bank.ready(`bed${i}`))).toEqual([5, 6, 7]);
  // no longer heard: now it counts as the last used
  voice.stop();
  sources[0]!.onended!();
  expect(bank.ready('bed0')).toBe(true);
  expect(bank.ready('bed5')).toBe(false);
});
