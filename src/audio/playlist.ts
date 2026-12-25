// Which tape is in the radio, which track runs and where it stopped. Pure logic, no sound.

export interface Track {
  /** Stays the same between visits (file name or path in the player's folder). */
  id: string;
  title: string;
  artist: string;
  /** Address the browser can stream. For the player's own files it is made on demand. */
  open(): Promise<{ url: string; release(): void }>;
}

export interface Station {
  id: string;
  /** Short label of the medium on the display, e.g. "TAPE 1". */
  slot: string;
  name: string;
  tracks: Track[];
}

/** Where a tape stopped. */
export interface Spot {
  track: string;
  seconds: number;
}

/** Plays every track once in random order, then shuffles again; never the same track twice in a row. */
export class Shuffle {
  private queue: string[] = [];
  private played: string[] = [];
  current: string | null = null;

  constructor(
    private ids: string[],
    private random: () => number = Math.random,
    startWith: string | null = null,
  ) {
    if (startWith !== null && ids.includes(startWith)) {
      this.queue = this.shuffled().filter((id) => id !== startWith);
      this.current = startWith;
    } else this.next();
  }

  /** The track before this one, or null when nothing was played before. */
  previous(): string | null {
    const id = this.played.pop() ?? null;
    if (id === null) return null;
    if (this.current !== null) this.queue.unshift(this.current);
    return (this.current = id);
  }

  next(): string | null {
    if (this.queue.length === 0) {
      this.queue = this.shuffled();
      if (this.queue.length > 1 && this.queue[0] === this.current) this.queue.push(this.queue.shift() as string);
    }
    if (this.current !== null) this.played = [...this.played.slice(-19), this.current];
    this.current = this.queue.shift() ?? null;
    return this.current;
  }

  private shuffled(): string[] {
    const a = [...this.ids];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [a[i], a[j]] = [a[j] as string, a[i] as string];
    }
    return a;
  }
}

export class Tapes {
  private index = 0;
  private order = new Map<string, Shuffle>();
  private seconds = new Map<string, number>();

  constructor(
    private stations: Station[],
    saved: { station: string | null; spots: Record<string, Spot> } = { station: null, spots: {} },
    private random: () => number = Math.random,
  ) {
    this.index = Math.max(0, stations.findIndex((s) => s.id === saved.station));
    this.spots = { ...saved.spots };
    for (const s of stations) this.thread(s);
  }
  private spots: Record<string, Spot>;

  /** Puts a tape in at the place where it stopped, if that track still exists. */
  private thread(s: Station): void {
    const spot = this.spots[s.id];
    const known = spot && s.tracks.some((t) => t.id === spot.track) ? spot : null;
    this.order.set(s.id, new Shuffle(s.tracks.map((t) => t.id), this.random, known?.track ?? null));
    this.seconds.set(s.id, known?.seconds ?? 0);
  }

  get station(): Station {
    return this.stations[this.index] as Station;
  }

  get track(): Track | null {
    const id = this.order.get(this.station.id)?.current ?? null;
    return this.station.tracks.find((t) => t.id === id) ?? null;
  }

  /** Seconds into the current track. */
  get position(): number {
    return this.seconds.get(this.station.id) ?? 0;
  }

  set position(s: number) {
    if (this.track) this.seconds.set(this.station.id, s);
  }

  nextStation(): Station {
    this.index = (this.index + 1) % this.stations.length;
    return this.station;
  }

  selectStation(id: string): void {
    const i = this.stations.findIndex((s) => s.id === id);
    if (i >= 0) this.index = i;
  }

  nextTrack(): Track | null {
    this.order.get(this.station.id)?.next();
    this.seconds.set(this.station.id, 0);
    return this.track;
  }

  /** The track before, from its beginning; without one the current track from its beginning. */
  previousTrack(): Track | null {
    this.order.get(this.station.id)?.previous();
    this.seconds.set(this.station.id, 0);
    return this.track;
  }

  /** Replaces the tracks of one tape (the player's own folder). */
  setTracks(stationId: string, tracks: Track[]): void {
    const s = this.stations.find((x) => x.id === stationId);
    if (!s) return;
    this.spots = this.snapshot().spots;
    s.tracks = tracks;
    this.thread(s);
  }

  snapshot(): { station: string; spots: Record<string, Spot> } {
    // tapes that are empty right now (own folder not opened yet) keep the spot from last time
    const spots: Record<string, Spot> = { ...this.spots };
    for (const s of this.stations) {
      const id = this.order.get(s.id)?.current;
      if (id != null) spots[s.id] = { track: id, seconds: Math.round(this.seconds.get(s.id) ?? 0) };
    }
    return { station: this.station.id, spots };
  }
}
