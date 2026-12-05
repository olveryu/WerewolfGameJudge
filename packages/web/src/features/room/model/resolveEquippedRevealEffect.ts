/**
 * Shared resolver for a player's equipped reveal effect (the effect id is the stored cosmetic;
 * what a seat shows for it is its pet).
 *
 * Converts `user.equippedEffect` (which can be 'random', a specific effect ID,
 * or null/undefined) into a concrete `RoleRevealEffectId | null`.
 *
 * - 'random' → deterministically resolved via `resolveRandomAnimation(roomCode + userId)`
 * - null/undefined → null
 * - specific effect ID → validated against canonical `ROLE_REVEAL_EFFECT_IDS`,
 *   invalid → null
 *
 * Resolved once at seat time (createSeatProfile) into the roster profile the server distributes.
 */

import {
  resolveRandomAnimation,
  ROLE_REVEAL_EFFECT_IDS,
  type RoleRevealEffectId,
} from '@game-judge/game-engine/product/rewards';

/** Canonical ID 集合（Set 查找，避免对元组类型做放宽断言）。 */
const REVEAL_EFFECT_ID_SET: ReadonlySet<string> = new Set(ROLE_REVEAL_EFFECT_IDS);

/** Type guard: narrows string to RoleRevealEffectId via canonical ID list. */
function isRevealEffectType(id: string): id is RoleRevealEffectId {
  return REVEAL_EFFECT_ID_SET.has(id);
}

export function resolveEquippedRevealEffect(
  equippedEffect: string | null | undefined,
  roomCode: string,
  userId: string,
): RoleRevealEffectId | null {
  if (equippedEffect === 'random') {
    const resolved = resolveRandomAnimation(roomCode + userId);
    return isRevealEffectType(resolved) ? resolved : null;
  }
  if (equippedEffect == null) return null;
  return isRevealEffectType(equippedEffect) ? equippedEffect : null;
}
