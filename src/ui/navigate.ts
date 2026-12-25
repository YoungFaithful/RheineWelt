// Moving through the buttons of a menu without a mouse: the nearest one in a direction.
export type Dir = 'up' | 'down' | 'left' | 'right';
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Index of the box to go to, or `from` when there is none in that direction. */
export function nextBox(boxes: Box[], from: number, dir: Dir): number {
  const a = boxes[from];
  if (!a) return boxes.length ? 0 : -1;
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  const sideways = dir === 'left' || dir === 'right';
  const sign = dir === 'left' || dir === 'up' ? -1 : 1;
  let best = from;
  let bestCost = Infinity;
  boxes.forEach((b, i) => {
    if (i === from) return;
    const dx = b.x + b.w / 2 - ax;
    const dy = b.y + b.h / 2 - ay;
    const along = (sideways ? dx : dy) * sign;
    const across = Math.abs(sideways ? dy : dx);
    if (along < 4) return;
    if (sideways && across > (a.h + b.h) / 2) return; // left and right stay in the row
    const cost = sideways ? along : along * 4 + across; // up and down: next row first, then the nearest in it
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  });
  return best;
}

/** Left and right on a slider change its value by a tenth; false for anything else. */
function slide(el: Element | null, dir: Dir): boolean {
  if (!(el instanceof HTMLInputElement) || el.type !== 'range' || dir === 'up' || dir === 'down') return false;
  const range = Number(el.max) - Number(el.min);
  el.value = String(Number(el.value) + (dir === 'right' ? 0.1 : -0.1) * range);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/** Moves the focus among the visible buttons, checkboxes, sliders and fold-outs in `root`. */
export function moveFocus(root: HTMLElement, dir: Dir): void {
  if (root.contains(document.activeElement) && slide(document.activeElement, dir)) return;
  const all = [...root.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), summary')].filter((b) => b.offsetParent !== null);
  const boxes = all.map((b) => {
    const r = b.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const to = all[nextBox(boxes, all.indexOf(document.activeElement as HTMLElement), dir)];
  to?.focus();
  to?.scrollIntoView({ block: 'nearest' });
}
