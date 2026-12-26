// The evening as an event of the calendar: the gates outside, the ticket, the way in, walking about in the hall, the way
// out. The hall (index.ts) is built behind a black picture when somebody goes in for the first time. While he is inside
// nothing of the town is drawn; it runs on, and his save stands at the gate.
import type * as THREE from 'three';
import hall from '@region/content/concert/hall.json';
import { toCents } from '../../../core/money';
import type { EventPart, EventRun } from '../../calendar';
import type { MenuItem } from '../../menu';
import type { Action, EventContext } from '../index';
import { CROWN, doorInto, doorNear, toStage, type Door } from './doors';
import { Concert } from './index';
import { Outside } from './outside';
import { createPaints, type Paints } from './paints';
import { atGate } from './ticket';
import { GATES, gateNear, headingInHall, outAt, toHall, toWorld, type Gate } from './place';
import type { Where } from './plan';
import { arrival, walls } from './walls';

/** The hall's solids in the physics. */
const TILE = 'concert hall';
/** Seconds the picture takes to go black, and pictures drawn in the dark before it comes back. */
const DARK = 0.5;
const PICTURES = 4;
const PLACES: Record<Where, string> = { floor: 'In den Innenraum', lower: 'Auf den Unterrang', upper: 'Auf den Oberrang' };

export class ConcertEvening implements EventPart {
  private paints: Paints;
  private concert: Concert | null = null;
  private outside: Outside;
  private run: EventRun | null = null;
  private inside: Gate | null = null;
  /** What happens as soon as the picture is black. */
  private next: { left: number; what: () => void | Promise<void> } | null = null;
  private pictures = 0;
  private wanted = false;
  private wasOn = false;
  private keep = new Set<THREE.Object3D>();

  constructor(private c: EventContext) {
    this.paints = createPaints(c.scene);
    this.outside = new Outside(c.scene, c.models.figures, this.paints, c.world.standAt, c.markets);
    c.events.on('pursuit.changed', ({ stage }) => (this.wanted = stage > 0));
    c.actions.push((key) => this.action(key));
  }

  // ---------------------------------------------------------------- the calendar
  begin(run: EventRun): void {
    this.run = run;
    this.wasOn = run.phase === 'on';
  }

  end(): void {
    if (this.inside) {
      this.c.events.emit('screen.dip', {});
      this.leave();
    }
    this.blackEnds();
    this.outside.strike();
    this.run = null;
  }

  update(dt: number, run: EventRun): void {
    if (run.here && run.phase !== 'after') this.outside.build();
    else if (!run.here && this.outside.stands) this.outside.strike();
    const on = run.phase === 'on';
    if (this.concert) this.concert.live = on;
    if (this.wasOn && run.phase === 'after' && this.inside) this.c.events.emit('toast', { text: 'Das war’s. Schön war’s. An jeder Tür geht es raus.', seconds: 6 });
    this.wasOn = on;
    if (!this.inside) this.outside.update(dt, this.c.player.getPosition());
    else if (this.isGone()) this.quit();
    if (this.next && (this.next.left -= dt) <= 0) {
      const { what } = this.next;
      this.next = null;
      void Promise.resolve(what()).catch((err: unknown) => {
        console.error('concert: the way in failed', err);
        if (this.inside) this.leave();
      }).then(() => (this.pictures = PICTURES));
    }
  }

  // ---------------------------------------------------------------- what E does
  private action(key: string): Action | null {
    const { run } = this;
    const { player } = this.c;
    if (!run || this.next || this.pictures || player.mode !== 'foot') return null;
    const p = player.getPosition();
    if (this.inside) {
      const door = doorNear(...toHall(p.x, p.y, p.z));
      return door && { hint: `${key} – gehen`, run: () => this.ask(door) };
    }
    const gate = gateNear(p.x, p.z);
    const offer = gate && atGate(key, { phase: run.phase, day: run.day, ticket: this.ticket(), cents: toCents(hall.ticket), wanted: this.wanted });
    if (!gate || !offer) return null;
    return {
      hint: offer.hint,
      run: () => {
        if (offer.no) return void this.c.events.emit('toast', { text: offer.no });
        if (offer.cents && !this.c.pay(offer.cents, 'Konzertkarte')) return void this.c.events.emit('toast', { text: 'Dafür reicht dein Geld nicht.' });
        this.c.save.set('events', { ...this.c.save.get('events'), [run.event.id]: run.day });
        this.black(() => this.enter(gate));
      },
    };
  }

  private ticket(): string | null {
    return this.c.save.get('events')?.[hall.id] ?? null;
  }

  private ask(door: Door): void {
    const row = (id: string, label: string, detail: string, what: () => void): MenuItem => ({
      id, label, detail, enabled: true,
      run: () => {
        this.c.closeList();
        this.black(what);
      },
    });
    this.c.openList({
      id: 'concert-door', title: 'Wohin?', back: 'hierbleiben',
      rows: () => [
        row('concert-out', 'Nach draußen', 'deine Karte gilt den ganzen Abend', () => this.leave()),
        ...(['floor', 'lower', 'upper'] as const).filter((w) => w !== door.where).map((w) => row(`concert-${w}`, PLACES[w], '', () => this.stand(doorInto(w, door)))),
      ],
    });
  }

  // ---------------------------------------------------------------- in and out
  private black(what: () => void | Promise<void>): void {
    this.c.events.emit('input.freeze', { frozen: true, reason: 'concert' });
    this.c.events.emit('screen.black', { on: true, text: '' });
    this.next = { left: DARK, what };
  }

  private blackEnds(): void {
    if (!this.next && !this.pictures) return;
    this.next = null;
    this.pictures = 0;
    this.c.events.emit('screen.black', { on: false });
    this.c.events.emit('input.freeze', { frozen: false, reason: 'concert' });
  }

  /** The hall; built now if nobody was in it before. Also for pictures. */
  hall(): Concert {
    return (this.concert ??= new Concert(this.c.scene, this.c.models.figures, this.paints));
  }

  private async enter(gate: Gate): Promise<void> {
    const concert = this.hall();
    await concert.ready;
    const { run } = this;
    if (!run) return; // the day has changed meanwhile
    const { player } = this.c;
    const { vertices, indices } = walls();
    for (let i = 0; i < vertices.length; i += 3) vertices.set(toWorld(vertices[i]!, vertices[i + 1]!, vertices[i + 2]!), i);
    player.openTile(TILE);
    player.addMesh(TILE, { vertices, indices, kind: 'building' });
    player.refreshQueries();
    this.inside = gate;
    player.savedAt = outAt(gate);
    concert.live = run.phase === 'on';
    concert.seek(run.share * run.event.minutes * 60);
    this.show(true);
    this.stand(doorInto('floor'));
  }

  private stand(door: Door): void {
    const at = arrival(door);
    const [x, y, z] = toWorld(at.x, at.y, at.z);
    this.c.player.cam.pitch = at.tilt;
    this.c.player.teleport(x, z, headingInHall(...toStage(at)), y);
  }

  /** Back before the gate by which he came. */
  private leave(): void {
    const gate = this.inside ?? GATES[0]!;
    this.quit();
    const out = outAt(gate);
    this.c.player.cam.pitch = 0.22;
    this.c.player.teleport(out.x, out.z, out.heading);
  }

  /** The hall is over for him, wherever he is now. */
  private quit(): void {
    this.inside = null;
    this.c.player.savedAt = null;
    this.c.player.removeTile(TILE);
    this.show(false);
  }

  /** Something else has taken him away: a jump on the map, a new game. */
  private isGone(): boolean {
    const p = this.c.player.getPosition();
    const [x, y, z] = toHall(p.x, p.y, p.z);
    return this.c.player.mode !== 'foot' || Math.hypot(x, z) > 125 || y < -2.5 || y > CROWN.y + 12;
  }

  // ---------------------------------------------------------------- drawing
  private show(on: boolean): void {
    this.concert?.setOn(on);
    this.keep.clear();
  }

  /** What stays when the town is not drawn: the hall, the band, the player, and all lamps (their number is part of every shader). */
  private kept(): Set<THREE.Object3D> {
    if (this.keep.size) return this.keep;
    this.keep = new Set([this.c.camera, ...this.concert!.roots, this.c.player.drawn().figure]);
    for (const o of this.c.scene.children) {
      let lamp = false;
      o.traverse((p) => (lamp ||= (p as THREE.Light).isLight === true));
      if (lamp) this.keep.add(o);
    }
    return this.keep;
  }

  picture(dt: number, camera: THREE.PerspectiveCamera): (() => void) | void {
    if (this.pictures && --this.pictures === 0) {
      this.pictures = 1;
      this.blackEnds();
    }
    const { concert } = this;
    if (!concert?.running) return;
    const p = this.c.player.getPosition();
    concert.update(dt, camera, this.inside ? toHall(p.x, p.y, p.z) : null);
    const keep = this.kept();
    const hidden = this.c.scene.children.filter((o) => o.visible && !keep.has(o));
    for (const o of hidden) o.visible = false;
    return () => {
      for (const o of hidden) o.visible = true;
    };
  }

  /** For the debug hook and tests. */
  state(): Record<string, unknown> {
    const p = this.c.player.getPosition();
    return {
      phase: this.run?.phase ?? null, inside: this.inside !== null, busy: this.next !== null || this.pictures > 0, ticket: this.ticket(), at: toHall(p.x, p.y, p.z),
      gates: GATES, outside: this.outside.state(), hall: this.concert?.state() ?? null,
    };
  }
}
