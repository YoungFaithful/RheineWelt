// One go at the drums or at the firing desk: choosing a piece, the count-in, the strikes, the result, and again at one key.
// What is struck and what it looks like in the world is up to who uses it (drums.ts, night.ts).
import { KEY_LABELS, prompt, type ActionName } from '../../../core/actions';
import type { CameraPose } from '../../../core/types';
import type { EventContext } from '..';
import { medalOf, Score, type Grade, type Note, type Struck } from './beats';
import { KEYS, Panel } from './panel';

const ACTIONS = ['rimLeft', 'drumLeft', 'drumRight', 'rimRight'] as const satisfies readonly ActionName[];
/** The controller's buttons for them: L2, L1, R1, R2, under the names an arcade has for these buttons. */
const PADS = [['holdBreath', 'L2'], ['drumLeft', 'L1'], ['handbrake', 'R1'], ['fire', 'R2']] as const satisfies readonly (readonly [ActionName, string])[];
/** Which key of the panel each of them is: outer keys = rim, inner keys = skin; at the desk racks 1 to 4 from the left. */
const KEY_OF = { drums: ['l', 'L', 'R', 'r'], desk: ['1', '2', '3', '4'] } as const;

export interface Piece {
  id: string;
  name: string;
  line: string;
  notes: readonly Note[];
  /** Seconds on the clock of the piece at which a go begins, and at which it is over. */
  from: number;
  to: number;
  /** Seconds of one beat, for the count-in. */
  beat: number;
}
export interface PlayHost {
  kind: 'drums' | 'desk';
  /** For `arcade.start`. */
  id: string;
  name: string;
  rule: string;
  /** Seconds a note is seen before it is due. */
  ahead: number;
  window?: { great: number; good: number };
  pieces(): readonly Piece[];
  /** Seconds between a sound that is started and its being heard. */
  lag(): number;
  begin(piece: Piece): void;
  hit(s: Struck): void;
  miss(n: Note): void;
  stray(key: string): void;
  /** The go is over or broken off; `share` null = broken off. */
  done(share: number | null): void;
  /** He is back in the world. */
  left(): void;
  camera(): CameraPose;
}

export class Play {
  /** Seconds of the piece, as the sounds are started. */
  t = 0;
  piece: Piece | null = null;
  score: Score | null = null;
  phase: 'off' | 'pick' | 'go' | 'over' = 'off';
  private at = 0;
  private panel = new Panel();
  private marks = new Map<Note, Grade>();
  private last: { grade: Grade; off: number; when: number } | null = null;
  private pressed = new Map<string, number>();
  private since = 0;
  private frame = 0;
  private word = '';

  constructor(private c: EventContext, private h: PlayHost) {
    const { player, events } = c;
    ACTIONS.forEach((a, i) => player.input.onAction(a, () => this.press(i)));
    PADS.forEach(([a], i) => a !== 'drumLeft' && player.input.onAction(a, () => player.input.device === 'pad' && this.press(i)));
    events.on('input.decline', () => this.stop());
  }

  get on(): boolean {
    return this.phase !== 'off';
  }

  start(): void {
    if (this.on) return;
    const { events, player } = this.c;
    this.phase = 'pick';
    this.since = 0;
    this.word = '';
    events.emit('screen.dip', {});
    events.emit('hud.quiet', { on: true });
    events.emit('arcade.start', { id: this.h.id, name: this.h.name, rule: this.h.rule, keys: this.teach(), world: true });
    events.emit('arcade.state', { countdown: null, score: 0, left: 0, total: 0, bars: [], note: '', crosshair: false, cover: 0 });
    player.setInputMode('arcade');
    this.panel.show(true);
    this.frame = performance.now();
  }

  stop(): void {
    if (!this.on) return;
    if (this.phase === 'go') this.h.done(null);
    this.phase = 'off';
    this.panel.show(false);
    const { events, player } = this.c;
    events.emit('screen.dip', {});
    player.setCamera(null);
    player.setInputMode('normal');
    events.emit('hud.quiet', { on: false });
    events.emit('arcade.close', {});
    this.h.left();
  }

  private get pad(): boolean {
    return this.c.player.input.device === 'pad';
  }

  private teach(): string[] {
    const [a, b, c, d] = this.pad ? PADS.map((p) => p[1]) : ACTIONS.map(prompt);
    return this.h.kind === 'drums' ? [`${b} ${c} – Fell links, rechts`, `${a} ${d} – Rand links, rechts`, `${prompt('decline')} – aufhören`] : [`${a} ${b} ${c} ${d} – die vier Batterien`, `${prompt('decline')} – aufhören`];
  }

  /** What he hears now: sounds need a moment to come out of the loudspeaker. */
  private get heard(): number {
    return this.t - this.h.lag();
  }

  private press(i: number): void {
    if (!this.on) return;
    const key = KEY_OF[this.h.kind][i]!;
    this.pressed.set(key, performance.now());
    if (this.phase !== 'go') {
      if (this.since < 0.45) return;
      // inner keys: go; outer keys: another piece
      if (i === 1 || i === 2) return this.go();
      const n = this.h.pieces().length;
      this.at = (this.at + (i === 0 ? n - 1 : 1)) % n;
      this.phase = 'pick';
      return;
    }
    // the press came somewhere between two pictures: judged where it was, not where the picture is
    const s = this.score!.strike(key, this.heard + Math.min(0.1, (performance.now() - this.frame) / 1000));
    if (!s) return this.h.stray(key);
    this.marks.set(s.note, s.grade);
    this.last = { grade: s.grade, off: s.off, when: performance.now() };
    this.h.hit(s);
  }

  private go(): void {
    const p = this.h.pieces()[this.at]!;
    this.piece = p;
    this.score = new Score(p.notes, this.h.window);
    this.marks.clear();
    this.last = null;
    this.t = p.from;
    this.phase = 'go';
    this.h.begin(p);
  }

  /** Once per picture while he plays. */
  update(dt: number): void {
    if (!this.on) return;
    this.frame = performance.now();
    this.since += dt;
    const { score, piece } = this;
    if (this.phase === 'go' && score && piece) {
      this.t += dt;
      for (const s of score.lapse(this.heard)) {
        this.marks.set(s.note, 'miss');
        this.last = { grade: 'miss', off: 0, when: performance.now() };
        this.h.miss(s.note);
      }
      if (this.t >= piece.to) this.finish(score, piece);
    }
    this.c.player.setCamera(this.h.camera());
    this.show();
  }

  private finish(score: Score, piece: Piece): void {
    this.phase = 'over';
    this.since = 0;
    const share = Math.round(score.share * 100);
    const all = this.records();
    const best = all[piece.id] ?? 0;
    const medal = medalOf(score.share);
    this.word = `${share} %${medal ? ` · ${medal}` : ''}${share > best ? ' · Bestwert' : ` · Bestwert ${best} %`} · längste Folge ${score.best}`;
    if (share > best) this.c.save.set('japanDay', { ...all, [piece.id]: share });
    this.h.done(score.share);
  }

  private records(): Record<string, number> {
    const raw = this.c.save.get('japanDay');
    return raw && typeof raw === 'object' ? Object.fromEntries(Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === 'number')) : {};
  }

  private labels(): string[] {
    const pad = this.pad;
    return KEYS[this.h.kind].map((k) => {
      const i = (KEY_OF[this.h.kind] as readonly string[]).indexOf(k);
      return pad ? PADS[i]![1] : KEY_LABELS[ACTIONS[i]!];
    });
  }

  private show(): void {
    const { score, piece } = this;
    const now = performance.now();
    const pressed = Object.fromEntries([...this.pressed].map(([k, at]) => [k, (now - at) / 1000]));
    const pick = this.h.pieces()[this.at]!;
    const labels = this.labels();
    const [outer, inner] = [`${labels[0]}/${labels[3]}`, `${labels[1]}/${labels[2]}`];
    const byKey = this.h.kind === 'drums' ? [`${labels[1]}/${labels[2]}`, `${labels[0]}/${labels[3]}`] : [];
    const [sides, middle] = byKey.length ? [byKey[0]!, byKey[1]!] : [outer, inner];
    const going = this.phase === 'go' && score && piece;
    const toGo = going ? (score.notes[0]?.at ?? 0) - this.heard : 0;
    this.panel.draw({
      kind: this.h.kind,
      t: going ? this.heard : 0,
      notes: going ? piece.notes : [],
      done: (n) => this.marks.get(n),
      ahead: this.h.ahead,
      points: score && this.phase !== 'pick' ? score.points : 0,
      streak: going ? score.streak : 0,
      times: going ? score.times : 1,
      last: this.last && this.phase === 'go' ? { ...this.last, ago: (now - this.last.when) / 1000 } : null,
      pressed,
      labels,
      title: going ? piece.name : '',
      share: going ? (this.t - piece.from) / (piece.to - piece.from) : 0,
      big: going && toGo > 0 && toGo < piece.beat * 4 ? String(Math.ceil(toGo / piece.beat)) : '',
      card: going ? null : this.phase === 'over' && piece ? { head: piece.name, line: this.word, keys: [`${middle}  noch einmal`, `${sides}  anderes Stück`] } : { head: pick.name, line: `${pick.line}${this.records()[pick.id] ? ` Bestwert ${this.records()[pick.id]} %.` : ''}`, keys: [`${middle}  los`, `${sides}  anderes Stück`] },
    });
  }

  state(): Record<string, unknown> {
    const { score } = this;
    return { phase: this.phase, piece: this.piece?.id ?? null, t: this.t, heard: this.heard, points: score?.points ?? 0, streak: score?.streak ?? 0, count: score?.count ?? null, stray: score?.stray ?? 0, share: score?.share ?? null };
  }
}
