import { describe, expect, it } from 'vitest';

import { countUnopenedPacks } from '../unopenedPacks';

describe('countUnopenedPacks', () => {
  it('counts normal and golden packs together', () => {
    expect(countUnopenedPacks({ normalPacks: 3, goldenPacks: 2 })).toBe(5);
    expect(countUnopenedPacks({ normalPacks: 0, goldenPacks: 0 })).toBe(0);
  });
});
