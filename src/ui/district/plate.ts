// The plate at the top centre with the name of the district one comes into, and of the quarter inside it
// (switch `districtPlate`, docs/dev/hud.md). Own element beside #hud, own style; it only listens. Which name
// when: announcer.ts; where a point lies: lookup.ts. The pause menu gets a quiet line with the same words.
import type { Events } from '../../core/events';
import { h, show } from '../dom';
import { FACE } from '../hud-style';
import { Announcer, type PlateText } from './announcer';
import { Districts, Follower, type DistrictData, type Where } from './lookup';

/** Seconds between two looks at the place. */
const LOOK = 0.25;
/** Milliseconds a plate is on the screen, with coming and going. */
const STAY = 3400;
/** m/s: who is faster drives past a park or through a wood, he is not in it. */
const STROLL = 14;
/** Seconds the middle of the picture stays free after a countdown ("Los!"). */
const AFTER_COUNT = 1.5;

const HEAVY = `font-family: ${FACE}, 'Arial Narrow', sans-serif; font-weight: 800; font-style: italic; text-transform: uppercase;`;
const CSS = `
#district-plate { position: absolute; left: 50%; top: 18px; width: max-content; max-width: min(540px, 44vw); box-sizing: border-box; padding: 11px 46px 12px 54px; text-align: center; color: #fff; pointer-events: none;
  background: linear-gradient(90deg, rgba(6,9,13,.9) 55%, rgba(6,9,13,.7)); clip-path: polygon(22px 0, 100% 0, calc(100% - 22px) 100%, 0 100%); translate: -50% 0; transform-origin: 50% 0; }
#district-plate::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 36px; background: #ff7a1a; clip-path: polygon(22px 0, 100% 0, 14px 100%, 0 100%); }
#district-plate .title { ${HEAVY} font-size: 46px; line-height: .95; }
#district-plate .line { font-family: ${FACE}, 'Arial Narrow', sans-serif; font-size: 21px; line-height: 1.15; margin-top: 3px; color: #ffd08a; }
#district-plate.quarter { padding: 8px 40px 9px 48px; }
#district-plate.quarter .title { font-size: 28px; }
#district-plate.landscape { padding: 7px 34px 9px 42px; }
#district-plate.landscape::before { background: #6fae5c; }
#district-plate.landscape .title { font-size: 25px; font-weight: 400; text-transform: none; }
#district-plate.race { scale: .7; }
#ui #pause #pause-where { position: absolute; z-index: 1; left: 48px; top: 134px; width: 340px; margin: 0; font-size: 19px; line-height: 1.15; opacity: .8; }
#ui #pause #pause-note:not([hidden]) ~ #pause-where { display: none; }
`;

export async function createDistrictPlate(events: Events, root: HTMLElement): Promise<void> {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const title = h('div', { class: 'title' });
  const line = h('div', { class: 'line' });
  const el = h('div', { id: 'district-plate' }, title, line);
  show(el, false);
  root.append(el);
  const quiet = h('p', { id: 'pause-where' });
  root.querySelector('#pause-note')?.after(quiet);

  const announcer = new Announcer();
  let follower: Follower | null = null;
  let looked = -Infinity;
  let paused = false;
  let list = false;
  let talk = false;
  /** 'own' = a mini-game with a scene of its own. */
  let race: 'none' | 'road' | 'own' = 'none';
  let counting = false;
  let clearFrom = -Infinity;
  let moving: Animation | null = null;
  const seconds = (): number => performance.now() / 1000;

  const hide = (): void => {
    moving?.cancel();
    moving = null;
    show(el, false);
  };
  function put(p: PlateText): void {
    hide();
    title.textContent = p.title;
    line.textContent = p.line ?? '';
    show(line, p.line !== null);
    el.className = `${p.size}${race === 'road' ? ' race' : ''}`;
    show(el, true);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const [there, off] = ['none', calm ? 'none' : 'translateX(-110px)'];
    moving = el.animate(
      [
        { transform: off, opacity: 0, easing: 'cubic-bezier(.2,.9,.3,1)' },
        { transform: there, opacity: 1, offset: 0.08 },
        { transform: there, opacity: 1, offset: 0.88 },
        { transform: there, opacity: 0 },
      ],
      { duration: STAY },
    );
    moving.onfinish = hide;
  }

  events.on('game.start', () => announcer.start(seconds()));
  events.on('toast', (t) => announcer.message(seconds(), t.seconds ?? 4));
  events.on('game.paused', (p) => {
    paused = p.paused;
    if (!paused) return;
    hide();
    quiet.textContent = words(follower?.now ?? null, follower?.landscape ?? null);
  });
  events.on('menu.show', () => {
    list = true;
    hide();
  });
  events.on('menu.hide', () => (list = false));
  events.on('dialogue.show', () => {
    talk = true;
    hide();
  });
  events.on('dialogue.hide', () => (talk = false));
  events.on('arcade.start', (a) => {
    race = a.world ? 'road' : 'own';
    hide();
  });
  events.on('arcade.state', (s) => {
    if (s.countdown === null && counting) clearFrom = seconds() + AFTER_COUNT;
    if (s.countdown !== null && !counting) hide();
    counting = s.countdown !== null;
  });
  events.on('arcade.close', () => {
    race = 'none';
    counting = false;
  });
  events.on('player.moved', (p) => {
    const now = seconds();
    if (!follower || now - looked < LOOK) return;
    looked = now;
    follower.update(p.x, p.z, now);
    const text = announcer.step(follower.now, now, !paused && !list && !talk && !counting && race !== 'own' && now >= clearFrom, race === 'none' && Math.abs(p.speed) < STROLL ? follower.landscape : null);
    if (text) put(text);
  });

  // some hundred kilobytes that the first picture does not need
  const data = await import('@region/content/districts.json');
  follower = new Follower(new Districts(data.default as unknown as DistrictData));
}

/** "Benrath · Paulsmühle", "Urdenbach · Urdenbacher Kämpe" */
export function words(w: Where | null, landscape: string | null = null): string {
  return [w?.area, w?.quarter ?? landscape].filter(Boolean).join(' · ');
}
