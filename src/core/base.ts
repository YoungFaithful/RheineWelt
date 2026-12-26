// Where the files of public/ lie. The game may sit at the top of a web address or in a sub-folder of it
// (a build with Vite's `--base`), so every address of such a file goes through here.
const BASE = (import.meta.env?.BASE_URL ?? '/').replace(/\/$/, '');

/** '/models/x.glb' stays as it is by default, and is '/game/models/x.glb' in a build with `--base=/game/`. */
export const dataUrl = (path: `/${string}`): string => BASE + path;
