/** Elimination confirmation; accepts only public player identity and reports intent. */
import './UndercoverRevealModal.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import { Avatar } from '@/components/avatar/Avatar';
import { Button } from '@/components/Button';
import { DecisionDialog } from '@/components/DecisionDialog';
import { getRoomOccupantAvatarSeed } from '@/features/room/model/RoomOccupant';
import type { RoomSeatPlayer } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';
import IconPersonRemoveOutline from '~icons/ion/person-remove-outline';

const AVATAR_SIZE = 56;

interface UndercoverRevealModalProps {
  readonly seat: number;
  readonly player: RoomSeatPlayer;
  readonly isSubmitting: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}

/** Keep confirmation adjacent to the selected player without revealing hidden game information. */
export function UndercoverRevealModal({
  seat,
  player,
  isSubmitting,
  onClose,
  onConfirm,
}: UndercoverRevealModalProps) {
  return (
    <DecisionDialog
      open
      title={`让${formatSeat(seat)}出局？`}
      testId={TESTIDS.undercoverRevealModal}
      onClose={onClose}
      actions={{
        kind: 'buttons',
        node: (
          <div className="decision-dialog-actions">
            <Button
              variant="secondary"
              size="lg"
              onClick={onClose}
              disabled={isSubmitting}
              data-testid={TESTIDS.undercoverRevealCancel}
            >
              取消
            </Button>
            <Button
              variant="danger"
              size="lg"
              onClick={onConfirm}
              loading={isSubmitting}
              data-testid={TESTIDS.undercoverReveal}
            >
              <IconPersonRemoveOutline aria-hidden />
              确认出局
            </Button>
          </div>
        ),
      }}
    >
      <div className="undercover-reveal-identity">
        <Avatar
          userId={getRoomOccupantAvatarSeed(player.occupant)}
          avatarUrl={player.avatarUrl ?? null}
          size={AVATAR_SIZE}
        />
        <div className="undercover-reveal-name">
          <p className="undercover-reveal-seat" data-testid={TESTIDS.undercoverRevealSeat}>
            {seat + 1} 号
          </p>
          <p className="undercover-reveal-player" data-testid={TESTIDS.undercoverRevealPlayer}>
            {player.displayName}
          </p>
        </div>
      </div>
      <p className="undercover-reveal-warning">
        确认后将揭晓身份，该玩家立即出局。此操作不可撤销。
      </p>
    </DecisionDialog>
  );
}
