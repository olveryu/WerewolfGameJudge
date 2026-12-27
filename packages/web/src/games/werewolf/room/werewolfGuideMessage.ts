/**
 * Werewolf phase guide message: the phase hints whose single home is
 * the status-bar message. Host ACTION guidance lives on the host
 * console, not here; the host's viewing-phase wait is read from the
 * same progress as the begin gate. Personal viewing spans Assigned and Ready.
 * Ended has no guide line
 * at all.
 * Pure over the projected view model so the guidance matrix test can
 * hold every (status × viewer) cell true without rendering the room hook.
 */
import { GameStatus, type WerewolfViewModel } from '@game-judge/game-engine/games/werewolf/public';

import {
  buildOwnViewingMessage,
  buildViewingHostWaitMessage,
  type ViewingProgress,
} from '@/features/room/model/hostManagementActions';
import {
  buildSpecialViewMessage,
  VIEW_IDENTITY_LABEL,
} from '@/features/room/model/RoomPlayerActions';

import { WEREWOLF_VIEWED_NOUN } from './createWerewolfHostManagement';

export function buildWerewolfGuideMessage(input: {
  readonly isHost: boolean;
  readonly roomStatus: GameStatus;
  readonly effectiveSeat: number | null;
  readonly controlledSeat?: number | null;
  readonly isPlagueMode?: boolean;
  readonly viewModel: Pick<WerewolfViewModel, 'viewedSeats'>;
  /** The begin gate's own viewing progress (deriveWerewolfSeatCounts). */
  readonly viewingProgress: ViewingProgress;
}): string | null {
  const { isHost, roomStatus, effectiveSeat, viewModel } = input;
  if (
    (roomStatus === GameStatus.Assigned || roomStatus === GameStatus.Ready) &&
    effectiveSeat !== null &&
    input.controlledSeat == null &&
    !(isHost && input.isPlagueMode)
  ) {
    return buildOwnViewingMessage(input.viewingProgress, {
      isHost,
      hasViewed: viewModel.viewedSeats.includes(effectiveSeat),
    });
  }
  if (
    roomStatus === GameStatus.Assigned &&
    effectiveSeat !== null &&
    !viewModel.viewedSeats.includes(effectiveSeat)
  ) {
    return buildSpecialViewMessage(VIEW_IDENTITY_LABEL);
  }

  if (isHost) {
    if (roomStatus !== GameStatus.Assigned) return null;
    return buildViewingHostWaitMessage(input.viewingProgress, WEREWOLF_VIEWED_NOUN);
  }

  switch (roomStatus) {
    case GameStatus.Unseated:
    case GameStatus.Seated:
      return '等待所有玩家入座';
    case GameStatus.Assigned: {
      // A spectator has no identity to view: they wait on the players,
      // like every other game's viewing-phase spectator sentence.
      return effectiveSeat === null ? '等待玩家查看身份' : null;
    }
    case GameStatus.Ready:
      return '准备就绪，等待房主开始';
    default:
      return null;
  }
}
