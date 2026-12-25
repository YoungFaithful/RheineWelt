// The car radio. Listens to the game's events (getting in and out, dialogue, pause) and
// plays the tapes. Keys in the car: B next tape, N next track, T on/off, + and − volume; the
// controller's buttons arrive as actions (PAD_BINDINGS in src/core/controller.ts).
import type { PadAction } from '../core/controller';
import type { Events } from '../core/events';
import { emptyOwnTape, loadLibrary, OWN } from './library';
import { createMixer, type Mixer } from './mixer';
import { canRemember, chooseFiles, chooseFolder, reopenFolder, type OwnFolder } from './own-music';
import { createDisplay, createPausePanel } from './panel';
import { Tapes } from './playlist';
import { clampVolume, loadRadioSettings, saveRadioSettings } from './settings';
import { RadioSound, type Place } from './sound';

/** Seconds two tracks overlap at the end of a track. */
const CROSSFADE = 3;
/** Seconds between getting in and the tape going in. */
const START_DELAY = 0.9;
/** Out of the car the radio is heard up to this far away (metres). */
const EARSHOT = 24;
const KEYS: Record<string, PadAction> = { KeyB: 'radioTape', KeyN: 'radioNext', KeyT: 'radioPower' };
const IN_CAR: Place = { gain: 1, cutoff: 20000 };

/** The radio as heard from outside, through closed doors. */
export function placeOutside(distance: number): Place {
  const near = Math.max(0, 1 - distance / EARSHOT);
  return { gain: 0.32 * near * near, cutoff: 350 + 450 * near };
}

export interface RadioState {
  playing: boolean;
  on: boolean;
  inCar: boolean;
  station: string;
  track: string | null;
  seconds: number;
  volume: number;
  /** What an ear at the player's place hears right now, 0..1. */
  level: number;
  context: string;
}

export class Radio {
  private settings = loadRadioSettings();
  private tapes = new Tapes([emptyOwnTape()]);
  private mixer: Mixer | null = null;
  private sound: RadioSound | null = null;
  private display;
  private panel;

  private ready = false;
  private inCar = false;
  private near = false;
  /** The tape was started in the car and left running, so it is heard again on coming back. */
  private leftRunning = false;
  private paused = false;
  private car: { x: number; z: number } | null = null;
  /** Which track sits in the player, "tape/track"; null = nothing loaded. */
  private loaded: string | null = null;
  private playing = false;
  private refused = false;
  private failures = 0;
  /** Counts requests, so a late answer of an older one is ignored. */
  private turn = 0;
  private startTimer = 0;
  private saveTimer = 0;
  private placeTimer = 0;

  constructor(
    private events: Events,
    root: HTMLElement,
  ) {
    this.display = createDisplay(root);
    this.panel = createPausePanel(root, {
      canRemember: canRemember(),
      onSwitch: (on) => (on ? this.start() : this.stop()),
      onVolume: (v) => this.setVolume(v),
      onCarSound: (on) => this.setCarSound(on),
      onFolder: () => void this.insertOwn(chooseFolder),
      onFiles: () => void this.insertOwn(() => chooseFiles(false)),
      onReopen: () => void this.insertOwn(async () => (await reopenFolder(true)).folder),
    });
    this.panel.show(this.settings);
    this.listen();
    void this.load();
  }

  // ---------------------------------------------------------------- what others may call
  start(): void {
    this.settings.on = true;
    this.changed();
    this.announce();
    this.apply();
  }

  stop(): void {
    this.settings.on = false;
    this.changed();
    this.display.show('RADIO', 'Aus', this.settings.volume);
    this.apply();
  }

  nextStation(): void {
    this.tapes.nextStation();
    this.failures = 0;
    if (!this.settings.on) return this.start();
    this.playChosen();
  }

  nextTrack(): void {
    if (!this.settings.on) return this.start();
    this.tapes.nextTrack();
    this.playChosen();
  }

  previousTrack(): void {
    if (!this.settings.on) return this.start();
    this.tapes.previousTrack();
    this.loaded = null; // also when it is the same track: from its beginning
    this.playing = false;
    this.playChosen();
  }

  /** The player chose another tape or track. */
  private playChosen(): void {
    this.failures = 0;
    this.changed();
    this.announce();
    this.sound?.click();
    this.apply();
  }

  /** 0..1 */
  setVolume(v: number): void {
    this.settings.volume = clampVolume(v);
    this.sound?.setVolume(this.settings.volume);
    this.changed();
    if (this.inCar && !this.paused) this.announce();
  }

  setCarSound(on: boolean): void {
    this.settings.carSound = on;
    this.sound?.setCarSound(on);
    this.changed();
  }

  state(): RadioState {
    return {
      playing: this.playing,
      on: this.settings.on,
      inCar: this.inCar,
      station: this.tapes.station.id,
      track: this.tapes.track?.id ?? null,
      seconds: this.tapes.position,
      volume: this.settings.volume,
      level: this.sound?.rms() ?? 0,
      context: this.mixer?.ctx.state ?? 'none',
    };
  }

  /** The mixing desk for later sounds; null until the first click on "Play". */
  get desk(): Mixer | null {
    return this.mixer;
  }

  // ---------------------------------------------------------------- set-up
  private async load(): Promise<void> {
    const { stations, credits } = await loadLibrary();
    this.tapes = new Tapes(stations, this.settings);
    this.panel.credits(credits);
    this.ready = true;
    this.apply();
    try {
      const { folder, needsClick } = await reopenFolder();
      if (folder) this.setOwn(folder);
      else if (needsClick) this.panel.own(needsClick, 0, true);
    } catch (err) {
      console.warn('own tape: the folder from last time cannot be opened', err);
    }
  }

  private listen(): void {
    const { events } = this;
    // inside the click on "Play": the moment the browser allows sound
    events.on('game.start', () => this.unlock());
    const gesture = (): void => {
      if (this.sound && (!this.sound.running || this.refused)) {
        this.unlock();
        this.refused = false;
        this.apply();
      }
    };
    window.addEventListener('pointerdown', gesture);
    window.addEventListener('keydown', (e) => {
      gesture();
      this.key(e);
    });

    // some browsers count a controller's button as permission for sound, like a click
    events.on('input.action', ({ action }) => {
      gesture();
      this.action(action);
    });
    events.on('input.device', ({ device }) => {
      this.display.device(device);
      this.panel.device(device);
    });

    events.on('player.entered_vehicle', ({ radio }) => {
      if (radio === false) return; // a bicycle, a boat
      this.inCar = true;
      this.sound?.setPlace(IN_CAR, 0.5);
      clearTimeout(this.startTimer);
      if (this.playing) return this.announce(); // still on from before
      this.leftRunning = false;
      this.startTimer = window.setTimeout(() => {
        if (!this.inCar || !this.settings.on) return;
        this.sound?.click();
        this.announce();
        this.near = this.leftRunning = true;
        this.apply();
      }, START_DELAY * 1000);
    });
    events.on('player.left_vehicle', () => {
      this.inCar = false;
      clearTimeout(this.startTimer);
      this.display.hide();
      this.sound?.setPlace(placeOutside(2), 0.4);
      this.remember();
    });
    events.on('player.moved', (p) => {
      if (p.mode === 'car' && this.inCar) this.car = { x: p.x, z: p.z };
      else if (this.car && this.near) this.hearFrom(Math.hypot(p.x - this.car.x, p.z - this.car.z));
      else if (this.car && this.leftRunning && Math.hypot(p.x - this.car.x, p.z - this.car.z) < EARSHOT - 3) {
        this.near = true; // back at the car, where the tape was left running
        this.apply();
      }
    });

    events.on('game.paused', ({ paused }) => {
      this.paused = paused;
      if (paused) this.display.hide();
      else this.announce();
      this.apply();
    });
    document.addEventListener('visibilitychange', () => this.apply());
    window.addEventListener('pagehide', () => this.remember());

    // quieter while somebody talks
    events.on('dialogue.show', () => this.sound?.setDuck(0.22));
    events.on('dialogue.hide', () => this.sound?.setDuck(1));
  }

  private unlock(): void {
    if (!this.sound) {
      this.mixer = createMixer();
      const s = (this.sound = new RadioSound(this.mixer));
      s.setVolume(this.settings.volume);
      s.setCarSound(this.settings.carSound);
      if (this.inCar) s.setPlace(IN_CAR);
      s.onTime = (seconds, left) => this.time(seconds, left);
      s.onEnded = () => this.loaded === this.wanted && this.advance(0.05);
      s.onError = () => this.loaded === this.wanted && this.failed();
    }
    this.sound.unlock();
  }

  private key(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea')) return;
    const a = e.key === '+' || e.key === '=' ? 'volumeUp' : e.key === '-' ? 'volumeDown' : e.repeat ? undefined : KEYS[e.code];
    if (a) this.action(a);
  }

  private action(a: PadAction): void {
    if (!this.inCar || this.paused) return;
    if (a === 'radioNext') this.nextTrack();
    else if (a === 'radioPrev') this.previousTrack();
    else if (a === 'radioTape') this.nextStation();
    else if (a === 'radioPower') this.settings.on ? this.stop() : this.start();
    else if (a === 'volumeUp') this.setVolume(this.settings.volume + 0.1);
    else if (a === 'volumeDown') this.setVolume(this.settings.volume - 0.1);
  }

  // ---------------------------------------------------------------- playing
  /** Brings the sound in line with what should be heard now. Safe to call at any time. */
  private apply(fade = 0.3): void {
    const sound = this.sound;
    if (!sound || !this.ready) return;
    const track = this.tapes.track;
    const want = this.settings.on && !this.paused && !document.hidden && this.near && !!track && !this.refused && this.failures < 4;
    const id = this.wanted;
    if (!want) {
      this.turn++;
      if (this.playing) sound.pause();
      this.playing = false;
      return;
    }
    if (this.playing && this.loaded === id) return;
    const turn = ++this.turn;
    this.playing = true;
    const begin = async (): Promise<void> => {
      if (this.loaded === id) return sound.resume();
      const from = this.tapes.position;
      const source = await track.open();
      if (turn !== this.turn) return source.release();
      this.loaded = id;
      await sound.play(source, from, fade);
    };
    begin().catch((err: unknown) => {
      if (turn !== this.turn) return; // replaced by a newer request
      const name = (err as DOMException).name;
      if (name === 'NotAllowedError') {
        this.playing = false;
        this.refused = true; // try again at the next click or key press
      } else if (name !== 'AbortError') this.failed();
    });
  }

  /** What `loaded` should be. It differs between choosing a track and its file arriving: the old one may still report. */
  private get wanted(): string {
    return `${this.tapes.station.id}/${this.tapes.track?.id}`;
  }

  private time(seconds: number, left: number): void {
    if (!this.playing || this.loaded !== this.wanted) return;
    this.failures = 0;
    this.tapes.position = seconds;
    if (left < CROSSFADE) return this.advance(CROSSFADE);
    if (performance.now() - this.saveTimer > 5000) this.remember();
  }

  /** On to the next track of the same tape. */
  private advance(fade: number): void {
    this.tapes.nextTrack();
    this.loaded = null;
    this.changed();
    if (this.inCar) this.announce();
    this.apply(fade);
  }

  /** A file that cannot be played is skipped; after four in a row the radio gives up. */
  private failed(): void {
    this.failures++;
    this.playing = false;
    console.warn('radio: cannot play', this.tapes.track?.id);
    if (this.failures < 4) this.advance(0.1);
    else if (this.inCar) this.display.show(this.tapes.station.slot, 'Band lässt sich nicht abspielen', this.settings.volume);
  }

  private hearFrom(distance: number): void {
    if (this.inCar) return;
    if (distance >= EARSHOT) {
      this.near = false;
      return this.apply();
    }
    const now = performance.now();
    if (now - this.placeTimer <= 80) return;
    this.placeTimer = now;
    this.sound?.setPlace(placeOutside(distance));
  }

  // ---------------------------------------------------------------- the player's own tape
  private async insertOwn(choose: () => Promise<OwnFolder | null>): Promise<void> {
    try {
      const folder = await choose();
      if (!folder) return;
      this.setOwn(folder);
      if (folder.tracks.length === 0) return;
      this.tapes.selectStation(OWN);
      this.settings.on = true;
      this.changed();
      this.apply();
    } catch (err) {
      console.warn('own tape', err);
      this.panel.ownError();
    }
  }

  private setOwn(folder: OwnFolder): void {
    this.failures = 0;
    this.tapes.setTracks(OWN, folder.tracks);
    if (this.tapes.station.id === OWN) this.loaded = null;
    this.panel.own(folder.name, folder.tracks.length, false);
    this.playing = this.playing && this.loaded !== null;
    this.apply();
  }

  // ---------------------------------------------------------------- display and memory
  private announce(): void {
    if (!this.inCar || this.paused) return;
    const { station, track } = this.tapes;
    const line = track ? [track.artist, track.title].filter(Boolean).join(' – ') : 'Leer – im Pausenmenü Musik wählen';
    this.display.show(`${station.slot} · ${station.name}`, line, this.settings.volume);
  }

  private changed(): void {
    this.panel.show(this.settings);
    this.remember();
  }

  private remember(): void {
    this.saveTimer = performance.now();
    if (this.ready) Object.assign(this.settings, this.tapes.snapshot());
    saveRadioSettings(this.settings);
  }
}

/** The one line `main.ts` needs. Create it after the interface, so the pause menu exists. */
export const createRadio = (events: Events, root: HTMLElement): Radio => new Radio(events, root);
