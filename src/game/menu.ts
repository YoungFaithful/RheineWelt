// The one list menu: shop, bag, garage, the end of a race.
// Works with four actions only (up, down, confirm, back). Interface draws it.
import type { Events, MenuRow } from '../core/events';
import { prompt } from '../core/actions';

export interface MenuItem extends MenuRow {
  run: () => void;
}

export interface MenuSpec {
  id: string;
  title: string;
  note?: string;
  /** Called again after every action, so prices, counts and reasons are always current. */
  rows: () => MenuItem[];
  /** Word for confirming, default "auswählen". */
  verb?: string;
  /** Word for leaving, default "schließen"; null = cannot be left with "back". */
  back?: string | null;
  /** Escape leaves it too, instead of opening the pause menu. */
  esc?: boolean;
  onClose?: () => void;
}

export class ListMenu {
  private spec: MenuSpec | null = null;
  private rows: MenuItem[] = [];
  private selected = 0;

  constructor(
    private events: Events,
    private balance: () => number,
  ) {}

  get open(): boolean {
    return this.spec !== null;
  }

  get id(): string | null {
    return this.spec?.id ?? null;
  }

  show(spec: MenuSpec): void {
    if (!this.spec) this.events.emit('input.freeze', { frozen: true, reason: 'menu' });
    this.spec = spec;
    this.rows = spec.rows();
    this.selected = Math.max(0, this.rows.findIndex((r) => r.enabled));
    this.draw();
  }

  /** Rows have changed from outside. */
  refresh(): void {
    if (!this.spec) return;
    const id = this.rows[this.selected]?.id;
    this.rows = this.spec.rows();
    const same = this.rows.findIndex((r) => r.id === id);
    this.selected = same >= 0 ? same : Math.min(this.selected, Math.max(0, this.rows.length - 1));
    this.draw();
  }

  /** Goes round at both ends; rows that cannot be used are shown too, so their reason can be read. */
  move(dir: -1 | 1): void {
    if (!this.spec || !this.rows.length) return;
    this.selected = (this.selected + dir + this.rows.length) % this.rows.length;
    this.draw();
  }

  pick(index: number): void {
    if (!this.spec || !this.rows[index]) return;
    this.selected = index;
    this.confirm();
  }

  confirm(): void {
    const row = this.rows[this.selected];
    const spec = this.spec;
    if (!row || !spec) return;
    if (row.enabled) row.run();
    if (this.spec === spec) this.refresh(); // still open: the action stayed in the list
  }

  back(): void {
    if (this.spec && this.spec.back !== null) this.close();
  }

  close(): void {
    const spec = this.spec;
    if (!spec) return;
    this.spec = null;
    this.rows = [];
    this.events.emit('menu.hide', {});
    this.events.emit('input.freeze', { frozen: false, reason: 'menu' });
    spec.onClose?.();
  }

  debugState(): Record<string, unknown> | null {
    return this.spec && { id: this.spec.id, selected: this.rows[this.selected]?.id ?? null, rows: this.shown() };
  }

  private shown(): MenuRow[] {
    return this.rows.map(({ run: _run, ...r }) => r);
  }

  private draw(): void {
    const s = this.spec!;
    const keys = [`${prompt('menuUp')} ${prompt('menuDown')} – wählen`, `${prompt('menuConfirm')} – ${s.verb ?? 'auswählen'}`];
    if (s.back !== null) keys.push(`${prompt('menuBack')} – ${s.back ?? 'schließen'}`);
    this.events.emit('menu.show', { id: s.id, title: s.title, note: s.note ?? null, balance: this.balance(), rows: this.shown(), selected: this.selected, keys, ...(s.esc && { esc: true }) });
  }
}
