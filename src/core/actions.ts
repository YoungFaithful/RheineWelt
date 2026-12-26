// Named actions (docs/contracts/runtime.md, "Keys"). The keys behind them are one table in
// src/player/input.ts, the controller's buttons one in src/core/controller.ts; everybody else
// only knows these names. In texts an action is written {interact}; the Interface draws the
// key's name or the controller's symbol there, whichever device is in use.

export const ACTION_NAMES = [
  'move', 'look', 'sprint', 'jump', 'interact', 'decline', 'vehicle', 'accelerate', 'brake', 'steer', 'handbrake', 'lookBehind',
  'aim', 'fire', 'holdBreath', 'toolNext', 'toolPrev', 'radioNext', 'radioPrev', 'map', 'bag', 'pause',
  'menuUp', 'menuDown', 'menuLeft', 'menuRight', 'menuConfirm', 'menuBack', 'recover', 'camera', 'horn', 'mapSize', 'mapJump',
  'radioTape', 'radioPower', 'volumeUp', 'volumeDown', 'lift', 'sink', 'phone', 'again', 'tabPrev', 'tabNext', 'lookLeft', 'lookRight',
  'rimLeft', 'drumLeft', 'drumRight', 'rimRight',
] as const;
export type ActionName = (typeof ACTION_NAMES)[number];

/** Names of the keys on screen. Change them together with the keys in src/player/input.ts. */
export const KEY_LABELS: Record<ActionName, string> = {
  move: 'W A S D', look: 'Maus', sprint: 'Shift', jump: 'Leertaste', interact: 'E', decline: 'Q', vehicle: 'E', accelerate: 'W', brake: 'S', steer: 'A D',
  handbrake: 'Leertaste', lookBehind: 'C', aim: 'rechte Maustaste', fire: 'Klick', holdBreath: 'Shift', toolNext: '–', toolPrev: '–', radioNext: 'N', radioPrev: '–',
  map: 'M', bag: 'Tab', pause: 'Esc', menuUp: 'W', menuDown: 'S', menuLeft: 'A', menuRight: 'D', menuConfirm: 'E', menuBack: 'Q', recover: 'R', camera: 'V',
  horn: 'H', mapSize: '–', mapJump: 'J', radioTape: 'B', radioPower: 'T', volumeUp: '+', volumeDown: '−', lift: 'Leertaste', sink: 'Shift', phone: 'X', again: 'G', tabPrev: '–', tabNext: '–', lookLeft: ',', lookRight: '.',
  rimLeft: 'D', drumLeft: 'F', drumRight: 'J', rimRight: 'K',
};

/** Stands for the key or button of an action in any text for the screen. */
export function prompt(action: ActionName): string {
  return `{${action}}`;
}

/** Cuts a text at its {action} marks. */
export function splitPrompts(text: string): (string | { action: ActionName })[] {
  return text
    .split(/(\{\w+\})/)
    .filter((s) => s !== '')
    .map((s) => {
      const name = s.slice(1, -1);
      return s.startsWith('{') && (ACTION_NAMES as readonly string[]).includes(name) ? { action: name as ActionName } : s;
    });
}
