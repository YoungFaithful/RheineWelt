// What the player reads at the breweries: the beer mat with its strokes, the round with its time and the next house, and
// the line somebody says behind his back.
import { h, show } from '../../../ui/dom';
import { FONT, GAIN, HEADING, LABEL, LOSS, NUMBER, PILL_PLATE, PLATE, WARN, land } from '../../../ui/look';

export interface PlateView {
  title: string;
  strokes: number;
  /** Houses of the round, or null outside of it. */
  round: { left: number; stops: { name: string; done: boolean; next: boolean; away: number }[] } | null;
  note: string;
  tone: 'wait' | 'good' | 'bad';
}

const CSS = `
#pubs { position: absolute; left: 18px; top: 118px; width: 270px; box-sizing: border-box; padding: 12px 16px 13px; pointer-events: none; font: 500 18px/1.3 ${FONT}; ${PLATE} }
#pubs .head { display: flex; align-items: center; gap: 13px; }
#pubs .mat { width: 74px; height: 74px; flex: none; }
#pubs .title { ${HEADING} font-size: 24px; }
#pubs .time { ${NUMBER} font-size: 40px; margin-top: 5px; }
#pubs .time[data-short="1"] { color: ${WARN}; }
#pubs .stops { margin-top: 9px; border-top: 1px solid ${land(0.28)}; padding-top: 7px; }
#pubs .stops div { display: flex; justify-content: space-between; opacity: .72; }
#pubs .stops .next { opacity: 1; font-weight: 600; }
#pubs .stops .done { opacity: .5; text-decoration: line-through; }
#pubs .note { ${LABEL} font-size: 19px; margin-top: 6px; }
#pubs[data-tone="wait"] .note { color: ${WARN}; }
#pubs[data-tone="good"] .note { color: ${GAIN}; }
#pubs[data-tone="bad"] .note { color: ${LOSS}; }
#pubs-said { position: absolute; left: 50%; bottom: 140px; transform: translateX(-50%); max-width: 62vw; padding: 7px 26px 9px; text-align: center; font: 600 23px/1.2 ${FONT}; ${PILL_PLATE} pointer-events: none; }
#hud.arcade ~ #pubs, #hud.arcade ~ #pubs-said { display: none; }
`;

/** Pencil strokes on a round mat: four upright, the fifth across. */
function drawMat(g: CanvasRenderingContext2D, strokes: number): void {
  const s = 148;
  g.clearRect(0, 0, s, s);
  g.fillStyle = '#efe7d2';
  (g.beginPath(), g.arc(74, 74, 72, 0, 7), g.fill());
  g.strokeStyle = '#8c1f1a';
  g.lineWidth = 5;
  (g.beginPath(), g.arc(74, 74, 64, 0, 7), g.stroke());
  g.strokeStyle = '#3a3734';
  g.lineWidth = 5;
  g.lineCap = 'round';
  const shown = Math.min(strokes, 15);
  for (let i = 0; i < shown; i++) {
    const [row, k] = [Math.floor(i / 5), i % 5];
    const [x, y] = [42 + k * 15, 74 + (row - (Math.ceil(shown / 5) - 1) / 2) * 34];
    const bend = ((i * 7) % 5) - 2;
    g.beginPath();
    if (k < 4) (g.moveTo(x + bend, y - 13), g.lineTo(x - bend, y + 13));
    else (g.moveTo(34, y + 10), g.lineTo(98, y - 9));
    g.stroke();
  }
}

export class PubPlate {
  private plate: HTMLElement;
  private title = h('div', { class: 'title' });
  private time = h('div', { class: 'time' });
  private stops = h('div', { class: 'stops' });
  private note = h('div', { class: 'note' });
  private line = h('div', { id: 'pubs-said' });
  private mat = h('canvas', { class: 'mat' });
  private was = '';

  constructor(root: HTMLElement) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.append(style);
    this.mat.width = this.mat.height = 148;
    this.plate = h('div', { id: 'pubs' }, h('div', { class: 'head' }, this.mat, h('div', {}, this.title, this.time)), this.stops, this.note);
    show(this.plate, false);
    show(this.line, false);
    root.append(this.plate, this.line);
  }

  said(text: string | null): void {
    show(this.line, !!text);
    if (text) this.line.textContent = text;
  }

  view(v: PlateView | null): void {
    const now = JSON.stringify(v);
    if (now === this.was) return;
    this.was = now;
    show(this.plate, v !== null);
    if (!v) return;
    drawMat(this.mat.getContext('2d')!, v.strokes);
    this.title.textContent = v.title;
    show(this.time, !!v.round);
    show(this.stops, !!v.round);
    show(this.note, !!v.note);
    this.note.textContent = v.note;
    this.plate.dataset.tone = v.tone;
    if (!v.round) return;
    this.time.textContent = `${Math.floor(v.round.left / 60)}:${String(v.round.left % 60).padStart(2, '0')}`;
    this.time.dataset.short = v.round.left < 120 ? '1' : '0';
    this.stops.replaceChildren(...v.round.stops.map((s) => h('div', { class: s.done ? 'done' : s.next ? 'next' : '' }, h('span', {}, s.name), h('span', {}, s.done ? '' : `${s.away} m`))));
  }
}
