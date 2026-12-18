/**
 * The longest name a game takes on the game picker's cabinet. Its shelves take a column fewer
 * where a name this long would no longer fit a title plate at the plates' floor (GameCabinet.css,
 * derived in gameShelfColumns.contract.test.ts), so a longer name is a decision to take when it
 * is named, not a plate that quietly spills: the contract holds the catalog to it and the
 * new-game generator refuses it for a game it puts on the picker.
 *
 * A leaf module, no imports: the generator (scripts/lib/new-game/generate.mjs) loads it as is.
 */
export const GAME_PICKER_NAME_MAX_CHARS = 5;

/** Whether `name` fits the picker's shelves (counted in characters, not UTF-16 units). */
export function gamePickerNameFits(name: string): boolean {
  return Array.from(name).length <= GAME_PICKER_NAME_MAX_CHARS;
}
