/** Where each voting choice sits on the two-column grid. */

/** A choice longer than this many UTF-16 units takes a full row (half a 390px row fits about 16). */
export const DRAWBLUFF_VOTE_WIDE_UNITS = 16;

export type DrawbluffVoteSpan = 'full' | 'half';

/**
 * Engine order is kept (visual order = DOM order = Tab order, no dense packing): two short
 * choices share a row; a long choice, or a short one that would sit alone, spans the row.
 */
export function layoutVoteChoices<T extends { readonly label: string }>(
  choices: readonly T[],
): readonly { readonly choice: T; readonly span: DrawbluffVoteSpan }[] {
  const isWide = (choice: T) => choice.label.length > DRAWBLUFF_VOTE_WIDE_UNITS;
  const cells: { readonly choice: T; readonly span: DrawbluffVoteSpan }[] = [];
  let pending: T | null = null;
  for (const choice of choices) {
    if (pending === null) {
      if (isWide(choice)) cells.push({ choice, span: 'full' });
      else pending = choice;
    } else if (isWide(choice)) {
      cells.push({ choice: pending, span: 'full' }, { choice, span: 'full' });
      pending = null;
    } else {
      cells.push({ choice: pending, span: 'half' }, { choice, span: 'half' });
      pending = null;
    }
  }
  if (pending !== null) cells.push({ choice: pending, span: 'full' });
  return cells;
}
