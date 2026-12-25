// Names of districts and quarters (src/ui/district/, content/districts.json): known places, a drive along
// a boundary, and when the plate comes up.
import { describe, expect, it } from 'vitest';
import data from '@region/content/districts.json';
import { latLonToWorld } from '../../../../src/core/coords';
import { Announcer } from '../../../../src/ui/district/announcer';
import { Districts, Follower, type DistrictData, type Where } from '../../../../src/ui/district/lookup';

const city = new Districts(data as unknown as DistrictData);
const at = (lat: number, lon: number): string => {
  const p = latLonToWorld(lat, lon);
  const w = city.at(p.x, p.z);
  return w ? [w.area, w.quarter].filter(Boolean).join(' · ') : '–';
};
const area = (lat: number, lon: number): string => at(lat, lon).split(' · ')[0]!;

describe('known places', () => {
  it('finds the district', () => {
    expect(area(51.1614, 6.8702)).toBe('Benrath'); // the palace
    expect(at(51.2645, 6.871)).toBe('Hubbelrath · Knittkuhl'); // a district of its own only since 2014
    expect(at(51.165, 6.885)).toBe('Benrath · Paulsmühle');
    expect(at(51.165, 6.8925)).toBe('Benrath'); // the wood beyond the A59
    expect(area(51.1395, 6.8985)).toBe('Garath'); // S-Bahn station
    expect(area(51.1777, 6.8885)).toBe('Hassels');
    expect(area(51.1466, 6.873)).toBe('Urdenbach');
    expect(area(51.203, 6.782)).toBe('Bilk');
    expect(area(51.2325, 6.752)).toBe('Oberkassel'); // left bank
    expect(area(51.2263, 6.7735)).toBe('Altstadt'); // market square
  });
  it('knows the towns around, the Rhine, and nothing beyond', () => {
    expect(area(51.1686, 6.9333)).toBe('Hilden');
    expect(area(51.1985, 6.6915)).toBe('Neuss');
    expect(area(51.2265, 6.769)).toBe('Rhein');
    expect(at(50.94, 6.96)).toBe('–'); // Köln
  });
  it('knows the quarters and landscapes of the south', () => {
    const land = (lat: number, lon: number): string | null => {
      const p = latLonToWorld(lat, lon);
      return city.landscape(p.x, p.z);
    };
    expect(at(51.1637, 6.873)).toBe('Benrath · Dorf'); // the market
    expect(at(51.1701, 6.8061)).toMatch(/^Himmelgeist/);
    expect(land(51.1590, 6.8700)).toBe('Schlosspark Benrath');
    expect(land(51.1378, 6.8605)).toBe('Urdenbacher Kämpe');
    expect(land(51.1637, 6.873)).toBeNull();
  });
  it('has every official district of 2005 once, with its Stadtbezirk, and every quarter in a place that exists', () => {
    const names = data.districts.map((d) => d.name);
    expect(new Set(names).size).toBe(49);
    expect(data.districts.every((d) => d.borough >= 1 && d.borough <= 10)).toBe(true);
    const all = new Set([...names, ...data.towns.map((t) => t.name)]);
    expect(data.quarters.filter((q) => !all.has(q.in))).toEqual([]);
  });
});

/** Two squares side by side, the border at x = 0; a quarter "Ecke" in the right one from x = 100 on. */
const square = (x0: number, x1: number): number[] => [x0, -500, x1 - x0, 0, 0, 1000, x0 - x1, 0];
const toy = new Districts({
  districts: [{ name: 'Links', borough: 1, rings: [square(-500, 0)] }, { name: 'Rechts', borough: 2, rings: [square(0, 500), [200, 200, 50, 0, 0, 50, -50, 0]] }],
  towns: [],
  quarters: [{ name: 'Ecke', in: 'Rechts', real: true, rings: [square(100, 200)] }],
  waters: [],
});

describe('following a moving player', () => {
  it('leaves holes out', () => {
    expect(toy.at(225, 225)).toBeNull();
    expect(toy.at(300, 225)?.area).toBe('Rechts');
  });
  it('takes a new name after 25 m or 1.5 s, not before', () => {
    const f = new Follower(toy);
    f.update(-50, 0, 0);
    f.update(-50, 0, 1.6);
    expect(f.now?.area).toBe('Links');
    expect(f.update(2, 0, 2)).toBe(false);
    expect(f.update(20, 0, 2.4)).toBe(false);
    expect(f.update(30, 0, 2.8)).toBe(true);
    expect(f.now?.area).toBe('Rechts');
    f.update(-3, 0, 3);
    expect(f.update(-3, 0, 4.4)).toBe(false);
    expect(f.update(-3, 0, 4.6)).toBe(true);
  });
  it('does not flicker along a boundary', () => {
    const f = new Follower(toy);
    f.update(-50, 0, 0);
    f.update(-50, 0, 2);
    for (let i = 0; i < 100; i++) expect(f.update(i % 2 ? 3 : -3, i * 4, 2 + i * 0.25)).toBe(false);
  });
});

describe('when the plate comes up', () => {
  const place = (area: string, quarter: string | null = null, borough: number | null = 9): Where => ({ kind: 'district', area, quarter, borough });
  const benrath = place('Benrath');
  const mill = place('Benrath', 'Paulsmühle');

  it('waits for the first message of a new game, then names the first district once', () => {
    const a = new Announcer();
    expect(a.step(benrath, 0, true)).toBeNull(); // not started
    a.start(10);
    a.message(11, 8);
    expect(a.step(benrath, 15, true)).toBeNull();
    expect(a.step(benrath, 19.6, true)).toEqual({ size: 'district', title: 'Benrath', line: 'Stadtbezirk 9' });
    expect(a.step(benrath, 60, true)).toBeNull();
  });
  it('shows the smaller plate for a quarter, both names for another district', () => {
    const a = new Announcer();
    a.start(0);
    a.step(benrath, 5, true);
    expect(a.step(mill, 20, true)).toEqual({ size: 'quarter', title: 'Paulsmühle', line: null });
    expect(a.step(benrath, 40, true)).toBeNull(); // out of the quarter: nothing new to say
    expect(a.step(mill, 60, true)).toBeNull();
    expect(a.step(place('Garath', 'Garath-Nordwest', 10), 80, true)).toEqual({ size: 'district', title: 'Garath', line: 'Garath-Nordwest' });
    expect(a.step(place('Hilden', null, null), 100, true)?.line).toBeNull();
  });
  it('names the river on the bridge and the other bank after it, also at speed', () => {
    const a = new Announcer();
    a.start(0);
    const rhine: Where = { kind: 'water', area: 'Rhein', quarter: null, borough: null };
    a.step(place('Stadtmitte'), 5, true);
    expect(a.step(rhine, 7, true)).toBeNull();
    expect(a.step(rhine, 9, true)).toEqual({ size: 'district', title: 'Rhein', line: null });
    expect(a.step(place('Oberkassel', null, 4), 13.5, true)?.title).toBe('Oberkassel');
  });
  it('tells a landscape after the district, on its own plate, once', () => {
    const a = new Announcer();
    a.start(0);
    expect(a.step(benrath, 5, true, 'Schlosspark Benrath')?.size).toBe('district');
    expect(a.step(benrath, 9, true, 'Schlosspark Benrath')).toBeNull();
    expect(a.step(benrath, 14, true, 'Schlosspark Benrath')).toEqual({ size: 'landscape', title: 'Schlosspark Benrath', line: null });
    expect(a.step(benrath, 40, true, 'Schlosspark Benrath')).toBeNull();
    expect(a.step(mill, 60, true, 'Forst Benrath')?.title).toBe('Paulsmühle');
  });
  it('keeps eight seconds between two and waits while the screen is taken', () => {
    const a = new Announcer();
    a.start(0);
    a.step(benrath, 5, true);
    expect(a.step(place('Hassels'), 12, true)).toBeNull();
    expect(a.step(place('Hassels'), 14, false)).toBeNull();
    expect(a.step(place('Hassels'), 15, true)?.title).toBe('Hassels');
  });
});
