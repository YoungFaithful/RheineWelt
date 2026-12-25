// What the radio remembers between visits. Its own localStorage key: neither the save game
// (`suedwaerts.save.v1`) nor the picture settings (`suedwaerts.settings.v1`) are touched.
import type { Spot } from './playlist';

export const RADIO_KEY = 'suedwaerts.radio.v1';

export interface RadioSettings {
  on: boolean;
  /** 0..1 */
  volume: number;
  /** Car-stereo sound (band limits, a little cabin echo). */
  carSound: boolean;
  station: string | null;
  spots: Record<string, Spot>;
}

export const RADIO_DEFAULTS: RadioSettings = { on: true, volume: 0.6, carSound: true, station: null, spots: {} };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The browser's store unless another is given; throws where it is blocked or missing, so only call it inside a `try`. */
const storeOr = (store?: Store | null): Store | null => (store === undefined ? localStorage : store);

export const clampVolume = (v: number): number => Math.min(1, Math.max(0, Math.round(v * 100) / 100));

/** Reads the settings; anything missing or broken falls back to its default. */
export function loadRadioSettings(store?: Store | null): RadioSettings {
  let raw: unknown = null;
  try {
    raw = JSON.parse(storeOr(store)?.getItem(RADIO_KEY) ?? 'null');
  } catch {
    /* broken entry or no storage: defaults */
  }
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof RadioSettings, unknown>>;
  const spots: Record<string, Spot> = {};
  if (r.spots && typeof r.spots === 'object') {
    for (const [id, s] of Object.entries(r.spots as Record<string, Partial<Spot> | null>)) {
      if (s && typeof s.track === 'string' && Number.isFinite(s.seconds)) spots[id] = { track: s.track, seconds: Math.max(0, s.seconds as number) };
    }
  }
  return {
    on: typeof r.on === 'boolean' ? r.on : RADIO_DEFAULTS.on,
    volume: typeof r.volume === 'number' && Number.isFinite(r.volume) ? clampVolume(r.volume) : RADIO_DEFAULTS.volume,
    carSound: typeof r.carSound === 'boolean' ? r.carSound : RADIO_DEFAULTS.carSound,
    station: typeof r.station === 'string' ? r.station : null,
    spots,
  };
}

export function saveRadioSettings(s: RadioSettings, store?: Store | null): void {
  try {
    storeOr(store)?.setItem(RADIO_KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: the radio goes on without remembering */
  }
}
