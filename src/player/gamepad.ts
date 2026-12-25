// The real controller: finds it (hot-plug at any time), reads it once per frame, makes it
// rumble. Tests inject a reading here, so it runs through exactly the same path.
import type { ControllerSettings } from '../core/controller';
import { applyMapping, type PadState, type Shake } from './pad';

export interface InjectedPad {
  axes?: number[];
  /** By number in the standard layout: a list, or only the pressed ones, e.g. { 0: 1 }. */
  buttons?: number[] | Record<number, number>;
  id?: string;
  /** Default 'standard'. */
  mapping?: string;
}

export interface PadInfo {
  id: string;
  /** False: the browser does not know the layout and there is no stored one either. */
  usable: boolean;
  standard: boolean;
}

interface Reading extends PadState {
  id: string;
  mapping: string;
  pad: Gamepad | null;
}

export class GamepadPort {
  injected: InjectedPad | null = null;
  private index = -1;
  private rumbleUntil = 0;
  private quietUntil = 0;

  /** Untouched reading of the pad in use, or null without one. */
  raw(): Reading | null {
    const v = this.injected;
    if (v) {
      const buttons: number[] = [];
      for (const [i, value] of Object.entries(v.buttons ?? {})) buttons[Number(i)] = value;
      return { axes: v.axes ?? [0, 0, 0, 0], buttons: Array.from(buttons, (b) => b ?? 0), id: v.id ?? 'simulated', mapping: v.mapping ?? 'standard', pad: null };
    }
    let pads: Gamepad[] = [];
    try {
      pads = [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p && p.connected);
    } catch {
      return null; // not allowed here
    }
    // several pads: the one whose button is pressed takes over
    const pad = pads.find((p) => p.index !== this.index && p.buttons.some((b) => b.pressed)) ?? pads.find((p) => p.index === this.index) ?? pads[0];
    if (!pad) {
      this.index = -1;
      return null;
    }
    this.index = pad.index;
    // a trigger counts as `pressed` after a tenth of its way: its value decides, `pressed` only where there is none
    return { axes: [...pad.axes], buttons: pad.buttons.map((b) => b.value || (b.pressed ? 1 : 0)), id: pad.id, mapping: pad.mapping, pad };
  }

  /** The reading in standard order; `state` is null while the layout is unknown. */
  read(raw: Reading | null, settings: ControllerSettings): { info: PadInfo; state: PadState | null } | null {
    if (!raw) return null;
    const own = settings.mappings[raw.id];
    const standard = raw.mapping === 'standard';
    const state = own ? applyMapping(raw, own) : standard ? raw : null;
    return { info: { id: raw.id, usable: state !== null, standard }, state };
  }

  /** `quiet`: may be drowned out by a stronger one that is still running (the engine). */
  shake(s: Shake, quiet = false): void {
    const now = performance.now();
    if (quiet && now < Math.max(this.rumbleUntil, this.quietUntil)) return;
    if (quiet) this.quietUntil = now + s.ms * 0.8;
    else this.rumbleUntil = now + s.ms;
    if (this.injected) return;
    try {
      const pad = navigator.getGamepads?.()[this.index];
      const done = pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: s.ms, strongMagnitude: s.strong, weakMagnitude: s.weak });
      done?.catch(() => {});
    } catch {
      /* this browser or pad cannot rumble */
    }
  }
}
