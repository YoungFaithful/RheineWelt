// Driving tram 701: gets the player into the cab and out again, hands his keys to the lever (cab.ts), moves
// him and the camera along, and shows what a driver has to know. For the player it is a mover, as in flying.
import type * as THREE from 'three';
import type { Events } from '../../core/events';
import { wrapAngle } from '../../people/gait';
import type { Mover, Player } from '../../player/player';
import { Cab, type CabGauge, type CabWorld } from './cab';

/** Metres of the camera behind the front body, and the height of what it looks at above the rail. */
const BEHIND = 15;
const ABOVE = 2.9;
/** The player's own eyes are so far above his feet. */
const EYE = 1.58;
/** Metres before the front end where he looks out: no pillar, no roof in the picture. */
const BEFORE = 1.8;
/** What the dial calls full, km/h. */
const DIAL = 80;
/** The plate at the right edge, above the dial: type, dark ground and leaning end as in src/ui/hud-style.ts. */
const PLATE = "position:absolute;right:0;bottom:196px;display:flex;align-items:center;gap:14px;padding:6px 22px 6px 34px;color:#fff;font:600 20px 'Street Hud','Arial Narrow',sans-serif;white-space:nowrap;background:linear-gradient(270deg,rgba(6,9,13,.84) 45%,rgba(6,9,13,.6));clip-path:polygon(16px 0,100% 0,100% 100%,0 100%);pointer-events:none";

type Action = { hint: string; run: () => void };
type Host = Pick<Player, 'mover' | 'mode' | 'cam' | 'walker' | 'input' | 'frozen'>;

const COLOURS = { green: 'grün', yellow: 'gelb', red: 'rot' } as const;

/** One line under the sign: what comes next. */
export function news(g: CabGauge): string {
  const m = (v: number): string => `${Math.round(v / 10) * 10} m`;
  return [
    g.light && `Ampel ${COLOURS[g.light.colour]} ${m(g.light.metres)}`,
    g.next && `${g.next.kmh} in ${m(g.next.metres)}`,
    g.doors !== 'closed' ? 'Türen offen' : g.stop && `${g.stop.name} ${m(g.stop.metres)}`,
  ].filter(Boolean).join(' · ');
}

export class TramDriver implements Mover {
  readonly cab: Cab;
  private want = { drive: 0, hard: false };
  private heading = 0;
  private panel: { el: HTMLElement; sign: HTMLElement; text: HTMLElement } | null = null;

  constructor(private player: Host, private events: Events, world: CabWorld, private root: HTMLElement | null = null) {
    this.cab = new Cab(world);
    const { input } = player;
    const before = input.padContext;
    input.padContext = () => {
      const c = before();
      return c === 'foot' && this.driven() ? 'car' : c; // the triggers are power and brake, as in a car
    };
  }

  driven(): boolean {
    return this.cab.driven();
  }

  /** What the key does here: into the cab of a tram that stands, or out of it. */
  action(e: string): Action | null {
    if (this.driven()) return this.cab.speed() < 0.3 ? { hint: `${e} – aussteigen`, run: () => this.land() } : null;
    const { walker, mover, mode } = this.player;
    if (!walker || mover || mode !== 'foot') return null;
    const train = this.cab.offer(walker.curr.x, walker.curr.z);
    if (!train) return null;
    return {
      hint: `${e} – Bahn nehmen`,
      run: () => {
        this.cab.enter(train);
        this.player.mover = this;
        walker.setEnabled(false);
        this.heading = train.heading;
        this.player.cam.yaw = train.heading;
        this.player.cam.pitch = 0.2;
        this.want = { drive: 0, hard: false };
        this.after(0);
      },
    };
  }

  // ---- as the player's mover
  fixedUpdate(still: boolean): void {
    const c = this.player.input.controls();
    this.want = still ? { drive: -1, hard: false } : { drive: c.forward, hard: c.handbrake };
  }

  render(figure: THREE.Group): void {
    const { cam } = this.player;
    figure.visible = false; // he sits inside
    if (!cam.firstPerson()) cam.distance = BEHIND;
    const h = this.cab.seat()?.heading ?? this.heading;
    cam.yaw += wrapAngle(h - this.heading);
    this.heading = h;
  }

  speed(): number {
    return this.cab.speed();
  }

  pace(): number {
    return Math.min(1, this.cab.speed() / 60);
  }

  land(): void {
    if (this.cab.speed() < 0.3) this.out();
    else this.events.emit('toast', { text: 'Erst anhalten.', seconds: 2 });
  }

  stop(): void {
    this.out();
  }

  saveSpot(): { x: number; z: number } {
    return this.cab.beside() ?? this.player.walker!.curr;
  }

  landingSpot(): { x: number; y: number; z: number } {
    return this.cab.beside() ?? { ...this.player.walker!.curr };
  }

  private out(): void {
    const { player } = this;
    if (player.mover !== this) return;
    const spot = this.cab.leave(true);
    player.mover = null;
    const { walker } = player;
    walker!.setEnabled(true);
    if (spot) {
      walker!.place(spot.x, spot.z, this.heading, spot.y);
      walker!.safe = { x: spot.x, z: spot.z };
    }
    if (!player.cam.firstPerson()) player.cam.distance = 5.5;
    this.show(null);
  }

  // ---- around the step of the traffic
  drive(dt: number): void {
    if (this.driven()) return this.cab.update(dt, this.want.drive, this.want.hard);
    const { walker, mover, mode } = this.player;
    if (walker && !mover && mode === 'foot') this.cab.wait(dt, walker.curr.x, walker.curr.z);
  }

  after(dt: number): void {
    if (this.player.mover !== this) return;
    if (!this.cab.there()) return this.out(); // the traffic was cleared
    const seat = this.cab.seat()!;
    const { walker, cam } = this.player;
    // where it will be in the next picture: the camera is set before the tram moves
    const on = this.cab.speed() * dt + (cam.firstPerson() ? BEFORE : 0);
    const y = cam.firstPerson() ? seat.eye - EYE : seat.y + ABOVE;
    walker!.curr = { x: seat.x - Math.sin(seat.heading) * on, y, z: seat.z - Math.cos(seat.heading) * on };
    walker!.prev = { ...walker!.curr };
    walker!.heading = seat.heading;
    this.show(this.cab.gauge());
  }

  private show(g: CabGauge | null): void {
    this.events.emit('arcade.gauge', { gauge: g && { kmh: g.kmh, reversing: false, handbrake: g.doors !== 'closed', scaleKmh: DIAL, sign: this.cab.train?.line.ref ?? '' } });
    if (!this.root) return;
    if (!this.panel) {
      const [el, sign, text] = ['div', 'b', 'span'].map((t) => document.createElement(t)) as [HTMLElement, HTMLElement, HTMLElement];
      el.id = 'tram-panel';
      el.style.cssText = PLATE;
      sign.style.cssText = 'order:2;box-sizing:border-box;width:46px;height:46px;border:6px solid #c1121f;border-radius:50%;background:#fff;color:#111;font-size:21px;line-height:34px;text-align:center';
      el.append(sign, text);
      this.root.append(el);
      this.panel = { el, sign, text };
    }
    const { el, sign, text } = this.panel;
    el.style.display = g ? 'flex' : 'none';
    if (!g) return;
    if (sign.textContent !== String(g.limit)) sign.textContent = String(g.limit);
    el.style.color = g.kmh > g.limit + 5 || g.light?.colour === 'red' ? '#ffb3a8' : '#fff';
    const t = news(g);
    if (text.textContent !== t) text.textContent = t;
  }
}
