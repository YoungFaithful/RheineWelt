// Who the player plays (src/avatar/): the choice, its forms in texts, the saved game, and the change of the figure.
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createAvatar } from '../../../src/avatar';
import { AVATARS, avatar, avatarFigure, cleanAvatar, mixedOrder, setAvatar, type Avatar } from '../../../src/avatar/choice';
import { form, worded } from '../../../src/avatar/words';
import { EventBus, type GameEvents } from '../../../src/core/events';
import { SaveService } from '../../../src/core/save';
import { figureOf } from '../../../src/people/cast';

afterEach(() => setAvatar(null));

const memory = (first: Record<string, string> = {}) => {
  const data = new Map(Object.entries(first));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};

describe('choice', () => {
  it('has three figures of their own, each with its files and its picture', () => {
    const pack = JSON.parse(readFileSync('public/models/people/manifest.json', 'utf8')) as { figures: { id: string; lod: Record<'near' | 'far', { file: string }> }[] };
    const ids = Object.values(AVATARS).map((a) => a.figure);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) {
      const f = pack.figures.find((o) => o.id === id)!;
      for (const file of [f.lod.near.file, f.lod.far.file, `portraits/${id}.webp`]) expect(existsSync(`public/models/people/${file}`), file).toBe(true);
    }
  });

  it('puts each of the three first equally often', () => {
    const first: Record<string, number> = {};
    let n = 0;
    const even = () => ((n = (n * 16807 + 11) % 2147483647) / 2147483647);
    for (let i = 0; i < 6000; i++) {
      const order = mixedOrder(even);
      expect([...order].sort()).toEqual(['man', 'nonbinary', 'woman']);
      first[order[0]!] = (first[order[0]!] ?? 0) + 1;
    }
    for (const k of Object.keys(AVATARS)) expect(Math.abs(first[k]! - 2000), k).toBeLessThan(200);
  });

  it('takes only what it knows from a saved game', () => {
    expect(cleanAvatar({ who: 'nonbinary' })).toBe('nonbinary');
    for (const raw of [null, undefined, 'man', {}, { who: 3 }, { who: 'toString' }, { who: 'x' }]) expect(cleanAvatar(raw)).toBeNull();
  });

  it('is the figure of everybody called "player", and of nobody else', () => {
    const others = figureOf('frau-aydin');
    for (const who of Object.keys(AVATARS) as Avatar[]) {
      setAvatar(who);
      expect(figureOf('player')).toBe(AVATARS[who].figure);
      expect(figureOf('frau-aydin')).toBe(others);
    }
  });
});

describe('words', () => {
  it('picks the form by the choice, and the neutral one while nobody has chosen', () => {
    const line = 'Umdrehen, {Mädche|Jung|Kind}. {interact} – weiter, {rennen}';
    const said = (who: Avatar | null) => (setAvatar(who), worded(line));
    expect(said('woman')).toBe('Umdrehen, Mädche. {interact} – weiter, {rennen}');
    expect(said('man')).toBe('Umdrehen, Jung. {interact} – weiter, {rennen}');
    expect(said('nonbinary')).toBe('Umdrehen, Kind. {interact} – weiter, {rennen}');
    expect(said(null)).toBe(said('nonbinary'));
  });

  it('fills several forms and empty ones', () => {
    setAvatar('woman');
    expect(worded('{die|der|} {A|B|C}{|x|y}!')).toBe('die A!');
    expect(form('Königin', 'König', 'Majestät')).toBe('Königin');
  });
});

describe('saved game', () => {
  const KEY = (() => {
    let key = '';
    new SaveService({ getItem: (k) => ((key = k), null), setItem: () => {}, removeItem: () => {} });
    return key;
  })();
  const play = (store: ReturnType<typeof memory>) => {
    const events = new EventBus<GameEvents>();
    const save = new SaveService(store);
    const worn: string[] = [];
    // as main.ts does it: a fresh start clears the save first
    events.on('game.start', ({ fresh }) => void (fresh && save.clear()));
    createAvatar({ events, save, models: { dressPlayer: (id: string) => void worn.push(id) } as never });
    return { events, save, worn };
  };

  it('keeps the choice of a new game, and it is there the next time', () => {
    const store = memory();
    const g = play(store);
    expect(avatar()).toBeNull();
    g.events.emit('avatar.set', { who: 'nonbinary' });
    expect(g.worn).toEqual([AVATARS.nonbinary.figure]);
    expect(store.getItem(KEY), 'nothing is written before the game starts').toBeNull();
    g.events.emit('game.start', { fresh: true });
    setAvatar(null);
    play(store);
    expect(avatar()).toBe('nonbinary');
    expect(avatarFigure()).toBe(AVATARS.nonbinary.figure);
  });

  it('a save from before there was a choice stays whole and gets one', () => {
    const store = memory({ [KEY]: JSON.stringify({ game: { money: 7 } }) });
    const g = play(store);
    expect(avatar()).toBeNull();
    expect(g.save.hasSave()).toBe(true);
    g.events.emit('avatar.set', { who: 'woman' });
    g.events.emit('game.start', { fresh: false });
    expect(JSON.parse(store.getItem(KEY)!)).toEqual({ game: { money: 7 }, avatar: { who: 'woman' } });
  });

  it('a change while playing is kept at once', () => {
    const store = memory({ [KEY]: JSON.stringify({ avatar: { who: 'man' } }) });
    const g = play(store);
    expect(avatar()).toBe('man');
    g.events.emit('game.start', { fresh: false });
    g.events.emit('avatar.set', { who: 'woman' });
    expect(JSON.parse(store.getItem(KEY)!)).toEqual({ avatar: { who: 'woman' } });
  });
});
