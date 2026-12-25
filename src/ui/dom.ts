// Tiny helper for building the interface. Text is always set as text, never as HTML.
type Child = Node | string;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: { id?: string; class?: string } = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.id) el.id = props.id;
  if (props.class) el.className = props.class;
  el.append(...children);
  return el;
}

export function show(el: HTMLElement, visible: boolean): void {
  el.hidden = !visible;
}
