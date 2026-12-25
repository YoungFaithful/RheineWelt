// The picture at speed: from about 100 km/h the edges of the screen darken and fine streaks run out from
// the middle; with nitro the edge glows cold. One fixed element, CSS only: no render pass, nothing per
// frame but an opacity that changes in steps.
import type { Events } from '../core/events';
import { h } from './dom';

/** m/s: where it begins, and where it is at its strongest. */
const FROM = 27;
const FULL = 58;

export const SPEED_STYLE = `
#speed { position: fixed; inset: 0; pointer-events: none; z-index: 1; opacity: 0; transition: opacity .25s linear;
  background: radial-gradient(ellipse at 50% 55%, rgba(0,0,0,0) 52%, rgba(0,0,0,.5) 100%); }
#speed::before { content: ''; position: absolute; inset: -6%;
  background: repeating-conic-gradient(from 0deg at 50% 55%, rgba(255,255,255,0) 0deg 1.6deg, rgba(255,255,255,.11) 1.9deg, rgba(255,255,255,0) 2.3deg 4.1deg, rgba(255,255,255,.06) 4.3deg, rgba(255,255,255,0) 4.7deg 7deg);
  -webkit-mask-image: radial-gradient(ellipse at 50% 55%, transparent 46%, #000 96%); mask-image: radial-gradient(ellipse at 50% 55%, transparent 46%, #000 96%);
  animation: speed-run .09s steps(2) infinite; }
#speed::after { content: ''; position: absolute; inset: 0; opacity: 0; transition: opacity .18s linear;
  background: radial-gradient(ellipse at 50% 55%, rgba(90,170,255,0) 50%, rgba(90,170,255,.34) 100%); }
#speed.nitro::after { opacity: 1; }
@keyframes speed-run { from { transform: rotate(0deg) scale(1); } to { transform: rotate(1.7deg) scale(1.05); } }
@media (prefers-reduced-motion: reduce) { #speed::before { animation: none; } }
`;

/** How strong the picture shows speed, 0 … 1, in twenty steps. */
export function rushAt(speed: number, mode: string, nitro: boolean): number {
  if (mode !== 'car') return 0;
  const base = Math.max(0, Math.min(1, (Math.abs(speed) - FROM) / (FULL - FROM)));
  return Math.round(Math.min(1, base + (nitro && Math.abs(speed) > 12 ? 0.35 : 0)) * 20) / 20;
}

export function speedOverlay(events: Events): HTMLElement {
  const el = h('div', { id: 'speed' });
  let shown = 0;
  let nitro = false;
  events.on('street.vehicle', (v) => {
    nitro = v.blowing === true;
    el.classList.toggle('nitro', nitro);
  });
  events.on('player.moved', (p) => {
    const now = rushAt(p.speed, p.mode, nitro);
    if (now === shown) return;
    shown = now;
    el.style.opacity = String(now);
  });
  return el;
}
