import { describe, expect, it } from 'vitest';
import { Speech } from '../../../src/game/events/carnival/speech';

function setUp(): { speech: Speech; log: string[]; seen: { up: boolean; cheers: number }; no: () => void } {
  const log: string[] = [];
  const seen = { up: false, cheers: 0 };
  let no = (): void => undefined;
  const events = {
    emit: (name: string, e: Record<string, unknown>) => void log.push(name === 'dialogue.show' ? `${String(e.speaker)}: ${String(e.text)}` : `${name} ${JSON.stringify(e)}`),
    on: (_: string, f: () => void) => ((no = f), () => undefined),
  };
  const speech = new Speech(
    { speaker: 'Narr', neighbour: 'Mann', waiting: ['gleich', 'moment'], lines: [{ text: 'eins', cheer: true }, { text: 'zwei' }], end: 'aus' },
    () => ({ x: 0, y: 0, z: 0, heading: 0, pitch: 0 }),
    { events: events as never, camera: () => undefined, up: () => seen.up, cheer: () => void seen.cheers++ },
  );
  return { speech, log, seen, no: () => no() };
}
const said = (log: string[]): string[] => log.filter((l) => /^(Narr|Mann)/.test(l));

describe('watching the opening', () => {
  it('chats until the jester is up, then every line of his speech, and gives the picture back', () => {
    const { speech, log, seen } = setUp();
    speech.start();
    speech.next();
    speech.next();
    expect(said(log)).toEqual(['Mann: gleich', 'Mann: moment', 'Mann: gleich']);
    seen.up = true;
    speech.update(0.1);
    speech.next();
    expect(seen.cheers).toBe(1);
    speech.next();
    expect(said(log).slice(3)).toEqual(['Narr: eins', 'Narr: zwei']);
    expect(speech.watching).toBe(false);
    expect(speech.done).toBe(true);
    expect(log).toContain('input.freeze {"frozen":false,"reason":"event"}');
  });

  it('goes on by itself', () => {
    const { speech, log, seen } = setUp();
    seen.up = true;
    speech.start();
    for (let i = 0; i < 60; i++) speech.update(0.1);
    expect(said(log)).toEqual(['Narr: eins', 'Narr: zwei']);
    expect(speech.watching).toBe(false);
  });

  it('"no" leaves at once, and it can be heard again', () => {
    const { speech, seen, no } = setUp();
    seen.up = true;
    speech.start();
    no();
    expect(speech.watching).toBe(false);
    expect(speech.done).toBe(false);
    speech.start();
    expect(speech.watching).toBe(true);
  });
});
