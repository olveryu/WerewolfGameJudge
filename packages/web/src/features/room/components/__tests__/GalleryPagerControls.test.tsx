import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TESTIDS } from '@/testids';

import { GalleryPagerControls } from '../RoomControls';

const renderPager = (showPosition: boolean) =>
  render(
    <GalleryPagerControls
      current={1}
      total={4}
      prevLabel="上一篇"
      nextLabel="下一篇"
      onPrev={vi.fn()}
      onNext={vi.fn()}
      testIdScope="pager"
      showPosition={showPosition}
    />,
  );

describe('GalleryPagerControls', () => {
  it('draws the page position when asked', () => {
    renderPager(true);
    expect(screen.getByTestId(TESTIDS.galleryPagerPosition('pager'))).toHaveTextContent('2 / 4');
  });

  it('leaves the position out where the heading already names the page', () => {
    renderPager(false);
    expect(screen.queryByTestId(TESTIDS.galleryPagerPosition('pager'))).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一篇' })).toBeInTheDocument();
  });
});
