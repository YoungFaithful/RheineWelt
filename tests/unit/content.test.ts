// Broken content files: the message must name the file and the field.
import { describe, expect, it } from 'vitest';
import { buildContent, type RawContent } from '../../src/core/content';
import { readContent } from './content-helper';

const broken = (change: (c: any) => void): string => {
  const raw = readContent();
  change(raw);
  try {
    buildContent(raw as RawContent);
  } catch (e) {
    return (e as Error).message;
  }
  return 'accepted';
};
const find = (list: { id: string }[], id: string): any => list.find((x) => x.id === id);

describe('content checks', () => {
  it('accepts the real files', () => expect(broken(() => {})).toBe('accepted'));

  it.each<[string, (c: any) => void, RegExp]>([
    ['price as text', (c) => (find(c.items, 'kaffee').price = '2,20'), /content\/items\/kaffee\.json, field "price": must be a number/],
    ['three decimals', (c) => (find(c.items, 'kaffee').price = 2.205), /kaffee\.json, field "price": .*two decimals/],
    ['typing mistake', (c) => (find(c.items, 'kaffee').prize = 2), /kaffee\.json, field "prize": is not known/],
    ['unknown kind', (c) => (find(c.items, 'kaffee').kind = 'drink'), /kaffee\.json, field "kind": must be one of/],
    ['keeper', (c) => (c.shops[0].keeper = 'niemand'), /content\/shops\/backstube-morgenrot\.json, field "keeper": unknown person "niemand"/],
    ['goods', (c) => (c.shops[0].sells[2].item = 'schips'), /backstube-morgenrot\.json, field "sells\[2\]\.item": unknown item "schips"/],
    ['no price anywhere', (c) => delete find(c.items, 'kaffee').price, /field "sells\[2\]\.price": is missing here and in content\/items\/kaffee\.json/],
    ['money machine', (c) => (find(c.items, 'kaffee').sellPrice = 1.5), /kaffee\.json, field "sellPrice": .*60 %/],
    ['pick-up spot', (c) => (c.pickups[0].spots[3] = [51.1]), /content\/pickups\/pfand-schlossviertel\.json, field "spots\[3\]"/],
    ['balance', (c) => (c.balance.startMoney = -5), /content\/balance\.json, field "startMoney": must be at least 0/],
    ['person', (c) => (c.people[0].place = 'dort'), /content\/people\/frau-aydin\.json, field "place": unknown place "dort"/],
  ])('%s', (_name, change, message) => expect(broken(change)).toMatch(message));

  it('lists all problems at once', () => {
    const m = broken((c) => {
      c.balance.startMoney = 'viel';
      c.shops[0].keeper = 'x';
    });
    expect(m).toMatch(/startMoney/);
    expect(m).toMatch(/keeper/);
  });

  it('every keeper and every person has a place, and the game starts at one', () => {
    const c = buildContent(readContent());
    for (const s of c.shops.values()) expect(c.places.has(c.person(s.keeper).place), s.id).toBe(true);
    for (const id of [c.config.startPlace, ...c.config.vehicles.map((v) => v.place)]) expect(c.places.has(id), id).toBe(true);
  });

  it('rejects barriers that cannot be built', () => {
    const { barriers } = readContent();
    expect(barriers.length).toBeGreaterThan(0);
    expect(broken((c) => (c.barriers = [{ id: 'a', note: '', points: [[0, 0]] }]))).toMatch(/barrier a/);
    expect(broken((c) => (c.barriers = [{ id: 'a', note: '', points: [[0, 0], [1, NaN]] }]))).toMatch(/barrier a/);
    expect(broken((c) => (c.barriers = [barriers[0], barriers[0]]))).toMatch(/id of its own/);
  });
});
