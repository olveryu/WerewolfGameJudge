import { DEFAULT_PICTIONARY_CONFIG } from '@game-judge/game-engine/games/pictionary/public';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { PictionaryRoomSummary } from '../PictionaryRoomSummary';

describe('PictionaryRoomSummary', () => {
  it('collapses the public configuration', async () => {
    const user = userEvent.setup();
    render(
      <PictionaryRoomSummary
        config={{
          ...DEFAULT_PICTIONARY_CONFIG,
          numberOfPlayers: 8,
          stageLimitSeconds: 60,
        }}
      />,
    );
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      '总棒数',
      '题目来源',
      '成人内容',
      '每棒限时',
      '每棒间隔',
      '揭晓停留',
    ]);
    expect(screen.getAllByRole('definition').map((definition) => definition.textContent)).toEqual([
      '8 棒',
      '正常',
      '关',
      '60 秒',
      '5 秒',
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
