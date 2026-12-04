import { contrast, flatten } from '@/test-utils/contrast';

import { colors, revealColors } from './colors';
import { withAlpha } from './colorUtils';

describe('shared color contrast', () => {
  it('keeps text and primary actions readable on shared surfaces', () => {
    for (const background of [colors.background, colors.surface]) {
      for (const foreground of [
        colors.text,
        colors.textSecondary,
        colors.textMuted,
        colors.primary,
      ]) {
        expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(colors.textInverse, colors.primary)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('switch boundary contrast', () => {
  it('draws every enabled switch state at 3:1 against both shared surfaces (WCAG 1.4.11)', () => {
    // Off: the field-border ring (`--field-border` is the muted text colour); on: the filled track.
    for (const background of [colors.background, colors.surface]) {
      for (const boundary of [colors.textMuted, colors.primary, colors.warning]) {
        expect(contrast(boundary, background)).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe('tinted chip text contrast', () => {
  it('reads at AA on its own 12% tint over both shared surfaces, locked hues unchanged', () => {
    expect(colors.villager).toBe('#1A9A4A');
    expect(colors.third).toBe('#B87D08');
    expect(colors.wolf).toBe('#C82828');
    expect(colors.god).toBe('#7B3FBF');
    for (const [text, hue] of [
      [colors.villagerText, colors.villager],
      [colors.thirdText, colors.third],
      [colors.wolfText, colors.wolf],
      [colors.godText, colors.god],
      [colors.warningText, colors.warning],
    ] as const) {
      for (const background of [colors.background, colors.surface]) {
        const chip = flatten(withAlpha(hue, 0.12), background);
        expect(contrast(text, chip)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('reads error text at AA on the 10% error tint the danger badge uses', () => {
    for (const background of [colors.background, colors.surface]) {
      const chip = flatten(withAlpha(colors.error, 0.1), background);
      expect(contrast(colors.errorText, chip)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('identity reveal palette contrast', () => {
  it('reads its text at AA and its trophy icon at 3:1 on the ink', () => {
    for (const text of [revealColors.paper, revealColors.muted, revealColors.warnText]) {
      expect(contrast(text, revealColors.ink)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(revealColors.winIcon, revealColors.ink)).toBeGreaterThanOrEqual(3);
    expect(contrast(revealColors.paper, colors.primary)).toBeGreaterThanOrEqual(4.5);
  });
});
