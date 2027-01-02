import { DEFAULT_DRAWBLUFF_CONFIG } from '@game-judge/game-engine/games/drawbluff/public';

import { createDrawbluffRoomSummarySettings } from '../drawbluffRoomAdapter';

it('includes the per-player drawing rounds and the adult-words switch', () => {
  expect(createDrawbluffRoomSummarySettings(DEFAULT_DRAWBLUFF_CONFIG)).toMatchObject([
    { icon: 'brush', label: '每人作画轮数', value: '1 轮' },
    { icon: 'sand', label: '作画限时', value: '不限时' },
    { icon: 'sand', label: '编答案限时', value: '不限时' },
    { icon: 'sand', label: '投票限时', value: '不限时' },
    { icon: 'moon', label: '成人内容', value: '关' },
  ]);
});
