// The trains, heard (switch `trainSound`): the player's own and the nearest others each have a voice worked out from their speed
// (voice.ts), from their side, through the walls of the car he sits in, and with the echo of the tube or the platform hall. Doors,
// bell, horn, warning tone and chime are single sounds in the same rooms. Where the browser has no audio thread for it (a page
// that is not served safely) the plain sounds of ../sounds.ts stay.
import type { SoundBank } from '../../../audio/world/bank';
import { boxDistance } from '../../sim';
import type { Track } from '../runs';
import type { Train } from '../train';
import { RAIL_KINDS } from './kinds';
import { roomOf } from './made';
import type { RailMessage } from './processor';
import { REACH, below, curveAt, hallAt, jointsOf, railLevel, wheelsOf, workOf } from './rules';
import type { RailState } from './voice';

/** The train he is in, the body he sits in, and whether he drives. */
export interface Aboard {
  train: Train;
  body: number;
  cab: boolean;
}
export interface Ear {
  x: number;
  y: number;
  z: number;
  /** The way he looks, radians, 0 = north, positive = left. */
  yaw: number;
  aboard: Aboard | null;
  /** He looks through his own eyes: aboard, he hears it from inside. */
  within: boolean;
  /** 0..1: how wet the rails are. */
  wet?: number;
}
export interface Rails {
  trackOf(train: Train): Track | null;
  /** Where this track and another join or cross, metres. */
  shared(train: Train): readonly { from: number; to: number }[];
}

const SHOTS = ['tram_bell', 'tram_door', 'tram_door_close', 'train_door', 'train_door_beeps', 'rail_horn', 'rail_warning', 'rail_chime', 'rail_crackle'];
const VOICES = 3;
/** Seconds between two messages to the audio thread. */
const EACH = 0.05;
/** Seconds between two warnings while somebody stays on the track. */
const AGAIN = 2.5;
/** Hertz above which the walls of a car, and of the driver's cab with its thin front, let nothing through; and the open air. */
const WALLS = { coach: 1500, cab: 2600, open: 18000 };
/** How loud it is in there beside right outside, and how loud one's own train is from the camera behind it. */
const INSIDE = 0.85;
const BEHIND = 0.85;
/** Metres of height between two trains, or a train and an ear, from which on ground lies between them. */
const FLOOR = 5;
/** The stop is called so many metres before the front is there. */
const CALLS = 260;
/** The compressor: seconds it runs after a stop, and seconds until it runs again at rest. */
const PUMP = { runs: 11, again: 38 };

interface Voice {
  node: AudioWorkletNode;
  tone: BiquadFilterNode;
  loud: GainNode;
  side: StereoPannerNode;
  tube: GainNode;
  hall: GainNode;
  motors: readonly number[];
}
interface Known {
  warn: number;
  stood: number;
  /** Seconds it has stood. */
  rests: number;
  pump: number;
  called: number;
}

export class TrainSounds {
  private voices = new Map<number, Voice>();
  private known = new Map<number, Known>();
  private rooms: { out: GainNode; tube: AudioNode; hall: AudioNode; back: BiquadFilterNode; near: GainNode; nearTube: GainNode; nearHall: GainNode } | null = null;
  private loading: 'no' | 'yes' | 'done' | 'failed' = 'no';
  private since = 0;
  /** For tests and the measuring run. */
  private last: Record<string, unknown> = {};

  constructor(private bank: () => SoundBank | null, private rails: Rails) {}

  /** False = this browser cannot: the plain sounds have to do. */
  get works(): boolean {
    return this.loading !== 'failed';
  }

  private open(bank: SoundBank): void {
    this.loading = 'yes';
    const { ctx } = bank.mixer;
    void bank.preload(SHOTS);
    import('./processor.ts?worker&url')
      .then(({ default: url }) => ctx.audioWorklet.addModule(url))
      .then(() => {
        this.build(bank);
        this.loading = 'done';
      })
      .catch((e) => {
        console.warn('trains: no sound from the audio thread:', String(e));
        this.loading = 'failed';
      });
  }

  private build({ mixer: { ctx, effects } }: SoundBank): void {
    const gain = (v: number, to: AudioNode): GainNode => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };
    const out = gain(1, effects);
    // what the walls outside throw back comes to him through the walls of his car
    const back = ctx.createBiquadFilter();
    back.type = 'lowpass';
    back.frequency.value = WALLS.open;
    back.connect(out);
    const room = (seconds: number, gap: number, dull: number): GainNode => {
      const echo = ctx.createConvolver();
      echo.normalize = false;
      const b = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
      for (const k of [0, 1] as const) b.copyToChannel(roomOf(ctx.sampleRate, seconds, gap, dull, k), k);
      echo.buffer = b;
      echo.connect(back);
      return gain(1, echo);
    };
    const [tube, hall] = [room(0.9, 0.011, 0.75), room(1.9, 0.026, 0.45)];
    const near = gain(1, out);
    this.rooms = { out, back, tube, hall, near, nearTube: gain(0, tube), nearHall: gain(0, hall) };
    near.connect(this.rooms.nearTube);
    near.connect(this.rooms.nearHall);
  }

  /** A single sound at the player's own train or right beside him. */
  shot(id: string, gain = 1, rate = 1): void {
    this.bank()?.shot(id, gain, rate, this.rooms?.near);
  }

  update(trains: readonly Train[], ear: Ear, dt: number): void {
    const bank = this.bank();
    if (!bank) return;
    if (this.loading === 'no') this.open(bank);
    if (this.loading !== 'done') return;
    const { rooms } = this;
    this.since += dt;
    const { aboard } = ear;
    for (const id of this.known.keys()) if (!trains.some((t) => t.id === id)) this.known.delete(id);
    const heard = trains.flatMap((t) => {
      const own = aboard?.train === t;
      const boxes = t.boxes();
      let [away, body] = [Infinity, 0];
      boxes.forEach((b, i) => {
        if (!b.solid && !own) return;
        const d = boxDistance(b, ear.x, ear.z);
        if (d < away) [away, body] = [d, i];
      });
      if (own) [away, body] = [0, aboard.body];
      const near = away < REACH[t.line.kind] ? this.place(t, body, away, own, ear) : null;
      this.events(t, near?.level ?? 0, own, ear, dt);
      return near ? [near] : [];
    });
    if (this.since < EACH) return;
    this.since = 0;
    const now = heard.sort((a, b) => Number(b.own) - Number(a.own) || b.level - a.level).slice(0, VOICES).filter((h) => h.level > 0.002);
    for (const [id, v] of this.voices) if (!now.some((h) => h.train.id === id)) this.end(id, v);
    const { ctx } = bank.mixer;
    const t = ctx.currentTime;
    for (const h of now) {
      const v = this.voices.get(h.train.id) ?? this.begin(h.train, ctx);
      this.send(v, { state: this.stateOf(h, v, ear) });
      v.tone.frequency.setTargetAtTime(h.tone, t, 0.08);
      v.loud.gain.setTargetAtTime(h.level, t, 0.08);
      v.side.pan.setTargetAtTime(h.pan, t, 0.06);
      v.tube.gain.setTargetAtTime(h.tube, t, 0.25);
      v.hall.gain.setTargetAtTime(h.hall, t, 0.25);
    }
    const here = now.find((h) => h.own) ?? now[0];
    rooms!.nearTube.gain.setTargetAtTime(here?.tube ?? 0, t, 0.25);
    rooms!.nearHall.gain.setTargetAtTime(here?.hall ?? 0, t, 0.25);
    rooms!.back.frequency.setTargetAtTime(aboard && ear.within ? WALLS[aboard.cab ? 'cab' : 'coach'] : WALLS.open, t, 0.1);
    this.last = Object.fromEntries(now.map((h) => [h.train.id, { kind: h.train.kind.id, own: h.own, level: +h.level.toFixed(3), tone: Math.round(h.tone), tube: +h.tube.toFixed(2), hall: +h.hall.toFixed(2), ear: +h.back.toFixed(1), kmh: Math.round(h.train.v * 3.6) }]));
  }

  /** How it arrives from there. */
  private place(train: Train, body: number, away: number, own: boolean, ear: Ear) {
    const p = train.parts[body]!;
    const front = train.path.spot(train.end);
    /** Metres behind the front where he is, or what is nearest to him. */
    const back = Math.max(0, Math.min(train.kind.length, own && ear.aboard!.cab ? 1.6 : own ? Math.hypot(front.x - p.x, front.z - p.z) : this.along(train, body, ear)));
    const at = train.end - back;
    const under = below(train.path, at);
    const within = own && ear.within;
    const apart = !own && under && Math.abs(p.y - ear.y) > FLOOR;
    let level = own ? (within ? INSIDE : BEHIND) : railLevel(away, train.line.kind);
    let tone = within ? WALLS[ear.aboard!.cab ? 'cab' : 'coach'] : WALLS.open / (1 + away / 45);
    // he sits in another train
    if (!own && ear.within && ear.aboard) [level, tone] = [level * 0.4, Math.min(tone, WALLS.coach)];
    // the ground lies between them
    if (apart) [level, tone] = [level * 0.12, 160];
    const [dx, dz] = [p.x - ear.x, p.z - ear.z];
    const d = Math.hypot(dx, dz);
    const pan = own || d < 1 ? 0 : (0.8 * (dx * Math.cos(ear.yaw) - dz * Math.sin(ear.yaw)) * Math.min(1, away / 4)) / d;
    const hall = under && !apart ? hallAt(train.path.marks(train.kind.length), train.kind.length, at) : 0;
    return { train, own, away, back, level, tone, pan, hall: hall * (within ? 0.35 : 0.6), tube: under && !apart ? (1 - hall) * (within ? 0.6 : 0.75) : 0 };
  }

  /** Metres behind the front end of the place beside him. */
  private along(train: Train, body: number, ear: Ear): number {
    const boxes = train.boxes();
    let front = 0;
    for (let i = 0; i < body; i++) front += boxes[i]!.halfLength * 2;
    const b = boxes[body]!;
    const ahead = -(ear.x - b.x) * Math.sin(b.heading) - (ear.z - b.z) * Math.cos(b.heading);
    return front + b.halfLength - Math.max(-b.halfLength, Math.min(b.halfLength, ahead));
  }

  private stateOf({ train, own, back, away }: ReturnType<TrainSounds['place']>, voice: Voice, ear: Ear): RailState {
    const kind = RAIL_KINDS[train.kind.id]!;
    const { pull, rub } = workOf(train.v, train.a, kind.most);
    const hard = train.a < -1.7;
    const to = voice.motors.reduce((m, q) => Math.min(m, Math.abs(q - back)), Infinity);
    const under = below(train.path, train.end - back);
    const within = own && ear.within;
    return {
      s: train.end, v: Math.max(0, train.v), pull, rub, curve: curveAt(train.path, train.end - back), ear: back,
      motor: within ? Math.exp(-to / 14) : 6 / (6 + Math.max(0, Math.hypot(to, away) - 3)),
      inside: within ? 1 : 0, wet: under ? 0 : (ear.wet ?? 0), pump: (this.known.get(train.id)?.pump ?? 0) > 0, magnets: hard && train.kind.rail === 'tram',
    };
  }

  private begin(train: Train, ctx: AudioContext): Voice {
    const rooms = this.rooms!;
    const node = new AudioWorkletNode(ctx, 'rail-voice', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { kind: train.kind.id } });
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.5;
    const [loud, tube, hall] = [ctx.createGain(), ctx.createGain(), ctx.createGain()];
    loud.gain.value = tube.gain.value = hall.gain.value = 0;
    const side = ctx.createStereoPanner();
    node.connect(tone).connect(loud).connect(side).connect(rooms.out);
    loud.connect(tube).connect(rooms.tube);
    loud.connect(hall).connect(rooms.hall);
    const { axles, motors } = wheelsOf(train.formation.bodies);
    const voice: Voice = { node, tone, loud, side, tube, hall, motors };
    this.send(voice, { body: { axles, joints: jointsOf(train.path, this.rails.trackOf(train)?.signals ?? [], this.rails.shared(train)) } });
    this.voices.set(train.id, voice);
    return voice;
  }

  private send(v: Voice, message: RailMessage): void {
    v.node.port.postMessage(message);
  }

  private end(id: number, v: Voice): void {
    this.voices.delete(id);
    v.loud.gain.setTargetAtTime(0, v.node.context.currentTime, 0.08);
    setTimeout(() => {
      this.send(v, { end: true });
      for (const n of [v.node, v.tone, v.loud, v.side, v.tube, v.hall]) n.disconnect();
    }, 500);
  }

  /** Bell, horn, doors, compressor and the call of the next stop. */
  private events(t: Train, near: number, own: boolean, ear: Ear, dt: number): void {
    const tram = t.line.kind === 'tram';
    let k = this.known.get(t.id);
    if (!k) this.known.set(t.id, (k = { warn: 0, stood: t.staying, rests: 0, pump: 0, called: -1 }));
    k.warn -= dt;
    if (t.warns && k.warn <= 0 && near > 0.02) {
      k.warn = AGAIN;
      this.shot(tram ? 'tram_bell' : 'rail_horn', Math.min(1, 0.2 + near));
    }
    // while the player drives the doors are his, or his job's
    if (!t.hand && near > 0.06) {
      const loud = own ? 0.8 : Math.min(1, near * 1.4);
      const passes = (at: number): boolean => k.stood > at && t.staying <= at;
      if (k.stood <= 0 && t.staying > 0) this.shot(tram ? 'tram_door' : 'train_door', loud);
      if (tram) {
        if (passes(4.2)) this.shot('rail_warning', loud);
        if (passes(3.1)) this.shot('tram_door_close', loud);
        if (passes(0.6) && !t.line.under) this.shot('tram_bell', loud * 0.4);
      } else {
        if (passes(4.4)) this.shot('train_door_beeps', loud);
        if (passes(2.6)) this.shot('train_door', loud, 1.08);
      }
    }
    k.stood = t.staying;
    // it has used air for doors and brakes; standing long it pumps again
    const round = (s: number): number => Math.floor((s - 2) / PUMP.again);
    const before = k.rests;
    k.rests = t.v < 0.05 ? k.rests + dt : 0;
    k.pump = k.rests > before && round(k.rests) > round(before) ? PUMP.runs : Math.max(0, k.pump - dt);
    if (own && ear.within && !ear.aboard!.cab && t.v > 3) {
      const next = t.path.marks(t.kind.length).find((m) => m.s > t.end);
      if (next && next.s - t.end < CALLS && next.s !== k.called) {
        k.called = next.s;
        this.shot('rail_chime', 0.6);
      }
    }
  }

  /** The game is paused, or the trains are gone. */
  hush(): void {
    for (const v of this.voices.values()) v.loud.gain.setTargetAtTime(0, v.node.context.currentTime, 0.05);
  }

  state(): Record<string, unknown> {
    return { loading: this.loading, voices: this.last };
  }
}
