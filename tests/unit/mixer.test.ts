// The gate of the mixing desk: effects and voices fall silent while the game stands still.
import { beforeEach, describe, expect, it, vi } from 'vitest';

class Param {
  value = 1;
  said: [string, number, number][] = [];
  cancelScheduledValues(t: number): void {
    this.said.push(['cancel', 0, t]);
  }
  setValueAtTime(v: number, t: number): void {
    this.said.push(['set', v, t]);
  }
  linearRampToValueAtTime(v: number, t: number): void {
    this.said.push(['ramp', v, t]);
    this.value = v; // where it ends
  }
}
class Node {
  gain = new Param();
  threshold = new Param();
  ratio = new Param();
  knee = new Param();
  to: Node[] = [];
  constructor(readonly context: Ctx) {}
  connect(n: Node): Node {
    this.to.push(n);
    return n;
  }
}
class Ctx {
  currentTime = 10;
  destination = new Node(this);
  createGain = (): Node => new Node(this);
  createDynamicsCompressor = (): Node => new Node(this);
}

let desk: typeof import('../../src/audio/mixer');
beforeEach(async () => {
  vi.resetModules(); // what hushes the game is kept by the module
  vi.stubGlobal('AudioContext', Ctx);
  desk = await import('../../src/audio/mixer');
});
const node = (n: unknown): Node => n as Node;
const last = (p: Param): [string, number, number] => p.said[p.said.length - 1]!;

describe('the gate for effects and voices', () => {
  it('lies behind effects and voice, not behind the music', () => {
    const m = desk.createMixer();
    const gate = node(m.effects).to[0]!;
    expect(node(m.voice).to[0]).toBe(gate);
    expect(node(m.music).to[0]).not.toBe(gate);
    expect(gate.to[0]).toBe(node(m.music).to[0]); // both end at the same master
    expect(gate.gain.value).toBe(1);
  });

  it('closes within 0.15 s at a pause and opens within 0.3 s, and leaves the levels of the settings alone', () => {
    const m = desk.createMixer();
    m.effects.gain.value = 0.4;
    m.voice.gain.value = 0.7;
    const gate = node(m.effects).to[0]!;
    desk.hush('pause', true);
    expect(last(gate.gain)).toEqual(['ramp', 0, 10.15]);
    expect(desk.hushed()).toBe(true);
    (m.ctx as unknown as Ctx).currentTime = 20;
    desk.hush('pause', false);
    expect(last(gate.gain)).toEqual(['ramp', 1, 20.3]);
    expect(desk.hushed()).toBe(false);
    expect([m.effects.gain.value, m.voice.gain.value]).toEqual([0.4, 0.7]);
    expect(node(m.effects).gain.said).toEqual([]);
    expect(node(m.music).gain.said).toEqual([]);
  });

  it('stays closed until every cause is gone, and a cause named twice counts once', () => {
    const m = desk.createMixer();
    const gate = node(m.effects).to[0]!;
    desk.hush('title', true);
    desk.hush('hidden', true);
    desk.hush('hidden', true);
    const ramps = (): number => gate.gain.said.filter((s) => s[0] === 'ramp').length;
    expect(ramps()).toBe(1);
    desk.hush('title', false);
    expect(ramps()).toBe(1);
    expect(desk.hushed()).toBe(true);
    desk.hush('hidden', false);
    expect(last(gate.gain)).toEqual(['ramp', 1, 10.3]);
    desk.hush('hidden', false);
    expect(ramps()).toBe(2);
  });

  it('a fade that is cut short goes on from where it stands', () => {
    const m = desk.createMixer();
    const gate = node(m.effects).to[0]!;
    desk.hush('pause', true);
    gate.gain.value = 0.6; // caught on the way down
    desk.hush('pause', false);
    expect(gate.gain.said.slice(-3)).toEqual([['cancel', 0, 10], ['set', 0.6, 10], ['ramp', 1, 10.3]]);
  });

  it('covers a sound with a context of its own, also one that comes while the game is paused', () => {
    desk.hush('pause', true);
    const own = new Ctx();
    const out = node(desk.effectsOut(own as unknown as AudioContext));
    expect(out.gain.value).toBe(0);
    expect(out.to[0]).toBe(own.destination);
    const m = desk.createMixer(); // the desk made behind the pause menu is silent as well
    expect(node(m.effects).to[0]!.gain.value).toBe(0);
    own.currentTime = 3;
    desk.hush('pause', false);
    expect(last(out.gain)).toEqual(['ramp', 1, 3.3]);
  });

  it('tells the sound bank once to end what still rings, when it falls silent and not when it comes back', () => {
    const stop = vi.fn();
    desk.whenHushed(stop);
    desk.hush('pause', true);
    desk.hush('hidden', true);
    expect(stop).toHaveBeenCalledTimes(1);
    desk.hush('pause', false);
    desk.hush('hidden', false);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
