// The people along a parade's way. Only as many as fit into a window round the player: whoever is left behind by it stands
// at its other end, out of sight.
import { somebody, type Lot, type Reveller } from '../shared/crowd';
import type { MoveName } from '../shared/crowd/moves';
import type { Route } from './route';

/** Metres of the way that have people, half before and half behind the player. */
const WINDOW = 230;
const PITCH = 0.64;
const ROWS = 2;
const PER = ROWS * 2;
const CELLS = Math.floor(WINDOW / PITCH);
/** Places looked for in one picture: each asks the walls whether there is room. */
const AT_ONCE = 90;
/** Out of the world. */
export const AWAY = -900;
const MOVES: readonly MoveName[] = ['cheer', 'wave', 'wave', 'clap', 'idle', 'beer', 'cheer'];

export class Kerbs {
  readonly people: Reveller[] = [];
  /** Which piece of the kerb each group of four has now. */
  private has = new Int32Array(CELLS).fill(-1);
  private offs: { along: number; side: number; turn: number }[] = [];

  /** `half` = metres from the middle of the way to the first row; `skip` = metres of it that have a crowd of their own. */
  constructor(private route: Route, private half: number, private skip: readonly [number, number], random: () => number, private room: (x: number, z: number) => number | null, private known: (x: number, z: number) => boolean) {
    for (let i = 0; i < CELLS * PER; i++) {
      this.people.push(somebody(random, { x: 0, y: AWAY, z: 0, heading: 0 }, MOVES));
      const side = i % 2 ? 1 : -1;
      this.offs.push({ along: (random() - 0.5) * 0.3, side: side * (half + 0.25 + Math.floor((i % PER) / 2) * 0.62 + random() * 0.2), turn: (random() - 0.5) * 0.7 });
    }
  }

  /** Moves the window to the player. True = somebody changed his place. */
  follow(at: { x: number; z: number }, lot: Lot): boolean {
    const { metres } = this.route.near(at.x, at.z);
    const first = Math.max(0, Math.round((metres - WINDOW / 2) / PITCH));
    let left = AT_ONCE;
    for (let c = first; c < first + CELLS && left > 0; c++) {
      const slot = c % CELLS;
      if (this.has[slot] === c) continue;
      const spot = this.route.at(c * PITCH);
      if (!this.known(spot.x, spot.z)) continue; // asked again when its walls are there
      this.has[slot] = c;
      left -= PER;
      for (let k = slot * PER; k < (slot + 1) * PER; k++) this.stand(this.people[k]!, this.offs[k]!, c * PITCH);
      lot.moved(slot * PER, PER);
    }
    return left < AT_ONCE;
  }

  private stand(p: Reveller, o: { along: number; side: number; turn: number }, metres: number): void {
    p.y = AWAY;
    const m = metres + o.along;
    if (m > this.route.length || (m > this.skip[0] && m < this.skip[1])) return;
    const at = this.route.at(m, o.side);
    // a bend can bring the way close to itself
    if (this.route.near(at.x, at.z).off < this.half) return;
    const y = this.room(at.x, at.z);
    if (y === null) return;
    // towards the street, and a little to where the parade comes from
    const heading = at.heading + Math.sign(o.side) * (Math.PI / 2 + 0.45) + o.turn;
    Object.assign(p, { x: at.x, y, z: at.z, heading });
  }
}
