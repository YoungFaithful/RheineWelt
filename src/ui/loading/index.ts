// Pictures of the town behind the start screen while the world loads (switch `loadingPictures`). The first one is fetched
// alone, each further one only while its forerunner is seen. The browser decodes them beside the main thread, and only
// opacity and transform move, so the loading pays nothing for them. No list, no picture: the plain screen stays.
import { dataUrl } from '../../core/base';
import { REGION } from '../../core/region';
import { h } from '../dom';
import { INK, LABEL, SHEET, ink } from '../look';
import { pictureList, startAt, type LoadingPicture } from './list';

const FOLDER = dataUrl(`/loading/${REGION.id}/`);
/** File name of the last picture shown: the next start goes on after it, so that all of them get seen. */
const KEY = 'rheinewelt.loadingPicture';
/** Milliseconds: how long one is seen, how long two of them melt into each other, how long the last one takes to go. */
const [SEEN, MELT, LEAVE] = [5200, 1400, 900];

/** While pictures are there: the whole window is theirs, the title and the figures stand on their dark edges. */
const WITH = '#ui #start.loading:has(.pm-pictures img)';

export const LOADING_CSS = `
#ui #start .pm-pictures { position: absolute; inset: 0; overflow: hidden; background: ${INK}; }
#ui #start .pm-pictures img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
#ui #start .pm-pictures::after { content: ''; position: absolute; inset: 0; background: linear-gradient(${ink(0.85)}, ${ink(0.62)} 22%, transparent 42%), linear-gradient(transparent 52%, ${ink(0.7)} 80%, ${ink(0.92)}); }
#ui #start .pm-caption { position: absolute; z-index: 1; right: 48px; bottom: 132px; max-width: 60%; ${LABEL} font-size: 24px; color: ${SHEET}; text-align: right; }
${WITH} .pm-side { background: none; }
${WITH} :is(.pm-loading, .status) { left: 48px; right: 48px; }
${WITH} .pm-percent { font-size: 40px; }
${WITH} .pm-percent b { font-size: 84px; }
${WITH} .pm-load { height: 10px; background: ${ink(0.7)}; }
`;

export interface LoadingPictures {
  el: HTMLElement;
  /** The world is there: fetches nothing more, fades out and leaves the page. */
  stop(): void;
}

function lastShown(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // no store: every start begins with the first
  }
}

function remember(file: string): void {
  try {
    localStorage.setItem(KEY, file);
  } catch {
    // no store
  }
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export function loadingPictures(): LoadingPictures {
  const caption = h('div', { class: 'pm-caption' });
  const el = h('div', { class: 'pm-pictures' }, caption);
  el.setAttribute('aria-hidden', 'true');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const list = new AbortController();
  let coming: HTMLImageElement | null = null;
  let stopped = false;

  /** Fetched and decoded; null if it does not come. */
  async function fetched(p: LoadingPicture): Promise<HTMLImageElement | null> {
    const img = (coming = new Image());
    img.decoding = 'async';
    img.fetchPriority = 'low';
    img.alt = '';
    img.src = FOLDER + p.file;
    const there = await img.decode().then(() => true, () => false);
    coming = null;
    return there && !stopped ? img : null;
  }

  async function run(): Promise<void> {
    const answer = await fetch(`${FOLDER}list.json`, { signal: list.signal });
    if (!answer.ok) return;
    const pictures = pictureList(await answer.json());
    let seen: HTMLImageElement | null = null;
    let since = 0;
    for (let i = startAt(pictures, lastShown()), missed = 0; !stopped && missed < pictures.length; i++) {
      const p = pictures[i % pictures.length]!;
      const img = await fetched(p);
      if (!img) {
        missed++;
        continue;
      }
      missed = 0;
      if (seen) await wait(SEEN - (performance.now() - since));
      if (stopped) return;
      caption.before(img);
      const side = i % 2 ? 1 : -1;
      if (!still) img.animate([{ transform: `scale(1.04) translateX(${side}%)` }, { transform: `scale(1.1) translateX(${-side}%)` }], { duration: SEEN + 2 * MELT, fill: 'both' });
      img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MELT, easing: 'ease-in-out' });
      caption.textContent = p.caption;
      remember(p.file);
      caption.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MELT });
      const before = seen;
      if (before) setTimeout(() => before.remove(), MELT);
      seen = img;
      since = performance.now();
      if (pictures.length === 1) return;
    }
  }
  run().catch(() => {}); // no list, or not one: the plain screen

  return {
    el,
    stop() {
      if (stopped) return;
      stopped = true;
      list.abort();
      coming?.removeAttribute('src');
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LEAVE, easing: 'ease-in', fill: 'forwards' });
      setTimeout(() => el.remove(), LEAVE);
    },
  };
}
