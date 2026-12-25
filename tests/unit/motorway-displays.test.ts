import { describe, expect, it } from 'vitest';
import { MotorwayDisplays, forAir, type DisplayGantry } from '../../src/world/motorway/displays';

const air = { rain: 0, snow: 0, snowCover: 0, visibility: 9000 };
const gantry: DisplayGantry = { id: 'A 57 90.3 +', line: 0, from: 0, to: 2000, limit: 120, r: 0, lanes: [[0, 6, 0]], board: [0, 8, 0] };

describe('electronic signs over the motorway', () => {
  it('asks for less the worse the weather', () => {
    expect([air, { ...air, rain: 0.4 }, { ...air, rain: 0.9 }, { ...air, visibility: 90 }].map((a) => forAir(a).limit)).toEqual([null, 100, 80, 60]);
  });

  it('shows the lower of the road and the weather, and what was set by hand before both', () => {
    const d = new MotorwayDisplays();
    expect(d.shown(gantry)).toEqual({ limit: 120, warning: null });
    d.weather({ ...air, rain: 0.9 });
    expect(d.shown(gantry)).toEqual({ limit: 80, warning: 'REGEN' });
    d.set(gantry.id, 62, 'STAU');
    expect(d.shown(gantry)).toEqual({ limit: 60, warning: 'STAU' });
    d.set(gantry.id, undefined);
    expect(d.shown({ ...gantry, limit: null })).toEqual({ limit: 80, warning: 'REGEN' });
  });
});
