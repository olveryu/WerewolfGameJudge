import { DEFAULT_STORY_RELAY_CONFIG } from '@game-judge/game-engine/games/storyrelay/public';

import { createStoryRelayRoomSummarySettings } from '../storyRelayRoomAdapter';

describe('createStoryRelayRoomSummarySettings', () => {
  it('includes every public lobby setting', () => {
    expect(createStoryRelayRoomSummarySettings(DEFAULT_STORY_RELAY_CONFIG)).toEqual([
      { label: '总棒数', value: '6 棒' },
      { label: '过渡间隔', value: '3 秒' },
      { label: '每段停留', value: '5 秒' },
    ]);
  });

  it('labels manual gallery paging', () => {
    expect(
      createStoryRelayRoomSummarySettings({
        ...DEFAULT_STORY_RELAY_CONFIG,
        galleryItemDurationSeconds: null,
      }),
    ).toEqual(expect.arrayContaining([{ label: '每段停留', value: '手动翻页' }]));
  });
});
