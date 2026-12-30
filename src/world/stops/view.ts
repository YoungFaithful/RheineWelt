// The timetable of a stop, large on the screen (switch `timetableView`): on foot in front of the case the action key opens it. It is
// the game's one list menu with one row, dressed as the sheet, like the card of the history boards (src/game/history/card.ts).
import * as THREE from 'three';
import type { Events } from '../../core/events';
import type { Action } from '../../game/events';
import type { MenuSpec } from '../../game/menu';
import type { Player } from '../../player/player';
import { ACCENT, INK, LAND, QUIET } from '../../ui/look';
import { boardFor, departures, type BoardSheet, type TimetableFile } from './board';
import { paintBoard } from './look';
import { stopSign } from './plan';
import { inFront, REACH, type Case } from './reach';

export const VIEW_ID = 'stop-timetable';
const M = `#ui #hud #menu[data-menu="${VIEW_ID}"]`;
const PAPER = '#f4f3ee';
const VIEW_CSS = `
${M} { width: auto; max-width: 96%; max-height: 96%; padding: 14px 14px 10px; background: ${PAPER}; color: ${INK}; }
${M} > * { padding-left: 0; padding-right: 0; }
${M} .head { display: none; }
${M} .note { margin: 0; overflow: hidden; min-height: 0; }
${M} .note canvas { display: block; margin: 0 auto; max-width: 92vw; max-height: calc(92vh - 110px); }
${M} .rows { flex: none; overflow: hidden; margin-top: 4px; padding: 0; }
${M} .rows::after { display: none; }
${M} .row.on::before { background: ${ACCENT}; }
${M} .keys { color: ${QUIET}; }
${M} .keys kbd { background: ${INK}; color: ${LAND}; }
`;

export interface ViewContext {
  events: Pick<Events, 'on'>;
  player: Pick<Player, 'mode' | 'getPosition'>;
  camera: THREE.Camera;
  /** The timetables and the cases round a place; null while there are none. */
  stops(): { times: TimetableFile; near(x: number, z: number, r: number): Case[] } | null;
  openList(spec: MenuSpec): boolean;
  closeList(): void;
  /** Puts the sheet into the open menu; tests give their own. */
  hang?(sheet: BoardSheet): void;
}

/** Twice the pixels of the layout, so that small letters stay sharp when it is shown large. */
const SHARP = 2;
function hang(b: BoardSheet): void {
  const note = document.querySelector(`#menu[data-menu="${VIEW_ID}"] .note`);
  if (!note) return;
  const canvas = Object.assign(document.createElement('canvas'), { width: b.w * SHARP, height: b.h * SHARP });
  const c = canvas.getContext('2d')!;
  c.scale(SHARP, SHARP);
  paintBoard(c, b);
  note.replaceChildren(canvas);
}

export class TimetableView {
  private open: { at: Case; sheet: BoardSheet } | null = null;
  /** Stage of the chase: nobody reads with the police behind him. */
  private chased = 0;
  private look = new THREE.Vector3();

  constructor(private c: ViewContext) {
    if (typeof document !== 'undefined') document.head.append(Object.assign(document.createElement('style'), { textContent: VIEW_CSS }));
    // the menu draws its note anew at every step: the sheet goes back in after it
    c.events.on('menu.show', ({ id }) => {
      const sheet = this.open?.sheet;
      if (id === VIEW_ID && sheet) queueMicrotask(() => (c.hang ?? hang)(sheet));
    });
    // the keys for forward and back: whoever wants to walk on puts the sheet away
    c.events.on('input.menu', () => this.close());
    c.events.on('pursuit.changed', ({ stage }) => void ((this.chased = stage) > 0 && this.close()));
  }

  get reading(): string | null {
    return this.open?.at.id ?? null;
  }

  /** What the action key does here; on foot only. */
  action(key: string): Action | null {
    const { player, camera } = this.c;
    if (player.mode !== 'foot' || this.chased > 0) return null;
    const stops = this.c.stops();
    if (!stops) return null;
    const me = player.getPosition();
    camera.getWorldDirection(this.look);
    const at = inFront(stops.near(me.x, me.z, REACH), me.x, me.z, this.look.x, this.look.z);
    return at && departures(stops.times, at.id).length ? { hint: `${key} – Fahrplan ansehen`, run: () => this.show(at, stops.times) } : null;
  }

  private show(at: Case, times: TimetableFile): void {
    this.open = { at, sheet: boardFor(times, at.id, true) };
    const shown = this.c.openList({
      id: VIEW_ID,
      title: `Fahrplan ${stopSign(at.id).name}`,
      note: 'Fahrplan',
      verb: 'weiter',
      esc: true,
      rows: () => [{ id: 'timetable-close', label: 'Weiter', detail: '', enabled: true, run: () => this.close() }],
      onClose: () => void (this.open = null),
    });
    if (!shown) this.open = null;
  }

  private close(): void {
    if (this.open) this.c.closeList();
  }

  /** Once per picture: who is pushed or carried away no longer reads. */
  update(): void {
    if (!this.open) return;
    const me = this.c.player.getPosition();
    if (this.c.player.mode !== 'foot' || Math.hypot(me.x - this.open.at.x, me.z - this.open.at.z) > REACH + 0.5) this.close();
  }
}
