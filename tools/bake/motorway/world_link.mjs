// For the headless viewers: shows a world as public/world-full while the program runs and puts the link that lay there back
// when it ends, also after a fault or Ctrl-C.
import { lstatSync, readlinkSync, symlinkSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';

const link = resolve('public/world-full');
const target = () => (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() ? readlinkSync(link) : null);

export function showWorld(folder) {
  const world = resolve(folder); // a link is read from where it lies, not from where the program was started
  const before = target();
  if (before === null && lstatSync(link, { throwIfNoEntry: false })) throw new Error(`${link} is no link: move it away first`);
  process.on('exit', () => {
    if (target() === world) unlinkSync(link);
    if (before !== null && !lstatSync(link, { throwIfNoEntry: false })) symlinkSync(before, link);
  });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(1));
  if (before !== null) unlinkSync(link);
  symlinkSync(world, link);
}
