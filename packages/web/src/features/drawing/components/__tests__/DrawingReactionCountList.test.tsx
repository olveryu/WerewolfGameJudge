import { render, screen, within } from '@testing-library/react';

import { DrawingReactionCountList, DrawingReactionSummary } from '../DrawingReactionCountList';

describe('DrawingReactionCountList', () => {
  it('keeps picture totals separate from individual receipts, even for repeated names', () => {
    const counts = { flower: 3, egg: 0, tomato: 2 };
    const { rerender } = render(<DrawingReactionSummary kind="pictures" counts={counts} />);
    expect(screen.getByRole('heading', { name: '画作互动' })).toBeInTheDocument();
    expect(screen.queryByRole('term')).toBeNull();
    expect(screen.getByText('鲜花')).toHaveTextContent('鲜花3');
    rerender(
      <DrawingReactionSummary
        kind="drawers"
        rows={[
          { seat: 2, displayName: '小雨', received: { flower: 1, egg: 0, tomato: 2 } },
          { seat: 0, displayName: '小雨', received: { flower: 2, egg: 0, tomato: 0 } },
        ]}
      />,
    );
    expect(screen.getByRole('heading', { name: '画手收到的互动' })).toBeInTheDocument();
    const drawers = screen.getAllByRole('definition');
    expect(drawers).toHaveLength(2);
    expect(within(drawers[0]!).getByRole('img', { name: '鲜花 1' })).toBeInTheDocument();
    expect(within(drawers[1]!).getByRole('img', { name: '番茄 0' })).toBeInTheDocument();
  });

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
