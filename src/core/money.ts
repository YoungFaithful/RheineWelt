// Money is counted in whole cents everywhere in the code and in the save; content files
// give euros with at most two decimals.

export function toCents(euros: number): number {
  return Math.round(euros * 100);
}

/** 123450 → "1.234,50 €" */
export function formatEuro(cents: number): string {
  const abs = Math.abs(Math.round(cents));
  const euros = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, '.');
  return `${cents < 0 ? '−' : ''}${euros},${String(abs % 100).padStart(2, '0')} €`;
}

/** With a sign, for the note at each change: "+9,00 €". */
export function formatDelta(cents: number): string {
  return `${cents >= 0 ? '+' : ''}${formatEuro(cents)}`;
}
