// The rivals of a race on the small round map: a dot each, in a colour of its own (src/game/street/races/colours.ts).
import type { GameEvents } from '../../core/events';
import { INK } from '../look';
import { stickToRim, toPicture, type MapView } from './geometry';

export type Field = NonNullable<GameEvents['race.field']['rivals']>;

/** Pixels from the middle of the player's arrow, which is drawn on top: a dot nearer than this would lie under it. */
export const CLEAR = 16;

/** … and from one dot to the next, so that each can be told. */
const APART = 11;

/**
 * Where the dots go: each in the direction where its rival really is, but clear of the player's arrow and of the dots
 * nearer by; for that it is moved outwards. Out of sight it waits on the rim.
 */
export function placeDots(points: readonly { x: number; y: number }[], middle: { x: number; y: number }, rim: number): { x: number; y: number; stuck: boolean }[] {
  const far = points.map((p) => Math.hypot(p.x - middle.x, p.y - middle.y));
  const out: { x: number; y: number; stuck: boolean }[] = [];
  const placed: { x: number; y: number }[] = [];
  for (const i of points.map((_, k) => k).sort((a, b) => far[a]! - far[b]!)) {
    const d = far[i]!;
    const [ux, uy] = d < 0.01 ? [1, 0] : [(points[i]!.x - middle.x) / d, (points[i]!.y - middle.y) / d];
    let r = Math.max(CLEAR, d);
    const at = (): { x: number; y: number } => ({ x: middle.x + ux * r, y: middle.y + uy * r });
    while (r < rim && placed.some((q) => Math.hypot(q.x - at().x, q.y - at().y) < APART)) r++;
    const p = { ...stickToRim(at(), middle, rim), stuck: d > rim };
    placed.push(p);
    out[i] = p;
  }
  return out;
}

/** The dots of a field; those out of sight are smaller. Returns where they were put. */
export function drawRivals(g: CanvasRenderingContext2D, view: MapView, field: Field, rim: number): { color: string; x: number; y: number; stuck: boolean }[] {
  const places = placeDots(field.map(({ x, z }) => toPicture(view, x, z)), { x: view.ox, y: view.oy }, rim);
  return field.map(({ color }, i) => {
    const p = places[i]!;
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
