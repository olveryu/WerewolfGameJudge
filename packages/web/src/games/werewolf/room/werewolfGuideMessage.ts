/**
 * Werewolf phase guide message: the phase hints whose single home is
 * the status-bar message. Host ACTION guidance lives on the host
 * console, not here; the host's only line is the viewing-phase wait on
 * every seat, read from the same progress as the begin gate. A seated
 * player's viewing hint asks for their own card only and clears once they
 * have viewed it, whoever else is still viewing. Ended has no guide line
 * at all.
 * Pure over the projected view model so the guidance matrix test can
 * hold every (status × viewer) cell true without rendering the room hook.
 */
import { GameStatus, type WerewolfViewModel } from '@game-judge/game-engine/games/werewolf/public';

import {
  buildViewingHostWaitMessage,
  type ViewingProgress,
} from '@/features/room/model/hostManagementActions';
import { VIEW_IDENTITY_LABEL } from '@/features/room/model/RoomPlayerActions';

import { WEREWOLF_VIEWED_NOUN } from './createWerewolfHostManagement';

export function buildWerewolfGuideMessage(input: {
  readonly isHost: boolean;
  readonly roomStatus: GameStatus;
  readonly mySeat: number | null;
  readonly viewModel: Pick<WerewolfViewModel, 'viewedSeats'>;
  /** The begin gate's own viewing progress (deriveWerewolfSeatCounts). */
  readonly viewingProgress: ViewingProgress;
}): string | null {
  const { isHost, roomStatus, mySeat, viewModel } = input;
  const hasUnviewedOwnRole = mySeat !== null && !viewModel.viewedSeats.includes(mySeat);

  if (isHost) {
    // The host's only line is the viewing-phase wait, so it belongs to Assigned alone.
    if (roomStatus !== GameStatus.Assigned) return null;
    // Until the seated host has viewed their own card, the awaited view key speaks for itself.
    if (hasUnviewedOwnRole) return null;
    return buildViewingHostWaitMessage(input.viewingProgress, WEREWOLF_VIEWED_NOUN);
  }

  switch (roomStatus) {
    case GameStatus.Unseated:
    case GameStatus.Seated:
      return '等待所有玩家入座';
    case GameStatus.Assigned: {
      // A spectator has no identity to view: they wait on the players,
      // like every other game's viewing-phase spectator sentence.
      if (mySeat === null) return '等待玩家查看身份';
      // The hint is about the viewer's own card, like every other game's
      // viewing-phase self hint: once viewed, nothing is left to ask of them.
      return hasUnviewedOwnRole ? `请点击「${VIEW_IDENTITY_LABEL}」` : null;
    }
    case GameStatus.Ready:
      return '准备就绪，等待房主开始';
    default:
      return null;
  }
}
