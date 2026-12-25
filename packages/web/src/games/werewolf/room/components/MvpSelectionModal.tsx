/**
 * MVP selection view; reports the selection without dispatching room commands. Always rendered:
 * open while there is a selection, and it leaves showing the candidates it showed.
 */
import './EndPickIntro.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import golden from '@/assets/journal/golden.webp';
import medal from '@/assets/journal/medal.webp';
import { InkWash } from '@/components/InkWash';
import { useOverlayContent } from '@/components/useOverlayContent';
import { RoomPlayerPickDialog } from '@/features/room/components/RoomPlayerPickList';
import type { MvpSelection } from '@/games/werewolf/room/hooks/useWerewolfHostFlow';
import { TESTIDS } from '@/testids';

export function MvpSelectionModal({
  selection,
  onClose,
}: {
  readonly selection: MvpSelection | null;
  readonly onClose: () => void;
}) {
  const shown = useOverlayContent(selection);
  if (shown.content === null) return null;
  const { participants, goldenPacks, selectKey } = shown.content;
  const userIdBySeat = new Map(
    participants.map((participant) => [participant.seat, participant.userId]),
  );
  return (
    <RoomPlayerPickDialog
      compactRows
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title="本局 MVP"
      mode={{ kind: 'single' }}
      initialSelection={[]}
      players={participants.map((participant) => ({
        seat: participant.seat,
        displayName: participant.displayName,
        portrait: {
          occupant: { kind: 'human', userId: participant.userId },
          avatarUrl: participant.avatarUrl ?? undefined,
        },
        label:
          participant.displayName === ''
            ? formatSeat(participant.seat)
            : `${formatSeat(participant.seat)} ${participant.displayName}`,
        tag: participant.hasLeft ? '已离房' : null,
        isPreselected: false,
        disabledReason: null,
      }))}
      intro={
        <div className="end-pick-intro mvp-reward">
          <InkWash src={goldenPacks === 0 ? medal : golden} />
          <div className="mvp-reward-info">
            <span className="mvp-reward-label">
              {goldenPacks === 0 ? '本局仅评选，不发奖励' : `${goldenPacks} 个黄金卡包`}
            </span>
            <span className="mvp-reward-detail">
              开局 {participants.length} 名真人{goldenPacks > 0 && ' · 仅注册账号可领奖'}
            </span>
          </div>
        </div>
      }
      footerNote="请在整局结束后确认，本局仅可评选一次，确认后不可更改。"
      closeLabel="关闭 MVP 评选"
      cancelLabel="暂不评选"
      confirmLabel="确认 MVP"
      confirmKey={(seats) => {
        // The confirm key is disabled until exactly one offered participant is picked.
        const [seat] = seats;
        const userId = seats.length === 1 && seat !== undefined ? userIdBySeat.get(seat) : null;
        return selectKey(userId ?? null);
      }}
      onClose={onClose}
      testIds={{
        modal: TESTIDS.mvpSelectionModal,
        row: TESTIDS.mvpSelectionCandidate,
      }}
    />
  );
}
