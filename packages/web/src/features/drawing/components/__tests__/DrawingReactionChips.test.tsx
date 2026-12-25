import { render, screen, within } from '@testing-library/react';

import { DRAWING_REACTION_TYPES } from '../../model/drawingReactions';
import { DrawingReactionChips, type DrawingReactionChoice } from '../DrawingReactionChips';

function choices(sent: 'flower' | 'egg' | 'tomato' | null): DrawingReactionChoice[] {
  return DRAWING_REACTION_TYPES.map((kind) => ({
    kind,
    selected: sent === kind,
    press: { onClick: () => {}, disabled: sent !== null },
  }));
}

describe('DrawingReactionChips', () => {
  it('compact: keeps all three paintings and their captions after a gift is sent', () => {
    render(<DrawingReactionChips choices={choices('flower')} size="compact" />);

    const chips = within(screen.getByRole('group', { name: '本轮互动' })).getAllByRole('button');
    const gifts = chips.map((chip) => within(chip).getByAltText(''));
    expect(new Set(gifts.map((gift) => gift.getAttribute('src'))).size).toBe(3);
    expect(chips.map((chip) => chip.textContent)).toEqual(['鲜花', '鸡蛋', '番茄']);
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      '送鲜花',
      '送鸡蛋',
      '送番茄',
    ]);
    expect(chips.every((chip) => chip.getAttribute('data-size') === 'sm')).toBe(true);
    expect(chips.map((chip) => chip.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(chips.every((chip) => chip.hasAttribute('disabled'))).toBe(true);
  });

  it('regular: shows icon plus gift on full-height chips, named 送X; sending only presses it', () => {
    render(<DrawingReactionChips choices={choices('egg')} size="regular" />);

    const chips = within(screen.getByRole('group', { name: '本轮互动' })).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual(['鲜花', '鸡蛋', '番茄']);
    const gifts = chips.map((chip) => within(chip).getByAltText(''));
    expect(new Set(gifts.map((gift) => gift.getAttribute('src'))).size).toBe(3);
    for (const gift of gifts) {
      expect(gift).toHaveAttribute('aria-hidden', 'true');
      expect(gift).toHaveAttribute('src', expect.stringMatching(/\.webp/));
    }
    expect(chips[1]).toHaveAttribute('aria-pressed', 'true');
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      '送鲜花',
      '送鸡蛋',
      '送番茄',
    ]);
    expect(chips.every((chip) => !chip.hasAttribute('data-size'))).toBe(true);
    expect(chips.map((chip) => chip.getAttribute('data-hue'))).toEqual([
      'success',
      'warning',
      'error',
    ]);
    expect(chips.every((chip) => chip.hasAttribute('disabled'))).toBe(true);
  });

  it('fails fast unless it gets one choice per reaction type', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(<DrawingReactionChips choices={choices(null).slice(0, 2)} size="regular" />),
    ).toThrow('[FAIL-FAST] DrawingReactionChips: need 3 choices, got 2');
  });
});
