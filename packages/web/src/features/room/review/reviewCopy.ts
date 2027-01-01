/**
 * The review copy the platform owns. Every game's review shares one name,
 * and one share title, so no game restates them.
 */

/** The review's name on every surface: its room entry, its host action and its dialog title. */
export const REVIEW_TITLE = '本局复盘';

/** The masthead title of an exported page, and the title the share sheet receives. */
export function formatReviewShareTitle(roomCode: string): string {
  return `房间 ${roomCode} 战报`;
}
