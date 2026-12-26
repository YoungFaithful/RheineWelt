// The police and the paint shop as one part of the game. Everything is behind the switch
// `blaulicht`; an error inside switches the part off for this session instead of stopping the game.
import type * as THREE from 'three';
import { recordOf } from '../../core/check';
import { apart } from '../../core/coords';
import type { Models } from '../../core/models';
import { isOn } from '../../core/switches';
import type { Place, PursuitApi } from '../../core/types';
import type { Claims } from '../../crash/claims';
import type { ListMenu, MenuItem } from '../menu';
import { gateOpen, mixed, newPlate, PaintShopView, paintPrice, PAINTS, paintVehicle, PRICE } from './paintshop';
import { DAY } from './rules';
import { Session, type Action, type SessionContext } from './session';
import { PoliceSound } from './sound';
import { bodyMaterials, recolour } from './cloth';
import { PoliceView } from './view';

interface BlaulichtContext extends Omit<SessionContext, 'closeAll' | 'random'> {
  scene: THREE.Scene;
  models: Models;
  menu: ListMenu;
  /** Repair of dents (switch `crash`, src/crash/claims.ts). */
  claims?: Claims | null;
}

export interface Blaulicht {
  readonly api: PursuitApi;
  readonly session: Session;
  update(dt: number): void;
  action(e: string): Action | null;
  bagRows(): MenuItem[];
  /** Where his car waits to be bought out, or null. */
  pound(): { x: number; z: number; name: string } | null;
  save(): unknown;
  restore(raw: unknown): void;
  debugState(): Record<string, unknown>;
}

const SHOP = 'lackiererei';

export function createBlaulicht(c: BlaulichtContext): Blaulicht | null {
  if (!isOn('blaulicht')) return null;
  const { player, content, events, wallet, menu } = c;
  let made: { session: Session; view: PoliceView; shop: PaintShopView | null } | null = null;
  let broken = false;
  const sound = new PoliceSound();
  let paint: string | null = null;
  let wet = 0;
  let coats = 0;
  let coatsLeft = 0;
  let jacketShown = 0;
  /** In the paint shop: choosing, or the seconds of darkness while he paints. */
  let inside: { turn: number; dark: number; then: (() => void) | null; shown: string } | null = null;

  // the world has no bounds and no ground before it is loaded, so everything is made at the first use
  const parts = (): NonNullable<typeof made> => {
    if (made) return made;
    const session = new Session({
      ...c,
      closeAll: () => {
        for (let i = 0; i < 40 && c.dialogue.open; i++) c.dialogue.next();
        if (menu.open) menu.close();
      },
    });
    const place = shopPlace();
    const y = place && c.world.standAt(place.x, place.z);
    return (made = { session, view: new PoliceView(c.scene, c.models, c.world.standAt), shop: place && y !== null ? new PaintShopView(c.scene, place, y!) : null });
  };
  const shopPlace = (): Place | null => (isOn('paintShop') && content.places.get(SHOP)) || null;
  const hexOf = (id: string): string => PAINTS.find((p) => p.id === id)!.hex;

  function open(): boolean {
    const { session } = parts();
    const p = player.getPosition();
    const nearest = Math.min(Infinity, ...session.units.map((u) => apart(u, p)));
    return gateOpen(session.rules.hot || session.rules.phase === 'gucken', session.rules.unseenFor, nearest);
  }

  function leave(): void {
    inside = null;
    parts().shop?.show(false);
    player.setCamera(null);
    if (paint) paintVehicle(player.drawn().vehicle, hexOf(paint), wet);
  }

  function enter(): void {
    const { session, shop } = parts();
    if (!open()) return events.emit('toast', { text: 'Lutz, durch den Türspalt: „Erst werd die mal los.“', seconds: 4 });
    const place = content.place(SHOP);
    player.placeCar(place.x, place.z, place.heading);
    shop?.show(true);
    inside = { turn: 0.7, dark: 0, then: null, shown: '' };
    const work = (cents: number, label: string, done: () => void): void => {
      if (!wallet.pay(cents)) return;
      c.money(-cents, label);
      inside = { turn: inside?.turn ?? 0.7, dark: 3, then: done, shown: 'busy' }; // before the list closes: he stays inside
      menu.close();
      events.emit('screen.dip', {});
    };
    menu.show({
      id: 'paintshop',
      title: 'Zweiter Anstrich',
      note: 'Lutz: „Farbe ist Farbe. Fragen sind extra.“',
      verb: 'nehmen',
      back: 'rausfahren',
      onClose: () => {
        if (inside && !inside.then) leave();
      },
      rows: () => {
        const price = paintPrice(coats);
        const can = (cents: number | null): { enabled: boolean; reason?: string } =>
          cents === null ? { enabled: false, reason: '„Dreimal am Tag? Da hält doch nix.“' } : wallet.canPay(cents) ? { enabled: true } : { enabled: false, reason: 'zu teuer' };
        const dents = c.claims?.price() ?? 0;
        return [
          ...(dents ? [{ id: 'dents', label: 'Ausbeulen', detail: '„Hammer hab ich.“', price: dents, ...can(dents), run: () => work(dents, 'Ausbeulen', () => c.claims!.mend()) }] : []),
          ...PAINTS.map((p) => ({
            id: `paint:${p.id}`, label: p.name, detail: '', ...(price !== null && { price }), ...(paint === p.id ? { enabled: false, reason: 'ist schon drauf' } : can(price)),
            run: () =>
              work(price!, `Lack ${p.name}`, () => {
                const got = mixed(p.id, Math.random());
                paint = got.id;
                wet = 1;
                coats++;
                coatsLeft ||= DAY;
                session.repainted(got.name, session.vehicle.plate);
                events.emit('toast', { text: got.id === p.id ? `${got.name}. Nicht anfassen, ist noch nass.` : `„Tannengrün war aus. Ist jetzt ${got.name}. Merkt keiner.“`, seconds: 5 });
              }),
          })),
          {
            id: 'plate', label: 'Andere Kennzeichen', detail: '„Die lagen hier so rum.“', price: PRICE.plate, ...can(PRICE.plate),
            run: () =>
              work(PRICE.plate, 'Kennzeichen', () => {
                session.repainted(session.vehicle.colour, newPlate(Math.random()));
                events.emit('toast', { text: `Du bist jetzt ${session.vehicle.plate}.`, seconds: 4 });
              }),
          },
        ];
      },
    });
  }

  function runShop(dt: number): void {
    if (!inside) return;
    const place = content.place(SHOP);
    const y = c.world.standAt(place.x, place.z) ?? 0;
    inside.turn += dt * 0.22;
    const a = place.heading + inside.turn;
    // the room is 11 × 13 m: the way round the car stays inside it
    const [x, z] = [place.x + Math.sin(a) * 4.7, place.z + Math.cos(a) * 4.7];
    player.setCamera({ x, y: y + 1.75, z, heading: a, pitch: -0.2, fov: 58 });
    if (inside.then) {
      if ((inside.dark -= dt) > 0) return events.emit('screen.dip', {});
      inside.then();
      return leave();
    }
    const selected = String(menu.debugState()?.['selected'] ?? '');
    if (selected === inside.shown) return;
    inside.shown = selected;
    const look = selected.startsWith('paint:') ? selected.slice(6) : paint;
    if (look) paintVehicle(player.drawn().vehicle, hexOf(look), 1);
  }

  /** The jacket is turned inside out: the red of the cloth becomes blue, or red again. */
  function showJacket(side: number): void {
    const { figure } = player.drawn();
    let done = false;
    bodyMaterials(figure, (mesh, m) => {
      const own = (m.userData['outside'] as THREE.Texture | undefined) ?? m.map;
      if (!own) return;
      done = true;
      const copy = m.userData['outside'] ? m : m.clone();
      copy.userData = { ...copy.userData, outside: own };
      copy.map = side ? recolour(`jacket ${m.name}`, own, (r, g, b) => (r > 60 && r > g * 1.7 && r > b * 1.7 ? [g * 0.8, g * 1.1, r * 0.8] : [r, g, b])) : own;
      copy.needsUpdate = true;
      mesh.material = copy;
    });
    if (done) jacketShown = side;
  }

  function step(dt: number): void {
    const { session, view, shop } = parts();
    session.update(dt);
    view.update(session.units, dt, player.getPosition());
    if (session.shot) {
      view.fire(session.shot);
      sound.shot(session.shot, { ...player.getPosition(), heading: player.getHeading() });
    }
    const p = player.getPosition();
    sound.update(dt, session.units, { ...p, heading: player.getHeading() });
    shop?.setOpen(open());
    runShop(dt);
    if (session.jacket !== jacketShown) showJacket(session.jacket);
    if (wet > 0) {
      wet = Math.max(0, wet - dt / 60);
      if (paint && !inside) paintVehicle(player.drawn().vehicle, hexOf(paint), wet);
    } else if (paint && !repainted && player.drawn().vehicle.fromFile) {
      paintVehicle(player.drawn().vehicle, hexOf(paint));
      repainted = true;
    }
    if (coatsLeft > 0 && (coatsLeft -= dt) <= 0) coats = 0;
  }
  /** After loading: the colour is put on as soon as the model file is there. */
  let repainted = false;

  const guard = <R>(run: () => R, otherwise: R): R => {
    if (broken) return otherwise;
    try {
      return run();
    } catch (err) {
      broken = true;
      sound.silence();
      console.error('blaulicht: switched off after an error', err);
      return otherwise;
    }
  };

  return {
    get api() {
      return parts().session;
    },
    get session() {
      return parts().session;
    },
    update: (dt) => guard(() => step(dt), undefined),
    action: (e) =>
      guard(() => {
        if (inside) return { hint: '', run: () => {} };
        const own = parts().session.action(e);
        const place = shopPlace();
        if (!own && place && player.mode === 'car' && player.getSpeed() < 2 && apart(place, player.getPosition()) < 6) return { hint: `${e} – bei Lutz reinfahren`, run: enter };
        return own;
      }, null),
    bagRows: () => guard(() => parts().session.bagRows(), []),
    pound: () => {
      const at = made?.session.pound();
      return at ? { x: at.x, z: at.z, name: at.name } : null;
    },
    save: () => guard(() => ({ ...parts().session.save(), paint, coats, coatsLeft: Math.round(coatsLeft) }), null),
    restore: (raw) =>
      guard(() => {
        parts().session.restore(raw);
        const s = recordOf(raw);
        paint = PAINTS.some((p) => p.id === s.paint) ? (s.paint as string) : null;
        coats = typeof s.coats === 'number' ? s.coats : 0;
        coatsLeft = typeof s.coatsLeft === 'number' ? s.coatsLeft : 0;
      }, undefined),
    debugState: () => guard<Record<string, unknown>>(() => ({ ...parts().session.debugState(), paint, coats, inside: !!inside, gateOpen: open() }), { broken: true }),
  };
}
