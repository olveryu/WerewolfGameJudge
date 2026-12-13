import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TESTIDS } from '@/testids';

import { GalleryAlbumHeading } from '../GalleryAlbumHeading';

describe('GalleryAlbumHeading', () => {
  it('names the album above the relay title, with no description line', () => {
    render(
      <GalleryAlbumHeading
        eyebrow="第 1 / 4 本画册"
        title="米粒的接龙"
        timer={{ label: '本条', remainingSeconds: 12, totalSeconds: null }}
      />,
    );
    expect(screen.getByTestId(TESTIDS.galleryAlbumEyebrow)).toHaveTextContent('第 1 / 4 本画册');
    expect(screen.getByRole('heading', { level: 2, name: '米粒的接龙' })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveAttribute('data-look', 'gallery');
    expect(document.querySelectorAll('.gallery-album-heading p')).toHaveLength(1);
  });

  it('draws no countdown without a timer and 不限时 for an untimed one', () => {
    const view = render(
      <GalleryAlbumHeading eyebrow="第 1 / 4 篇" title="可可开头的故事" timer={null} />,
    );
    expect(screen.queryByTestId(TESTIDS.roomStageTimer)).not.toBeInTheDocument();
    view.rerender(
      <GalleryAlbumHeading
        eyebrow="第 1 / 4 篇"
        title="可可开头的故事"
        timer={{ label: '本条', remainingSeconds: null, totalSeconds: null }}
      />,
    );
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveTextContent('不限时');
  });
});
