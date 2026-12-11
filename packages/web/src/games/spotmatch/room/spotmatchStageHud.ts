/**
 * The stage HUD's model: the viewer's remaining cards (「观战中」 for a spectator) and the roster
 * sheet by progress. The room screen and the UI gallery's stage-HUD page both read it.
 */
import type { RoomStageHudModel } from '@/features/room/model/RoomStage';

/** `remaining`: the viewer's cards left, null for a spectator. */
export function buildSpotmatchStageHud(
  remaining: number | null,
  seatCount: number,
): RoomStageHudModel {
  return {
    rosterPlacement: 'primary',
    chips: [
      {
        key: 'remaining',
        label: remaining === null ? '观战中' : `剩余 ${remaining} 张`,
        detail: null,
        tone: 'accent',
      },
    ],
    secondaryChips: [],
    timer: null,
    roster: {
      chipLabel: `名单 ${seatCount} 人`,
      title: '本局玩家',
      sections: {
        kind: 'progress',
        groupTitles: { acting: '出牌', pending: '找相同', done: '已出完' },
        actingSeat: null,
      },
      pendingLabel: '找相同',
      isUrgent: false,
    },
  };
}
