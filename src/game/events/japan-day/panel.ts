// What the player reads while he drums or fires: one strip at the lower edge, drawn on a canvas once per picture.
//
// Drums: a drum seen from above in the middle. What the left hand plays comes from the left, what the right hand plays from
// the right: a small drum skin for the skin, a stick for the rim. They land on the drum exactly on the beat.
// Firing desk: four mortars side by side with a fuse each, which burns down towards the mortar; when the spark is there, fire.
import { ACCENT, FACE, FACE_CSS, GAIN, INK, ink, LAND, land, loadFace, LOSS, SHEET, STAR } from '../../../ui/look';
import type { Grade, Note } from './beats';

export interface PanelView {
  kind: 'drums' | 'desk';
  /** Seconds of the piece. */
  t: number;
  notes: readonly Note[];
  /** Struck or missed already. */
  done: (n: Note) => Grade | undefined;
  /** Seconds a note can be seen before it is due. */
  ahead: number;
  points: number;
  streak: number;
  times: number;
  /** Last judgement and how long ago. */
  last: { grade: Grade; off: number; ago: number } | null;
  /** When each key was pressed last, seconds ago. */
  pressed: Readonly<Record<string, number>>;
  /** Names of the keys, in the order of `KEYS`. */
  labels: readonly string[];
  /** Name of the piece or act, and 0..1 of it. */
  title: string;
  share: number;
  /** Large word in the middle (count-in). */
  big: string;
  /** Instead of the beats: choosing a piece, or how it went. */
  card: { head: string; line: string; keys: string[] } | null;
}
export const KEYS = { drums: ['L', 'l', 'r', 'R'], desk: ['1', '2', '3', '4'] } as const;
const WORD: Record<Grade, string> = { great: 'Sitzt!', good: 'Passt', miss: 'Daneben' };
const TONE: Record<Grade, string> = { great: STAR, good: GAIN, miss: LOSS };
const [WIDE, HIGH] = [1040, 216];
const SKIN = '#ecdfc0';
const RIM = '#7a3820';
const STICK = '#e4c48c';

export class Panel {
  private canvas = document.createElement('canvas');
  private p = this.canvas.getContext('2d')!;
  private style = document.createElement('style');

  constructor() {
    this.canvas.id = 'japan-panel';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.style.textContent = `${FACE_CSS} #japan-panel { position: fixed; left: 50%; bottom: 8vh; width: min(${WIDE}px, 92vw); transform: translateX(-50%); pointer-events: none; z-index: 5; }`;
    void loadFace();
  }

  show(on: boolean): void {
    if (on === this.canvas.isConnected) return;
    if (!on) return void (this.canvas.remove(), this.style.remove());
    const root = document.getElementById('ui') ?? document.body;
    root.append(this.style, this.canvas);
  }

  draw(v: PanelView): void {
    const scale = Math.min(2, devicePixelRatio || 1);
    if (this.canvas.width !== WIDE * scale) [this.canvas.width, this.canvas.height] = [WIDE * scale, HIGH * scale];
    const { p } = this;
    p.setTransform(scale, 0, 0, scale, 0, 0);
    p.clearRect(0, 0, WIDE, HIGH);
    p.fillStyle = ink(0.82);
    this.plate(0, 34, WIDE, HIGH - 34, 6);
    p.fill();
    // how far the piece is
    p.fillStyle = land(0.18);
    p.fillRect(0, HIGH - 4, WIDE, 4);
    p.fillStyle = LAND;
    p.fillRect(0, HIGH - 4, WIDE * Math.max(0, Math.min(1, v.share)), 4);
    if (v.card) return this.card(v.card);
    if (v.kind === 'drums') this.drums(v);
    else this.desk(v);
    this.words(v);
  }

  private plate(x: number, y: number, w: number, h: number, r: number): void {
    this.p.beginPath();
    this.p.roundRect(x, y, w, h, r);
  }
  private text(s: string, x: number, y: number, px: number, colour: string, align: CanvasTextAlign = 'center', weight = 600): void {
    const { p } = this;
    p.font = `${weight} ${px}px ${FACE}, 'Arial Narrow', sans-serif`;
    p.textAlign = align;
    p.textBaseline = 'middle';
    p.fillStyle = colour;
    p.fillText(s, x, y);
  }

  private card(c: NonNullable<PanelView['card']>): void {
    this.text(c.head, WIDE / 2, 78, 38, SHEET);
    this.text(c.line, WIDE / 2, 116, 20, LAND, 'center', 500);
    c.keys.forEach((k, i) => this.text(k, WIDE / 2 + (i - (c.keys.length - 1) / 2) * 300, 166, 20, i ? SHEET : ACCENT));
  }

  private words(v: PanelView): void {
    this.text(v.title, 18, 54, 17, LAND, 'left', 500);
    this.text(String(v.points), WIDE - 18, 56, 26, SHEET, 'right');
    if (v.streak > 1) this.text(`${v.streak} in Folge${v.times > 1 ? ` · ×${v.times}` : ''}`, WIDE - 18, 80, 15, LAND, 'right', 500);
    if (v.last && v.last.ago < 0.6) {
      const { grade, off, ago } = v.last;
      this.p.globalAlpha = 1 - Math.max(0, ago - 0.3) / 0.3;
      const late = grade === 'good' ? (off > 0 ? ', etwas spät' : ', etwas früh') : '';
      this.text(WORD[grade] + late, WIDE / 2, 16 - Math.min(1, ago * 8) * 4 + 4, grade === 'great' ? 30 : 24, TONE[grade]);
      this.p.globalAlpha = 1;
    }
    if (v.big) this.text(v.big, WIDE / 2, 124, 60, SHEET);
  }

  /** A strip of the key's name under the thing it strikes; it lights up when pressed. */
  private key(label: string, x: number, y: number, ago: number | undefined, onSkin = false): void {
    const on = ago !== undefined && ago < 0.12;
    this.p.fillStyle = on ? ACCENT : onSkin ? INK : land(0.16);
    const w = Math.max(30, label.length * 11 + 16);
    this.plate(x - w / 2, y - 13, w, 26, 5);
    this.p.fill();
    this.text(label, x, y + 1, 16, on ? INK : SHEET);
  }

  private drums(v: PanelView): void {
    const { p } = this;
    const [cx, cy, r] = [WIDE / 2, 124, 62];
    const reach = WIDE / 2 - r - 40;
    // two sticks laid out as the way the beats come along
    for (const k of [-1, 1]) {
      p.strokeStyle = land(0.16);
      p.lineWidth = 3;
      for (const dy of [-26, 26]) {
        p.beginPath();
        p.moveTo(cx + k * (r + 14), cy + dy);
        p.lineTo(cx + k * (r + reach), cy + dy);
        p.stroke();
      }
    }
    // the drum: barrel, nails, skin; it gives a little when it is struck
    const hit = Math.min(v.pressed.L ?? 9, v.pressed.R ?? 9);
    const rim = Math.min(v.pressed.l ?? 9, v.pressed.r ?? 9);
    const give = hit < 0.12 ? 1 - hit / 0.12 : 0;
    p.fillStyle = rim < 0.12 ? ACCENT : RIM;
    p.beginPath(), p.arc(cx, cy, r + 9, 0, 7), p.fill();
    p.fillStyle = INK;
    for (let i = 0; i < 28; i++) p.beginPath(), p.arc(cx + Math.cos((i / 28) * 6.2832) * (r + 4), cy + Math.sin((i / 28) * 6.2832) * (r + 4), 2.6, 0, 7), p.fill();
    p.fillStyle = SKIN;
    p.beginPath(), p.arc(cx, cy, r - 1 - give * 3, 0, 7), p.fill();
    if (give) {
      p.fillStyle = ACCENT;
      p.globalAlpha = give * 0.6;
      p.beginPath(), p.arc(cx, cy, r * (1 - give * 0.5), 0, 7), p.fill();
      p.globalAlpha = 1;
    }
    p.strokeStyle = 'rgba(75, 66, 58, .55)';
    p.lineWidth = 3;
    p.beginPath(), p.arc(cx, cy, r * 0.33, 0, 7), p.stroke();
    // the beats, the latest first, so that the next one lies on top
    for (let i = v.notes.length - 1; i >= 0; i--) {
      const n = v.notes[i]!;
      const left = n.at - v.t;
      if (left > v.ahead || left < -0.3) continue;
      const grade = v.done(n);
      if (grade && grade !== 'miss') continue;
      const k = n.key === 'L' || n.key === 'l' ? -1 : 1;
      const skin = n.key === 'L' || n.key === 'R';
      const way = Math.max(-0.12, left / v.ahead);
      const x = cx + k * (r * (skin ? 0.55 : 1.05) + way * reach);
      p.globalAlpha = grade === 'miss' ? 0.25 : Math.min(1, (1 - way) * 6);
      if (skin) {
        p.fillStyle = RIM;
        p.beginPath(), p.arc(x, cy, 25, 0, 7), p.fill();
        p.fillStyle = SKIN;
        p.beginPath(), p.arc(x, cy, 20, 0, 7), p.fill();
        p.strokeStyle = 'rgba(75, 66, 58, .7)';
        p.lineWidth = 2;
        p.beginPath(), p.arc(x, cy, 7, 0, 7), p.stroke();
      } else {
        p.save();
        p.translate(x, cy);
        p.rotate(k * 0.42);
        p.fillStyle = INK;
        this.plate(-8.5, -35, 17, 70, 8), p.fill();
        p.fillStyle = STICK;
        this.plate(-5.5, -32, 11, 64, 5.5), p.fill();
        p.restore();
      }
      p.globalAlpha = 1;
    }
    const at = [cx - r * 0.55, cx - r - 46, cx + r + 46, cx + r * 0.55];
    KEYS.drums.forEach((key, i) => this.key(v.labels[i]!, at[i]!, cy + 36, v.pressed[key], key === 'L' || key === 'R'));
  }

  private desk(v: PanelView): void {
    const { p } = this;
    KEYS.desk.forEach((key, i) => {
      const x = WIDE / 2 + (i - 1.5) * 170;
      const [top, foot] = [70, 156];
      const ago = v.pressed[key];
      const lit = ago !== undefined && ago < 0.16;
      // the mortar
      p.fillStyle = lit ? ACCENT : '#59646a';
      this.plate(x - 17, foot - 24, 34, 44, 4), p.fill();
      p.fillStyle = INK;
      p.beginPath(), p.ellipse(x, foot - 23, 13, 4, 0, 0, 7), p.fill();
      this.key(v.labels[i]!, x, foot + 40, ago);
      // its fuse winds away to both sides in turn; every spark on it is one shell
      const way = (s: number): [number, number] => [x + 62 * Math.sin(s * 5.2) * s ** 0.6, foot - 27 - s * (foot - top - 6)];
      p.strokeStyle = land(0.4);
      p.lineWidth = 3;
      p.beginPath();
      for (let s = 0; s <= 1.001; s += 0.05) s ? p.lineTo(...way(s)) : p.moveTo(...way(0));
      p.stroke();
      for (const n of v.notes) {
        const left = n.at - v.t;
        if (n.key !== key || left > v.ahead || left < -0.25) continue;
        const grade = v.done(n);
        if (grade && grade !== 'miss') continue;
        const [sx, sy] = way(Math.max(0, left / v.ahead));
        p.globalAlpha = grade === 'miss' ? 0.3 : 1;
        const near = 1 - Math.max(0, left / v.ahead);
        for (const [r, c] of [[17 + 5 * near, 'rgba(255, 140, 40, .28)'], [10 + 2 * near, '#ffb347'], [5, '#fff6dd']] as const) p.fillStyle = c, p.beginPath(), p.arc(sx, sy, r, 0, 7), p.fill();
        for (let k = 0; k < 5; k++) {
          const a = k * 1.257 + v.t * 23 + k * k;
          p.fillStyle = '#ffd98a';
          p.fillRect(sx + Math.cos(a) * (15 + 6 * Math.sin(v.t * 40 + k)) - 1, sy + Math.sin(a) * (15 + 6 * Math.cos(v.t * 37 + k)) - 1, 2.4, 2.4);
        }
        p.globalAlpha = 1;
      }
      // when the spark reaches this ring, fire
      p.strokeStyle = SHEET;
      p.lineWidth = 2.5;
      p.beginPath(), p.arc(x, foot - 27, 19, 0, 7), p.stroke();
    });
  }
}
