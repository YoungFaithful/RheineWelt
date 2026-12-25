// The car radio as the game drives it, its sound path, the remembered folder and the settings' own store: no browser, no sound.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEvents } from '../../src/core/events';
import type { Mixer } from '../../src/audio/mixer';
import type { Station } from '../../src/audio/playlist';

const seen = vi.hoisted(() => ({ log: [] as string[], sound: null as unknown as { running: boolean; onError(): void; onEnded(): void; onTime(s: number, left: number): void } }));
const say = (line: string): void => void (seen.log[seen.log.length - 1] !== line && seen.log.push(line));

vi.mock('../../src/audio/panel', () => ({
  createDisplay: () => ({ show: (s: string, t: string, v: number) => say(`show ${s} | ${t} | ${v}`), hide: () => say('hide'), device: () => {} }),
  createPausePanel: () => ({ show: () => {}, credits: () => {}, own: () => {}, ownError: () => {}, device: () => {} }),
}));
vi.mock('../../src/audio/library', async (real) => ({
  ...(await real<object>()),
  loadLibrary: async () => {
    const tape = (id: string, tracks: string[]): Station => ({ id, slot: id.toUpperCase(), name: id, tracks: tracks.map((t) => ({ id: t, title: t, artist: '', open: async () => ({ url: t, release: () => {} }) })) });
    return { stations: [tape('one', ['a']), tape('two', ['b'])], credits: [] };
  },
}));

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const store = new Map<string, string>();
let page: EventTarget;
beforeEach(() => {
  vi.resetModules();
  vi.doUnmock('../../src/audio/sound');
  vi.doUnmock('../../src/audio/mixer');
  vi.unstubAllGlobals();
  vi.useFakeTimers();
  seen.log.length = 0;
  store.clear();
  page = Object.assign(new EventTarget(), { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) });
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, createElement: () => ({ canPlayType: () => 'probably' }) }));
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  return () => void vi.useRealTimers();
});

describe('the radio in the car', () => {
  async function driving() {
    vi.doMock('../../src/audio/mixer', () => ({ createMixer: () => ({ ctx: { state: 'running' } }) }));
    vi.doMock('../../src/audio/sound', () => ({
      RadioSound: class {
        running = true;
        constructor() {
          seen.sound = this as never;
        }
        unlock(): void {}
        setPlace(): void {}
        setCarSound(): void {}
        rms = (): number => 0;
        setVolume = (v: number): void => say(`volume ${v}`);
        setDuck = (v: number): void => say(`duck ${v}`);
        click = (): void => say('click');
        pause = (): void => say('pause');
        resume = async (): Promise<void> => say('resume');
        play = async (s: { url: string }, from: number, fade: number): Promise<void> => say(`play ${s.url} ${from} ${fade}`);
      },
    }));
    const { createRadio } = await import('../../src/audio/radio');
    const events = createEvents();
    const radio = createRadio(events, {} as HTMLElement);
    await flush();
    events.emit('game.start', {} as never);
    events.emit('player.entered_vehicle', {} as never);
    vi.advanceTimersByTime(1000);
    await flush();
    const press = async (o: Partial<KeyboardEvent>): Promise<string[]> => {
      seen.log.length = 0;
      page.dispatchEvent(Object.assign(new Event('keydown'), o));
      await flush();
      return [...seen.log];
    };
    const pad = async (action: string): Promise<string[]> => {
      seen.log.length = 0;
      events.emit('input.action', { action } as never);
      await flush();
      return [...seen.log];
    };
    return { radio, events, press, pad };
  }

  it('starts on getting in; keys and buttons do the same things', async () => {
    const r = await driving();
    expect(seen.log).toEqual(['volume 0.6', 'click', 'show ONE · one | a | 0.6', 'play a 0 0.3']);
    expect(await r.press({ code: 'KeyB', key: 'b' })).toEqual(['show TWO · two | b | 0.6', 'click', 'play b 0 0.3']);
    expect(await r.pad('radioTape')).toEqual(['show ONE · one | a | 0.6', 'click', 'play a 0 0.3']);
    expect(await r.press({ code: 'KeyN', key: 'n' }), 'one track on the tape: it runs on').toEqual(['show ONE · one | a | 0.6', 'click']);
    expect(await r.pad('radioNext')).toEqual(['show ONE · one | a | 0.6', 'click']);
    expect(await r.pad('radioPrev'), 'from its beginning').toEqual(['show ONE · one | a | 0.6', 'click', 'play a 0 0.3']);
    expect(await r.press({ code: 'KeyT', key: 't' })).toEqual(['show RADIO | Aus | 0.6', 'pause']);
    expect(await r.pad('radioPower')).toEqual(['show ONE · one | a | 0.6', 'resume']);
    expect(await r.press({ code: 'Equal', key: '+' })).toEqual(['volume 0.7', 'show ONE · one | a | 0.7']);
    expect(await r.press({ code: 'Equal', key: '=', repeat: true }), 'held').toEqual(['volume 0.8', 'show ONE · one | a | 0.8']);
    expect(await r.press({ code: 'Minus', key: '-' })).toEqual(['volume 0.7', 'show ONE · one | a | 0.7']);
    expect(await r.pad('volumeUp')).toEqual(['volume 0.8', 'show ONE · one | a | 0.8']);
    expect(await r.pad('volumeDown')).toEqual(['volume 0.7', 'show ONE · one | a | 0.7']);
  });

  it('switched off, every button turns it on; the tape button also changes the tape', async () => {
    const r = await driving();
    await r.pad('radioPower');
    expect(await r.press({ code: 'KeyB', key: 'b' })).toEqual(['show TWO · two | b | 0.6', 'play b 0 0.3']);
    expect(JSON.parse(store.get('suedwaerts.radio.v1')!)).toMatchObject({ on: true, station: 'two' });
    await r.pad('radioPower');
    expect(await r.pad('radioNext')).toEqual(['show TWO · two | b | 0.6', 'resume']);
    await r.pad('radioPower');
    expect(await r.pad('radioPrev')).toEqual(['show TWO · two | b | 0.6', 'resume']);
  });

  it('hears no key held down, none with Ctrl, none while typing, none on foot or in the pause', async () => {
    const r = await driving();
    for (const o of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) expect(await r.press({ code: 'KeyB', key: 'b', ...o })).toEqual([]);
    page.addEventListener('keydown', () => {});
    const typed = Object.assign(new Event('keydown'), { code: 'KeyB', key: 'b' });
    Object.defineProperty(typed, 'target', { value: { closest: () => ({}) } });
    seen.log.length = 0;
    page.dispatchEvent(typed);
    expect(seen.log).toEqual([]);
    r.events.emit('game.paused', { paused: true });
    expect([...(await r.press({ code: 'KeyB', key: 'b' })), ...(await r.pad('volumeUp'))]).toEqual([]);
    r.events.emit('game.paused', { paused: false });
    r.events.emit('player.left_vehicle', {} as never);
    expect([...(await r.press({ code: 'KeyB', key: 'b' })), ...(await r.pad('volumeUp'))]).toEqual([]);
  });

  it('is quieter while somebody talks, goes on at the end of a track, stops out of earshot, and gives up after four bad files', async () => {
    const r = await driving();
    seen.log.length = 0;
    r.events.emit('dialogue.show', {} as never);
    r.events.emit('dialogue.hide', {});
    expect(seen.log).toEqual(['duck 0.22', 'duck 1']);
    seen.log.length = 0;
    seen.sound.onTime(100, 2);
    await flush();
    expect(seen.log).toEqual(['show ONE · one | a | 0.6', 'play a 0 3']);
    r.events.emit('player.moved', { x: 0, z: 0, mode: 'car' } as never);
    r.events.emit('player.left_vehicle', {} as never);
    seen.log.length = 0;
    r.events.emit('player.moved', { x: 10, z: 0, mode: 'foot' } as never);
    expect(seen.log).toEqual([]);
    r.events.emit('player.moved', { x: 30, z: 0, mode: 'foot' } as never);
    expect(seen.log).toEqual(['pause']);
    r.events.emit('player.moved', { x: 10, z: 0, mode: 'foot' } as never);
    await flush();
    expect(seen.log).toEqual(['pause', 'resume']);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    r.events.emit('player.entered_vehicle', {} as never);
    for (let i = 0; i < 4; i++) {
      seen.sound.onError();
      await flush();
    }
    expect(seen.log[seen.log.length - 1]).toBe('show ONE | Band lässt sich nicht abspielen | 0.6');
    expect(r.radio.state().playing).toBe(false);
  });
});

/** A node that remembers what it is, its values and where it goes. */
class Node {
  to: Node[] = [];
  type = '';
  buffer: { data: Float32Array[] } | null = null;
  fftSize = 0;
  started: number | null = null;
  gain = new Param(1);
  frequency = new Param(350);
  Q = new Param(1);
  constructor(readonly kind: string) {}
  connect(n: Node): Node {
    this.to.push(n);
    return n;
  }
  start(t: number): void {
    this.started = t;
  }
}
class Param {
  aims: number[] = [];
  constructor(public value: number) {}
  cancelScheduledValues(): void {}
  setTargetAtTime(v: number): void {
    this.aims.push(v);
  }
}
const round = (v: number): number => Math.round(v * 1000) / 1000 || 0;
/** Every way through the graph from a node to the end, as text. */
function ways(n: Node): string[] {
  const me = n.kind === 'filter' ? `${n.type} ${n.frequency.value} ${n.Q.value} ${n.gain.value}` : n.kind === 'gain' ? `gain ${n.gain.value}` : n.kind;
  return n.to.length ? n.to.flatMap((t) => ways(t).map((w) => `${me} > ${w}`)) : [me];
}

describe('the sound path', () => {
  async function path() {
    const sources: Node[] = [];
    const knocks: Node[] = [];
    const rooms: Node[] = [];
    const made = (kind: string, keep?: Node[]) => (): Node => {
      const n = new Node(kind);
      if (kind === 'filter') n.gain.value = 0;
      keep?.push(n);
      return n;
    };
    const ctx = {
      sampleRate: 1000, currentTime: 5, state: 'running', resume: async () => {},
      createGain: made('gain'), createBiquadFilter: made('filter'), createAnalyser: made('analyser'), createConvolver: made('echo', rooms),
      createMediaElementSource: made('player', sources), createBufferSource: made('noise', knocks),
      createBuffer: (channels: number, n: number) => {
        const data = Array.from({ length: channels }, () => new Float32Array(n));
        return { data, getChannelData: (c: number) => data[c] };
      },
    };
    const els: (EventTarget & { src: string; currentTime: number; duration: number; paused: boolean })[] = [];
    vi.stubGlobal('Audio', class extends EventTarget {
      src = '';
      currentTime = 3;
      duration = 10;
      paused = true;
      constructor() {
        super();
        els.push(this);
      }
      hasAttribute = (): boolean => this.src !== '';
      play = async (): Promise<void> => void (this.paused = false);
      pause = (): void => void (this.paused = true);
    });
    let n = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => ((n = (n * 7 + 3) % 10), n / 10));
    const { RadioSound } = await import('../../src/audio/sound');
    const sound = new RadioSound({ ctx, music: new Node('music') } as unknown as Mixer);
    return { sound, sources, knocks, rooms, els };
  }

  it('leads both players through the car stereo or past it, then door, place, talk and volume', async () => {
    const { sources, rooms } = await path();
    const end = 'lowpass 20000 0.7 0 > gain 0 > gain 1 > gain 0.5 > analyser > music';
    const box = 'gain 0 > gain 1 > highpass 75 0.7 0 > peaking 1100 0.8 2 > lowpass 9000 0.6 0';
    expect(sources).toHaveLength(2);
    for (const s of sources) expect(ways(s).sort()).toEqual([`player > gain 0 > gain 1 > gain 0 > ${end}`, `player > ${box} > echo > gain 0.16 > gain 1 > ${end}`, `player > ${box} > gain 1 > ${end}`]);
    const echo = rooms[0]!.buffer!.data;
    expect(echo.map((c) => c.length)).toEqual([100, 100]);
    expect(echo.map((c) => [c[0], c[1], c[99]].map((v) => round(v!)))).toEqual(ECHO);
  });

  it('a tape goes in with two knocks', async () => {
    const { sound, knocks } = await path();
    sound.click();
    expect(knocks.map((k) => [k.started, ways(k)[0]!.split(' > ').slice(0, 3).join(' > '), k.buffer!.data[0]!.length])).toEqual([[5, 'noise > bandpass 2300 1.2 0 > gain 0.7', 50], [5.11, 'noise > bandpass 900 1.2 0 > gain 1', 50]]);
    expect(knocks.map((k) => [k.buffer!.data[0]![0], k.buffer!.data[0]![1], k.buffer!.data[0]![49]].map((v) => round(v!)))).toEqual(KNOCKS);
  });

  it('reports only what the running player says, and nothing about the silence', async () => {
    const { sound, els } = await path();
    const said: string[] = [];
    sound.onTime = (s, left) => said.push(`time ${s} ${left}`);
    sound.onEnded = () => said.push('ended');
    sound.onError = () => said.push('error');
    const all = (i: number): string[] => {
      said.length = 0;
      for (const t of ['timeupdate', 'ended', 'error']) els[i]!.dispatchEvent(new Event(t));
      return [...said];
    };
    sound.unlock();
    expect([all(0), all(1)]).toEqual([[], []]);
    await sound.play({ url: 'a', release: () => {} }, 0, 1); // the other player takes over
    els[0]!.src = 'old';
    expect([all(0), all(1)]).toEqual([[], ['time 3 7', 'ended', 'error']]);
    els[1]!.paused = true;
    expect(all(1)).toEqual(['ended', 'error']);
  });
});

describe('what is remembered', () => {
  it('the folder: opened again, or its name when the browser wants a click, or nothing', async () => {
    const file = { kind: 'file', name: 'A - B.mp3', getFile: async () => null };
    let state = 'granted';
    const dir = { kind: 'directory', name: 'Musik', queryPermission: async () => state, requestPermission: async () => 'granted', async *values() { yield file; } };
    let kept: unknown = dir;
    let fails = false;
    let closed = 0;
    const ask = (o: { result?: unknown; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void }, bad = false) => (queueMicrotask(() => (bad ? o.onerror?.() : o.onsuccess?.())), o);
    const db = { transaction: () => ({ objectStore: () => ({ get: () => ask({ result: kept }, fails) }) }), close: () => closed++ };
    vi.stubGlobal('indexedDB', { open: (name: string, version: number) => (expect([name, version]).toEqual(['suedwaerts.radio', 1]), ask({ result: db })) });
    Object.assign(page, { showDirectoryPicker: () => {} });
    const { reopenFolder } = await import('../../src/audio/own-music');
    expect(await reopenFolder()).toMatchObject({ folder: { name: 'Musik', tracks: [{ id: 'A - B.mp3', artist: 'A', title: 'B' }] }, needsClick: null });
    state = 'prompt';
    expect(await reopenFolder()).toEqual({ folder: null, needsClick: 'Musik' });
    expect((await reopenFolder(true)).folder?.name).toBe('Musik');
    kept = undefined;
    expect(await reopenFolder()).toEqual({ folder: null, needsClick: null });
    fails = true;
    expect(await reopenFolder()).toEqual({ folder: null, needsClick: null });
    expect(closed).toBe(5);
  });

  it('the settings go to the browser’s own store; without one the radio has its defaults', async () => {
    const { loadRadioSettings, saveRadioSettings, RADIO_DEFAULTS } = await import('../../src/audio/settings');
    saveRadioSettings({ ...RADIO_DEFAULTS, volume: 0.2 });
    expect([...store.keys()]).toEqual(['suedwaerts.radio.v1']);
    expect(loadRadioSettings().volume).toBe(0.2);
    for (const none of [undefined, null]) {
      vi.stubGlobal('localStorage', none);
      expect(loadRadioSettings()).toEqual(RADIO_DEFAULTS);
      expect(() => saveRadioSettings(RADIO_DEFAULTS)).not.toThrow();
    }
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('blocked'); } });
    expect(loadRadioSettings()).toEqual(RADIO_DEFAULTS);
    expect(() => saveRadioSettings(RADIO_DEFAULTS)).not.toThrow();
  });
});

const ECHO = [[-0.4, -0.186, -0.001], [-0.4, -0.186, -0.001]];
const KNOCKS = [[-0.4, -0.167, 0], [-0.8, -0.835, 0]];
