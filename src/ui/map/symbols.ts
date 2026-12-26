// The symbols of both maps, drawn here: a plain shape in a strong colour with a dark rim.
// Every symbol is drawn once per size into a small picture and copied from there.
import { GUIDE } from '../../core/guide-colours';
import { INK } from '../look';

export type SymbolKind = 'way' | 'goal' | 'car' | 'race' | 'circuit' | 'checkpoint' | 'speedtrap' | 'duel' | 'drift' | 'garage' | 'dealer' | 'tuner' | 'delivery' | 'taxi' | 'ambulance' | 'line' | 'flucht' | 'air' | 'camp' | 'jump' | 'trail' | 'event' | 'shop' | 'stop' | 'food' | 'store' | 'health' | 'public' | 'sight';

export const COLORS = {
  ...GUIDE, // as the arrows on the road (src/game/route.ts)
  player: '#ffffff',
  rim: INK,
};

type Shape = 'disc' | 'square' | 'diamond';
interface Look {
  /** Text in the legend. */
  title: string;
  color: string;
  shape: Shape;
  /** Drawing in a field of 24 × 24, middle at 12, 12; filled with evenodd. */
  glyph: string;
  ink: string;
}

/** In the order of the legend; the first ones lie on top. */
export const SYMBOLS: Record<SymbolKind, Look> = {
  // ---- the free-roam game: what one drives to, first in the legend
  race: { title: 'Rennen: Sprint', color: '#ffd23e', shape: 'diamond', ink: INK, glyph: 'M7 6 H8.6 V18.5 H7 Z M9.4 6.6 H13.4 V9.6 H17.4 V12.6 H13.4 V9.6 H9.4 Z' },
  circuit: { title: 'Rennen: Rundkurs', color: '#ffb03e', shape: 'diamond', ink: INK, glyph: 'M12 6.2 A5.8 5.8 0 1 0 12.01 6.2 Z M12 9 A3 3 0 1 1 11.99 9 Z' },
  checkpoint: { title: 'Rennen: Kontrollpunkte', color: '#9be564', shape: 'diamond', ink: INK, glyph: 'M12 6.2 A5.8 5.8 0 1 0 12.01 6.2 Z M12 7.8 A4.2 4.2 0 1 1 11.99 7.8 Z M11.3 8.8 H12.7 V11.6 L15 13.2 L14.2 14.3 L11.3 12.4 Z' },
  speedtrap: { title: 'Rennen: Blitzer', color: '#ff7a5c', shape: 'diamond', ink: INK, glyph: 'M13.6 5.6 L8.2 12.9 H11.4 L10.4 18.4 L15.8 11.1 H12.6 Z' },
  duel: { title: 'Rennen: Duell', color: '#ff6fd0', shape: 'diamond', ink: INK, glyph: 'M7.4 8.6 L8.6 7.4 L12 10.8 L15.4 7.4 L16.6 8.6 L13.2 12 L16.6 15.4 L15.4 16.6 L12 13.2 L8.6 16.6 L7.4 15.4 L10.8 12 Z' },
  drift: { title: 'Rennen: Drift', color: '#c9a2ff', shape: 'diamond', ink: INK, glyph: 'M6.6 7.6 H9.4 L12.6 12 L9.4 16.4 H6.6 L9.8 12 Z M11.4 7.6 H14.2 L17.4 12 L14.2 16.4 H11.4 L14.6 12 Z' },
  garage: { title: 'Deine Garage', color: '#58d68d', shape: 'square', ink: INK, glyph: 'M12 5.4 L19 10.4 V18 H17 V11.6 H7 V18 H5 V10.4 Z M8.4 13 H15.6 V14.4 H8.4 Z M8.4 15.6 H15.6 V17 H8.4 Z' },
  dealer: { title: 'Fahrzeughändler', color: '#7fc8ff', shape: 'square', ink: INK, glyph: 'M6 13 L8 8.2 H16 L18 13 V17 H16 V15.6 H8 V17 H6 Z M9 9.7 L8 12.4 H16 L15 9.7 Z' },
  tuner: { title: 'Tuning-Werkstatt', color: '#ff8a2a', shape: 'square', ink: INK, glyph: 'M15.6 5.6 A4 4 0 0 0 11 10.6 L5.8 15.8 A1.7 1.7 0 0 0 8.2 18.2 L13.4 13 A4 4 0 0 0 18.4 8.4 L16 10.8 L13.8 10.2 L13.2 8 Z' },
  delivery: { title: 'Lieferdienst', color: '#2fd6c4', shape: 'square', ink: INK, glyph: 'M5.2 8.4 Q12 4.4 18.8 8.4 L12 19.2 Z M9.6 9 A1.3 1.3 0 1 0 9.61 9 Z M14 9.4 A1.3 1.3 0 1 0 14.01 9.4 Z M12 13 A1.2 1.2 0 1 0 12.01 13 Z' },
  taxi: { title: 'Taxistand', color: '#f3e3a4', shape: 'square', ink: INK, glyph: 'M9.6 5.4 H14.4 V7.6 H9.6 Z M6 13 L8 8.6 H16 L18 13 V17.4 H16 V16 H8 V17.4 H6 Z M9 10 L8 12.6 H16 L15 10 Z' },
  ambulance: { title: 'Rettungswache', color: '#ff6a5e', shape: 'square', ink: '#fff', glyph: 'M10.4 6 H13.6 V10.4 H18 V13.6 H13.6 V18 H10.4 V13.6 H6 V10.4 H10.4 Z' },
  line: { title: 'Buslinie fahren', color: '#8fd17a', shape: 'square', ink: INK, glyph: 'M8 6.8 H16 A1.6 1.6 0 0 1 17.6 8.4 V15.6 H16.4 V17.4 H14.4 V15.6 H9.6 V17.4 H7.6 V15.6 H6.4 V8.4 A1.6 1.6 0 0 1 8 6.8 Z M8 8.6 V12 H16 V8.6 Z' },
  flucht: { title: 'Fahrer gesucht', color: '#8f7bd8', shape: 'square', ink: '#fff', glyph: 'M5 8 A1.2 1.2 0 0 1 6.2 6.8 H14.6 L18.6 11.2 V16 H17.4 A2 2 0 0 1 13.4 16 H10.2 A2 2 0 0 1 6.2 16 H5 Z M13.2 8.4 V11.4 H16.8 L14 8.4 Z' },
  air: { title: 'Hubschrauber und Flugzeuge', color: '#ffe9d0', shape: 'square', ink: '#a8321f', glyph: 'M5 6.6 H19 V8 H12.8 V9.4 H14 A4 4 0 0 1 17.6 13.4 A1.8 1.8 0 0 1 15.8 15.2 H10.4 A3.4 3.4 0 0 1 7.6 13 L5 12.4 V10 L8 10.6 L11.2 9.4 V8 H5 Z M8 16.6 H17 V17.8 H8 Z' },
  jump: { title: 'Sprungstelle', color: '#5ce1ff', shape: 'diamond', ink: INK, glyph: 'M5.6 16.8 L13 13.4 V16.8 Z M8 11.4 Q12.4 5.4 16.6 10 L18 8.8 V14 H12.8 L14.6 12 Q12.2 8.8 9.4 12.4 Z' },
  trail: { title: 'Radstrecke mit Schanzen', color: '#8fd14f', shape: 'square', ink: INK, glyph: 'M4.4 7 H6.2 V11.2 Q10.6 11.4 13 14 L19.6 11.2 V13.4 L13.2 18 H4.4 Z M15.4 5.4 L19.6 5.4 L19.6 9.6 L18.2 8.2 L14.6 10.6 L13.6 9.2 L16.9 6.9 Z' },
  event: { title: 'Heute in der Stadt', color: '#ff5fa2', shape: 'disc', ink: '#fff', glyph: 'M12 5.6 L13.8 10 L18.4 10.3 L14.8 13.3 L16 17.9 L12 15.4 L8 17.9 L9.2 13.3 L5.6 10.3 L10.2 10 Z' },
  camp: { title: 'Zeltplatz', color: '#c8e06a', shape: 'square', ink: INK, glyph: 'M11.2 5.4 H12.8 L20 18.2 H4 Z M12 11 L9 16.6 H15 Z' },
  way: { title: 'Wegpunkt', color: COLORS.way, shape: 'diamond', ink: '#fff', glyph: 'M12 7.5 L16.5 12 L12 16.5 L7.5 12 Z' },
  goal: { title: 'Ziel', color: COLORS.goal, shape: 'disc', ink: INK, glyph: 'M8 6 H9.8 V18.5 H8 Z M10.6 6.4 L17.5 9.4 L10.6 12.6 Z' },
  car: { title: 'Dein Auto', color: '#e5503c', shape: 'square', ink: '#fff', glyph: 'M6 13 L8 8.2 H16 L18 13 V17 H16 V15.6 H8 V17 H6 Z M9 9.7 L8 12.4 H16 L15 9.7 Z' },
  shop: { title: 'Läden', color: '#ffffff', shape: 'square', ink: '#b3412c', glyph: 'M6.5 6.5 H17.5 L18.8 11 H5.2 Z M6.8 12 H17.2 V17.6 H14.4 V13.8 H11.6 V17.6 H6.8 Z' },
  stop: { title: 'Haltestellen', color: '#2e9b5b', shape: 'disc', ink: '#fff', glyph: 'M8 6.8 H16 A1.6 1.6 0 0 1 17.6 8.4 V15.6 H16.4 V17.4 H14.4 V15.6 H9.6 V17.4 H7.6 V15.6 H6.4 V8.4 A1.6 1.6 0 0 1 8 6.8 Z M8 8.6 V12 H16 V8.6 Z' },
  food: { title: 'Essen und Trinken', color: '#f0a35e', shape: 'disc', ink: INK, glyph: 'M6.5 8 H15 V9 H16 A2.6 2.6 0 0 1 16 14.2 H14.7 A4 4 0 0 1 11.4 16.4 H10.1 A3.6 3.6 0 0 1 6.5 12.8 Z M15 10.6 V12.6 H16 A1 1 0 0 0 16 10.6 Z' },
  store: { title: 'Geschäfte und Büros', color: '#b9a4ee', shape: 'disc', ink: INK, glyph: 'M7 10 H9 A3 3.6 0 0 1 15 10 H17 L16.2 17.4 H7.8 Z M10.4 10 H13.6 A1.6 2 0 0 0 10.4 10 Z' },
  health: { title: 'Gesundheit', color: '#f4f6f8', shape: 'disc', ink: '#c93b46', glyph: 'M10.3 6.6 H13.7 V10.3 H17.4 V13.7 H13.7 V17.4 H10.3 V13.7 H6.6 V10.3 H10.3 Z' },
  public: { title: 'Schulen und Öffentliches', color: '#8fb8f2', shape: 'disc', ink: INK, glyph: 'M12 5.8 L18 10 H6 Z M7.2 11 H9 V15.4 H7.2 Z M11.1 11 H12.9 V15.4 H11.1 Z M15 11 H16.8 V15.4 H15 Z M6 16.2 H18 V17.8 H6 Z' },
  sight: { title: 'Sehenswertes', color: '#e9c46a', shape: 'diamond', ink: INK, glyph: 'M12 6.4 L13.6 10.2 L17.6 10.5 L14.5 13.1 L15.5 17 L12 14.9 L8.5 17 L9.5 13.1 L6.4 10.5 L10.4 10.2 Z' },
};
export const KINDS = Object.keys(SYMBOLS) as SymbolKind[];

const sprites = new Map<string, HTMLCanvasElement>();

/** A picture of the symbol, `size` CSS pixels wide. */
export function sprite(kind: SymbolKind, size: number, dpr: number): HTMLCanvasElement {
  const key = `${kind} ${size} ${dpr}`;
  let c = sprites.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = Math.ceil(size * dpr);
    const g = c.getContext('2d')!;
    const k = c.width / 28;
    g.scale(k, k);
    g.translate(2, 2);
    const s = SYMBOLS[kind];
    const shape = new Path2D();
    if (s.shape === 'disc') shape.arc(12, 12, 10.6, 0, 7);
    else if (s.shape === 'square') shape.roundRect(1.8, 1.8, 20.4, 20.4, 4.5);
    else {
      shape.moveTo(12, -0.6);
      shape.lineTo(24.6, 12);
      shape.lineTo(12, 24.6);
      shape.lineTo(-0.6, 12);
      shape.closePath();
    }
    g.lineJoin = 'round';
    g.strokeStyle = COLORS.rim;
    g.lineWidth = 3.4;
    g.stroke(shape);
    g.fillStyle = s.color;
    g.fill(shape);
    g.fillStyle = s.ink;
    g.fill(new Path2D(s.glyph), 'evenodd');
    sprites.set(key, c);
  }
  return c;
}

export function drawSymbol(g: CanvasRenderingContext2D, kind: SymbolKind, x: number, y: number, size: number, dpr: number): void {
  g.drawImage(sprite(kind, size, dpr), x - size / 2, y - size / 2, size, size);
}

/** The small star at the upper right of a symbol `size` wide at (x, y). */
export function drawStar(g: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const [cx, cy, r] = [x + size * 0.36, y - size * 0.36, size * 0.33];
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.45 : r;
    g.lineTo(cx + Math.sin(a) * d, cy - Math.cos(a) * d);
  }
  g.closePath();
  g.lineJoin = 'round';
  g.strokeStyle = COLORS.rim;
  g.lineWidth = size * 0.13;
  g.stroke();
  g.fillStyle = '#ffe14a';
  g.fill();
}

/** The player: an arrow, `angle` clockwise from up. */
export function drawPlayer(g: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.scale(size / 24, size / 24);
  g.beginPath();
  g.moveTo(0, -12);
  g.lineTo(9, 10);
  g.lineTo(0, 5.5);
  g.lineTo(-9, 10);
  g.closePath();
  g.lineJoin = 'round';
  g.strokeStyle = COLORS.rim;
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = COLORS.player;
  g.fill();
  g.restore();
}

/** Symbols that stand on the same spot are moved apart sideways; the order stays. */
export function spread<T extends { x: number; y: number }>(list: T[], gap: number): T[] {
  for (let i = 1; i < list.length; i++) {
    for (let j = 0; j < i; j++) {
      if (Math.hypot(list[i]!.x - list[j]!.x, list[i]!.y - list[j]!.y) >= gap * 0.6) continue;
      list[i]!.x = list[j]!.x + gap;
      list[i]!.y = list[j]!.y;
      j = -1;
    }
  }
  return list;
}

/** The line of a race's whole course on both maps, under the way to the next point. */
export const COURSE = 'rgba(255, 255, 255, 0.62)';

/** The kinds of race: with one of them on the map, the legend is that of the free-roam game. */
export const RACE_KINDS: readonly SymbolKind[] = ['race', 'circuit', 'checkpoint', 'speedtrap', 'duel', 'drift'];
/** There are hundreds of them: on the big map only from a closer view on, or when chosen in the legend. */
export const MANY_KINDS: readonly SymbolKind[] = ['delivery', 'taxi', 'line'];
/** What the legend of the free-roam game leaves out: the town's shops and offices are drawn but not listed. */
export const TOWN_KINDS: readonly SymbolKind[] = ['food', 'store', 'health', 'public', 'sight'];
