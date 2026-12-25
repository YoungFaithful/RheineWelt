// Everything but the vehicles: flying, money, Ärger, day and night, weather, jumping, car, frame time.
// Each is one entry in the list `Cheats` keeps (src/cheats/index.ts).
import { explored, uncoverAll } from '../core/explored';
import { isOn } from '../core/switches';
import type { Vec3 } from '../core/types';
import type { MenuItem } from '../game/menu';
import { TOP_LEVEL, type CareerLevel } from '../game/street/career/rules';
import type { Car } from '../player/car';
import { TwoWheeler } from '../vehicles/two-wheeler';
import { Flight } from './flight';
import { createCheatHud, type CheatHud } from './hud';
import type { Cheats } from './index';
import { FlightPose } from './pose';
import { kindOf } from '../vehicles/kinds';
import { roofTentOf, setRoofTent, type RoofTent } from '../vehicles/roof-tent';
import { jumpSpot, standSpot, type VehicleSpot } from './spots';
import { roomOf } from './vehicles';
import { nextWeather, type WeatherPort } from './weather';

export interface JumpPlace {
  id: string;
  name: string;
  x: number;
  z: number;
  heading?: number;
}

/** Cents. */
const MONEY = 10_000;
const SIGHTS: Record<string, string> = { schloss: 'Schloss Benrath', orangerie: 'Orangerie', annette: 'Schule', bahnhof: 'Bahnhof Benrath' };

export class Extras {
  private flight: Flight | null = null;
  private pose = new FlightPose();
  private hud: CheatHud;
  private weather: WeatherPort | null = null;
  private night = false;
  private unlimited = false;
  private waypoint: { x: number; z: number } | null = null;
  /** Counts the map jumps: a later one ends the wait of an earlier one for its bridge deck. */
  private jumps = 0;
  private nextJump = 0;

  constructor(private cheats: Cheats) {
    const { events, root } = cheats.ctx;
    this.hud = createCheatHud(root, events);
    cheats.add(
      { id: 'fly', name: 'Fliegen', info: 'abheben; nochmal: landen', word: 'hochhaus', pad: ['up', 'up', 'triangle'], on: () => this.flying, run: () => this.toggleFlight() },
      { id: 'jump', name: 'Springen', info: 'zur Markierung auf der Karte, sonst reihum', word: 'huschhusch', pad: ['up', 'right', 'triangle'], run: () => this.jumpOn() },
      {
        id: 'map', name: 'Auf der Karte springen', info: 'Karte auf, irgendwo hinklicken, da sein', word: 'zauberfinger', pad: ['right', 'right', 'triangle'],
        run: () => (events.emit('map.toggle', { jump: true }), null), // counts once he jumped
      },
      { id: 'mend', name: 'Fahrzeug heil und auf die Räder', info: 'das nächste, das da steht', word: 'flickflack', pad: ['up', 'down', 'square'], run: () => this.mend() },
      { id: 'tent', name: 'Dachzelt', info: 'auf dem großen Geländewagen: drauf, auf, ab', word: 'dachzelt', pad: ['down', 'up', 'square'], stay: true, run: () => this.tent() },
      { id: 'speed', name: 'Motor ohne Grenze', info: 'zieht immer weiter', word: 'zackzack', pad: ['right', 'up', 'circle'], stay: true, on: () => this.unlimited, run: () => this.setUnlimited(!this.unlimited) },
      { id: 'money', name: '100 € auf die Hand', info: 'fragt keiner nach', word: 'zuschuss', pad: ['down', 'right', 'circle'], stay: true, run: () => this.money() },
      { id: 'calm', name: 'Ärger weg', info: 'keiner war’s', word: 'schuldlos', pad: ['down', 'down', 'circle'], stay: true, run: () => this.calm() },
      { id: 'career', name: 'Karriere: ein Level weiter', info: 'die Rennen der nächsten Stufe, ohne die Siege', word: 'aufstieg', pad: ['up', 'right', 'circle'], stay: true, run: () => this.levelUp() },
      { id: 'time', name: 'Nacht', info: 'Tag oder Nacht', word: 'schlafsack', pad: ['left', 'down', 'triangle'], stay: true, on: () => this.night, run: () => this.setNight(!this.night) },
      { id: 'weather', name: 'Anderes Wetter', info: 'das nächste in der Reihe', word: 'wischiwaschi', pad: ['right', 'down', 'triangle'], stay: true, run: () => this.changeWeather() },
      { id: 'frames', name: 'Bildzeit', info: 'wie flüssig es läuft', word: 'guckuck', pad: ['down', 'up', 'cross'], stay: true, on: () => this.hud.framesShown(), run: () => (this.hud.showFrames(!this.hud.framesShown()) ? 'Bildzeit an' : 'Bildzeit aus') },
    );
    if (isOn('mapFog')) {
      cheats.add({
        id: 'uncover', name: 'Karte aufdecken', info: 'auch, wo du noch nie warst; nochmal: wieder zu', word: 'landkarte', pad: ['left', 'up', 'cross'], stay: true,
        on: () => explored()?.all ?? false,
        run: () => (uncoverAll(!explored()?.all, cheats.ctx.save), explored()?.all ? 'Karte aufgedeckt' : 'Karte wieder wie gefahren'),
      });
    }
    events.on('look.preset', ({ preset }) => (this.night = preset === 'night'));
    events.on('waypoint.changed', ({ target }) => (this.waypoint = target));
    events.on('map.jump', (at) => void this.jumpPrepared(at));
    events.on('player.entered_vehicle', () => this.applySpeed());
    events.on('arcade.start', () => this.flight?.landNow()); // one in the open world has put him at its start already
  }

  // ---------------------------------------------------------------- flying
  get flying(): boolean {
    return this.flight !== null;
  }

  private toggleFlight(): string | null {
    if (!this.flight) return this.fly(true) ? 'Abgehoben' : null;
    this.flight.land();
    return 'Landung';
  }

  /** Off = glides down to the nearest free ground (up to 3.5 s). */
  fly(on: boolean): boolean {
    const { player } = this.cheats.ctx;
    if (!on) {
      this.flight?.land();
      return true;
    }
    if (this.flight) return true;
    if (!player.walker) return false;
    if (player.mode === 'car' && !player.exitVehicle()) {
      this.cheats.say('Hier kommst du nicht raus');
      return false;
    }
    const { input } = player;
    this.flight = player.mover = new Flight(
      this.cheats.land,
      player.walker,
      () => {
        const c = input.controls();
        const up = c.jump || input.actionDown('fire') ? 1 : 0;
        const down = input.actionDown('decline') || input.actionDown('aim') ? 1 : 0;
        return { ahead: c.forward, right: c.right, up: up - down, fast: c.run, view: player.cam.yaw };
      },
      () => {
        this.flight = null;
        player.mover = null;
        this.pose.release();
        this.hud.flying(false);
      },
      (figure, dt, f) => {
        this.pose.draw(figure, dt, f);
        this.hud.height(this.height(), f.speed() * 3.6);
      },
    );
    this.hud.flying(true);
    return true;
  }

  /** Metres above the ground straight below. */
  height(): number {
    const p = this.cheats.ctx.player.walker?.curr;
    return p ? Math.max(0, p.y - (this.cheats.land.groundAt(p.x, p.z) ?? p.y)) : 0;
  }

  // ---------------------------------------------------------------- the car
  private nearest(fits: (car: Car) => boolean = () => true): Car | undefined {
    const { player } = this.cheats.ctx;
    const at = player.getPosition();
    const cars = player.cars().map(({ car }) => ({ car, p: car.position() })).filter((c) => fits(c.car));
    const far = ({ p }: { p: Vec3 }): number => Math.hypot(p.x - at.x, p.z - at.z);
    return cars.sort((a, b) => far(a) - far(b))[0]?.car;
  }

  private mend(): string | null {
    const { player } = this.cheats.ctx;
    const car = player.mode === 'car' ? player.cars()[0]?.car : this.nearest();
    if (!car) return null;
    const p = car.position();
    car.placeUpright(p.x, p.z, car.heading(), p.y - car.rideHeight);
    if (car instanceof TwoWheeler) car.pickUp();
    car.damage = null;
    return 'Wie neu, und steht wieder';
  }

  /** The goal car's roof tent, before the story awards it: off, closed box, open tent, off again. */
  private tent(): string {
    const car = this.nearest((c) => c.profile.id === 'suv_turbo');
    if (!car) return 'Dafür braucht es den großen Geländewagen (wuchtbrumme)';
    const next = ({ off: 'closed', closed: 'open', open: 'off' } as const satisfies Record<RoofTent, RoofTent>)[roofTentOf(car)];
    if (!setRoofTent(car, next)) return 'Erst anhalten, dann aufklappen';
    return next === 'off' ? 'Dachzelt ab' : next === 'closed' ? 'Dachzelt drauf, zugeklappt' : 'Dachzelt aufgeklappt';
  }

  setUnlimited(on: boolean): string {
    this.unlimited = on;
    this.applySpeed();
    return on ? 'Keine Grenze mehr' : 'Wieder normal schnell';
  }

  private applySpeed(): void {
    for (const c of this.cheats.ctx.player.cars()) c.car.unlimited = this.unlimited;
  }

  // ---------------------------------------------------------------- money, Ärger, day, weather
  private money(): string {
    this.cheats.ctx.game.cheat.money(MONEY, 'Zuschuss');
    return `Zuschuss: ${MONEY / 100} €`;
  }

  private calm(): string {
    this.cheats.ctx.game.cheat.calm();
    return 'Kein Ärger mehr. Du warst das nicht.';
  }

  private levelUp(): string {
    const career = this.cheats.ctx.game.street?.career;
    if (!career) return 'Die Karriere ist abgeschaltet';
    const { level } = career.stand();
    if (level >= TOP_LEVEL) return 'Höher geht es nicht';
    career.setLevel((level + 1) as CareerLevel);
    return `Level ${level + 1} ist offen`;
  }

  setNight(on: boolean): string {
    this.cheats.ctx.events.emit('look.preset', { preset: on ? 'night' : 'day' });
    return on ? 'Es ist Nacht' : 'Es ist Tag';
  }

  /** The weather is there: src/cheats/weather.ts. */
  connectWeather(port: WeatherPort): void {
    this.weather = port;
  }

  private changeWeather(): string | null {
    if (!this.weather) {
      this.cheats.say('Das Wetter hört noch auf keinen.');
      return null;
    }
    const next = nextWeather(this.weather);
    this.weather.set(next.id);
    return `Wetter: ${next.name}`;
  }

  // ---------------------------------------------------------------- jumping
  /** Sights first, then the places of the game; only what lies in the loaded area. */
  places(): JumpPlace[] {
    const { content, world } = this.cheats.ctx;
    const sights = (world.manifest?.landmarks ?? []).filter((l) => SIGHTS[l.name]).map((l) => ({ id: `sight:${l.name}`, name: SIGHTS[l.name]!, x: l.anchor[0], z: l.anchor[2] }));
    const places = [...content.places.values()].map(({ id, name, x, z, heading }) => ({ id, name, x, z, heading }));
    const b = world.bounds;
    return [...sights, ...places].filter((p) => p.x >= b.x0 && p.x <= b.x1 && p.z >= b.z0 && p.z <= b.z1);
  }

  openPlaces(): void {
    const rows = (): MenuItem[] =>
      this.places().map((p) => ({ id: `place:${p.id}`, label: p.name, detail: '', enabled: true, run: () => (this.cheats.ctx.game.closeList(), void this.jumpTo(p.id)) }));
    this.cheats.ctx.game.openList({ id: 'cheat-places', title: 'Hinspringen', verb: 'hin da', rows });
  }

  private jumpOn(): string | null {
    if (this.waypoint) return this.jumpNear({ ...this.waypoint, name: 'Markierung' });
    const places = this.places();
    const p = places[this.nextJump++ % places.length];
    return p ? this.jumpNear(p) : null;
  }

  /** Puts the player on free ground at a place, with the car if he sits in one. */
  jumpTo(id: string): boolean {
    const p = this.places().find((o) => o.id === id);
    if (!p) throw new Error(`no place "${id}"; there are: ${this.places().map((o) => o.id).join(', ')}`);
    const text = this.jumpNear(p);
    if (text) this.cheats.done('jump', text);
    return text !== null;
  }

  /** The jump from the map: the place is made ready over several pictures first, instead of in one that lasts seconds. */
  private async jumpPrepared(at: { x: number; z: number }): Promise<void> {
    const { player, world } = this.cheats.ctx;
    const jump = ++this.jumps;
    // a vehicle lands on the nearest street, which may lie in the square next to it
    const street = player.mode === 'car' ? world.roadSpots(at.x, at.z, { for: 'car', maxDistance: 200, set: true })[0] : undefined;
    const far = !(world.isSolid?.(at.x, at.z) ?? true);
    const letGo = await world.prepare?.(street ? [at, street] : [at]);
    if (jump === this.jumps) this.jumpAnywhere(at, far); // not if he has picked another place meanwhile
    letGo?.();
  }

  /** To any point of the map, with the vehicle if he sits in one. Returns false when there is no room near it.
   * `far`: the place was not in the physics when he picked it; then no room at the first look is not the last word. */
  jumpAnywhere(at: { x: number; z: number }, far = !(this.cheats.ctx.world.isSolid?.(at.x, at.z) ?? true)): boolean {
    const { player, world, game } = this.cheats.ctx;
    const spotNow = (): VehicleSpot | null => {
      const k = player.mode === 'car' ? kindOf(player.cars()[0]!.kind) : null;
      const boat = k?.group === 'boat';
      const ride = k && { room: roomOf(k), paths: k.group === 'cycle', ...(boat && { water: player.waters() }) };
      return jumpSpot(this.cheats.land, world, at, player.getHeading(), ride, game.cheat.people());
    };
    const jump = ++this.jumps;
    const spot = spotNow();
    const deck = world.deckPoint(at.x, at.z);
    // A place far away is not in the physics yet at the moment of the jump. On foot he lands on the terrain, under or
    // beside a bridge he picked; a car finds no floor at all. So a car is set on the street the road net names (the
    // fleet holds it until the ground is in), and in both cases the place is looked for again once the solids are there.
    const road = spot || player.mode !== 'car' || !far ? null : (deck ?? world.roadSpots(at.x, at.z, { for: 'car', maxDistance: 200, set: true })[0] ?? null);
    if (!spot && !road) {
      this.cheats.say(player.mode === 'car' && kindOf(player.cars()[0]!.kind).group === 'boat' ? 'Da ist weit und breit kein Wasser' : 'Da ist kein Platz');
      return false;
    }
    const back = { ...player.getPosition(), heading: player.getHeading() };
    const first: { x: number; z: number; heading: number; y?: number } = spot ?? { x: road!.x, z: road!.z, heading: road!.heading, ...(deck && { y: deck.y }) };
    player.teleport(first.x, first.z, first.heading, first.y);
    this.cheats.done('map', 'Schwupp, da bist du');
    const onIt = (s: VehicleSpot | null): boolean => !!s && (!deck || (s.y ?? -Infinity) >= deck.y - 1.5);
    if (!onIt(spot)) {
      let tries = 0;
      const again = (): void => {
        const here = player.getPosition();
        if (jump !== this.jumps || Math.hypot(here.x - first.x, here.z - first.z) > 60) return;
        // his own car stands on the deck: the search would only find that its place is taken
        // (the player's own position names the ground under the bridge, so the car is asked)
        const car = deck && player.mode === 'car' ? player.car?.position() : null;
        if (deck && car && Math.abs(car.y - deck.y) < 1.6 && (world.isSolid?.(car.x, car.z) ?? true)) return;
        const now = spotNow();
        if (now && onIt(now)) return player.teleport(now.x, now.z, now.heading, now.y);
        if (++tries <= 60) return void setTimeout(again, 250);
        if (spot) return; // on foot beside the bridge: he stays where he landed
        if (now) return player.teleport(now.x, now.z, now.heading, now.y); // the car: under the bridge is the best there is
        player.teleport(back.x, back.z, back.heading);
        this.cheats.say('Da ist kein Platz');
      };
      setTimeout(again, 250);
    }
    return true;
  }

  private jumpNear(at: { x: number; z: number; name: string; heading?: number }): string | null {
    const { player } = this.cheats.ctx;
    const ground = standSpot(this.cheats.land, at.x, at.z);
    const heading = at.heading ?? player.getHeading();
    const spot: Pick<VehicleSpot, 'x' | 'y' | 'z'> | null = !ground || player.mode === 'foot' ? ground : this.cheats.vehicleSpotAt({ ...ground, heading }, player.cars()[0]!.kind);
    if (!spot) {
      this.cheats.say(`Bei „${at.name}“ ist kein Platz`);
      return null;
    }
    player.teleport(spot.x, spot.z, heading, spot.y);
    return `Schwupp: ${at.name}`;
  }

  state(): Record<string, unknown> {
    return { flying: this.flying, landing: this.flight?.landing ?? false, height: this.height(), unlimited: this.unlimited, night: this.night, frames: this.hud.framesShown(), weather: this.weather?.current() ?? null, places: this.places().map((p) => p.id) };
  }
}
