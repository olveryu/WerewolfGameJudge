/** Counts above this read as `99+` on every unopened-pack badge. */
export const PACK_BADGE_MAX = 99;

/**
 * The text of an unopened-pack badge, or `null` when there is no pack and no badge shows: the
 * one rule every pack badge follows (shown above zero, capped at `99+`).
 */
export function packBadgeText(count: number): string | null {
  if (count <= 0) return null;
  return count > PACK_BADGE_MAX ? `${PACK_BADGE_MAX}+` : String(count);
}
