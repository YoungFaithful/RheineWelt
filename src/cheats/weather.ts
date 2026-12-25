// The weather as the cheats see it. The weather itself is built elsewhere (src/world/weather/);
// whoever has it calls `cheats.connectWeather(port)` once. Until then the weather cheat says so.
export interface WeatherPort {
  /** In the order the cheat goes through them, e.g. { id: 'regen', name: 'Regen' }. */
  readonly kinds: readonly { id: string; name: string }[];
  /** Id of the weather now. */
  current(): string;
  /** At once, wet streets and all, not over minutes. */
  set(id: string): void;
}

export function nextWeather(w: WeatherPort): { id: string; name: string } {
  const i = w.kinds.findIndex((k) => k.id === w.current());
  return w.kinds[(i + 1) % w.kinds.length]!;
}
