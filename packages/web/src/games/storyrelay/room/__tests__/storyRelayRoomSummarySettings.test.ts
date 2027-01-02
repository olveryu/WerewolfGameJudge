import { DEFAULT_STORY_RELAY_CONFIG } from '@game-judge/game-engine/games/storyrelay/public';

import { createStoryRelayRoomSummarySettings } from '../storyRelayRoomAdapter';

describe('createStoryRelayRoomSummarySettings', () => {
  it('includes every public lobby setting', () => {
    expect(createStoryRelayRoomSummarySettings(DEFAULT_STORY_RELAY_CONFIG)).toMatchObject([
      { label: '总棒数', value: '6 棒' },
      { label: '题目来源', value: '正常' },
      { label: '成人内容', value: '关' },
      { label: '每棒限时', value: '不限时' },
      { label: '每棒间隔', value: '3 秒' },
      { label: '揭晓后停留', value: '5 秒' },
    ]);
  });

  it('hides the adult preference when there is no word bank', () => {
    const rows = createStoryRelayRoomSummarySettings({
      ...DEFAULT_STORY_RELAY_CONFIG,
      includesAdultWords: true,
      wordSource: 'free',
    });
    expect(rows).toContainEqual({ icon: 'quill', label: '题目来源', value: '自由出题' });
    expect(rows.map(({ label }) => label)).not.toContain('成人内容');
  });

  it('shows the selected story hold in seconds', () => {
    expect(
      createStoryRelayRoomSummarySettings({
        ...DEFAULT_STORY_RELAY_CONFIG,
        galleryItemDurationSeconds: 7,
      }),
    ).toContainEqual({
      icon: 'scroll',
      label: '揭晓后停留',
      value: '7 秒',
      quantity: { amount: 7, unit: '秒', prefix: '' },
    });
  });
});
