/** Undercover projections for the shared room shell; no I/O or client-side game decisions. */

import {
  getBotSeats,
  getUndercoverOccupiedSeatCount,
  getUndercoverUserSeat,
  getUndercoverViewingParticipants,
  UNDERCOVER_ROLE_NAMES,
  type UndercoverRoleCounts,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';

import type { BoardInfoSection } from '@/features/room/model/BoardInfoSection';
import { createControlledSeatModel } from '@/features/room/model/createControlledSeatModel';
import { createRoomSeatDataSource } from '@/features/room/model/createRoomSeatDataSource';
import {
  createRoomShellModel,
  type RoomShellModelInput,
} from '@/features/room/model/createRoomShellModel';
import { getRoomProfileTarget } from '@/features/room/model/getRoomProfileTarget';
import {
  allViewedConfirmBody,
  buildAssignRolesAction,
  buildClearSeatsAction,
  buildCommandHostAction,
  buildFillBotsAction,
  buildMarkBotsViewedAction,
  buildResetToLobbyAction,
  buildRoomConfigAction,
  buildStartGameAction,
  createViewingBeginGate,
  HOST_ACTION_KEYS,
  HOST_FLOW_CONFIRM,
  hostActionTask,
  hostMessageTask,
  projectViewingProgress,
  type RoomCommandFlight,
  seatShortageReason,
  viewedProgressReason,
} from '@/features/room/model/hostManagementActions';
import type { RoomHostAction } from '@/features/room/model/RoomAction';
import {
  createRoomSetupCapabilities,
  createShareRoomCapability,
  createViewProfilesCapability,
  type RoomCapabilities,
  type RoomCapability,
  type RoomProfileTarget,
  type RoomSetupCapabilitiesInput,
} from '@/features/room/model/RoomCapabilities';
import type {
  RoomHostManagementModel,
  RoomHostTask,
} from '@/features/room/model/RoomHostManagement';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { createRoomSeatTapIntentResolver } from '@/features/room/model/RoomSeatTap';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import {
  buildReviewHostAction,
  type RoomReviewEntry,
} from '@/features/room/review/roomReviewActions';
import { TESTIDS } from '@/testids';

import type { UndercoverRoundControls } from './hooks/useUndercoverRoundControls';
import { createUndercoverPlayerActions } from './undercoverActionModels';

/** Resolve only public roster identity, never the secret role or word. */
export const getUndercoverProfileTarget = (
  state: UndercoverState,
  seat: number,
): RoomProfileTarget | null => getRoomProfileTarget(state.roster, seat);

/** Project Undercover seating into the shared room seat-tap contract. */
export const getUndercoverSeatTapIntent = createRoomSeatTapIntentResolver(
  getUndercoverProfileTarget,
);

interface UndercoverCapabilitiesInput extends Omit<
  RoomSetupCapabilitiesInput,
  'isSetup' | 'supportsBots' | 'hasOccupiedSeats' | 'isRoomFull'
> {
  readonly state: UndercoverState;
  readonly openProfile: (target: RoomProfileTarget) => void;
  readonly takeOverBots: RoomCapability<readonly [seat: number]>;
}

/** Bind shared lobby permissions and game-owned robot authority. */
export function createUndercoverRoomCapabilities(
  input: UndercoverCapabilitiesInput,
): RoomCapabilities {
  return {
    ...createRoomSetupCapabilities({
      ...input,
      isSetup: input.state.phase === 'lobby',
      supportsBots: true,
      hasOccupiedSeats: getUndercoverOccupiedSeatCount(input.state) > 0,
      isRoomFull:
        getUndercoverOccupiedSeatCount(input.state) === input.state.config.numberOfPlayers,
    }),
    canShareRoom: createShareRoomCapability(
      input.state.phase === 'lobby' ||
        input.state.phase === 'preparing' ||
        input.state.phase === 'preparationFailed' ||
        input.state.phase === 'viewing',
      input.shareRoom,
    ),
    canViewProfiles: createViewProfilesCapability(true, input.openProfile),
    canTakeOverBots: input.takeOverBots,
  };
}

/** Public seats reveal only eliminated roles until the authoritative winning state arrives. */
export interface UndercoverSeatSourceInput {
  readonly state: UndercoverState;
  readonly revision: number;
  readonly myUserId: string;
  readonly controlledSeat: number | null;
  readonly selectedSeat: number | null;
  readonly isSelecting: boolean;
}

export function createUndercoverSeatDataSource(
  input: UndercoverSeatSourceInput,
): RoomSeatDataSource {
  const { state, revision, myUserId, controlledSeat, selectedSeat, isSelecting } = input;
  return createRoomSeatDataSource({
    seatCount: state.config.numberOfPlayers,
    revision,
    // 选座是本家注入座位源的交互状态：修订键与高亮/禁用原因都随它变。
    revisionKey: `${revision}:${controlledSeat}:${selectedSeat}:${isSelecting}`,
    roster: state.roster,
    viewerUserId: myUserId,
    controlledSeat,
    isLobby: state.phase === 'lobby',
    gameName: 'Undercover',
    resolveHighlight: (seat) => (selectedSeat === seat ? 'selected' : undefined),
    resolveSecondaryLabel: (seat) => {
      const revelation = state.round?.revelations.find((entry) => entry.seat === seat);
      const role = state.phase === 'ended' ? state.round.roles[seat] : revelation?.role;
      return role === undefined
        ? null
        : `${revelation === undefined ? '' : '已出局 · '}${UNDERCOVER_ROLE_NAMES[role]}`;
    },
    resolveDisabledReason: (seat, player) => {
      const revelation = state.round?.revelations.find((entry) => entry.seat === seat);
      return isSelecting && revelation !== undefined
        ? '该玩家已出局'
        : player === null && state.phase !== 'lobby'
          ? '本局座位已锁定'
          : undefined;
    },
    resolveShowReadyBadge: (seat) =>
      state.phase === 'viewing' && state.round.confirmedSeats.includes(seat),
    resolveIsStatusEmphasized: (seat) =>
      state.round?.revelations.some((entry) => entry.seat === seat) ?? false,
  });
}

export interface UndercoverBoardInfoSectionsInput {
  readonly roleCounts: UndercoverRoleCounts;
  readonly hasBlank: boolean;
}

/** 卧底板子信息分组：卧底 / 平民，白板局时多一组白板。 */
export function createUndercoverBoardInfoSections(
  input: UndercoverBoardInfoSectionsInput,
): readonly BoardInfoSection[] {
  const { roleCounts } = input;
  const sections: BoardInfoSection[] = [
    {
      title: '卧底',
      items: [{ roleId: 'undercover', displayName: '卧底', count: roleCounts.undercover }],
      tone: 'wolf',
    },
    {
      title: '平民',
      items: [{ roleId: 'civilian', displayName: '平民', count: roleCounts.civilian }],
      tone: 'villager',
    },
  ];
  if (input.hasBlank) {
    sections.push({
      title: '白板',
      items: [{ roleId: 'blank', displayName: '白板', count: roleCounts.blank }],
      tone: 'muted',
    });
  }
  return sections;
}

export interface UndercoverRoomShellModelInput extends Omit<
  RoomShellModelInput,
  | 'gameType'
  | 'phase'
  | 'step'
  | 'isAudioPlaying'
  | 'seatSource'
  | 'playerActions'
  | 'buildHostManagement'
  | 'controlledSeat'
> {
  readonly state: UndercoverState;
  readonly revision: number;
  readonly controlledSeat: number | null;
  readonly selectedSeat: number | null;
  readonly isSelecting: boolean;
  readonly controls: UndercoverRoundControls;
  /** The review （本局复盘） entry for this viewer; null while no concluded round exists. */
  readonly review: RoomReviewEntry | null;
  readonly release: () => void;
}

export interface UndercoverHostManagementInput {
  readonly state: UndercoverState;
  readonly capabilities: RoomCapabilities;
  readonly controls: UndercoverRoundControls;
  /** The room's command in flight: every host command key reads it (busy / blocked / idle). */
  readonly flight: RoomCommandFlight;
  /** The review （本局复盘） entry; null while no concluded round exists. */
  readonly review: RoomReviewEntry | null;
}

/** Assembles the Undercover host panel from room facts and round controls. Host gating belongs to the shell factory. */
export function createUndercoverHostManagement(
  input: UndercoverHostManagementInput,
): RoomHostManagementModel {
  const { state, capabilities, controls } = input;
  const actions: RoomHostAction[] = [];
  const roomActions: RoomHostAction[] = [];
  let task: RoomHostTask | null = null;
  let pendingActionKeys: readonly string[] = [];
  if (state.phase !== 'lobby')
    actions.push(
      buildResetToLobbyAction({
        category: state.phase === 'ended' ? 'host' : 'danger',
        confirmation: {
          title: '重新开始？',
          body:
            state.phase === 'ended'
              ? input.review?.isPending
                ? '你尚未查看本局复盘。重新开始将保留座位、配置和已用词记录，清除本局；之后可能无法查看复盘，本局已结算，奖励不会撤销。'
                : '保留座位、配置和已用词记录，清除本局并回到准备。之后可能无法查看复盘；本局已结算，奖励不会撤销。'
              : '保留座位、配置和已用词记录，清除本局并回到准备。本局中止，不结算完成奖励。',
          tone: 'danger',
          confirmLabel: '重新开始',
        },
        onPress: (actionKey) => void controls.restart(actionKey),
        flight: input.flight,
      }),
    );
  switch (state.phase) {
    case 'lobby': {
      const occupiedSeatCount = getUndercoverOccupiedSeatCount(state);
      // Player-facing seat-count wording: the panel caption and the
      // console both read this one reason (the console derives it from
      // the action). The command-failure copy stays on the
      // command-rejection channel and never renders as a caption.
      const startDisabledReason =
        occupiedSeatCount === state.config.numberOfPlayers
          ? null
          : seatShortageReason(state.config.numberOfPlayers, occupiedSeatCount);
      const startAction = buildAssignRolesAction({
        confirmation: { title: HOST_FLOW_CONFIRM.assignTitle, body: '将为每位玩家分配词卡' },
        onPress: controls.start,
        isEnabled: occupiedSeatCount === state.config.numberOfPlayers,
        disabledReason: startDisabledReason,
        flight: input.flight,
      });
      actions.push(startAction);
      task = hostActionTask(HOST_ACTION_KEYS.assignRoles);
      pendingActionKeys = [HOST_ACTION_KEYS.assignRoles];
      if (capabilities.canConfigureGame.isAllowed)
        roomActions.push(
          buildRoomConfigAction({
            onPress: capabilities.canConfigureGame.execute,
          }),
        );
      if (capabilities.canFillBots.isAllowed)
        roomActions.push(
          buildFillBotsAction({
            onPress: capabilities.canFillBots.execute,
            flight: input.flight,
          }),
        );
      if (capabilities.canClearSeats.isAllowed)
        roomActions.push(
          buildClearSeatsAction({
            onPress: capabilities.canClearSeats.execute,
            flight: input.flight,
          }),
        );
      break;
    }
    case 'preparing':
      // The preparing status is the shared bottom message; nothing awaits the host.
      break;
    case 'viewing': {
      // The begin gate mirrors the engine checkpoint: play opens only
      // once every participant seat has viewed; the panel shows why it
      // is disabled. The projection is set-based like the engine's
      // haveAllViewed — a raw confirmedSeats length would let a stale
      // record for an unoccupied seat open the gate early.
      const progress = projectViewingProgress(
        getUndercoverViewingParticipants(state),
        state.round.confirmedSeats,
      );
      const beginGate = createViewingBeginGate({
        ...progress,
        notViewedCopy: viewedProgressReason(progress.viewedCount, progress.totalSeats, '词卡'),
      });
      const beginAction = buildStartGameAction({
        confirmation: {
          title: HOST_FLOW_CONFIRM.startTitle,
          body: allViewedConfirmBody('词卡', '将开始轮流发言'),
        },
        onPress: controls.begin,
        isEnabled: beginGate.isEnabled,
        disabledReason: beginGate.disabledReason,
        flight: input.flight,
      });
      actions.push(beginAction);
      const hasUnviewedBot = getBotSeats(state.roster).some(
        (seat) => !state.round.confirmedSeats.includes(seat),
      );
      if (hasUnviewedBot)
        actions.push(
          buildMarkBotsViewedAction({
            viewedNoun: '词卡',
            onPress: controls.markAllBotsViewed,
            flight: input.flight,
          }),
        );
      // The task is the start; until every seat viewed it is blocked by
      // the action's own state.
      task = hostActionTask(HOST_ACTION_KEYS.startGame);
      const hostSeat = getUndercoverUserSeat(state, state.hostUserId);
      pendingActionKeys =
        hostSeat !== null && !state.round.confirmedSeats.includes(hostSeat)
          ? []
          : [HOST_ACTION_KEYS.startGame];
      break;
    }
    case 'preparationFailed':
      pendingActionKeys = [];
      actions.push(
        buildCommandHostAction(
          {
            key: 'retry',
            label: '重新准备',
            icon: 'refresh-outline',
            category: 'host',
            testID: TESTIDS.undercoverRetry,
          },
          input.flight,
          controls.retry,
        ),
      );
      task = hostActionTask('retry');
      if (state.failureCode === 'inventoryExhausted')
        actions.push(
          buildCommandHostAction(
            {
              key: 'allow-repeated',
              label: '允许重复词对',
              icon: 'repeat-outline',
              category: 'host',
              testID: TESTIDS.undercoverAllowRepeated,
              confirmation: {
                title: '允许重复词对？',
                body: '当前分类没有未使用词对。只对下一局生效，之后各局仍按去重设置。',
              },
            },
            input.flight,
            controls.allowRepeated,
          ),
        );
      break;
    case 'ongoing':
      // 出局是房主此刻必须做的事：座位直接可点，确认在行动区就地完成。
      pendingActionKeys = [];
      task = hostMessageTask('点座位选择出局的玩家');
      break;
    case 'ended': {
      pendingActionKeys =
        state.phase === 'ended' && input.review?.isPending ? [HOST_ACTION_KEYS.review] : [];
      if (input.review === null && state.phase === 'ended')
        throw new Error('[FAIL-FAST] Undercover ended host has no review entry');
      if (input.review !== null) {
        actions.unshift(buildReviewHostAction(input.review));
        task = { kind: 'choice', primaryKey: HOST_ACTION_KEYS.review, secondaryKeys: ['restart'] };
      } else {
        task = hostActionTask('restart');
      }
      break;
    }
  }
  return {
    task,
    actions: [...actions, ...roomActions],
    pendingActionKeys,
    ...(state.phase === 'preparationFailed' ? { hasPendingDecision: true } : {}),
  };
}

/** Assembles the Undercover RoomShellModel from the hook's projections. */
export function createUndercoverRoomShellModel(
  input: UndercoverRoomShellModelInput,
): RoomShellModel {
  const { state } = input;
  const seatSource = createUndercoverSeatDataSource({
    state,
    revision: input.revision,
    myUserId: input.viewer.userId,
    controlledSeat: input.controlledSeat,
    selectedSeat: input.selectedSeat,
    isSelecting: input.isSelecting,
  });
  return createRoomShellModel({
    ...input,
    gameType: 'undercover',
    isAudioPlaying: false,
    seatSource,
    phase: state.phase,
    step: null,
    playerActions: createUndercoverPlayerActions(input.controls, state, input.viewer, input.review),
    buildHostManagement: () =>
      createUndercoverHostManagement({
        state,
        capabilities: input.capabilities,
        controls: input.controls,
        flight: { isSubmitting: input.isSubmitting, pendingActionKey: input.pendingActionKey },
        review: input.review,
      }),
    controlledSeat: createControlledSeatModel({
      controlledSeat: input.controlledSeat,
      controlledBotName:
        input.controlledSeat !== null
          ? (seatSource.getSeat(input.controlledSeat).player?.displayName ?? null)
          : null,
      release: input.release,
      gameName: 'Undercover',
    }),
  });
}
