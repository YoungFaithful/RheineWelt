// The year in what grows (src/world/season.ts), the days of the Christmas markets and the snow of a mild winter.
import { ShaderLib, MeshStandardMaterial, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { DECIDUOUS, bareOn, lawnOn, leafOn } from '../../src/world/season';
import { foliageMaterial } from '../../src/world/vegetation/foliage';
import { marketsOpen, setMarketDay } from '../../src/world/market/plan';
import { Forecast } from '../../src/world/weather/forecast';
import manifest from '../../public/vegetation/manifest.json';

const days = Array.from({ length: 365 }, (_, i) => {
  const d = new Date(Date.UTC(2006, 0, 1 + i));
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate() };
});

describe('the year', () => {
  it('moves a little every day, never by a jump, also over New Year', () => {
    days.forEach((d, i) => {
      const next = days[(i + 1) % 365]!;
      expect(Math.abs(lawnOn(next) - lawnOn(d)), JSON.stringify(d)).toBeLessThan(0.08);
      leafOn(next).forEach((v, k) => expect(Math.abs(v - leafOn(d)[k]!), JSON.stringify(d)).toBeLessThan(0.08));
    });
  });
  it('is dull at Christmas, green in summer, golden in October, fresh in May', () => {
    expect([lawnOn({ month: 12, day: 25 }), lawnOn({ month: 7, day: 15 })]).toEqual([1, 0]);
    expect(leafOn({ month: 7, day: 15 })).toEqual([0, 0, 1]);
    expect(leafOn({ month: 10, day: 20 })[0]).toBeGreaterThan(0.8);
    expect(leafOn({ month: 5, day: 5 })[1]).toBeGreaterThan(0.5);
  });
  it('has few leaves on the day the trees change over, so that the step is small', () => {
    const steps = days.filter((d, i) => bareOn(d) !== bareOn(days[(i + 1) % 365]!));
    expect(steps).toHaveLength(2);
    for (const d of [{ month: 11, day: 9 }, { month: 4, day: 1 }]) expect(leafOn(d)[2]).toBeLessThan(0.45);
  });
  it('reaches the near leaves: three.js defines USE_INSTANCING in the vertex shader only', () => {
    const shader = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader };
    foliageMaterial(new MeshStandardMaterial()).onBeforeCompile(shader as never, null as unknown as WebGLRenderer);
    const runs = shader.fragmentShader.replace(/#ifdef USE_INSTANCING\n[\s\S]*?\n#endif/g, '');
    expect(runs).toContain('diffuseColor.rgb = leafYear(');
    expect(runs).toContain('uYear.z');
    expect(runs).not.toContain('vTree');
  });
  it('names only species that exist', () => {
    for (const id of DECIDUOUS) expect(Object.keys(manifest.species)).toContain(id);
  });
});

it('Christmas markets stand in their weeks only, and always without a calendar', () => {
  const open = (day: string | null): boolean => (setMarketDay(day), marketsOpen());
  expect([open('2005-12-25'), open('2006-02-27'), open('2006-07-15'), open('2005-11-22'), open(null)]).toEqual([true, false, false, true, true]);
});

it('snow falls on a few days after New Year, never in the December of the story', () => {
  const snow: Record<number, number> = {};
  for (let seed = 1; seed <= 200; seed++) {
    const f = new Forecast(seed, { month: 12, date: 25, mild: true });
    for (let n = 0; n < 120; n++) {
      const d = f.day(n);
      if (d.spells.some((s) => s.state === 'snow')) snow[d.month] = (snow[d.month] ?? 0) + 1;
    }
  }
  const share = (month: number, length: number): number => (snow[month] ?? 0) / (200 * length);
  expect([snow[12], snow[3], snow[4]]).toEqual([undefined, undefined, undefined]);
  for (const s of [share(1, 31), share(2, 28)]) {
    expect(s).toBeGreaterThan(0.06);
    expect(s).toBeLessThan(0.2);
  }
});
