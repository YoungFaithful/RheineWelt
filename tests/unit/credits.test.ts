// The credits the player can open name what the licences ask for: every CC BY car model, and whose recordings are in a track.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const read = (path: string): string => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');

it('every car model with an author is on the credits screen', () => {
  const screen = read('src/ui/screens.ts').replaceAll("\\'", "'");
  const models = read('public/models/vehicles/CREDITS.txt').split('\n').filter((l) => l.startsWith('"'));
  expect(models.length).toBeGreaterThan(5);
  for (const line of models) expect(screen).toContain(line.split(' — ')[0]);
});

it('a track that uses recordings of others names them, as CREDITS.md does', () => {
  type Track = { title: string; uses?: string };
  const tracks = (JSON.parse(read('public/radio/playlist.json')) as { stations: { tracks: Track[] }[] }).stations.flatMap((s) => s.tracks);
  const rows = read('CREDITS.md').split('\n').filter((l) => l.includes('ccmixter.org'));
  expect(rows.length).toBeGreaterThan(5);
  for (const row of rows) {
    const [, title, , , , note] = row.split('|').map((c) => c.trim());
    const uses = tracks.find((t) => t.title === title)?.uses;
    expect(uses, title).toBeTruthy();
    expect(note).toContain(uses);
  }
});
