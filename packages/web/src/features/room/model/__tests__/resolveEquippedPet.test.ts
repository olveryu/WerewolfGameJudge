/**
 * Contract tests for resolveEquippedPet.
 *
 * Verifies:
 * - 'random' resolves deterministically via roomCode + userId
 * - null/undefined → null (no animation)
 * - Valid effect IDs pass through
 * - Invalid IDs → null (fail-safe, no silent wrong animation)
 * - All canonical PET_IDS are accepted
 */

import { PET_IDS } from '@game-judge/game-engine/product/rewards';

import { resolveEquippedPet } from '../resolveEquippedPet';

describe('resolveEquippedPet', () => {
  it('returns null for null/undefined equipped effect', () => {
    expect(resolveEquippedPet(null, 'ROOM1', 'user1')).toBeNull();
    expect(resolveEquippedPet(undefined, 'ROOM1', 'user1')).toBeNull();
  });

  it('resolves "random" deterministically from roomCode + userId', () => {
    const first = resolveEquippedPet('random', 'ROOM1', 'user1');
    const second = resolveEquippedPet('random', 'ROOM1', 'user1');
    expect(first).toBe(second);
    expect(first).not.toBeNull();
    // Different user → potentially different result, but still valid
    const other = resolveEquippedPet('random', 'ROOM1', 'user2');
    expect(other === null || (PET_IDS as readonly string[]).includes(other)).toBe(true);
  });

  it('passes through valid effect IDs', () => {
    expect(resolveEquippedPet('tarot', 'ROOM1', 'user1')).toBe('tarot');
    expect(resolveEquippedPet('scratch', 'ROOM1', 'user1')).toBe('scratch');
  });

  it('returns null for invalid effect IDs (fail-safe)', () => {
    expect(resolveEquippedPet('nonexistent', 'ROOM1', 'user1')).toBeNull();
    expect(resolveEquippedPet('', 'ROOM1', 'user1')).toBeNull();
  });

  it('accepts all canonical PET_IDS', () => {
    for (const id of PET_IDS) {
      expect(resolveEquippedPet(id, 'ROOM1', 'user1')).toBe(id);
    }
  });
});
