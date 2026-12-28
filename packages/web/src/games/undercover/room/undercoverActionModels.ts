/** Undercover button availability projected from authoritative phase and explicit local selection. */
import {
  type UndercoverPreparationFailure,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import {
  buildOwnViewingMessage,
  buildViewingHostWaitMessage,
} from '@/features/room/model/hostManagementActions';
import type { RoomPlayerAction } from '@/features/room/model/RoomAction';
import type { RoomPlayerActionModel } from '@/features/room/model/RoomPlayerActions';
import {
  buildLobbyHostStartMessage,
  buildPreparationFailureMessage,
  buildSpecialViewMessage,
  buildViewIdentityButton,
  resolveViewIdentityAction,
} from '@/features/room/model/RoomPlayerActions';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import {
  buildRequiredReviewButton,
  type RoomReviewEntry,
} from '@/features/room/review/roomReviewActions';
import { TESTIDS } from '@/testids';

import type { UndercoverRoundControls } from './hooks/useUndercoverRoundControls';
import { getUndercoverViewingProgress, UNDERCOVER_VIEWED_NOUN } from './undercoverViewing';

type Controls = UndercoverRoundControls;

const VIEW_CARD_LABEL = '查看词卡';

/**
 * Why a word preparation failed, in the game's own words — the copy the
 * deleted status ribbon showed every viewer, relocated unchanged.
 * Distinct reasons stay distinct: each one explains a different host
 * remedy (a plain retry vs. allowing repeated pairs).
 */
const UNDERCOVER_PREPARATION_FAILURE_REASONS: Readonly<
  Record<UndercoverPreparationFailure, string>
> = {
  selectionFailed: '词语准备失败',
  inventoryEmpty: '暂无可用词语',
  inventoryExhausted: '词库里的新词已用完',
};

function resolveUndercoverBottomMessage(
  controls: Controls,
  state: UndercoverState,
  viewer: RoomViewer,
  cardLabel: string,
): string | null {
  switch (state.phase) {
    case 'lobby':
      return buildLobbyHostStartMessage({ isLobby: true, viewer });
    case 'preparing':
      return '正在准备词语';
    case 'preparationFailed': {
      const reason = UNDERCOVER_PREPARATION_FAILURE_REASONS[state.failureCode];
      // The host reads the bare reason (their console holds the remedy
      // actions); players additionally get the shared wait object.
      return viewer.isHost
        ? reason
        : buildPreparationFailureMessage({ reason, hostAction: '处理' });
    }
    case 'ongoing':
      // 发言顺序常驻：从本轮起始座位起按座位顺序发言（服务端 round
      // 状态派生，重载一致）。房主选人期间非操作者同样看这一句——
      // 选人窗口不是引擎状态，阶段句即如实表达。
      return `本轮从 ${state.round.speakingStartSeat + 1} 号起按座位顺序发言`;
    case 'viewing':
      if (viewer.seat !== null && controls.controlledSeat === null) {
        return buildOwnViewingMessage(getUndercoverViewingProgress(state), {
          isHost: viewer.isHost,
          hasViewed: state.round.confirmedSeats.includes(viewer.seat),
        });
      }
      if (controls.shouldConfirm) return buildSpecialViewMessage(cardLabel);
      if (!viewer.isHost) return null;
      return buildViewingHostWaitMessage(
        getUndercoverViewingProgress(state),
        UNDERCOVER_VIEWED_NOUN,
      );
    case 'ended':
      return null;
  }
}

/**
 * The bottom layout: the word card for participants, and the review
 * （本局复盘） for every reader of a concluded round.
 */
export function createUndercoverPlayerActions(
  controls: Controls,
  state: UndercoverState,
  viewer: RoomViewer,
  review: RoomReviewEntry | null,
): RoomPlayerActionModel {
  const actions: RoomPlayerAction[] = [];
  // 接管时的座位号进上层键的全名（查看12号词卡）；查阅格只写「查看词卡」，座位号跟在读屏名后面
  // （查看词卡（12号）），可见文字始终是读屏名的开头。
  const takenOverSeat =
    controls.controlledSeat === null ? null : formatSeat(controls.controlledSeat);
  const cardLabel = takenOverSeat === null ? VIEW_CARD_LABEL : `查看${takenOverSeat}词卡`;
  // 词卡只属于参赛座位（含被接管座位）。出局选人是房主在座位盘上直接完成的，
  // 整个进行阶段都开着，不占玩家行动，也不收起词卡。
  const viewCardAction = resolveViewIdentityAction({
    isVisible: controls.canViewCard,
    label: cardLabel,
    onPress: controls.openCard,
  });
  if (viewCardAction !== null)
    actions.push(
      buildViewIdentityButton(viewCardAction, {
        key: 'card',
        audience: 'participant',
        testID: TESTIDS.roomViewIdentityButton,
        cellLabel: VIEW_CARD_LABEL,
        cellDetail: takenOverSeat,
        standing: controls.shouldConfirm ? 'awaited' : 'available',
      }),
    );
  if (state.phase === 'ended') {
    actions.push(buildRequiredReviewButton(review, { gameType: 'undercover', phase: state.phase }));
  }
  return {
    message: resolveUndercoverBottomMessage(controls, state, viewer, cardLabel),
    progress: null,
    actions,
    group: null,
  };
}
