// The rivals of a race on the small round map: a dot each, in a colour of its own (src/game/street/races/colours.ts).
import type { GameEvents } from '../../core/events';
import { INK } from '../look';
import { stickToRim, toPicture, type MapView } from './geometry';

export type Field = NonNullable<GameEvents['race.field']['rivals']>;

/** Out of sight a dot waits on the rim, smaller. Returns where they were put. */
export function drawRivals(g: CanvasRenderingContext2D, view: MapView, field: Field, rim: number): { color: string; x: number; y: number; stuck: boolean }[] {
  return field.map(({ x, z, color }) => {
    const p = stickToRim(toPicture(view, x, z), { x: view.ox, y: view.oy }, rim);
    g.beginPath();
    g.arc(p.x, p.y, p.stuck ? 5 : 6.5, 0, 7);
    g.strokeStyle = INK;
    g.lineWidth = 5;
    g.stroke();
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = color;
    g.fill();
    return { color, ...p };
  });
}
