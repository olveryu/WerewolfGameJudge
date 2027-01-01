import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TESTIDS } from '@/testids';

import { GalleryAlbumHeading } from '../GalleryAlbumHeading';

describe('GalleryAlbumHeading', () => {
  const configuration = {
    gameType: 'pictionary',
    title: '画画接龙',
    playerCount: 4,
    settings: [{ icon: 'brush', label: '出题', value: '玩家出题' }],
  } as const;
  it('names the album above the relay title, with no description line', () => {
    render(
      <GalleryAlbumHeading
        configuration={configuration}
        eyebrow="第 1 / 4 本画册"
        title="米粒的接龙"
        timer={{ label: '本条', remainingSeconds: 12, totalSeconds: null }}
      />,
    );
    expect(screen.getByTestId(TESTIDS.galleryAlbumEyebrow)).toHaveTextContent('第 1 / 4 本画册');
    expect(screen.getByRole('heading', { level: 2, name: '米粒的接龙' })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveAttribute('data-look', 'gallery');
    expect(screen.getByRole('button', { name: '展开配置' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(document.querySelectorAll('.gallery-album-heading p')).toHaveLength(1);
  });

  it('draws no countdown without a timer and 不限时 for an untimed one', () => {
    const view = render(
      <GalleryAlbumHeading
        configuration={configuration}
        eyebrow="第 1 / 4 篇"
        title="可可开头的故事"
        timer={null}
      />,
    );
    expect(screen.queryByTestId(TESTIDS.roomStageTimer)).not.toBeInTheDocument();
    view.rerender(
      <GalleryAlbumHeading
        configuration={configuration}
        eyebrow="第 1 / 4 篇"
        title="可可开头的故事"
        timer={{ label: '本条', remainingSeconds: null, totalSeconds: null }}
      />,
    );
    expect(screen.getByTestId(TESTIDS.roomStageTimer)).toHaveTextContent('不限时');
  });
});
