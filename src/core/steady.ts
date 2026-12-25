// Keeps the picture quality that the game chose by itself honest: judges the pictures the player really
// gets. Every start begins at medium. Slow for long: one step down to low. Fluent for long on low: medium
// is tried again; if that fails within two minutes, low stays for this session, because going to and fro is
// worse than one step too few. Nothing is remembered beyond the session: the machine may only have been
// busy, or met its shaders for the first time. Pure, tested in tests/unit/steady.test.ts; main.ts applies it.

/** Seconds of play that are judged together. */
const WINDOW = 6;
/** Milliseconds: slower than this is below about 45 pictures a second. */
const SLOW = 22;
/** So large a share of slow pictures makes a window bad; two bad ones in a row are a step down. */
const SHARE = 0.4;
/** After a step the new setting gets this many seconds before it is judged: its first pictures count for nothing. */
const REST = 8;
/** On low: after so many seconds with no more than this share of slow pictures medium is tried. A single long
 * picture must not prevent it: there is always one on a machine that does something else as well. */
const CALM = 60;
const CALM_SHARE = 0.1;
/** Medium that fails within so many seconds of play is not tried again. */
const TRIAL = 120;

export class Steady {
  /** What the game should be drawn with now. */
  level: 'medium' | 'low' = 'medium';
  private seconds = -REST;
  private slow = 0;
  private bad = 0;
  /** Seconds of play since medium was tried again; null = it was not. */
  private trial: number | null = null;
  private stay = false;

  /** One picture and the milliseconds since the one before; true = `level` has changed. `busy`: loading, does not count. */
  add(ms: number, busy: boolean): boolean {
    // a hidden window or a stop is no slow picture
    if (this.stay || busy || ms > 250) return false;
    if (this.trial !== null) this.trial += ms / 1000;
    this.seconds += ms / 1000;
    if (this.seconds <= 0) return false;
    if (ms > SLOW) this.slow += ms / 1000;
    if (this.level === 'low') {
      if (this.slow > CALM_SHARE * CALM) this.seconds = this.slow = 0; // not fluent: the minute begins anew
      if (this.seconds < CALM) return false;
      this.level = 'medium';
      this.rest();
      this.trial = 0;
      return true;
    }
    if (this.seconds < WINDOW) return false;
    this.bad = this.slow > SHARE * this.seconds ? this.bad + 1 : 0;
    this.seconds = this.slow = 0;
    if (this.bad < 2) return false;
    if (this.trial !== null && this.trial <= TRIAL) this.stay = true;
    this.level = 'low';
    this.rest();
    return true;
  }

  /** Something changed (setting, place): judge anew after a while. */
  rest(): void {
    this.seconds = -REST;
    this.slow = this.bad = 0;
  }
}
