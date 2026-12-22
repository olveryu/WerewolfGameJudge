import { DEFAULT_STORY_RELAY_CONFIG } from '@game-judge/game-engine/games/storyrelay/public';

import { createStoryRelayRoomSummarySettings } from '../storyRelayRoomAdapter';

describe('createStoryRelayRoomSummarySettings', () => {
  it('includes every public lobby setting', () => {
    expect(createStoryRelayRoomSummarySettings(DEFAULT_STORY_RELAY_CONFIG)).toEqual([
      { label: '总棒数', value: '6 棒' },
      { label: '题目来源', value: '正常' },
      { label: '成人内容', value: '关' },
      { label: '写作时限', value: '90 秒' },
      { label: '过渡间隔', value: '3 秒' },
      { label: '每段停留', value: '5 秒' },
    ]);
  });

  it('hides the adult preference when there is no word bank', () => {
    const rows = createStoryRelayRoomSummarySettings({
      ...DEFAULT_STORY_RELAY_CONFIG,
      includesAdultWords: true,
      wordSource: 'free',
    });
    expect(rows).toContainEqual({ label: '题目来源', value: '自由出题' });
    expect(rows.map(({ label }) => label)).not.toContain('成人内容');
  });

  it('keeps unlimited values distinguishable from manual gallery paging', () => {
    expect(
      createStoryRelayRoomSummarySettings({
        ...DEFAULT_STORY_RELAY_CONFIG,
        writingDurationSeconds: null,
        galleryItemDurationSeconds: null,
      }),
    ).toEqual(
      expect.arrayContaining([
        { label: '写作时限', value: '不限时' },
        { label: '每段停留', value: '手动翻页' },
      ]),
    );
  });
});
