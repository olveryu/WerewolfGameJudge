import './collectionGrid.css';

/**
 * First-screen cells of the collection grids (appearance, unlocks, shard exchange). These pages
 * are pushed inside the page transition, and React holds that commit until the eager images it
 * inserts have loaded, so only the cells on the first screen are eager: the pages that link there
 * warm exactly those (their entry images), and every later cell loads lazily. The rule holds for
 * every tab's cells, avatars and reward stills (`RewardStill`) alike; the pages open on their
 * avatar tab, so only those avatars are entry images.
 */

/**
 * Class of a collection grid (collectionGrid.css): its columns follow its own width, three to
 * five. Pages add `data-spacing="captioned"` when a caption sits under each cell's art.
 */
export const COLLECTION_GRID_CLASS = 'collection-grid';

/** Phones show three columns (collectionGrid.css), and at most five rows reach the first screen. */
export const COLLECTION_FIRST_SCREEN_CELLS = 15;

/** The `loading` of the grid cell at `index`: eager on the first screen, lazy after it. */
export function collectionCellLoading(index: number): 'lazy' | undefined {
  return index < COLLECTION_FIRST_SCREEN_CELLS ? undefined : 'lazy';
}
