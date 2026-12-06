/**
 * MVP selection view; reports the selection without dispatching room commands. Always rendered:
 * open while there is a selection, and it leaves showing the candidates it showed.
 */
import './MvpSelectionModal.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import { useOverlayContent } from '@/components/useOverlayContent';
import { RoomPlayerPickDialog } from '@/features/room/components/RoomPlayerPickList';
import type { MvpSelection } from '@/games/werewolf/room/hooks/useWerewolfHostFlow';
import { TESTIDS } from '@/testids';

export function MvpSelectionModal({
  selection,
  isSubmitting,
  onClose,
}: {
  readonly selection: MvpSelection | null;
  readonly isSubmitting: boolean;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(selection);
  if (shown.content === null) return null;
  const { participants, goldenPacks, onSelect } = shown.content;
  const userIdBySeat = new Map(
    participants.map((participant) => [participant.seat, participant.userId]),
  );
  return (
    <RoomPlayerPickDialog
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title="本局 MVP"
      titleIcon={{ name: 'trophy-outline', tone: 'warning' }}
      mode={{ kind: 'single' }}
      initialSelection={[]}
      players={participants.map((participant) => ({
        seat: participant.seat,
        label:
          participant.displayName === ''
            ? formatSeat(participant.seat)
            : `${formatSeat(participant.seat)} ${participant.displayName}`,
        tag: participant.hasLeft ? '已离房' : null,
        isPreselected: false,
        disabledReason: null,
      }))}
      isSubmitting={isSubmitting}
      intro={
        <div className="mvp-reward">
          <span className="mvp-reward-value">{goldenPacks}</span>
          <div className="mvp-reward-info">
            <span className="mvp-reward-label">个黄金卡包</span>
            <span className="mvp-reward-detail">
              开局 {participants.length} 名真人 · 仅注册账号可领奖
            </span>
            {goldenPacks === 0 && (
              <span className="mvp-reward-detail">不足 6 名真人，本局仅评选，不发奖励</span>
            )}
          </div>
        </div>
      }
      footerNote="请在整局结束后确认，本局仅可评选一次，确认后不可更改。"
      closeLabel="关闭 MVP 评选"
      cancelLabel="暂不评选"
      confirmLabel="确认 MVP"
      onConfirm={(seats) => {
        const [seat] = seats;
        const userId =
          seats.length === 1 && seat !== undefined ? userIdBySeat.get(seat) : undefined;
        if (userId === undefined) {
          throw new Error('[FAIL-FAST] MVP confirm needs exactly one offered participant');
        }
        return onSelect(userId);
      }}
      onClose={onClose}
      testIds={{
        modal: TESTIDS.mvpSelectionModal,
        row: TESTIDS.mvpSelectionCandidate,
      }}
    />
  );
}
