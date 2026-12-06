/**
 * Where a lookup key stands in the action zone's lookup bar (docs/room-action-zone-design.md §4.3):
 * the viewer's own identity card, the round's settled record, the round's review, the round's
 * configuration (本局配置) once it has dealt, and — before the round deals — the game's guide (玩法)
 * and the board's strategy (攻略).
 *
 * A slot is branded: only the factories below can make one, and only the shared builders of those
 * keys import them (`buildViewIdentityButton`, `buildRoundRecordAction` /
 * `buildRoundRecordHostAction`, `buildReviewBottomButton`, and the directory builders of
 * `roomDirectoryActions.ts`), pinned by the room action contract.
 * No game writes a slot, so no game decides where a key stands. Each slot carries the short label
 * its cell shows (`LookupCellLabel`), so no label can outgrow its cell, and the cell's accessible name
 * is built from that label alone (`lookupAccessibleName`), so it always begins with what is shown.
 */

const LOOKUP_SLOT: unique symbol = Symbol('RoomLookupSlot');

/**
 * The most cells the lookup bar holds: they share one row. On a narrow bar each cell stands its
 * icon over its label, so a fifth of a 390px screen's bar still holds a four-character label
 * (`RoomActionZone.css`).
 */
export const LOOKUP_BAR_MAX_CELLS = 5;

/** The most characters a lookup cell shows: four, which still fit a fifth of a narrow bar. */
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

export type RoomLookupSlotKind =
  'identity' | 'record' | 'review' | 'configuration' | 'guide' | 'strategy';

export type RoomLookupSlot = (
  | { readonly kind: 'identity' }
  | {
      readonly kind: 'record';
      /** Whether the round has a publicly settled record to show; the zone shows the key only then. */
      readonly hasSettledRecord: boolean;
    }
  | { readonly kind: 'review' }
  | { readonly kind: 'configuration' }
  | { readonly kind: 'guide' }
  | { readonly kind: 'strategy' }
) & {
  /** What the cell shows. */
  readonly label: string;
  /**
   * What the cell's accessible name adds after its visible label (the seat a takeover names), or
   * null when the label says it all. Read only through `lookupAccessibleName`.
   */
  readonly detail: string | null;
  readonly [LOOKUP_SLOT]: true;
};

export function identitySlot<L extends string>(
  label: L & LookupCellLabel<L>,
  detail: string | null,
): RoomLookupSlot {
  return { kind: 'identity', label, detail, [LOOKUP_SLOT]: true };
}

export function recordSlot<L extends string>(
  label: L & LookupCellLabel<L>,
  hasSettledRecord: boolean,
): RoomLookupSlot {
  return { kind: 'record', label, detail: null, hasSettledRecord, [LOOKUP_SLOT]: true };
}

export function reviewSlot<L extends string>(label: L & LookupCellLabel<L>): RoomLookupSlot {
  return { kind: 'review', label, detail: null, [LOOKUP_SLOT]: true };
}

export function configurationSlot<L extends string>(label: L & LookupCellLabel<L>): RoomLookupSlot {
  return { kind: 'configuration', label, detail: null, [LOOKUP_SLOT]: true };
}

export function guideSlot<L extends string>(label: L & LookupCellLabel<L>): RoomLookupSlot {
  return { kind: 'guide', label, detail: null, [LOOKUP_SLOT]: true };
}

export function strategySlot<L extends string>(label: L & LookupCellLabel<L>): RoomLookupSlot {
  return { kind: 'strategy', label, detail: null, [LOOKUP_SLOT]: true };
}

/**
 * A lookup cell's accessible name when it says more than the cell shows: the visible label first,
 * then the detail (查看词卡（12号）), so the visible text is the name's leading run (WCAG 2.5.3
 * Label in Name). Null when the visible label is the whole name.
 */
export function lookupAccessibleName(slot: RoomLookupSlot): string | null {
  return slot.detail === null ? null : `${slot.label}（${slot.detail}）`;
}
