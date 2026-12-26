// The recorded sounds of the world around the player: steps by ground and pace, the car's engine
// through a pretended gearbox, tyres, skids and the handbrake, the horn, and the interface.
// Behind the switch `worldSounds`. Nothing here opens audio by itself: it waits for the radio's
// mixing desk, which exists after the first click on "Play".
import type { Events } from '../../core/events';
import type { PlayerSound, VehicleSound } from '../../core/types';
import { kindOf } from '../../vehicles/kinds';
import type { Mixer } from '../mixer';
import { Ambient, type Around } from './ambient';
import { SoundBank, type LoopVoice } from './bank';
import { Passing } from './passing';
import { Whistle } from './whistle';
import { isOn } from '../../core/switches';
import { DrivenGearbox, Gearbox, Stride, crashKind, engineFamily, engineMix, slide, slideSound, squeals, stepFamily, tyreLoop } from './rules';
import { wetHiss, type Seat } from './scene';

/** Loaded right after the start, one after another: everything the player hears in his first minute. */
const FIRST = [
  'step_asphalt_walk', 'step_asphalt_run', 'step_paving_walk', 'step_paving_run', 'step_grass_walk', 'step_grass_run', 'step_gravel_walk', 'step_gravel_run',
  'cloth', 'jump', 'landing', 'ui_click', 'ui_confirm', 'ui_back', 'money_gained', 'money_spent',
  'engine_large_petrol', 'engine_large_petrol_start', 'engine_large_petrol_stop', 'tyre_asphalt', 'tyre_gravel', 'tyre_grass', 'skid_loop', 'skid', 'horn_twin', 'handbrake',
  'crash', 'kerb_bump', 'engine_small_petrol', 'engine_small_petrol_start', 'engine_small_petrol_stop',
  'step_forest_floor_walk', 'step_wood_walk', 'step_wood_run',
];
const WET = 'tyre_wet_road';
const TYRES = ['tyre_asphalt', 'tyre_gravel', 'tyre_grass', WET];
/** Hz the engine and the tyres are cut at: outside, and through doors and glass. */
const [OPEN_AIR, INDOORS] = [20000, 1500];
const OPEN = new Set<string>(['cycle', 'motorbike', 'boat']);

interface Engine {
  family: string;
  profile: string;
  loops: LoopVoice[];
  recorded: number[];
  filter: BiquadFilterNode;
  box: Gearbox | DrivenGearbox;
  fade: number;
}

const familyOf = (car: NonNullable<PlayerSound['car']>): string | null => (car.sound ? car.sound.engine : engineFamily(car.profile));

export class WorldSounds {
  /** Chain, freewheel, oars, rotor: loops of the vehicle beside its engine. */
  private extras = new Map<string, LoopVoice>();
  private hornId = 'horn_twin';
  private bank: SoundBank | null = null;
  private around: Around | null = null;
  /** Weather, birds, town and water around the player; null until `surround` and the pack are there. */
  ambient: Ambient | null = null;
  /** The nearest other cars. */
  private passing: Passing | null = null;
  private opening = false;
  private stride = new Stride();
  private lastAt: { x: number; z: number } | null = null;
  private lastMode: PlayerSound['mode'] | null = null;
  private wasGrounded = true;
  private air = 0;
  private stepCount = 0;
  private engine: Engine | null = null;
  /** Engine and tyres go through this: open, or as one hears them from inside the car. */
  private cabin: BiquadFilterNode | null = null;
  private whistle: Whistle | null = null;
  private tyres = new Map<string, LoopVoice>();
  private skid: LoopVoice | null = null;
  private sliding = 0;
  /** Gear changes one hears, tyres that follow the slide (switch `gearChanges`). */
  private live = isOn('gearChanges');
  private scrub: LoopVoice | null = null;
  private slid = 0;
  private time = 0;
  private wasHandbrake = false;
  private lastSpeed = 0;
  private sinceCrash = 1;
  /** The crash module plays its own crashes (src/crash/). */
  crashes = true;
  /** Counted for tests and the debug view. */
  private counts: Record<string, number> = {};

  constructor(
    private desk: () => Mixer | null,
    events: Events,
    /** Name of the ground class at a point. */
    private groundAt: (x: number, z: number) => string,
  ) {
    const ui = (family: string, gain = 1) => (): void => void this.play(family, gain);
    events.on('input.menu', ui('ui_click', 0.7));
    events.on('input.menu_pick', ui('ui_confirm', 0.8));
    events.on('menu.show', ui('ui_click', 0.5));
    events.on('money.changed', ({ delta }) => void (delta && this.play(delta > 0 ? 'money_gained' : 'money_spent')));
    events.on('player.kerb', ({ hard }) => void this.play('kerb_bump', 0.25 + 0.75 * hard, 0.06));
    events.on('sound.play', ({ name, gain }) => void (this.play(name, gain) || this.bank?.preload([name]).then(() => this.play(name, gain)))); // the first time it has to be fetched
  }

  /** The world around the player: from here on it is heard. */
  surround(around: Around): void {
    this.around = around;
  }

  /** The recorded pack for others; null until its list is loaded. */
  get pack(): SoundBank | null {
    return this.bank;
  }

  private play(family: string, gain = 1, spread = 0): boolean {
    if (!this.bank?.shotOf(family, gain, spread)) return false;
    this.counts[family] = (this.counts[family] ?? 0) + 1;
    return true;
  }

  private open(): void {
    const mixer = this.desk();
    if (!mixer || this.opening) return;
    this.opening = true;
    SoundBank.open(mixer)
      .then((bank) => {
        this.bank = bank;
        void bank.preload(FIRST);
      })
      .catch((e) => console.warn(String(e)));
  }

  /** The horn of the car the player sits in. */
  horn(): void {
    if (this.bank?.shot(this.hornId)) this.counts.horn = (this.counts.horn ?? 0) + 1;
  }

  /** Once per drawn frame. */
  update(dt: number, p: PlayerSound): void {
    if (!this.bank) return this.open();
    const moved = this.lastAt ? Math.hypot(p.x - this.lastAt.x, p.z - this.lastAt.z) : 0;
    this.lastAt = { x: p.x, z: p.z };
    const ground = this.groundAt(p.x, p.z);
    if (!this.ambient && this.around) this.ambient = new Ambient(this.bank, this.around);
    if (this.ambient) {
      const seat: Seat = p.mode === 'foot' || !p.car ? 'foot' : OPEN.has(kindOf(p.car.profile).group) ? 'open' : 'closed';
      this.ambient.update(dt, { x: p.x, z: p.z, speed: p.speed, seat });
      if (squeals(ground) && moved < 8 && (p.car ? !p.car.airborne && p.car.sound?.rolls !== false : p.grounded)) this.ambient.overGround(moved, !!p.car, p.speed);
    }
    if (!this.passing && this.around?.cars) this.passing = new Passing(this.bank, this.around.cars);
    this.passing?.update(dt, { x: p.x, z: p.z, closed: p.mode !== 'foot' && !!p.car && !OPEN.has(kindOf(p.car.profile).group) }, this.around!.yaw());
    if (p.mode !== this.lastMode) this.changeMode(p);
    if (p.mode === 'foot') this.onFoot(dt, p, moved > 3 ? 0 : moved, ground);
    else if (p.car) this.inCar(dt, p, p.car, ground);
    this.lastSpeed = p.speed;
  }

  private changeMode(p: PlayerSound): void {
    const bank = this.bank!;
    if (this.lastMode !== null) {
      if (p.mode === 'car' && p.car) {
        const family = familyOf(p.car);
        if (family) this.play(`${family}_start`);
      }
      else if (this.engine) this.play(`${this.engine.family}_stop`);
    }
    this.lastMode = p.mode;
    if (p.mode === 'foot') {
      this.hush();
      this.engine?.loops.forEach((l) => l.stop(0.15));
      this.engine?.filter.disconnect();
      this.engine = null;
      this.extras.forEach((l) => l.stop(0.2));
      this.extras.clear();
      for (const l of this.tyres.values()) l.stop(0.2);
      this.tyres.clear();
      this.skid?.stop(0.1);
      this.skid = null;
      this.scrub?.stop(0.1);
      this.scrub = null;
      this.slid = 0;
      this.sliding = 0;
      this.wasGrounded = true;
    } else void bank.preload([(p.car && familyOf(p.car)) ?? '', p.car?.sound?.horn ?? '', ...(p.car?.sound?.loops.map((l) => l.id) ?? []), ...TYRES, 'skid_loop'].filter((f) => bank.has(f)));
  }

  private onFoot(dt: number, p: PlayerSound, moved: number, ground: string): void {
    const bank = this.bank!;
    if (!p.grounded) {
      if (this.wasGrounded && p.rising) this.play('jump', 1, 0.04);
      this.air += dt;
    } else if (!this.wasGrounded) {
      if (this.air > 0.25) {
        this.play('landing', 1, 0.04);
        const f = stepFamily(ground, 0, bank.has);
        if (f) this.play(f, 0.9, 0.06);
      }
      this.air = 0;
    }
    this.wasGrounded = p.grounded;
    if (this.stride.step(moved, p.speed, p.grounded)) {
      const snow = ground === 'building' ? null : this.ambient?.wish?.steps;
      const f = (snow && stepFamily(snow.replace('step_', ''), p.speed, bank.has)) || stepFamily(ground, p.speed, bank.has);
      if (f && this.play(f, 1, 0.06) && ++this.stepCount % 3 === 0) this.play('cloth', 0.6, 0.05);
    }
  }

  private makeEngine(car: NonNullable<PlayerSound['car']>): Engine | null {
    const bank = this.bank!;
    const family = familyOf(car);
    if (!family) return null;
    const { profile } = car;
    const ids = bank.family(family).filter((id) => bank.def(id)?.rpm);
    if (!ids.length) return null;
    ids.sort((a, b) => bank.def(a)!.rpm! - bank.def(b)!.rpm!);
    const { ctx, effects } = bank.mixer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    filter.connect(this.through(effects));
    const loops = ids.map((id) => bank.loop(id, filter));
    if (loops.some((l) => !l)) {
      // not all decoded yet: try again in the next frame
      loops.forEach((l) => l?.stop(0));
      filter.disconnect();
      return null;
    }
    const recorded = ids.map((id) => bank.def(id)!.rpm!);
    return { family, profile, loops: loops as LoopVoice[], recorded, filter, box: new (this.live ? DrivenGearbox : Gearbox)(recorded[0]!, recorded[recorded.length - 1]!), fade: 0 };
  }

  private through(effects: AudioNode): BiquadFilterNode {
    if (this.cabin) return this.cabin;
    const f = (this.cabin = effects.context.createBiquadFilter());
    f.type = 'lowpass';
    f.Q.value = 0.4;
    f.frequency.value = OPEN_AIR;
    f.connect(effects);
    return f;
  }

  private hush(): void {
    this.whistle?.stop();
    this.whistle = null;
  }

  private playExtras(sound: VehicleSound | undefined): void {
    const want = sound?.loops ?? [];
    for (const [id, l] of this.extras) {
      if (want.some((w) => w.id === id)) continue;
      l.stop(0.2);
      this.extras.delete(id);
    }
    for (const { id, gain, rate } of want) {
      const l = this.extras.get(id) ?? this.bank!.loop(id);
      if (!l) continue; // not decoded yet
      this.extras.set(id, l);
      l.set(gain, rate, 0.12);
    }
  }

  private inCar(dt: number, p: PlayerSound, car: NonNullable<PlayerSound['car']>, ground: string): void {
    const bank = this.bank!;
    if (this.engine && this.engine.profile !== car.profile) {
      this.engine.loops.forEach((l) => l.stop(0.1));
      this.engine.filter.disconnect();
      this.engine = null;
    }
    this.engine ??= this.makeEngine(car);
    this.hornId = car.sound?.horn ?? 'horn_twin';
    this.cabin?.frequency.setTargetAtTime(p.inside ? INDOORS : OPEN_AIR, bank.mixer.ctx.currentTime, 0.12);
    this.playExtras(car.sound);
    const rolls = car.sound?.rolls !== false;
    const e = this.engine;
    if (e) {
      const throttle = Math.abs(car.throttle);
      const rpm = e.box.step(dt, p.speed, car.maxSpeed, throttle, car.wheelSpin, car.handbrake);
      const pull = e.box instanceof DrivenGearbox ? e.box.pull : 1;
      if (e.box instanceof DrivenGearbox && e.box.shifted && !car.dead) this.play('handbrake', 0.16, 0.05); // a quiet clunk
      e.fade = Math.min(1, e.fade + dt / 0.8); // the idle comes in under the starter
      const load = 0.55 + 0.45 * throttle * pull;
      const mix = engineMix(rpm, e.recorded);
      e.loops.forEach((l, i) => l.set(car.dead ? 0 : mix[i]!.gain * load * e.fade, mix[i]!.rate * (car.sound?.pitch ?? 1)));
      e.filter.frequency.setTargetAtTime(1400 + 7600 * throttle * pull, bank.mixer.ctx.currentTime, 0.05);
    }

    const loud = car.dead ? 0 : (car.sound?.whistle ?? 0);
    if (e && loud) (this.whistle ??= new Whistle(bank.mixer)).set(loud, (e.box.rpm - e.box.idle) / (e.box.top - e.box.idle), Math.abs(car.throttle));
    else this.hush();

    // tyres: one loop per kind of ground, only the one under the car audible
    const weather = this.ambient?.wish?.tyres;
    const hard = squeals(ground);
    // wet asphalt hisses over the dry roll, louder the faster; lying snow takes the place of every ground
    const hiss = weather?.id === WET && hard ? wetHiss(weather.gain, p.speed) : 0;
    const want = car.airborne || !rolls ? null : weather && weather.id !== WET && hard ? { loop: weather.id, gain: weather.gain } : tyreLoop(ground);
    for (const id of TYRES) {
      let l = this.tyres.get(id);
      if (!l) {
        const made = bank.loop(id, this.through(bank.mixer.effects));
        if (!made) continue;
        this.tyres.set(id, (l = made));
      }
      const on = want?.loop === id;
      if (id === WET) l.set(want ? hiss : 0, Math.min(1.5, 0.75 + p.speed / 60), 0.2);
      else l.set(on ? Math.min(1, p.speed / 12) * want.gain * (hiss ? 0.6 : 1) : 0, Math.min(2.2, 0.7 + p.speed / 25), 0.15);
    }

    // skids: locked or sliding tyres squeal on hard ground, and scrape louder on loose ground
    this.time += dt;
    const now = car.airborne || !rolls ? 0 : slide(p.speed, car.locked, car.slip, car.wheelSpin);
    this.slid += (now - this.slid) * (1 - Math.exp(-16 * dt));
    const s = this.live ? this.slid : now;
    this.skid ??= bank.loop('skid_loop');
    if (this.live) {
      const sound = slideSound(hard ? s : 0, p.speed, this.time, hiss > 0);
      this.skid?.set(sound.squeal, sound.rate, 0.08);
      this.scrub ??= bank.loop('tyre_gravel');
      this.scrub?.set(sound.scrub, 1.35, 0.08);
    } else this.skid?.set(hard ? s : 0, 0.9 + Math.min(0.3, p.speed / 60), 0.08);
    if (!hard && s > 0.2 && want) this.tyres.get(want.loop)?.set(Math.min(1.4, 0.6 + s), 1.2, 0.1);
    if (hard && this.sliding > 0.5 && s < 0.2 && p.speed < 1.5) this.play('skid', 0.8);
    this.sliding = s;
    if (car.handbrake && !this.wasHandbrake && rolls && familyOf(car)) this.play('handbrake', p.speed < 2 ? 1 : 0.5);
    this.wasHandbrake = car.handbrake;

    // crashes: a lot of speed lost at once
    this.sinceCrash += dt;
    const lost = this.lastSpeed - p.speed;
    const kind = this.crashes && lost / Math.max(dt, 1 / 120) > 45 ? crashKind(lost) : null;
    if (kind && this.sinceCrash > 0.25 && this.bank!.shot(kind)) {
      this.counts.crash = (this.counts.crash ?? 0) + 1;
      this.sinceCrash = 0;
    }
  }

  /** The gear one hears, 1 … 6, and its revs 0..1, for the dial; null where nothing is heard or the switch is off. */
  gearing(): { gear: number; rev: number } | null {
    const box = this.engine?.box;
    return box instanceof DrivenGearbox ? { gear: box.gear + 1, rev: box.rpm / box.top } : null;
  }

  /** For tests and the debug view. */
  state(): Record<string, unknown> {
    const e = this.engine;
    const state = {
      open: !!this.bank,
      decoded: this.bank?.decoded ?? 0,
      failed: this.bank?.failed ?? [],
      counts: { ...this.counts },
      played: this.bank?.played.slice(-12) ?? [],
      engine: e ? { family: e.family, gear: e.box.gear + 1, rpm: Math.round(e.box.rpm), levels: e.loops.map((l) => +l.level.toFixed(3)) } : null,
      tyres: Object.fromEntries([...this.tyres].map(([id, l]) => [id, +l.level.toFixed(3)])),
      extras: Object.fromEntries([...this.extras].map(([id, l]) => [id, +l.level.toFixed(3)])),
      scrub: this.scrub ? +this.scrub.level.toFixed(3) : 0,
      skid: this.skid ? +this.skid.level.toFixed(3) : 0,
      ambient: this.ambient?.state() ?? null,
      passing: this.passing?.state() ?? null,
      latency: this.bank ? this.bank.mixer.ctx.baseLatency : null,
    };
    // for the measuring run (tests/play/sound-mix.spec.ts); not listed, because it cannot be sent out of the page
    return Object.defineProperty(state, 'world', { value: this.ambient, enumerable: false });
  }
}
