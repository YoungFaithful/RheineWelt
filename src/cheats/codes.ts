// Typed words and button combinations: pure logic, no browser (tests/unit/cheats.test.ts).
import { PAD_BUTTONS, type PadButton } from '../core/controller';
import type { PadState } from '../player/pad';
import type { PadCombo } from './vehicles';

export interface Code {
  id: string;
  word?: string;
  pad?: PadCombo;
}

/** Seconds between two letters or buttons after which it starts anew. */
export const PATIENCE = 2.5;
/** From so many letters on the word is meant: the keys no longer reach the game. */
export const MEANT = 3;
/** Letters whose keys do something at once that disturbs (get in, map, back to the road, pause, view, radio); no word may have them among its first letters. */
export const DISTURBING = 'emrpvbnt';

export class WordReader {
  private typed = '';
  private at = -Infinity;

  constructor(private codes: () => readonly Code[]) {}

  /** One key (`KeyboardEvent.key`). `take` = keep it from the game; `hit` = the word is complete. */
  key(key: string, now: number): { take: boolean; hit: string | null } {
    const letter = key.toLowerCase();
    if (!/^[a-zäöüß]$/.test(letter)) {
      if (key.length === 1) this.typed = '';
      return { take: false, hit: null }; // Shift and the like do not interrupt
    }
    if (now - this.at > PATIENCE) this.typed = '';
    this.at = now;
    this.typed += letter;
    const words = this.codes().filter((c) => c.word);
    // the longest end of what was typed that begins a word
    while (this.typed && !words.some((c) => c.word!.startsWith(this.typed))) this.typed = this.typed.slice(1);
    const hit = words.find((c) => c.word === this.typed);
    const take = this.typed.length >= MEANT;
    if (hit) this.typed = '';
    return { take, hit: hit?.id ?? null };
  }

  reset(): void {
    this.typed = '';
  }
}

const L1 = PAD_BUTTONS.indexOf('L1');
const R1 = PAD_BUTTONS.indexOf('R1');
export const COMBO_BUTTONS: readonly PadButton[] = ['cross', 'circle', 'square', 'triangle', 'up', 'down', 'left', 'right'];

export class ComboReader {
  private pressed: PadButton[] = [];
  private down = new Set<number>();
  /** Held back until let go, so that nothing of a combination acts in the game. */
  private kept = new Set<number>();

  constructor(private codes: () => readonly Code[]) {}

  /** One reading of the pad. Returns what the game may see of it, and the cheat that was entered. */
  read(s: PadState): { state: PadState; hit: string | null } {
    const on = (i: number): boolean => (s.buttons[i] ?? 0) >= 0.5;
    let hit: string | null = null;
    const armed = on(L1) && on(R1);
    if (armed) {
      this.kept.add(L1).add(R1);
      for (const b of COMBO_BUTTONS) {
        const i = PAD_BUTTONS.indexOf(b);
        if (!on(i) || this.down.has(i)) continue;
        this.kept.add(i);
        this.pressed.push(b);
        if (this.pressed.length < 3) continue;
        hit = this.codes().find((c) => c.pad?.every((p, k) => p === this.pressed[k]))?.id ?? null;
        this.pressed = [];
      }
    } else this.pressed = [];
    this.down = new Set(s.buttons.flatMap((_, i) => (on(i) ? [i] : [])));
    for (const i of this.kept) if (!on(i)) this.kept.delete(i);
    if (!this.kept.size) return { state: s, hit };
    return { state: { axes: s.axes, buttons: s.buttons.map((v, i) => (this.kept.has(i) ? 0 : v)) }, hit };
  }
}
