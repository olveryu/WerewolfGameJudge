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
  it('compact: names only the gift on screen and 送X/已送X to a screen reader', () => {
    render(<DrawingReactionChips choices={choices('flower')} size="compact" />);

    const chips = within(screen.getByRole('group', { name: '本轮互动' })).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual(['鲜花', '鸡蛋', '番茄']);
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      '已送鲜花',
      '送鸡蛋',
      '送番茄',
    ]);
    expect(chips.every((chip) => chip.getAttribute('data-size') === 'sm')).toBe(true);
    expect(chips[0]).toHaveAttribute('aria-pressed', 'true');
  });

  it('regular: shows 送X/已送X as the visible label on full-height chips', () => {
    render(<DrawingReactionChips choices={choices('egg')} size="regular" />);

    const chips = within(screen.getByRole('group', { name: '本轮互动' })).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual(['送鲜花', '已送鸡蛋', '送番茄']);
    expect(chips.every((chip) => !chip.hasAttribute('aria-label'))).toBe(true);
    expect(chips.every((chip) => !chip.hasAttribute('data-size'))).toBe(true);
    expect(chips.every((chip) => chip.hasAttribute('disabled'))).toBe(true);
  });

  it('fails fast unless it gets one choice per reaction type', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(<DrawingReactionChips choices={choices(null).slice(0, 2)} size="regular" />),
    ).toThrow('[FAIL-FAST] DrawingReactionChips: need 3 choices, got 2');
  });
});
