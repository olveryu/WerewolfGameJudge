/** The pack balances that make up the user's unopened card packs. */
export interface PackBalances {
  readonly normalPacks: number;
  readonly goldenPacks: number;
}

/** The unopened packs every pack badge counts: normal and golden packs together. */
export function countUnopenedPacks(balances: PackBalances): number {
  return balances.normalPacks + balances.goldenPacks;
}
