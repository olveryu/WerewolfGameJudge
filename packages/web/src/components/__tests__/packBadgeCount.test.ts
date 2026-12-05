import { describe, expect, it } from 'vitest';

import { PACK_BADGE_MAX, packBadgeText } from '../packBadgeCount';

describe('packBadgeText', () => {
  it('shows no badge without packs', () => {
    expect(packBadgeText(0)).toBeNull();
    expect(packBadgeText(-1)).toBeNull();
  });

  it('shows the count up to the cap, and 99+ above it', () => {
    expect(packBadgeText(1)).toBe('1');
    expect(packBadgeText(PACK_BADGE_MAX)).toBe('99');
    expect(packBadgeText(PACK_BADGE_MAX + 1)).toBe('99+');
  });
});
