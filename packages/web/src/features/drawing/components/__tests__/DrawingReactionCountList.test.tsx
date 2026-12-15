import { render, screen } from '@testing-library/react';

import { DrawingReactionCountList } from '../DrawingReactionCountList';

describe('DrawingReactionCountList', () => {
  it('names every reaction type with its count, zeros included, in display order', () => {
    render(<DrawingReactionCountList counts={{ flower: 2, egg: 0, tomato: 1 }} look="icon" />);
    expect(screen.getAllByRole('img').map((item) => item.getAttribute('aria-label'))).toEqual([
      '鲜花 2',
      '鸡蛋 0',
      '番茄 1',
    ]);
  });

  it('shows each name and count as visible text in the labeled look', () => {
    const { container } = render(
      <DrawingReactionCountList counts={{ flower: 2, egg: 0, tomato: 1 }} look="labeled" />,
    );
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    expect(container.firstElementChild).toHaveAttribute('data-look', 'labeled');
    expect(container.textContent).toBe('鲜花2鸡蛋0番茄1');
  });
});
