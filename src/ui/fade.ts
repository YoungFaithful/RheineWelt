// A short dip to black when the player gets into or out of a vehicle: the change of place and
// camera is instant, the dip hides the jump. (Until there are clips for opening the door.)
import type { Events } from '../core/events';
import { FONT, LAND } from './look';

export function createFade(events: Events, root: HTMLElement): void {
  const el = document.createElement('div');
  el.id = 'fade';
  el.style.cssText = 'position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;z-index:5;';
  root.append(el);
  const dip = (): void => {
    el.getAnimations().forEach((a) => a.cancel());
    el.animate([{ opacity: 0.92 }, { opacity: 0.92, offset: 0.25 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
  };
  events.on('player.entered_vehicle', dip);
  events.on('player.left_vehicle', dip);
  events.on('screen.dip', dip);

  const night = document.createElement('div');
  night.id = 'night';
  night.style.cssText = `position:absolute;inset:0;background:#000;opacity:0;visibility:hidden;pointer-events:none;z-index:5;display:flex;align-items:center;justify-content:center;color:${LAND};font:italic 600 96px ${FONT};font-variant-numeric:tabular-nums;transition:opacity .45s,visibility .45s;`;
  root.append(night);
  events.on('screen.black', ({ on, text }) => {
    night.style.opacity = on ? '1' : '0';
    night.style.visibility = on ? 'visible' : 'hidden';
    if (text !== undefined && night.textContent !== text) night.textContent = text;
  });
}
