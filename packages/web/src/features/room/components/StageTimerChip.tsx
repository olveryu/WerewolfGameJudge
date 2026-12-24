/** The one phase countdown of a room stage (the information bar's and the gallery heading's). */

import './StageTimerChip.css';

import { formatCountdownSeconds } from '@/features/room/model/formatCountdown';
import {
  ROOM_STAGE_URGENT_SECONDS,
  type RoomStageTimerModel,
} from '@/features/room/model/RoomStage';
import { TESTIDS } from '@/testids';
import IconSyncOutline from '~icons/ion/sync-outline';
import IconTimeOutline from '~icons/ion/time-outline';

/** What the countdown shows and says: 不限时 untimed, 切换中 once the deadline passed. */
function describeCountdown(remainingSeconds: number | null): {
  readonly shown: string;
  readonly spoken: string;
} {
  if (remainingSeconds === null) return { shown: '不限时', spoken: '不限时' };
  // The deadline passed and the server has not advanced the phase yet.
  if (remainingSeconds === 0) return { shown: '切换中', spoken: '切换中' };
  return { shown: formatCountdownSeconds(remainingSeconds), spoken: `剩余 ${remainingSeconds} 秒` };
}

/**
 * The one phase countdown: 不限时 when untimed, 切换中 at 0. Where it sits decides only its look:
 * the information bar's inline text (`hud`, one size down in the bar's two-row form
 * `hud-expanded`), whose final seconds turn red, or the gallery heading's timer, whose final seconds
 * stay calm. A `timer` role read on demand, never announced each second.
 */
export function StageTimerChip({
  timer,
  look,
}: {
  readonly timer: RoomStageTimerModel;
  readonly look: 'hud' | 'hud-expanded' | 'gallery';
}) {
  const remaining = timer.remainingSeconds;
  const isUrgent = remaining !== null && remaining <= ROOM_STAGE_URGENT_SECONDS;
  const { shown, spoken } = describeCountdown(remaining);
  return (
    <span
      className="stage-timer"
      data-look={look}
      data-urgent={isUrgent || undefined}
      role="timer"
      aria-label={`${timer.label}${spoken}`}
      data-testid={TESTIDS.roomStageTimer}
    >
      {remaining === 0 ? <IconSyncOutline aria-hidden /> : <IconTimeOutline aria-hidden />}
      <span aria-hidden>{shown}</span>
    </span>
  );
}
