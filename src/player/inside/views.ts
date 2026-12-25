// Which view of the vehicle the camera shows, and which one the player picked last in each kind of vehicle.
// No drawing (tests/unit/inside.test.ts). Behind the switch `insideViews`.
import { readSettings, writeSettings } from '../../core/settings';

/** In the order of the key: from behind as always, closer, over the bonnet, from the driver's seat. */
export const VIEWS = ['chase', 'near', 'bonnet', 'seat'] as const;
export type ViewName = (typeof VIEWS)[number];

/** The next view; a vehicle without a seat of its own to look from goes from the bonnet back to the chase. */
export function nextView(now: ViewName, seat: boolean): ViewName {
  const next = VIEWS[(VIEWS.indexOf(now) + 1) % VIEWS.length]!;
  return next === 'seat' && !seat ? 'chase' : next;
}

/** Per kind of vehicle, kept with the settings of this browser: "new game" does not forget it. */
export class ViewMemory {
  private picked: Record<string, ViewName> = {};

  constructor(private store?: Parameters<typeof readSettings>[0]) {
    const saved = readSettings(store)['views'];
    if (typeof saved !== 'object' || !saved) return;
    for (const [kind, v] of Object.entries(saved)) if ((VIEWS as readonly unknown[]).includes(v)) this.picked[kind] = v as ViewName;
  }

  of(kind: string, seat: boolean): ViewName {
    const v = this.picked[kind] ?? 'chase';
    return v === 'seat' && !seat ? 'bonnet' : v;
  }

  set(kind: string, view: ViewName): void {
    this.picked[kind] = view;
    writeSettings({ views: { ...this.picked } }, this.store);
  }
}
