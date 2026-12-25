// Reading files, and answering from a worker. Pure: no three.js.

export async function read(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
}

interface Answer {
  ticket: number;
  error?: string;
}

/** In a worker: answers every message with what `work` makes of it. The pictures and lists of numbers in `parts` are handed over, not copied. */
export function serve<Q extends { ticket: number }, A extends Answer>(work: (q: Q) => Promise<A>, parts: (a: Partial<A>) => unknown[]): void {
  self.onmessage = (e: MessageEvent<Q>) => {
    void work(e.data)
      .catch((err): Answer => ({ ticket: e.data.ticket, error: String(err) }))
      .then((a) => {
        const move = parts(a as Partial<A>).flatMap((v) => (ArrayBuffer.isView(v) ? v.buffer : typeof v === 'object' && v ? v : []));
        (self as unknown as { postMessage(m: unknown, t: unknown[]): void }).postMessage(a, move);
      });
  };
}
