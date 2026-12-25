// The rules of the world around: which bed and which single sound for which weather, place, hour,
// season and speed; and what stands around the player, read from the map.
import { describe, expect, it } from 'vitest';
import { Places, insideRing } from '../../src/audio/world/places';
import {
  MOST_BEDS, bedsFor, birdsong, byDistance, earHour, muffle, pause, puddleWay, schoolBell, shotLimit, shotsFor, strokes, thunderFor, wetHiss, type Scene,
} from '../../src/audio/world/scene';
import type { TileData } from '../../src/core/types';

const FAR = { river: Infinity, pond: Infinity, road: Infinity, motorway: Infinity, tram: Infinity, rail: Infinity, church: Infinity, school: Infinity, playground: Infinity };
const PARK: Scene = {
  ...FAR, built: 0.05, green: 1, forest: 0.7, hour: 10, season: 'winter', rain: 0, snow: 0, wet: 0, puddles: 0, snowCover: 0, wind: 3, roof: false, seat: 'foot', speed: 0,
};
const TOWN: Scene = { ...PARK, built: 1, green: 0, forest: 0, road: 10 };
const beds = (s: Partial<Scene>, base = PARK): Record<string, number> => Object.fromEntries(bedsFor({ ...base, ...s }).map((b) => [b.id, b.gain]));
const shots = (s: Partial<Scene>, base = PARK): string[] => shotsFor({ ...base, ...s }).map((q) => q.id);
/** Loudness of everything together beside one recording, dB. */
const total = (s: Partial<Scene>, base = PARK): number => 10 * Math.log10(bedsFor({ ...base, ...s }).reduce((n, b) => n + b.gain ** 2, 0));

describe('rain', () => {
  it('has three strengths that hand over to each other', () => {
    const loudest = (rain: number): string => Object.entries(beds({ rain, wind: 0 }, TOWN)).filter(([k]) => k.startsWith('bed_rain')).sort((a, b) => b[1] - a[1])[0]![0];
    expect(loudest(0.15)).toBe('bed_rain_light');
    expect(loudest(0.5)).toBe('bed_rain_street');
    expect(loudest(1)).toBe('bed_rain_heavy');
    let before = -Infinity;
    for (let rain = 0.05; rain <= 1; rain += 0.05) {
      const now = 10 * Math.log10(Object.entries(beds({ rain, wind: 0 }, TOWN)).reduce((n, [k, g]) => n + (k.startsWith('bed_rain') ? g * g : 0), 0));
      expect(now, `rain ${rain}`).toBeGreaterThan(before - 0.5);
      before = now;
    }
  });

  it('falls on leaves under trees and on stone in the street', () => {
    expect(beds({ rain: 0.6 }).bed_rain_trees).toBeGreaterThan(0.5);
    expect(beds({ rain: 0.6 }, TOWN).bed_rain_trees).toBeUndefined();
  });

  it('drums on the roof of a car, with the wipers going, and is quieter under a bridge', () => {
    const car = bedsFor({ ...TOWN, rain: 0.6, seat: 'closed', speed: 14 });
    expect(car.filter((b) => b.inside).map((b) => b.id)).toEqual(expect.arrayContaining(['bed_rain_car', 'wipers']));
    expect(beds({ rain: 0.6 }, TOWN).bed_rain_car).toBeUndefined();
    expect(beds({ rain: 0.6, seat: 'closed', roof: true }, TOWN).bed_rain_car).toBeUndefined();
    expect(beds({ rain: 0.6, roof: true }, TOWN).bed_rain_street!).toBeLessThan(0.5 * beds({ rain: 0.6 }, TOWN).bed_rain_street!);
    expect(muffle({ seat: 'closed', speed: 0 }).lowpass).toBeLessThan(3000);
  });

  it('drips afterwards, not during it', () => {
    expect(beds({ wet: 0.9 }).bed_drips).toBeGreaterThan(0.3);
    expect(shots({ wet: 0.9 })).toContain('drip');
    expect(beds({ wet: 0.9, rain: 0.6 }).bed_drips).toBeUndefined();
  });

  it('makes tyres hiss on a wet road only, louder with speed, and gives puddles', () => {
    expect(wetHiss(0, 30)).toBe(0);
    expect(wetHiss(1, 33)).toBeGreaterThan(wetHiss(1, 10) * 2);
    expect(puddleWay(0.1, true, 0.5)).toBe(Infinity);
    expect(puddleWay(0.8, false, 0.5)).toBeLessThan(puddleWay(0.8, true, 0.5));
  });
});

describe('wind', () => {
  it('grows with the weather, and sounds in the leaves under trees', () => {
    expect(beds({ wind: 10 }, TOWN).bed_wind_bare!).toBeGreaterThan(2 * (beds({ wind: 4 }, TOWN).bed_wind_bare ?? 0.03));
    expect(beds({ wind: 9, season: 'autumn' }).bed_wind_leaves!).toBeGreaterThan(beds({ wind: 9, season: 'winter' }).bed_wind_leaves!);
    expect(beds({ wind: 9 }, TOWN).bed_wind_leaves).toBeUndefined();
  });

  it('of the own speed is strong on two wheels, muffled in a car, and absent when standing', () => {
    const rush = (seat: Scene['seat'], kmh: number): number => beds({ seat, speed: kmh / 3.6 }).wind_rush ?? 0;
    expect(rush('foot', 0)).toBe(0);
    expect(rush('open', 25)).toBeGreaterThan(0.1);
    expect(rush('open', 120)).toBeGreaterThan(2 * rush('closed', 120));
    expect(rush('closed', 200)).toBeGreaterThan(2 * rush('closed', 120));
  });
});

describe('birds', () => {
  const SONG = ['robin', 'great_tit', 'wren', 'blackbird', 'chaffinch'];
  it('sing most at dawn, by day in every season, and never at night', () => {
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
      expect(birdsong(6.3, season)).toBeGreaterThan(birdsong(13, season));
      expect(birdsong(13, season)).toBeGreaterThan(0.3);
      expect(birdsong(1, season)).toBe(0);
      expect(birdsong(23, season)).toBe(0);
    }
    expect(shots({}).filter((s) => SONG.includes(s)).length).toBeGreaterThanOrEqual(3);
    expect(shots({ hour: 23.5 }).filter((s) => SONG.includes(s))).toEqual([]);
  });

  it('stop in heavy rain; an owl calls at night near trees', () => {
    expect(shots({ rain: 0.9 }).filter((s) => SONG.includes(s) || s === 'crow')).toEqual([]);
    expect(beds({ rain: 0.9 }).bed_birds_winter).toBeUndefined();
    expect(shots({ hour: 23.5 })).toContain('owl');
    expect(shots({ hour: 23.5 }, TOWN)).not.toContain('owl');
    expect(shots({})).not.toContain('owl');
  });

  it('are more and nearer together among trees than in the street, with pigeons and crows in town', () => {
    const every = (s: Scene): number => shotsFor(s).find((q) => q.id === 'robin')!.every;
    expect(every(PARK)).toBeLessThan(0.6 * every(TOWN));
    expect(beds({}).bed_birds_winter!).toBeGreaterThan(2 * beds({}, TOWN).bed_birds_winter!);
    expect(shots({}, TOWN)).toEqual(expect.arrayContaining(['pigeon_coo', 'crow', 'sparrow']));
  });

  it('follow the light of the picture when the clock says otherwise', () => {
    expect(earHour(2, 'day')).toBe(11);
    expect(earHour(7, 'day')).toBe(7);
    expect(earHour(14, 'night')).toBe(23);
    expect(earHour(1, 'night')).toBe(1);
    expect(earHour(14, 'dusk')).toBe(20);
  });
});

describe('town, water and night', () => {
  it('hums by how built-up it is, and is much quieter at night', () => {
    expect(beds({}, TOWN).bed_town!).toBeGreaterThan(3 * beds({ built: 0 }).bed_town!);
    expect(beds({ hour: 1 }, TOWN).bed_town!).toBeLessThan(0.5 * beds({}, TOWN).bed_town!);
    expect(beds({ hour: 1 }, TOWN).bed_night).toBeGreaterThan(0.5);
  });

  it('has crickets in summer nights only', () => {
    expect(beds({ hour: 23, season: 'summer' }).bed_crickets).toBeGreaterThan(0.5);
    expect(beds({ hour: 23, season: 'winter' }).bed_crickets).toBeUndefined();
    expect(beds({ hour: 13, season: 'summer' }).bed_crickets).toBeUndefined();
  });

  it('follows the map: river, pond, tram, playground', () => {
    expect(beds({ river: 10 }).bed_river).toBeGreaterThan(1);
    expect(beds({ river: 200 }).bed_river).toBeUndefined();
    expect(beds({ pond: 5 }).bed_pond).toBeGreaterThan(0.5);
    expect(shots({ tram: 40 }, TOWN)).toEqual(expect.arrayContaining(['tram_far', 'tram_bell']));
    expect(shots({ tram: 900 }, TOWN)).not.toContain('tram_bell');
    expect(beds({ playground: 20, hour: 14 }).playground_far).toBeGreaterThan(0.1);
    expect(beds({ playground: 20, hour: 22 }).playground_far).toBeUndefined();
    expect(beds({ playground: 20, hour: 14, rain: 0.5 }).playground_far).toBeUndefined();
  });

  it('strikes the hour by day and rings for school', () => {
    expect(strokes(15.01)).toBe(3);
    expect(strokes(12)).toBe(12);
    expect(strokes(23)).toBe(0);
    expect(schoolBell(7.99, 8.001)).toBe(true);
    expect(schoolBell(8.1, 8.2)).toBe(false);
    expect(schoolBell(7, 14), 'a jump of the clock is no lesson').toBe(false);
  });
});

describe('the mix', () => {
  it('is never silent outdoors, whatever the weather, place and hour', () => {
    for (const base of [PARK, TOWN]) for (const hour of [2, 6, 13, 19, 23]) for (const rain of [0, 0.3, 1]) for (const season of ['winter', 'summer'] as const) {
      expect(total({ hour, rain, season }, base), `${hour} h, rain ${rain}, ${season}`).toBeGreaterThan(-7);
    }
  });

  it('keeps to a few beds and to a sum the bus can take', () => {
    for (const seat of ['foot', 'open', 'closed'] as const) for (const speed of [0, 14, 33, 56]) for (const rain of [0, 0.6, 1]) for (const wind of [0, 6, 17]) {
      const scene = { ...TOWN, green: 0.6, river: 5, motorway: 60, seat, speed, rain, wind, wet: rain, puddles: rain };
      const all = bedsFor(scene);
      const doors = muffle(scene).gain;
      expect(all.length).toBeLessThanOrEqual(MOST_BEDS);
      // on the bus, so what is outside a car counts behind its doors; the wipers are stored 8 dB louder.
      // Beds lie at −30 LUFS: 13 dB more is −17, below the radio
      expect(10 * Math.log10(all.reduce((n, b) => n + (b.gain * (b.inside ? 1 : doors) * (b.id === 'wipers' ? 2.512 : 1)) ** 2, 0))).toBeLessThan(13.01);
    }
  });

  it('spreads single sounds at random and never like a machine gun', () => {
    expect(pause(60, 0)).toBe(30);
    expect(pause(60, 1)).toBe(90);
    expect(pause(0.1, 0)).toBeGreaterThan(1);
    for (const s of [PARK, TOWN, { ...PARK, river: 5, tram: 5, rail: 5 }]) for (const q of shotsFor(s)) {
      expect(q.every, q.id).toBeGreaterThan(3);
      expect(q.far).toBeGreaterThan(q.near);
    }
    // all of them together: no more than one in two seconds
    expect(shotsFor({ ...PARK, season: 'spring', hour: 6.3 }).reduce((n, q) => n + 1 / q.every, 0)).toBeLessThan(0.7);
  });

  it('lets no single sound be louder than −24 LUFS, however near', () => {
    for (const [loudness, volume] of [[-16, 0.42], [-16, 1], [-27, 0.5]] as const) expect(loudness + 20 * Math.log10(volume * shotLimit(loudness, volume))).toBeCloseTo(-24);
  });

  it('leaves out what a fast ride covers', () => {
    expect(shots({ seat: 'closed', speed: 30 })).toEqual([]);
    expect(beds({ seat: 'closed', speed: 40 }).bed_birds_winter ?? 0).toBeLessThan(0.3 * beds({}).bed_birds_winter!);
  });

  it('puts far things further away, and a near thunder over a far one', () => {
    expect(byDistance(20).gain).toBe(1);
    expect(byDistance(100).gain).toBeCloseTo(0.2);
    expect(byDistance(200).lowpass).toBeLessThan(byDistance(20).lowpass);
    expect(thunderFor(900).id).toBe('thunder_near');
    expect(thunderFor(5000).id).toBe('thunder_far');
    expect(thunderFor(900).gain).toBeGreaterThan(3 * thunderFor(5500).gain);
  });
});

describe('what stands around', () => {
  const square = (x: number, z: number, r: number): number[] => [x - r, z - r, x + r, z - r, x + r, z + r, x - r, z + r];
  const tile = {
    buildings: Array.from({ length: 80 }, (_, i) => ({ id: `${i}`, fn: '', h: 9, ring: square(500 + (i % 9) * 15, 500 + Math.floor(i / 9) * 15, 5) })),
    roads: [{ id: 'a', class: 'secondary', width: 9, line: [400, 480, 700, 480] }, { id: 'b', class: 'footway', width: 2, line: [0, 0, 50, 0] }, { id: 'c', class: 'motorway', width: 20, line: [400, 900, 700, 900], tunnel: true }],
    water: [{ id: 'w', kind: 'water', rings: [square(-400, 0, 200)] }, { id: 'r', kind: 'river', name: 'Rhein', line: [-400, -200, -400, 200] }, { id: 'p', kind: 'water', rings: [square(100, 100, 15)] }],
    barriers: [], trees: 0,
    rails: [{ id: 't', class: 'light_rail', width: 3, line: [400, 470, 700, 470] }, { id: 'x', class: 'disused', width: 3, line: [0, 0, 10, 0] }],
    areas: [{ id: 'f', kind: 'forest', rings: [square(100, 100, 140)] }, { id: 's', kind: 'playground', rings: [square(560, 560, 10)] }],
    pois: [{ type: 'place_of_worship', name: 'St. Cäcilia', x: 600, z: 600 }, { type: 'place_of_worship', name: 'Masjid as-Salam', x: 0, z: 0 }],
  } as unknown as TileData;
  const places = new Places([tile]);
  while (!places.readOn(50));

  it('tells streets from woods, the Rhine from a pond, and finds the church', () => {
    const town = places.at(550, 550);
    const wood = places.at(100, 60);
    expect(town.built).toBeGreaterThan(0.8);
    expect(town.green).toBe(0);
    expect(town.church).toBeCloseTo(Math.hypot(50, 50));
    expect(town.playground).toBeLessThan(20);
    expect(town.tram).toBeLessThan(82);
    expect(town.motorway, 'a tunnel is silent').toBe(Infinity);
    expect(wood.forest).toBeGreaterThan(0.8);
    expect(wood.built).toBe(0);
    expect(wood.pond).toBeLessThan(30);
    expect(wood.church, 'only churches have bells').toBeGreaterThan(500);
    expect(places.at(-400, 0).river, 'on the river').toBe(0);
    expect(places.at(-180, 0).river).toBeLessThan(25);
  });

  it('knows inside from outside', () => {
    expect(insideRing(0, 0, square(0, 0, 5))).toBe(true);
    expect(insideRing(9, 0, square(0, 0, 5))).toBe(false);
  });
});
