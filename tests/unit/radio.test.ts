// The radio's logic without sound: shuffling, changing tapes, resuming, settings, distances.
import { describe, expect, it } from 'vitest';
import { nameFromFile } from '../../src/audio/own-music';
import { Shuffle, Tapes, type Station, type Track } from '../../src/audio/playlist';
import { placeOutside } from '../../src/audio/radio';
import { RADIO_DEFAULTS, RADIO_KEY, loadRadioSettings, saveRadioSettings } from '../../src/audio/settings';

/** Repeatable random numbers. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}
const track = (id: string): Track => ({ id, title: id, artist: 'x', open: () => Promise.resolve({ url: id, release: () => {} }) });
const station = (id: string, tracks: string[]): Station => ({ id, slot: 'TAPE', name: id, tracks: tracks.map(track) });
const three = (): Station[] => [station('one', ['a', 'b', 'c']), station('two', ['d', 'e']), station('own', [])];

describe('shuffle', () => {
  it('plays every track once per round and never the same one twice in a row', () => {
    const ids = ['a', 'b', 'c', 'd'];
    for (let seed = 1; seed <= 200; seed++) {
      const s = new Shuffle(ids, seeded(seed));
      const played = [s.current];
      while (played.length < 40) played.push(s.next());
      for (let i = 1; i < played.length; i++) expect(played[i]).not.toBe(played[i - 1]);
      for (let r = 0; r < 40; r += 4) expect([...played.slice(r, r + 4)].sort()).toEqual(ids);
    }
  });

  it('repeats a tape with one track and stays silent on an empty one', () => {
    const one = new Shuffle(['a']);
    expect([one.current, one.next(), one.next()]).toEqual(['a', 'a', 'a']);
    const none = new Shuffle([]);
    expect([none.current, none.next()]).toEqual([null, null]);
  });

  it('starts with the wanted track and plays the others before it comes back', () => {
    const s = new Shuffle(['a', 'b', 'c'], seeded(5), 'b');
    expect(s.current).toBe('b');
    expect([s.next(), s.next()].sort()).toEqual(['a', 'c']);
  });
});

describe('tapes', () => {
  it('goes round all tapes and keeps the place on each', () => {
    const t = new Tapes(three(), undefined, seeded(3));
    const first = t.track?.id;
    t.position = 42;
    expect(t.nextStation().id).toBe('two');
    expect(t.position).toBe(0);
    t.position = 7;
    expect(t.nextStation().id).toBe('own');
    expect(t.track).toBeNull();
    expect(t.nextTrack()).toBeNull();
    expect(t.nextStation().id).toBe('one');
    expect([t.track?.id, t.position]).toEqual([first, 42]);
  });

  it('starts the next track at its beginning', () => {
    const t = new Tapes(three(), undefined, seeded(3));
    const before = t.track?.id;
    t.position = 42;
    expect(t.nextTrack()?.id).not.toBe(before);
    expect(t.position).toBe(0);
  });

  it('goes back through the tracks played, then forward to the same ones', () => {
    const t = new Tapes(three(), undefined, seeded(3));
    const first = t.track?.id;
    const second = t.nextTrack()?.id;
    t.position = 30;
    expect([t.previousTrack()?.id, t.position]).toEqual([first, 0]);
    t.position = 30;
    expect([t.previousTrack()?.id, t.position], 'nothing before: from its beginning').toEqual([first, 0]);
    expect(t.nextTrack()?.id).toBe(second);
  });

  it('resumes tape, track and second from a snapshot', () => {
    const t = new Tapes(three(), undefined, seeded(3));
    t.nextStation();
    t.position = 61.4;
    const again = new Tapes(three(), t.snapshot(), seeded(99));
    expect([again.station.id, again.track?.id, again.position]).toEqual(['two', t.track?.id, 61]);
  });

  it('forgets a spot whose track is gone, and an unknown tape', () => {
    const t = new Tapes(three(), { station: 'gone', spots: { one: { track: 'deleted', seconds: 50 } } });
    expect(t.station.id).toBe('one');
    expect(t.position).toBe(0);
    expect(['a', 'b', 'c']).toContain(t.track?.id);
  });

  it('keeps the spot of the own tape until its folder is opened again', () => {
    const saved = { station: 'own', spots: { own: { track: 'y.mp3', seconds: 30 } } };
    const t = new Tapes(three(), saved);
    expect(t.track).toBeNull();
    expect(t.snapshot()).toMatchObject(saved);
    t.setTracks('own', ['x.mp3', 'y.mp3', 'z.mp3'].map(track));
    expect([t.track?.id, t.position]).toEqual(['y.mp3', 30]);
  });
});

describe('radio settings', () => {
  const memory = (entry?: string) => {
    const data = new Map<string, string>(entry === undefined ? [] : [[RADIO_KEY, entry]]);
    return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  };

  it('writes and reads back, under its own key only', () => {
    const m = memory();
    const s = { on: false, volume: 0.35, carSound: false, station: 'two', spots: { two: { track: 'd', seconds: 12 } } };
    saveRadioSettings(s, m);
    expect(loadRadioSettings(m)).toEqual(s);
    expect([...m.data.keys()]).toEqual(['suedwaerts.radio.v1']);
  });

  it('falls back to defaults for missing, broken and impossible values', () => {
    expect(loadRadioSettings(memory())).toEqual(RADIO_DEFAULTS);
    expect(loadRadioSettings(memory('{not json'))).toEqual(RADIO_DEFAULTS);
    expect(loadRadioSettings(memory('null'))).toEqual(RADIO_DEFAULTS);
    expect(loadRadioSettings(memory('{"volume":7,"on":"yes","spots":{"a":null,"b":{"track":3}}}'))).toEqual({ ...RADIO_DEFAULTS, volume: 1 });
  });

  it('goes on without storage', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(loadRadioSettings(blocked)).toEqual(RADIO_DEFAULTS);
    expect(() => saveRadioSettings(RADIO_DEFAULTS, blocked)).not.toThrow();
    expect(loadRadioSettings(null)).toEqual(RADIO_DEFAULTS);
  });
});

it('is muffled and quiet beside the car and silent further away', () => {
  expect(placeOutside(2).gain).toBeLessThan(0.35);
  expect(placeOutside(2).cutoff).toBeLessThan(1000);
  expect(placeOutside(12).gain).toBeLessThan(placeOutside(2).gain);
  expect(placeOutside(24).gain).toBe(0);
  expect(placeOutside(500).gain).toBe(0);
});

it('reads artist and title from file names', () => {
  expect(nameFromFile('03 - Some Artist - Some Title.mp3')).toEqual({ artist: 'Some Artist', title: 'Some Title' });
  expect(nameFromFile('07. Intro.m4a')).toEqual({ artist: '', title: 'Intro' });
  expect(nameFromFile('Artist_Name - Title_One.flac')).toEqual({ artist: 'Artist Name', title: 'Title One' });
  expect(nameFromFile('1994.mp3')).toEqual({ artist: '', title: '1994' });
});
