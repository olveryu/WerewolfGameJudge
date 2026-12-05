/**
 * Shared resolver for a player's equipped seat pet (stored as `equippedEffect`; the stored
 * column and reward type keep their reveal-effect names, the values are pet ids).
 *
 * Converts `user.equippedEffect` (which can be 'random', a specific pet ID,
 * or null/undefined) into a concrete `PetId | null`.
 *
 * - 'random' → deterministically resolved via `resolveRandomPet(roomCode + userId)`
 * - null/undefined → null
 * - specific pet ID → validated against canonical `PET_IDS`,
 *   invalid → null
 *
 * Resolved once at seat time (createSeatProfile) into the roster profile the server distributes.
 */

import { PET_IDS, type PetId, resolveRandomPet } from '@game-judge/game-engine/product/rewards';

/** Canonical ID 集合（Set 查找，避免对元组类型做放宽断言）。 */
const PET_ID_SET: ReadonlySet<string> = new Set(PET_IDS);

/** Type guard: narrows string to PetId via canonical ID list. */
function isPetId(id: string): id is PetId {
  return PET_ID_SET.has(id);
}

export function resolveEquippedPet(
  equippedEffect: string | null | undefined,
  roomCode: string,
  userId: string,
): PetId | null {
  if (equippedEffect === 'random') {
    const resolved = resolveRandomPet(roomCode + userId);
    return isPetId(resolved) ? resolved : null;
  }
  if (equippedEffect == null) return null;
  return isPetId(equippedEffect) ? equippedEffect : null;
}
