// Riding along as a passenger (switch `railRide`): at a stop one key asks whether he rides along or drives himself, and where
// he wants to get out. It moves him and the camera with the train, tram or bus, shows the line and the next stop, takes him
// to the chosen stop at once if he likes (skip.ts), and lets him out there. For the player it is a mover, as the cab is.
import { LABEL, PILL_PLATE } from '../../../ui/look';
import type * as THREE from 'three';
import type { Events } from '../../../core/events';
import { wrapAngle } from '../../../people/gait';
import { prompt } from '../../../core/actions';
import type { MenuItem, MenuSpec } from '../../../game/menu';
import type { Mover, Player } from '../../../player/player';
import type { Coach } from './coach';
import { doorAt } from '../../stock/tram-doors';
import { duck, share } from '../low';
import { Train } from '../train';
import { Seat, type Carrier, type Halt, type SeatWorld } from './seat';
import { Skip, type SkipWorld } from './skip';
import { minutes, type StopAhead } from './stops';

/** Metres of the camera from his body, and the height of what it looks at above the rail. */
const BEHIND = { rail: 17, road: 13 };
const ABOVE = 2.9;
/** His eyes above the rail in a body whose inside is not known, and above his feet. */
const EYES = 2.3;
const EYE = 1.58;
/** Radians he is turned from the way ahead to his window when he sits down. */
const TO_WINDOW = 1.15;
/** … in the wide coach of the S-Bahn, whose windows are so large that nothing of it would be seen: along the coach. */
const ALONG = 0.25;
/** … and in a tunnel, where a wall a metre away is all there is at the window: more along the coach. */
const DOWN_THERE = 0.45;
const NEXT_STOP = `position:absolute;left:50%;top:18px;transform:translateX(-50%);padding:9px 24px;${LABEL}${PILL_PLATE}font-size:21px;white-space:nowrap;pointer-events:none`;

/** Seconds before it leaves its stop at which it waits for him to choose. */
const CHOOSES = 3;

type Action = { hint: string; run: () => void };
type Host = Pick<Player, 'mover' | 'mode' | 'cam' | 'walker' | 'carried'>;
/** What the street and the traffic know of whoever sits in a rail vehicle (rails/drive.ts). */
export interface Aboard {
  driven(): boolean;
  /** The kind of the traffic's vehicle he sits in. */
  what(): string | null;
  action(e: string): Action | null;
  drive(dt: number): void;
  after(): void;
  /** The train he is in, the body, and whether that is the driver's place; null = in none. For the sounds. */
  where?(): { train: Train; body: number; cab: boolean } | null;
}

export interface RideWorld extends SeatWorld, SkipWorld {
  /** The stops ahead, without the one it stands at. */
  ahead(v: Carrier): StopAhead[];
  /** Puts him at its controls; null = that cannot be driven. */
  drive(v: Carrier): (() => void) | null;
  /** The list of the game; false = not now. */
  openList(spec: MenuSpec): boolean;
  closeList(): void;
  /** A sound at a train that stands there. */
  sound?(id: string): void;
  /** Why no time may be skipped now, or null. */
  bound(): string | null;
}

/** The line on the plate. */
export function words(ref: string, to: string, h: Halt | null): string {
  if (!h) return `${ref} ${to}`;
  if (h.here) return `${ref} ${to} · ${h.last ? 'Endstation ' : ''}${h.name}`;
  const far = h.metres >= 950 ? `${(h.metres / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(h.metres / 10) * 10} m`;
  return `${ref} ${to} · Nächster Halt: ${h.name} · ${far}`;
}

const title = (v: Carrier): string => `${v.service!.line} ${v.service!.to ?? ''}`.trim();

export class Rider implements Mover, Aboard {
  readonly rides = true;
  readonly seat: Seat;
  private heading = 0;
  private plate: HTMLElement | null = null;
  /** He looks through his own eyes. */
  private inside = false;
  /** Where he wants to get out; null = he will see. */
  private wish: StopAhead | null = null;
  private skip: Skip | null = null;
  /** It waits at its stop while he chooses. */
  private waits: Carrier | null = null;
  /** A list is on the screen, or was in this very picture: the key that closes it opens none. */
  private listed = false;
  private closing = false;

  constructor(private player: Host, private events: Events, private world: RideWorld, private root: HTMLElement | null = null, readonly coach: Coach | null = null) {
    this.seat = new Seat(world);
    events.on('menu.show', () => (this.listed = true));
    events.on('menu.hide', () => ([this.listed, this.closing] = [false, true]));
    events.on('input.decline', () => {
      if (this.player.mover === this && !this.listed && !this.closing && !this.skip) this.askStop(null);
    });
  }

  driven(): boolean {
    return this.seat.train !== null;
  }
  what(): string | null {
    return this.seat.train?.kind.id ?? null;
  }

  where(): { train: Train; body: number; cab: boolean } | null {
    const { train, body } = this.seat;
    return train instanceof Train ? { train, body, cab: false } : null;
  }

  action(e: string): Action | null {
    if (this.driven()) return this.aboard(e);
    const { walker, mover, mode } = this.player;
    if (!walker || mover || mode !== 'foot') return null;
    const found = this.seat.offer(walker.curr);
    if (!found) return null;
    // a car with buttons at its doors: one is pressed first
    const at = found.train instanceof Train ? doorAt(found.train, walker.curr) : null;
    if (at && at.door.open < 0.6) {
      const open = (): void => {
        at.press();
        // it does not leave while somebody is getting in
        found.train.staying = Math.max(found.train.staying, CHOOSES + 2);
        this.world.sound?.('tram_door');
      };
      return { hint: `${e} – Tür öffnen`, run: at.door.left > 0 ? () => {} : open };
    }
    return { hint: `${e} – einsteigen: ${title(found.train)}`, run: () => this.ask(found.train, at ? (found.train as Train).parts.indexOf(at.part) : found.body) };
  }

  /** On board: out at a stop, else on to the stop he wants, or the next one, without the way there. */
  private aboard(e: string): Action | null {
    if (this.skip) return null;
    const more = ` · ${prompt('decline')} – Halt wählen`;
    if (this.seat.mayLeave()) return { hint: `${e} – aussteigen: ${this.seat.halt()!.name}${more}`, run: () => this.out() };
    const to = this.goal();
    return to && { hint: `${e} – vorspulen bis ${to.name}${more}`, run: () => this.skipTo(to) };
  }

  /** The stop he has chosen, while it is still ahead, or the next one. */
  private goal(): StopAhead | null {
    const ahead = this.world.ahead(this.seat.train!);
    const wish = this.wish && ahead.find((q) => q.name === this.wish!.name && Math.abs(q.s - this.wish!.s) < 1);
    return wish ?? ahead[0] ?? null;
  }

  /** Ride along, or drive? What cannot be driven asks for the stop at once. */
  private ask(v: Carrier, body: number): void {
    const drive = this.world.drive(v);
    if (!drive) return this.askStop({ v, body });
    const rows = (): MenuItem[] => [
      { id: 'ride-along', label: 'Mitfahren', detail: 'hinsetzen und aussuchen, wo du rauswillst', enabled: true, run: () => this.askStop({ v, body }) },
      { id: 'ride-drive', label: 'Selbst fahren', detail: 'du übernimmst die Linie, mit Fahrplan und Fahrgästen', enabled: true, run: () => (this.world.closeList(), this.still(v) ? drive() : this.late()) },
    ];
    this.list({ id: 'ride-how', title: title(v), rows }, v);
  }

  /** Where he wants to get out. `into` = what he is about to get into; null = he sits in it already. */
  private askStop(into: { v: Carrier; body: number } | null): void {
    const v = into?.v ?? this.seat.train!;
    const choose = (to: StopAhead | null): void => {
      this.world.closeList();
      if (into && !this.still(v)) return this.late();
      this.wish = to;
      if (into) this.board(v, into.body);
      else if (to) this.events.emit('toast', { text: `Raus bei ${to.name}. ${prompt('interact')} – vorspulen.`, seconds: 4 });
    };
    const rows = (): MenuItem[] => {
      const ahead = this.world.ahead(v);
      const to = into ? null : this.goal();
      return [
        ...(to ? [{ id: 'ride-skip', label: `Vorspulen bis ${to.name}`, detail: minutes(to.seconds), enabled: true, run: () => (this.world.closeList(), this.skipTo(to)) }] : []),
        { id: 'ride-on', label: 'Einfach mitfahren', detail: 'du steigst aus, wo du willst', enabled: true, run: () => choose(null) },
        ...ahead.map((q, i) => ({ id: `ride-stop-${i}`, label: q.name, detail: `${minutes(q.seconds)}${this.wish && !into && q.s === this.wish.s ? ' · hier willst du raus' : ''}`, enabled: true, run: () => choose(q) })),
      ];
    };
    this.list({ id: 'ride-stops', title: title(v), note: 'Wo willst du raus?', rows }, into ? v : null);
  }

  /** Shows a list; `waits` stands at its stop as long as it is open. */
  private list(spec: MenuSpec, waits: Carrier | null): void {
    // opened last: another list that is closed for it says so first
    if (this.world.openList({ ...spec, verb: 'nehmen', onClose: () => (this.waits = null) }) && !this.driven()) this.waits = waits;
  }

  /** It still stands there with open doors. */
  private still(v: Carrier): boolean {
    return this.world.vehicles().includes(v) && v.staying > 0 && !v.hand;
  }

  private late(): void {
    this.events.emit('toast', { text: 'Zu spät, schon abgefahren.', seconds: 3 });
  }

  private board(v: Carrier, body: number): void {
    const { walker, cam } = this.player;
    this.seat.board(v, body);
    this.player.mover = this;
    walker!.setEnabled(false);
    this.heading = this.seat.place()!.heading;
    cam.yaw = this.heading;
    cam.pitch = 0.2;
    this.after();
  }

  private skipTo(to: StopAhead): void {
    const v = this.seat.train;
    if (!v || this.skip) return;
    const why = this.world.bound();
    if (why) return void this.events.emit('toast', { text: why, seconds: 3 });
    this.skip = new Skip(v, to, this.world, this.events);
  }

  // ---- as the player's mover
  fixedUpdate(): void {}

  render(figure: THREE.Group): void {
    const { cam } = this.player;
    figure.visible = false; // he sits inside
    if (!cam.firstPerson()) cam.distance = this.seat.train?.kind.rail ? BEHIND.rail : BEHIND.road;
  }

  speed(): number {
    return this.seat.train?.v ?? 0;
  }

  pace(): number {
    return Math.min(1, this.speed() / 60);
  }

  land(): void {
    if (this.seat.mayLeave()) this.out();
    else this.events.emit('toast', { text: 'Erst am nächsten Halt.', seconds: 2 });
  }

  stop(): void {
    this.out();
  }

  saveSpot(): { x: number; z: number } {
    return this.landingSpot();
  }

  landingSpot(): { x: number; y: number; z: number } {
    return this.seat.beside() ?? { ...this.player.walker!.curr };
  }

  private out(): void {
    const { player } = this;
    this.skip?.end();
    this.skip = this.wish = null;
    const { train } = this.seat;
    const spot = this.seat.leave();
    // out through the door nearest to where he stands then
    if (spot && train instanceof Train) doorAt(train, spot, 9)?.press();
    this.show(null);
    this.coach?.hide();
    this.inside = false;
    if (player.mover !== this) return;
    player.mover = null;
    const walker = player.walker!;
    walker.setEnabled(true);
    if (spot) {
      walker.place(spot.x, spot.z, this.heading, spot.y);
      walker.safe = { x: spot.x, z: spot.z };
    }
    if (!player.cam.firstPerson()) player.cam.distance = 5.5;
  }

  // ---- around the step of the traffic
  drive(dt: number): void {
    this.closing = false;
    if (this.waits) this.waits.staying = this.still(this.waits) ? Math.max(this.waits.staying, CHOOSES) : this.waits.staying;
    const { skip } = this;
    if (!skip) return;
    const now = skip.update(dt);
    if (now === 'on') return;
    this.skip = null;
    if (now === 'there') this.leaveAtWish();
    else this.events.emit('toast', { text: 'Das ging gerade nicht. Du fährst normal weiter.', seconds: 4 });
  }

  /** At the stop he has chosen he gets out by himself. */
  private leaveAtWish(): void {
    const h = this.seat.halt();
    if (this.wish && !this.skip && h?.here && h.name === this.wish.name) this.out();
  }

  after(): void {
    if (this.player.mover !== this) return;
    if (this.seat.mustLeave()) return this.out();
    if (this.wish) this.leaveAtWish();
    if (this.player.mover !== this) return;
    const p = this.seat.place()!;
    const { walker, cam } = this.player;
    // the train, the room round him and the camera have one place in every picture: this one
    let { x, z } = p;
    const turn = wrapAngle(p.heading - this.heading);
    this.heading = p.heading;
    cam.yaw += turn;
    const train = this.seat.train!;
    let y = cam.firstPerson() ? p.y + EYES - EYE : p.y + ABOVE - (train instanceof Train ? duck(train, p, cam, p.heading, BEHIND.rail) : 0);
    const part = train.parts[this.seat.body]!;
    const eyes = cam.firstPerson() ? (this.coach?.show(part) ?? null) : null;
    if (eyes) {
      if (!this.inside) {
        // his window is on the right of the body as it is drawn
        const turned = train instanceof Train && share(train.path, train.end, 0) > 0.5 ? DOWN_THERE : train.kind.rail === 'sbahn' ? ALONG : TO_WINDOW;
        cam.yaw = p.heading + (part.back ? turned : -turned);
        cam.pitch = 0;
      }
      [x, y, z] = [eyes.x, eyes.y - EYE, eyes.z];
    } else if (cam.firstPerson()) {
      // at the window he looks out of, just outside the pane: the bodies are closed shells
      const side = Math.sin(wrapAngle(cam.yaw - p.heading)) > 0 ? -1 : 1;
      x += Math.cos(p.heading) * (p.halfWidth + 0.15) * side;
      z -= Math.sin(p.heading) * (p.halfWidth + 0.15) * side;
    }
    if (!cam.firstPerson()) this.coach?.hide();
    this.inside = eyes !== null;
    walker!.curr = { x, y, z };
    walker!.prev = { ...walker!.curr };
    walker!.heading = p.heading;
    this.player.carried(turn);
    const { line, to } = this.seat.train!.service!;
    this.show(words(line, to ?? '', this.seat.halt()) + (this.wish ? ` · raus: ${this.wish.name}` : ''));
  }

  private show(text: string | null): void {
    if (!this.root) return;
    if (!this.plate) {
      this.plate = document.createElement('div');
      this.plate.id = 'ride-plate';
      this.plate.style.cssText = NEXT_STOP;
      this.root.append(this.plate);
    }
    this.plate.style.display = text ? 'block' : 'none';
    if (text && this.plate.textContent !== text) this.plate.textContent = text;
  }
}

/** Driver's cab and passenger's seat as one for the street and the traffic: he is in one of the two at most. */
export function either(cab: Aboard, seat: Aboard): Aboard {
  return {
    driven: () => cab.driven() || seat.driven(),
    what: () => cab.what() ?? seat.what(),
    action: (e) => (cab.driven() ? cab.action(e) : (seat.action(e) ?? (seat.driven() ? null : cab.action(e)))),
    drive: (dt) => (cab.drive(dt), seat.drive(dt)),
    after: () => (cab.after(), seat.after()),
    where: () => cab.where?.() ?? seat.where?.() ?? null,
  };
}
