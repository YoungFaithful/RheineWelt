// The small sign beside the speed dial: the four sides of the vehicle and how much is broken. Not there
// while nothing is.
import { type Damage, ZONES, type Zone, totalOf } from './rules';

const EDGE: Record<Zone, string> = { front: 'borderTopColor', rear: 'borderBottomColor', left: 'borderLeftColor', right: 'borderRightColor' };

export class DamageSign {
  private el = document.createElement('div');
  private car = document.createElement('span');
  private text = document.createElement('span');
  private shown = '';

  constructor(root: HTMLElement) {
    this.el.id = 'damage';
    this.el.hidden = true;
    this.el.setAttribute('aria-label', 'Schaden');
    Object.assign(this.el.style, { position: 'absolute', right: '296px', bottom: '24px', alignItems: 'center', gap: '10px', color: '#fff', fontSize: '17px', textShadow: '0 1px 3px rgba(0,0,0,.9)', pointerEvents: 'none' });
    Object.assign(this.car.style, { width: '12px', height: '22px', borderStyle: 'solid', borderWidth: '4px', borderRadius: '5px' });
    this.el.append(this.car, this.text);
    (root.querySelector('#hud') ?? root).append(this.el);
  }

  show(d: Damage | null): void {
    const total = totalOf(d);
    const key = d && total ? `${ZONES.map((z) => d[z]).join()}` : '';
    if (key === this.shown) return;
    this.shown = key;
    this.el.hidden = !key;
    this.el.style.display = key ? 'flex' : 'none';
    if (!d) return;
    // grey over yellow to red
    for (const z of ZONES) this.car.style.setProperty(EDGE[z].replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), d[z] < 5 ? '#8b95a1' : `hsl(${Math.round(50 - d[z] * 0.5)} 90% 55%)`);
    this.text.textContent = total >= 100 ? 'Motor hin' : `Schaden ${total} %`;
  }
}
