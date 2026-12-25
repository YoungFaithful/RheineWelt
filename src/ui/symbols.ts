// Symbols of the controller, drawn here as simple neutral shapes (no maker's artwork).
import type { ControllerSettings, PadSymbol } from '../core/controller';

const NS = 'http://www.w3.org/2000/svg';

/** Line drawings in a 24 × 24 field. */
const SHAPES: Partial<Record<PadSymbol, string>> = {
  cross: 'M7.5 7.5 L16.5 16.5 M16.5 7.5 L7.5 16.5',
  circle: 'M12 6.8 a5.2 5.2 0 1 0 .01 0 Z',
  square: 'M7.3 7.3 H16.7 V16.7 H7.3 Z',
  triangle: 'M12 6.3 L17.4 15.8 H6.6 Z',
};
/** Arm of the d-pad that is filled. */
const ARMS: Partial<Record<PadSymbol, string>> = {
  up: 'M9 9 V3 H15 V9 Z',
  right: 'M15 9 H21 V15 H15 Z',
  down: 'M9 15 H15 V21 H9 Z',
  left: 'M9 9 H3 V15 H9 Z',
};
const CROSS = 'M9 3 H15 V9 H21 V15 H15 V21 H9 V15 H3 V9 H9 Z';

const TEXT: Record<ControllerSettings['labels'], Partial<Record<PadSymbol, string>>> = {
  playstation: { L1: 'L1', R1: 'R1', L2: 'L2', R2: 'R2', L3: 'L3', R3: 'R3', LS: 'L', RS: 'R', share: 'Share', options: 'Options', touch: 'Touchpad', home: 'Home' },
  letters: { cross: 'A', circle: 'B', square: 'X', triangle: 'Y', L1: 'LB', R1: 'RB', L2: 'LT', R2: 'RT', L3: 'L3', R3: 'R3', LS: 'L', RS: 'R', share: 'Ansicht', options: 'Menü', touch: 'Touchpad', home: 'Home' },
};

export const SYMBOL_NAMES: Record<PadSymbol, string> = {
  cross: 'Kreuz', circle: 'Kreis', square: 'Quadrat', triangle: 'Dreieck', L1: 'L1', R1: 'R1', L2: 'L2', R2: 'R2', L3: 'L3', R3: 'R3',
  LS: 'linker Stick', RS: 'rechter Stick', up: 'Steuerkreuz oben', down: 'Steuerkreuz unten', left: 'Steuerkreuz links', right: 'Steuerkreuz rechts',
  share: 'Share', options: 'Options', touch: 'Touchpad', home: 'Home',
};

function svg(...parts: SVGElement[]): SVGSVGElement {
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.append(...parts);
  return el;
}

function shape(tag: 'path' | 'circle', attrs: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

const LINE = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };

/** One symbol as an inline element. */
export function symbol(s: PadSymbol, labels: ControllerSettings['labels']): HTMLElement {
  const el = document.createElement('span');
  const text = TEXT[labels][s];
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', labels === 'letters' && text ? text : SYMBOL_NAMES[s]);
  el.dataset.pad = s;
  const face = s === 'cross' || s === 'circle' || s === 'square' || s === 'triangle';
  if (ARMS[s]) {
    el.className = 'pad-key bare';
    el.append(svg(shape('path', { d: CROSS, ...LINE, 'stroke-width': 1.4 }), shape('path', { d: ARMS[s]!, fill: 'currentColor' })));
  } else if (face) {
    el.className = 'pad-key round';
    if (text) el.textContent = text;
    else el.append(svg(shape('path', { d: SHAPES[s]!, ...LINE })));
  } else if (s === 'LS' || s === 'RS') {
    el.className = 'pad-key stick';
    el.textContent = text ?? '';
  } else {
    el.className = 'pad-key wide';
    el.textContent = text ?? s;
  }
  return el;
}
