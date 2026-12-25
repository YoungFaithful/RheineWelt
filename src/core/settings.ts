// Settings of this browser (picture quality, controller): one localStorage entry, outside the
// save game, so "new game" does not forget them.
import { recordOf } from './check';
import { cleanController, type ControllerSettings } from './controller';

export const SETTINGS_KEY = 'suedwaerts.settings.v1';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStore(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // blocked by the browser
  }
}

export function readSettings(store: Store | null = defaultStore()): Record<string, unknown> {
  try {
    return recordOf(JSON.parse(store?.getItem(SETTINGS_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

/** Changes the given entries and keeps the others; `undefined` removes one. */
export function writeSettings(patch: Record<string, unknown>, store: Store | null = defaultStore()): void {
  try {
    store?.setItem(SETTINGS_KEY, JSON.stringify({ ...readSettings(store), ...patch }));
  } catch {
    /* no storage: the setting lasts for this visit */
  }
}

export const readController = (store?: Store | null): ControllerSettings => cleanController(readSettings(store).controller);
export const writeController = (c: ControllerSettings, store?: Store | null): void => writeSettings({ controller: c }, store);
