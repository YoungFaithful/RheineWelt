// No two rivals of a race look alike: over every course, on every level and in every class.
import { describe, expect, it } from 'vitest';
import { FIELD } from '../../../src/game/street';
import { finaleOf, levelsOf, shaped } from '../../../src/game/street/career/rules';
import { RACES } from '../../../src/game/street/races/defs';
import { MOTORWAY_RACES } from '../../../src/game/street/races/motorway';
import { isFromFile, kindsOf, looksOf } from '../../../src/game/street/races/lineup';
import type { RaceDef } from '../../../src/game/street/races/rules';
import { KINDS, kindOf } from '../../../src/vehicles/kinds';

const all = [...new Set([...RACES, ...MOTORWAY_RACES])];
const levels = levelsOf(all);
const finale = finaleOf(all, levels);
/** As the career drives them, and without it; the most rivals there are: on leicht one stays away. */
const raced: RaceDef[] = [...all.map((d) => shaped(d, levels.get(d.id)!, d.id === finale)), ...all];

describe('the rivals of a race', () => {
  it('differ in plate, and in model or paint, on every course', () => {
    let fields = 0;
    const twins = new Set<string>();
    for (const d of raced) {
      const kinds = kindsOf(d, d.field ?? FIELD[d.tier]);
      const looks = looksOf(kinds);
      if (kinds.length > 1) fields++;
      expect(kinds.every((k) => KINDS.has(k)), `${d.id}: ${kinds}`).toBe(true);
      expect(new Set(looks.map((l) => l.plate)).size, d.id).toBe(kinds.length);
      expect(new Set(looks.map((l) => l.sign)).size, d.id).toBe(kinds.length);
      expect(new Set(kinds.map((k, i) => `${k} ${looks[i]!.colour}`)).size, `${d.id}: ${kinds}`).toBe(kinds.length);
      if (new Set(kinds).size < kinds.length) twins.add(kinds.join(' '));
    }
    expect(fields).toBeGreaterThan(20);
    // only the slowest class has two of one model: nothing else is as slow as its hatchback
    expect([...twins]).toEqual(['saloon_diesel hatch hatch']);
  });
  it('two of one model get two paints, one made in code keeps its own when it is alone', () => {
    const [a, b, c] = looksOf(['roadster', 'hatch', 'hatch']);
    expect(a!.colour).toBeNull();
    expect(b!.colour).not.toBeNull();
    expect(b!.colour).not.toBe(c!.colour);
    expect(looksOf(['hatch'])[0]!.colour).not.toBeNull();
    const [d, e] = looksOf(['roadster', 'roadster']);
    expect(d!.colour).not.toBe(e!.colour);
  });
  it('knows which models come from a file', () => {
    const models = { vehicle: () => ({ root: { traverse() {} }, setLamp() {}, wheels: [], fromFile: true }) } as never;
    for (const k of new Set(raced.flatMap((d) => d.field ?? FIELD[d.tier]))) expect(kindOf(k).view(models).fromFile, k).toBe(isFromFile(k));
  });
});
