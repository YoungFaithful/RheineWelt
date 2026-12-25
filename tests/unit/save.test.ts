// The save service (src/core/save.ts): where the save lies, and that it comes back.
import { describe, expect, it } from 'vitest';
import { SaveService } from '../../src/core/save';

const store = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};

describe('the save', () => {
  it('lies under the key that existing saves of Düsseldorf have: with another one every player starts from zero', () => {
    const disk = store();
    new SaveService(disk).set('cheats', { used: [] });
    expect([...disk.data.keys()]).toEqual(['suedwaerts.save.v1']);
  });

  it('comes back section by section, and is gone after clearing', () => {
    const disk = store();
    const save = new SaveService(disk);
    expect(save.hasSave()).toBe(false);
    save.set('parked', { gone: ['a', 'b'] });
    save.set('game', { v: 2, money: 123 });
    const again = new SaveService(disk);
    expect([again.get('parked'), again.get('game'), again.get('street')]).toEqual([{ gone: ['a', 'b'] }, { v: 2, money: 123 }, null]);
    again.clear();
    expect(new SaveService(disk).hasSave()).toBe(false);
  });

  it('goes on in memory when the storage is full', () => {
    const save = new SaveService({ ...store(), setItem: () => { throw new Error('full'); } });
    expect(() => save.set('parked', { gone: ['a'] })).not.toThrow();
    expect(save.get('parked')).toEqual({ gone: ['a'] });
  });
});
