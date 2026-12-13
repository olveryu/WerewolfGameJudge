import { render, screen } from '@testing-library/react';

import { DrawingReactionCountList } from '../DrawingReactionCountList';

describe('DrawingReactionCountList', () => {
  it('names every reaction type with its count, zeros included, in display order', () => {
    render(<DrawingReactionCountList counts={{ flower: 2, egg: 0, tomato: 1 }} />);
    expect(screen.getAllByRole('img').map((item) => item.getAttribute('aria-label'))).toEqual([
      '鲜花 2',
      '鸡蛋 0',
      '番茄 1',
    ]);
  });
});
