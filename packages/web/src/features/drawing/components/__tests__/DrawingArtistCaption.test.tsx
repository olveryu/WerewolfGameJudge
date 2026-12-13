import { render, screen } from '@testing-library/react';

import { DrawingArtistCaption } from '../DrawingArtistCaption';

describe('DrawingArtistCaption', () => {
  it('names the artist with the suffix and renders the trailing slot only when given', () => {
    const { container, rerender } = render(
      <DrawingArtistCaption
        seat={2}
        displayName="小雨"
        suffix="的画"
        trailing={<span>chips</span>}
      />,
    );
    expect(screen.getByText('小雨')).toHaveClass('drawing-artist-caption-name');
    expect(screen.getByText('的画')).toHaveClass('drawing-artist-caption-suffix');
    expect(screen.getByText('chips').parentElement).toHaveClass('drawing-artist-caption-trailing');
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    rerender(<DrawingArtistCaption seat={2} displayName="小雨" suffix="的画" trailing={null} />);
    expect(container.querySelector('.drawing-artist-caption-trailing')).toBeNull();
  });
});
