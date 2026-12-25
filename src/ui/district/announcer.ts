// When the plate with the name of a district comes up, and what stands on it. No page and no clock in
// here (time is handed in, in seconds), so the rules can be tested; the drawing is in plate.ts.
import type { Where } from './lookup';

export interface PlateText {
  /** `quarter` = the smaller plate: another quarter of the same district; `landscape` = a park, a wood, a lake. */
  size: 'district' | 'quarter' | 'landscape';
  title: string;
  /** Below the title, or null. */
  line: string | null;
}

/** Seconds from one plate to the next. */
export const GAP = 8;
/** … and on a bridge: the river is crossed fast, and its name and the other bank's belong together. Longer than a plate stands. */
const GAP_RIVER = 4;
/** Seconds after the start of the game before the first plate; a message that comes up in this time is waited for. */
const SETTLE = 3;

export class Announcer {
  /** The place the player has been told, and when. */
  private told: Where | null = null;
  private toldLandscape: string | null = null;
  private last = -Infinity;
  private from = Infinity;
  private settling = false;

  /** The game starts: the first name waits for the first message to go. */
  start(time: number): void {
    this.told = null;
    this.toldLandscape = null;
    this.last = -Infinity;
    this.from = time + SETTLE;
    this.settling = true;
  }

  /** A message is on the screen for `seconds`; only the ones at the start hold the plate back. */
  message(time: number, seconds: number): void {
    if (this.settling && time < this.from) this.from = Math.max(this.from, time + seconds + 0.5);
  }

  /**
   * The plate to show now, or null. `free` = nothing on the screen forbids it. A place that is left again before its turn is
   * never told. `landscape` = the park the player is in, null also when he only drives past: it comes after the district, never instead.
   */
  step(now: Where | null, time: number, free: boolean, landscape: string | null = null): PlateText | null {
    if (!free || time < this.from) return null;
    const before = this.told;
    const inside = now !== null && before?.area === now.area;
    // back in the same quarter without another name in between: it is still known
    if (!now || (inside && (now.quarter === null || now.quarter === before!.quarter))) {
      if (landscape === null || landscape === this.toldLandscape || time - this.last < GAP) return null;
      this.toldLandscape = landscape;
      this.last = time;
      return { size: 'landscape', title: landscape, line: null };
    }
    if (time - this.last < (now.kind === 'water' || before?.kind === 'water' ? GAP_RIVER : GAP)) return null;
    this.told = now;
    this.last = time;
    this.settling = false;
    if (inside) return { size: 'quarter', title: now.quarter!, line: null };
    return { size: 'district', title: now.area, line: now.quarter ?? (now.borough === null ? null : `Stadtbezirk ${now.borough}`) };
  }
}
