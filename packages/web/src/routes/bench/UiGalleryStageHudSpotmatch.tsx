/**
 * Spot-match's stage-HUD gallery page (`/__bench/ui/stage-hud/spotmatch?feedback=<kind>`,
 * UiGalleryStageHud): the board's feedback in the HUD's context slot, idle, after a match, after a
 * wrong pick, or (`longest`) a match by the longest name a player can have.
 */
import { useSearchParams } from 'react-router';

import {
  type SpotmatchBoardFeedback,
  SpotmatchFeedbackPanel,
} from '@/games/spotmatch/room/SpotmatchFeedback';
import { buildSpotmatchStageHud } from '@/games/spotmatch/room/spotmatchStageHud';

import { GALLERY_STAGE_SEAT_COUNT, UiGalleryStageHud } from './UiGalleryStageHud';

/** The longest display name a player can set (30 characters, the account schema's limit). */
const LONGEST_NAME = '张三丰'.repeat(10);

/** Fixed feedback in the room's wording (SpotmatchRoomScreen's `feedback`), one per state. */
const FEEDBACK = {
  idle: { kind: 'idle', title: '找到同一个图案', detail: '桌面和手牌都能点', until: 0 },
  success: {
    kind: 'success',
    title: { playerName: '玩家2' },
    detail: '全桌暂停 · 3 秒后继续',
    until: 1,
  },
  wrong: {
    kind: 'wrong',
    title: '误点了，锁定 1 秒',
    detail: '只锁定你的操作，稍后再试',
    until: 2,
  },
  longest: {
    kind: 'success',
    title: { playerName: LONGEST_NAME },
    detail: '全桌暂停 · 3 秒后继续',
    until: 3,
  },
} as const satisfies Record<string, SpotmatchBoardFeedback>;

const FEEDBACK_BY_NAME: ReadonlyMap<string, SpotmatchBoardFeedback> = new Map(
  Object.entries(FEEDBACK),
);

function selectFeedback(value: string | null): SpotmatchBoardFeedback {
  if (value === null) return FEEDBACK.idle;
  const feedback = FEEDBACK_BY_NAME.get(value);
  if (feedback === undefined) {
    throw new Error(`[FAIL-FAST] Unknown spot-match gallery feedback: ${value}`);
  }
  return feedback;
}

export function UiGalleryStageHudSpotmatch() {
  const [searchParams] = useSearchParams();
  const feedback = selectFeedback(searchParams.get('feedback'));
  return (
    <UiGalleryStageHud
      gameType="spotmatch"
      hud={buildSpotmatchStageHud(12, GALLERY_STAGE_SEAT_COUNT)}
    >
      {(renderHud) => (
        <div className="ui-gallery-stage-hud-spotmatch">
          <SpotmatchFeedbackPanel feedback={feedback} hud={renderHud} />
        </div>
      )}
    </UiGalleryStageHud>
  );
}
