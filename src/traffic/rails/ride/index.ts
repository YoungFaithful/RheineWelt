// Riding along as a passenger (switch `railRide`): gets the player into a train at its stop and out again, moves
// him and the camera with it, and shows the line and the next stop. For the player it is a mover, as the cab is.
import { LABEL, PILL_PLATE } from '../../../ui/look';
import type * as THREE from 'three';
import type { Events } from '../../../core/events';
import { wrapAngle } from '../../../people/gait';
import type { Mover, Player } from '../../../player/player';
import type { Coach } from './coach';
import { Seat, type Halt, type SeatWorld } from './seat';

/** Metres of the camera from his body, and the height of what it looks at above the rail. */
const BEHIND = 17;
const ABOVE = 2.9;
/** His eyes above the rail in a body whose inside is not known, and above his feet. */
const EYES = 2.3;
const EYE = 1.58;
/** Radians he is turned from the way ahead to his window when he sits down. */
const TO_WINDOW = 1.15;
const NEXT_STOP = `position:absolute;left:50%;top:18px;transform:translateX(-50%);padding:9px 24px;${LABEL}${PILL_PLATE}font-size:21px;white-space:nowrap;pointer-events:none`;

type Action = { hint: string; run: () => void };
type Host = Pick<Player, 'mover' | 'mode' | 'cam' | 'walker'>;
/** What the street and the traffic know of whoever sits in a rail vehicle (rails/drive.ts). */
export interface Aboard {
  driven(): boolean;
  action(e: string): Action | null;
  drive(dt: number): void;
  after(dt: number): void;
}

/** The line on the plate. */
export function words(ref: string, to: string, h: Halt | null): string {
  if (!h) return `${ref} ${to}`;
  if (h.here) return `${ref} ${to} · ${h.last ? 'Endstation ' : ''}${h.name}`;
  const far = h.metres >= 950 ? `${(h.metres / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(h.metres / 10) * 10} m`;
  return `${ref} ${to} · Nächster Halt: ${h.name} · ${far}`;
}

export class Rider implements Mover, Aboard {
  readonly seat: Seat;
  private heading = 0;
  private plate: HTMLElement | null = null;
  /** He looks through his own eyes. */
  private inside = false;

  constructor(private player: Host, private events: Events, world: SeatWorld, private root: HTMLElement | null = null, readonly coach: Coach | null = null) {
    this.seat = new Seat(world);
  }

  driven(): boolean {
    return this.seat.train !== null;
  }

  action(e: string): Action | null {
    if (this.driven()) return this.seat.mayLeave() ? { hint: `${e} – aussteigen: ${this.seat.halt()!.name}`, run: () => this.out() } : null;
    const { walker, mover, mode } = this.player;
    if (!walker || mover || mode !== 'foot') return null;
    const found = this.seat.offer(walker.curr);
    if (!found) return null;
    const { line } = found.train;
    return {
      hint: `${e} – einsteigen: ${line.ref} ${line.to}`,
      run: () => {
        this.seat.board(found.train, found.body);
        this.player.mover = this;
        walker.setEnabled(false);
        this.heading = this.seat.place()!.heading;
        this.player.cam.yaw = this.heading;
        this.player.cam.pitch = 0.2;
        this.after(0);
      },
    };
  }

  // ---- as the player's mover
  fixedUpdate(): void {}

  render(figure: THREE.Group): void {
    const { cam } = this.player;
    figure.visible = false; // he sits inside
    if (!cam.firstPerson()) cam.distance = BEHIND;
    const h = this.seat.place()?.heading ?? this.heading;
    cam.yaw += wrapAngle(h - this.heading);
    this.heading = h;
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
    const spot = this.seat.leave();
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
  drive(): void {}

  after(dt: number): void {
    if (this.player.mover !== this) return;
    if (this.seat.mustLeave()) return this.out();
    const p = this.seat.place()!;
    const { walker, cam } = this.player;
    // where the train will be in the next picture: the camera is set before it moves
    const on = this.speed() * dt;
    let [x, z] = [p.x - Math.sin(p.heading) * on, p.z - Math.cos(p.heading) * on];
    let y = cam.firstPerson() ? p.y + EYES - EYE : p.y + ABOVE;
    const part = this.seat.train!.parts[this.seat.body]!;
    const eyes = cam.firstPerson() ? (this.coach?.show(part, x - p.x, z - p.z) ?? null) : null;
    if (eyes) {
      if (!this.inside) {
        // his window is on the right of the body as it is drawn
        cam.yaw = p.heading + (part.back ? TO_WINDOW : -TO_WINDOW);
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
    const { line } = this.seat.train!;
    this.show(words(line.ref, line.to, this.seat.halt()));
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
    action: (e) => (cab.driven() ? cab.action(e) : (seat.action(e) ?? (seat.driven() ? null : cab.action(e)))),
    drive: (dt) => (cab.drive(dt), seat.drive(dt)),
    after: (dt) => (cab.after(dt), seat.after(dt)),
  };
}
