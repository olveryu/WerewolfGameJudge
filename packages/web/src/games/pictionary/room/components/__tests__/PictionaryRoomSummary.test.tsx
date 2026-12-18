import { DEFAULT_PICTIONARY_CONFIG } from '@game-judge/game-engine/games/pictionary/public';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { PictionaryRoomSummary } from '../PictionaryRoomSummary';

describe('PictionaryRoomSummary', () => {
  // Answering is untimed (every step waits for everyone, then a 5 s countdown): no time limit
  // is configurable, so the summary lists none.
  it.each([
    { duration: 3, expected: '3 秒' },
    { duration: 10, expected: '10 秒' },
  ] as const)('collapses the $expected configuration', async ({ duration, expected }) => {
    const user = userEvent.setup();
    render(
      <PictionaryRoomSummary
        config={{
          ...DEFAULT_PICTIONARY_CONFIG,
          numberOfPlayers: 8,
          transitionDurationSeconds: duration,
        }}
      />,
    );
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      '总棒数',
      '每棒间隔',
      '揭晓停留',
    ]);
    expect(screen.getAllByRole('definition').map((definition) => definition.textContent)).toEqual([
      '8 棒',
      expected,
      '5 秒',
    ]);
    await user.click(screen.getByRole('button', { name: '收起配置' }));
    expect(screen.queryByRole('definition')).not.toBeInTheDocument();
  });

  it('labels an unlimited gallery as manual paging', () => {
    render(
      <PictionaryRoomSummary
        config={{
          ...DEFAULT_PICTIONARY_CONFIG,
          galleryItemDurationSeconds: null,
        }}
      />,
    );

    expect(screen.getByText('揭晓停留').nextElementSibling).toHaveTextContent('手动翻页');
  });
});
