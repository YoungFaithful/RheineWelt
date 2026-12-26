// Which streets are closed for events, in one place: whoever closes one names it, and all parts that drive there are told
// (docs/contracts/closed-streets.md). An event whose file has `closed` needs no code: its streets close and open with it.
import { Closure, type ClosedStreets } from '../../traffic/closure';
import type { RoadLine } from '../../core/types';
import type { EventPart } from '../calendar';

export interface Closures {
  /** Not before the world is loaded (`area.ready`): the names are looked up on the map. Closes these streets until `open` with the same name. The same name again replaces it. */
  close(id: string, streets: ClosedStreets): void;
  open(id: string): void;
  /** Those that are closed now. */
  readonly list: readonly Closure[];
}

/** `tell` hears the whole list after every change. */
export function createClosures(roads: () => Iterable<RoadLine>, tell: (list: readonly Closure[]) => void): Closures & { around(part: EventPart): EventPart } {
  const now = new Map<string, Closure>();
  const changed = (): void => tell([...now.values()]);
  const close = (id: string, streets: ClosedStreets): void => {
    const c = new Closure(id, streets, roads());
    if (c.empty) return void console.warn(`closed streets "${id}": nothing of that name between these places on the map`);
    now.set(id, c);
    changed();
  };
  const open = (id: string): void => {
    if (now.delete(id)) changed();
  };
  return {
    close,
    open,
    get list() {
      return [...now.values()];
    },
    /** The same part, with the streets of its event's file closed from `begin` to `end`. */
    around(part) {
      let id: string | null = null;
      return {
        begin(run) {
          if (run.event.closed) close((id = `event ${run.event.id}`), run.event.closed);
          part.begin(run);
        },
        update: (dt, run) => part.update?.(dt, run),
        draw: () => part.draw?.(),
        end() {
          part.end();
          if (id) open(id);
          id = null;
        },
      };
    },
  };
}
