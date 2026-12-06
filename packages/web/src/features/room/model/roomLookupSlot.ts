/**
 * Where a lookup key stands in the action zone's lookup bar (docs/room-action-zone-design.md §4.3):
 * the viewer's own identity card, the round's settled record, the round's review, and — before the
 * round deals — the game's guide (玩法).
 *
 * A slot is branded: only the factories below can make one, and only the shared builders of those
 * keys import them (`buildViewIdentityButton`, `buildRoundRecordAction` /
 * `buildRoundRecordHostAction`, `buildReviewBottomButton`, `buildGuideAction`), pinned by the room action contract.
 * No game writes a slot, so no game decides where a key stands. Each slot carries the short label
 * its cell shows (`LookupCellLabel`), so no label can outgrow its cell.
 */

const LOOKUP_SLOT: unique symbol = Symbol('RoomLookupSlot');

/** The most cells the lookup bar holds: they share one row. */
export const LOOKUP_BAR_MAX_CELLS = 4;

/** The most characters a lookup cell shows: the lookup bar holds up to four cells in one row. */
type CellBudget = readonly [0, 0, 0, 0];

type FitsCell<S extends string, Budget extends readonly unknown[]> = S extends ''
  ? true
  : S extends `${string}${infer Tail}`
    ? Budget extends readonly [unknown, ...infer Rest]
      ? FitsCell<Tail, Rest>
      : false
    : false;

/**
 * What a lookup cell shows: a literal of one to four characters (查看身份, 对局记录, 本局复盘 …),
 * checked by the compiler. A label built at run time (a seat number) has type `string` and is
 * refused: it stays on the action as its full name, which the cell reads out as its accessible name.
 */
export type LookupCellLabel<S extends string> = string extends S
  ? never
  : S extends ''
    ? never
    : FitsCell<S, CellBudget> extends true
      ? S
      : never;

export type RoomLookupSlotKind = 'identity' | 'record' | 'review' | 'guide';

export type RoomLookupSlot = (
  | { readonly kind: 'identity' }
  | {
      readonly kind: 'record';
      /** Whether the round has a publicly settled record to show; the zone shows the key only then. */
      readonly hasSettledRecord: boolean;
    }
  | { readonly kind: 'review' }
  | { readonly kind: 'guide' }
) & {
  /** What the cell shows; the action's own label, when longer, is the cell's accessible name. */
  readonly label: string;
  readonly [LOOKUP_SLOT]: true;
};

export function identitySlot<L extends string>(label: L & LookupCellLabel<L>): RoomLookupSlot {
  return { kind: 'identity', label, [LOOKUP_SLOT]: true };
}

export function recordSlot<L extends string>(
  label: L & LookupCellLabel<L>,
  hasSettledRecord: boolean,
): RoomLookupSlot {
  return { kind: 'record', label, hasSettledRecord, [LOOKUP_SLOT]: true };
}

export function reviewSlot<L extends string>(label: L & LookupCellLabel<L>): RoomLookupSlot {
  return { kind: 'review', label, [LOOKUP_SLOT]: true };
}

export function guideSlot<L extends string>(label: L & LookupCellLabel<L>): RoomLookupSlot {
  return { kind: 'guide', label, [LOOKUP_SLOT]: true };
}
