// Watching the opening from the front row: a fixed picture of the pot, small talk until he comes, then his speech, line
// by line. It goes on by itself; the action key goes on at once, "no" leaves.
import type { Events } from '../../../core/events';
import type { CameraPose } from '../../../core/types';

export interface Line {
  text: string;
  /** The square cheers after it. */
  cheer?: boolean;
}
export interface SpeechText {
  speaker: string;
  neighbour: string;
  waiting: string[];
  lines: Line[];
  end: string;
}
interface Stage {
  events: Pick<Events, 'emit' | 'on'>;
  camera(pose: CameraPose | null): void;
  /** Is he out of the pot? */
  up(): boolean;
  cheer(): void;
}

/** Seconds a line stays: to begin with, and per letter. */
const STAYS = 2.2;
const PER_LETTER = 0.052;

export class Speech {
  private line = -1;
  private left = 0;
  private speaks = false;
  private on = false;
  private heard = false;

  constructor(private text: SpeechText, private pose: () => CameraPose, private stage: Stage) {
    stage.events.on('input.decline', () => this.stop());
  }

  get watching(): boolean {
    return this.on;
  }
  /** He has heard all of it today. */
  get done(): boolean {
    return this.heard;
  }

  start(): void {
    if (this.on) return;
    this.on = true;
    this.line = -1;
    this.speaks = this.stage.up();
    this.stage.events.emit('input.freeze', { frozen: true, reason: 'event' });
    this.stage.events.emit('hud.quiet', { on: true });
    this.stage.camera(this.pose());
    this.next();
  }

  stop(): void {
    if (!this.on) return;
    this.on = false;
    const { events } = this.stage;
    events.emit('dialogue.hide', {});
    events.emit('hud.quiet', { on: false });
    events.emit('input.freeze', { frozen: false, reason: 'event' });
    this.stage.camera(null);
  }

  /** The action key, or the time is up. */
  next(): void {
    if (!this.on) return;
    const { text, stage } = this;
    if (!this.speaks && stage.up()) [this.speaks, this.line] = [true, -1];
    const lines: readonly Line[] = this.speaks ? text.lines : text.waiting.map((t) => ({ text: t }));
    if (this.speaks && lines[this.line]?.cheer) stage.cheer();
    this.line++;
    if (this.line >= lines.length) {
      if (!this.speaks) this.line = 0;
      else {
        this.heard = true;
        this.stop();
        return stage.events.emit('toast', { text: text.end, seconds: 6 });
      }
    }
    const said = lines[this.line]!.text;
    this.left = STAYS + said.length * PER_LETTER;
    stage.events.emit('dialogue.show', { speaker: this.speaks ? text.speaker : text.neighbour, text: said, index: this.line, count: lines.length, options: [] });
  }

  update(dt: number): void {
    if (!this.on) return;
    this.stage.camera(this.pose());
    // the talk beside him stops when the lid goes up
    if (!this.speaks && this.stage.up()) return this.next();
    if ((this.left -= dt) <= 0) this.next();
  }

  /** Another year. */
  reset(): void {
    this.stop();
    this.heard = false;
  }
}
