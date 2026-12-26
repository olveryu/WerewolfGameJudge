/** Undercover room mounts exclusively through shared authentication, session and shell boundaries. */
import {
  getUndercoverOccupiedSeatCount,
  UNDERCOVER_ROLE_NAMES,
  type UndercoverRole,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import landscape from '@/assets/game-art/undercover.webp';
import { GameRules } from '@/components/GameRules';
import { useOverlayContent } from '@/components/useOverlayContent';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import {
  NO_INTRO_ACTIONS,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings, RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomShell } from '@/features/room/components/RoomShell';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import type { RoomZoneInteraction } from '@/features/room/model/RoomActionZone';
import {
  buildGuideAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import { createAdultWordsSettingRow } from '@/features/room/model/RoomGameSetting';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { UndercoverStatsPanel } from '@/games/undercover/components/UndercoverStatsPanel';
import { TESTIDS } from '@/testids';

import type { UndercoverRoomSession } from '../model/UndercoverRoomSession';
import { UNDERCOVER_RULES } from '../rules';
import { UndercoverIdentityReveal } from './components/UndercoverIdentityReveal';
import { isUndercoverRole, toUndercoverRoleIntro } from './components/UndercoverRoleCardAdapter';
import { useUndercoverRoomState } from './hooks/useUndercoverRoomState';
import { formatUndercoverBlankMode } from './undercoverCopy';
import { createUndercoverBoardInfoSections } from './undercoverRoomAdapter';
import { getUndercoverViewingProgress } from './undercoverViewing';

interface UndercoverRoomScreenProps extends GameRoomScreenProps<'undercover'> {
  readonly session: UndercoverRoomSession;
  readonly review: RoomReviewContribution<UndercoverState>;
}

/** Mounts the undercover room behind the shared entry lifecycle (direct link, join, reconnect). */
export function UndercoverRoomScreen(props: UndercoverRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <UndercoverRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

function UndercoverRoomContent(
  props: UndercoverRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  // BoardInfo 角色预览（纯展示状态）：只显示种类说明，不走身份查看协议。
  const [previewRole, setPreviewRole] = useState<UndercoverRole | null>(null);
  const rolePreview = useOverlayContent(previewRole);
  const [information, setInformation] = useState<RoomInformation>(null);
  const { state, shellModel, controls, isControlled, roleCounts, reviewOverlay } =
    useUndercoverRoomState({
      ...props,
      readingInformation: information !== null || previewRole !== null,
    });
  const isPreGame =
    state.phase === 'lobby' ||
    state.phase === 'preparing' ||
    state.phase === 'preparationFailed' ||
    state.phase === 'viewing';
  const settings = [
    { icon: 'cards', label: '白板模式', value: formatUndercoverBlankMode(state.config.hasBlank) },
    createAdultWordsSettingRow(state.config),
  ] as const;
  const lineup = {
    sections: createUndercoverBoardInfoSections({
      roleCounts,
      hasBlank: state.config.hasBlank,
    }),
    onRolePress: (roleId: string) => {
      if (!isUndercoverRole(roleId))
        throw new Error(`[FAIL-FAST] Invalid undercover role ID: ${roleId}`);
      setPreviewRole(roleId);
    },
  };
  // 出局确认在行动区就地完成：选中的座位即问题本身，取消就是放下这次选择。
  const eliminationTarget =
    controls.selectedSeat === null
      ? null
      : shellModel.seats.source.getSeat(controls.selectedSeat).player;
  const eliminationConfirmation: RoomZoneInteraction | null =
    controls.selectedSeat === null || eliminationTarget == null
      ? null
      : {
          kind: 'confirm',
          openingKey: controls.openingKey,
          // Undercover has no night steps.
          portrait: null,
          context: '揭晓并出局',
          illustration: { drawing: 'mask' },
          title: `让${formatSeat(controls.selectedSeat)}出局？`,
          body: `${eliminationTarget.displayName}将被揭晓身份并立即出局。此操作不可撤销。`,
          tone: 'danger',
          confirmLabel: '确认出局',
          confirmKey: { submit: controls.revealKey },
          onCancel: controls.cancelRevelation,
        };
  return (
    <RoomShell
      model={shellModel}
      // No shared night steps in this game.
      stepHeading={null}
      zoneInteraction={eliminationConfirmation}
      phaseLabel={
        state.phase === 'lobby'
          ? '待开局'
          : state.phase === 'viewing'
            ? '已发牌'
            : state.phase === 'preparing' || state.phase === 'preparationFailed'
              ? '准备词语'
              : state.phase === 'ended'
                ? '本局结束'
                : '游戏进行中'
      }
      round={
        state.phase === 'lobby'
          ? roomLobby({ label: '分配角色', occupiedSeats: getUndercoverOccupiedSeatCount(state) })
          : ROOM_ROUND_DEALT
      }
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('undercover'),
          onPress: () => setInformation('guide'),
        }),
        strategy: null,
        manual: [],
        openConfiguration: !isPreGame ? () => setInformation('configuration') : null,
      }}
      leadingExtraActions={null}
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <UndercoverStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      content={{
        kind: 'seats',
        identityBoard:
          state.phase === 'lobby' || state.phase === 'viewing'
            ? {
                landscape,
                progress: state.phase === 'viewing' ? getUndercoverViewingProgress(state) : null,
              }
            : null,
        contextHeader: null,
        boardStatus:
          state.phase === 'ended'
            ? {
                context: null,
                message: `${UNDERCOVER_ROLE_NAMES[state.winner]}获胜`,
                progress: null,
                pendingSeats: null,
                icon: null,
                tracks: [],
                footnote: null,
              }
            : null,
        beforeSeatBoard: (
          <>
            {isPreGame && (
              <RoomGameSummary
                title="谁是卧底"
                lineup={lineup}
                playerCount={state.config.numberOfPlayers}
                settings={settings}
                collapsed={state.phase === 'viewing'}
                testId="undercover-room"
              />
            )}
          </>
        ),
      }}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="谁是卧底"
            playerCount={state.config.numberOfPlayers}
            guide={<GameRules doc={UNDERCOVER_RULES} placement="room" room={null} />}
            configuration={
              <>
                <BoardInfoContent {...lineup} footer={null} />
                <RoomGameSettings settings={settings} />
              </>
            }
            onClose={() => setInformation(null)}
          />
          <UndercoverIdentityReveal controls={controls} isControlled={isControlled} />
          {rolePreview.content !== null && (
            <RoleIntroDialog
              open={rolePreview.open}
              onExitComplete={rolePreview.onExitComplete}
              intro={toUndercoverRoleIntro(rolePreview.content)}
              gameType="undercover"
              actions={NO_INTRO_ACTIONS}
              testIds={ROLE_INTRO_TEST_IDS}
              onClose={() => setPreviewRole(null)}
            />
          )}
          {reviewOverlay}
        </>
      }
    />
  );
}
