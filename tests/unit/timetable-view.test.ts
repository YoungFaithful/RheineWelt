// The timetable large on the screen: who stands in front of a case, and what opens and closes the sheet.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEvents } from '../../src/core/events';
import { ListMenu, type MenuSpec } from '../../src/game/menu';
import { BOARD, boardOf, inColumns, rowsOf, type Departures } from '../../src/world/stops/board';
import { inFront, type Case } from '../../src/world/stops/reach';
import { TimetableView, VIEW_ID } from '../../src/world/stops/view';

/** A case at the origin whose sheet shows to the north (−z). */
const CASE: Case = { id: 'stop:0_0', x: 0, z: 0, nx: 0, nz: -1, both: false };

describe('near and facing', () => {
  it('takes the reader in front who looks at the sheet', () => {
    expect(inFront([CASE], 0, -1.5, 0, 1)).toBe(CASE);
    expect(inFront([CASE], 0, -2.9, 0, 5)).toBe(CASE);
    expect(inFront([CASE], 1, -1.5, -1, 1)).toBe(CASE);
  });
  it('leaves out the far, those who look elsewhere, and the back', () => {
    expect(inFront([CASE], 0, -3.1, 0, 1)).toBeNull();
    expect(inFront([CASE], 0, -1.5, 1, 0)).toBeNull();
    expect(inFront([CASE], 0, -1.5, 0, -1)).toBeNull();
    expect(inFront([CASE], 0, 1.5, 0, -1)).toBeNull();
    expect(inFront([{ ...CASE, both: true }], 0, 1.5, 0, -1)).not.toBeNull();
    expect(inFront([CASE], 0, -1.5, 0, 0)).toBeNull();
  });
  it('takes the nearer of two', () => {
    expect(inFront([{ ...CASE, id: 'far', z: 1 }, CASE], 0, -1.5, 0, 1)?.id).toBe(CASE.id);
  });
});

function game() {
  const events = createEvents();
  const menu = new ListMenu(events, () => 0);
  const me = { x: 0, y: 0, z: -1.5 };
  const player = { mode: 'foot' as 'foot' | 'car', getPosition: () => ({ ...me }) };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.6, -4);
  camera.lookAt(0, 1.5, 0);
  camera.updateMatrixWorld();
  const stops = { 'stop:0_0': ['730', 'Dorf', 0] };
  const view = new TimetableView({
    events, player: player as never, camera,
    stops: () => ({ times: { times: [['5-6:12,32', '=', '', '']], stops }, near: () => [CASE] }),
    openList: (s: MenuSpec) => (menu.show(s), true), closeList: () => menu.close(), hang: () => {},
  });
  return { events, menu, me, player, view, stops };
}

describe('opening and closing', () => {
  it('has a hint with the key, opens on it and closes on it', () => {
    const { menu, view } = game();
    const action = view.action('E')!;
    expect(action.hint).toBe('E – Fahrplan ansehen');
    action.run();
    expect([menu.id, view.reading]).toEqual([VIEW_ID, 'stop:0_0']);
    menu.confirm();
    expect([menu.open, view.reading]).toEqual([false, null]);
  });
  it('closes on back, on walking keys, when moved away and when the police come', () => {
    for (const close of [(g: ReturnType<typeof game>) => g.menu.back(), (g: ReturnType<typeof game>) => g.events.emit('input.menu', { dir: 1 }), (g: ReturnType<typeof game>) => ((g.me.z = -4), g.view.update()), (g: ReturnType<typeof game>) => g.events.emit('pursuit.changed', { stage: 1 } as never)]) {
      const g = game();
      g.view.action('E')!.run();
      g.view.update();
      expect(g.menu.open).toBe(true);
      close(g);
      expect([g.menu.open, g.view.reading]).toEqual([false, null]);
    }
  });
  it('offers nothing where no timetable hangs', () => {
    const { view, stops } = game();
    delete (stops as Record<string, unknown>)['stop:0_0'];
    expect(view.action('E')).toBeNull();
  });
  it('offers nothing in a car', () => {
    const { player, view } = game();
    player.mode = 'car';
    expect(view.action('E')).toBeNull();
  });
});

describe('the large sheet', () => {
  const line = (ref: string, n: number): Departures => ({ ref, to: 'Dorf', others: [], approximate: false, days: ['Mo–Fr', 'Sa', 'So'].map((name) => ({ name, rows: rowsOf(Array.from({ length: n }, (_, i) => `${4 + i}:0${i % 10}`).join(';')) })) });
  it('shares the lines out in their order', () => {
    expect(inColumns([5, 5, 5, 5], 2)).toEqual([[0, 1], [2, 3]]);
    expect(inColumns([9, 1, 1, 1], 3).map((c) => c[0])).toEqual([0, 1, 2].slice(0, inColumns([9, 1, 1, 1], 3).length));
    expect(inColumns([3], 3)).toEqual([[0]]);
  });
  it('shows every hour where the board has room for the gist only', () => {
    const lines = Array.from({ length: 7 }, (_, i) => line(`73${i}`, 14));
    expect(boardOf('Dorf', '', lines).short).toBe(true);
    const large = boardOf('Dorf', '', lines, true);
    expect([large.short, large.w]).toEqual([false, 3 * BOARD.w]);
    expect(large.texts.filter((t) => t.text === '17')).toHaveLength(7 * 3);
    for (const t of large.texts) expect(t.y + t.size / 2).toBeLessThanOrEqual(large.h);
    expect(boardOf('Dorf', '', [line('730', 5)], true).w).toBe(BOARD.w);
  });
});
