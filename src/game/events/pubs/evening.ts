// The dated evening of the round, as the calendar runs it. It sets nothing up of its own: the houses, their waiters and
// guests stand there every evening. On this one it is fuller, and the round can be begun.
import type { EventPart, EventRun } from '../../calendar';

export const evening: EventPart & { run: EventRun | null } = {
  run: null,
  begin(run) {
    this.run = run;
  },
  end() {
    this.run = null;
  },
};
