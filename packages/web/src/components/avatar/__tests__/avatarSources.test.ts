/** The wolf-paw tints stay legible on every background an avatar is drawn on. */

import { describe, expect, it } from 'vitest';

import { colors } from '@/theme/colors';
import { colorDifference, contrast } from '@/theme/colorUtils';

import { resolveAvatarSource } from '../avatarSources';

const PALETTE_SIZE = 20;
/** WCAG 1.4.11: non-text graphics need 3:1 against adjacent colours. */
const GRAPHICS_CONTRAST = 3;
/**
 * The containers avatars sit in: cards and seats, page, hovered rows, light borders. Solid primary
 * surfaces (answer banner, champion banner) are not listed: they set `--avatar-fallback-backdrop`
 * to the surface colour, so the paw is drawn on `colors.surface` there too.
 */
const AVATAR_BACKGROUNDS = [
  colors.surface,
  colors.background,
  colors.surfaceHover,
  colors.borderLight,
];

/** Two tints closer than this read as one colour across a 12-player table. */
const DISTINCT_DELTA_E = 7.5;
/**
 * Near pairs the palette has always had; kept as they are (user ruling 2026-12-04, N-3). Any new
 * near pair fails the test.
 */
const KNOWN_NEAR_PAIRS = new Set(['#C0392B|#CB4335', '#7D3C98|#8E44AD', '#1A5276|#1F618D']);

function fallbackTints(): string[] {
  const tints = new Set<string>();
  for (let index = 0; index < 10_000 && tints.size < PALETTE_SIZE; index++) {
    const source = resolveAvatarSource(`user-${index}`, null);
    if (source.kind !== 'fallback') throw new Error('A user without an avatar must get the paw');
    tints.add(source.tint);
  }
  return [...tints];
}

describe('wolf-paw fallback tints', () => {
  it('reaches the whole palette', () => {
    expect(fallbackTints()).toHaveLength(PALETTE_SIZE);
  });

  it.each(AVATAR_BACKGROUNDS)('keeps 3:1 against %s', (background) => {
    const failing = fallbackTints().filter(
      (tint) => contrast(tint, background) < GRAPHICS_CONTRAST,
    );
    expect(failing).toEqual([]);
  });

  it('keeps every tint apart from the others, except the known near pairs', () => {
    const tints = fallbackTints().toSorted();
    const close = tints.flatMap((first, index) =>
      tints
        .slice(index + 1)
        .filter((second) => colorDifference(first, second) < DISTINCT_DELTA_E)
        .map((second) => `${first}|${second}`),
    );
    expect(close.toSorted()).toEqual([...KNOWN_NEAR_PAIRS].toSorted());
  });
});
