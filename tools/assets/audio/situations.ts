// What the rules of the game (src/audio/world/scene.ts) play in typical situations, as a list for the
// listening page (publish.py puts it in) and as a table to read: node situations.ts --table
import { bedsFor, muffle, shotsFor, type Scene } from '../../../src/audio/world/scene.ts';

const NONE = { river: Infinity, pond: Infinity, road: Infinity, motorway: Infinity, tram: Infinity, rail: Infinity, church: Infinity, school: Infinity, playground: Infinity };
const base: Scene = { ...NONE, built: 0.06, green: 0.97, forest: 0.73, hour: 11, season: 'winter', rain: 0, snow: 0, wet: 0, puddles: 0, snowCover: 0, wind: 3, roof: false, seat: 'foot', speed: 0 };
const street: Partial<Scene> = { built: 1, green: 0.02, forest: 0, road: 5, motorway: 660, pond: 98 };
const rain: Partial<Scene> = { rain: 0.6, wet: 1, puddles: 0.8, wind: 6 };
const storm: Partial<Scene> = { rain: 1, wet: 1, puddles: 1, wind: 11 };
const car = (kmh: number): Partial<Scene> => ({ ...street, seat: 'closed', speed: kmh / 3.6 });
const wheels = (kmh: number): Partial<Scene> => ({ ...street, seat: 'open', speed: kmh / 3.6 });

const ALL: [string, Partial<Scene>][] = [
  ['Park, Sonne, Winter', {}],
  ['Park, Frühlingsmorgen', { season: 'spring', hour: 6.3 }],
  ['Park, Sommernachmittag', { season: 'summer', hour: 15 }],
  ['Park, Nieselregen', { rain: 0.2, wet: 0.5 }],
  ['Park, Regen', rain],
  ['Straße, Regen', { ...street, ...rain }],
  ['Straße, Gewitter', { ...street, ...storm }],
  ['Park, nach dem Regen', { wet: 0.8, puddles: 0.7 }],
  ['Park, Wind', { wind: 12 }],
  ['Unter Bäumen, Herbstwind', { wind: 9, season: 'autumn' }],
  ['Am Rhein', { built: 0.1, green: 0.4, forest: 0.1, river: 8 }],
  ['Am Teich im Park', { pond: 5 }],
  ['Hauptstraße, Tag', street],
  ['An der Bahnlinie der 701', { ...street, tram: 20, road: 20 }],
  ['Spielplatz, Nachmittag', { ...street, road: 200, playground: 15, hour: 15, season: 'spring' }],
  ['Wohnstraße, Nacht', { ...street, road: 150, hour: 23.5 }],
  ['Park, Sommernacht', { hour: 23.5, season: 'summer' }],
  ['Park im Schnee', { snowCover: 0.9, snow: 0.5 }],
  ['Im Auto, 50 km/h', car(50)],
  ['Im Auto, 120 km/h', car(120)],
  ['Im Auto, 200 km/h', car(200)],
  ['Im Auto, Regen, 50 km/h', { ...car(50), ...rain }],
  ['Im Auto, Gewitter, 120 km/h', { ...car(120), ...storm }],
  ['Fahrrad, 25 km/h', wheels(25)],
  ['Motorrad, 120 km/h', wheels(120)],
];

const out = ALL.map(([name, part]) => {
  const s = { ...base, ...part };
  const m = muffle(s);
  const beds = bedsFor(s).map((b) => ({ id: b.id, gain: +(b.gain * (b.inside ? 1 : m.gain)).toFixed(3), rate: +b.rate.toFixed(2) }));
  return { name, beds, shots: shotsFor(s).map((q) => ({ id: q.id, every: Math.round(q.every), gain: +(q.gain * m.gain * Math.min(2, 40 / (q.near + q.far))).toFixed(3) })) };
});
if (process.argv.includes('--table')) {
  for (const s of out) {
    const lufs = 10 * Math.log10(s.beds.reduce((n, b) => n + b.gain ** 2, 0)) - 30;
    console.log(`${s.name.padEnd(28)} beds ${lufs.toFixed(0)} LUFS: ${s.beds.map((b) => `${b.id.replace('bed_', '')} ${(20 * Math.log10(b.gain) - 30).toFixed(0)}`).join(', ')}\n${''.padEnd(29)}${s.shots.filter((q) => q.every < 200).map((q) => `${q.id}/${q.every}s`).join(' ')}`);
  }
} else console.log(JSON.stringify(out));
