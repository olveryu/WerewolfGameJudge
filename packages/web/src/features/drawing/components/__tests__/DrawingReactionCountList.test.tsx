import { render, screen } from '@testing-library/react';

import { drawingReceipts } from '../../model/drawingReactions';
import { DrawingReactionCountList, DrawingReactionSummary } from '../DrawingReactionCountList';

describe('DrawingReactionCountList', () => {
  it('adds every picture once to the global total and only to its artist', () => {
    const { total, byArtist } = drawingReceipts([
      { artistSeat: 2, reactions: { 0: 'flower', 1: 'tomato' } },
      { artistSeat: 0, reactions: { 1: 'flower', 2: 'flower' } },
      { artistSeat: 2, reactions: { 1: 'tomato' } },
    ]);
    expect(byArtist.get(2)).toEqual({ flower: 1, egg: 0, tomato: 2 });
    expect(byArtist.get(0)).toEqual({ flower: 2, egg: 0, tomato: 0 });
    expect(total).toEqual({ flower: 3, egg: 0, tomato: 2 });
    render(<DrawingReactionSummary counts={total} />);
    expect(screen.getByRole('heading', { name: '全局互动' })).toBeInTheDocument();
    expect(screen.queryByRole('term')).toBeNull();
    expect(screen.getByText('鲜花')).toHaveTextContent('鲜花3');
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
