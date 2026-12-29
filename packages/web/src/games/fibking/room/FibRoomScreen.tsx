/** FibKing room rendered entirely through the shared RoomEntryBoundary and RoomShell. */
import type { FibRole, FibState } from '@game-judge/game-engine/games/fibking/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { GameRules } from '@/components/GameRules';
import { useOverlayContent } from '@/components/useOverlayContent';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import {
  NO_INTRO_ACTIONS,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings } from '@/features/room/components/RoomGameSummary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomShell } from '@/features/room/components/RoomShell';
import { WordEntry } from '@/features/room/components/WordEntry';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import {
  buildGuideAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { FibStatsPanel } from '@/games/fibking/components/FibStatsPanel';
import { TESTIDS } from '@/testids';

import type { FibRoomSession } from '../model/FibRoomSession';
import { FIBKING_RULES } from '../rules';
import { FibIdentityReveal } from './components/FibIdentityReveal';
import { isFibRole, toFibPublicView, toFibRoleIntro } from './components/FibRoleCardAdapter';
import { FibRoomSummary } from './components/FibRoomSummary';
import { createFibBoardInfoSections } from './fibRoomAdapter';
import { useFibRoomState } from './hooks/useFibRoomState';

interface FibRoomScreenProps extends GameRoomScreenProps<'fibking'> {
  readonly session: FibRoomSession;
  readonly review: RoomReviewContribution<FibState>;
}

/** Mounts the FibKing room behind the shared entry lifecycle (direct link, join, reconnect). */
export function FibRoomScreen(props: FibRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <FibRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

function FibRoomContent(
  props: FibRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  // BoardInfo 角色预览（纯展示状态）：只显示种类说明，不走身份查看协议。
  const [previewRole, setPreviewRole] = useState<FibRole | null>(null);
  const rolePreview = useOverlayContent(previewRole);
  const [information, setInformation] = useState<RoomInformation>(null);
  const screen = useFibRoomState({
    ...props,
    readingInformation: information !== null || previewRole !== null,
  });
  // The public round (spectator / ended): leaves showing the round it showed.
  const publicView = useOverlayContent(screen.isPublicViewOpen ? screen.roundView : null);
  const hasStarted = screen.phase === 'ongoing' || screen.phase === 'ended';
  const lineup = {
    sections: createFibBoardInfoSections(screen.playerCount),
    onRolePress: (roleId: string) => {
      if (!isFibRole(roleId)) throw new Error(`[FAIL-FAST] Invalid fibking role ID: ${roleId}`);
      setPreviewRole(roleId);
    },
  };

  return (
    <RoomShell
      model={screen.shellModel}
      // No shared night steps in this game.
      stepHeading={null}
      zoneInteraction={screen.zoneInteraction}
      phaseLabel={
        screen.phase === 'lobby'
          ? '待开局'
          : screen.phase === 'viewing'
            ? '已发牌'
            : screen.phase === 'preparing' || screen.phase === 'preparationFailed'
              ? '准备词语'
              : screen.phase === 'ended'
                ? '本局结束'
                : '游戏进行中'
      }
      round={
        screen.phase === 'lobby'
          ? roomLobby({ label: '分配角色', occupiedSeats: screen.occupiedSeatCount })
          : ROOM_ROUND_DEALT
      }
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.fibRulesButton,
          onPress: () => setInformation('guide'),
        }),
        strategy: null,
        manual: [],
        openConfiguration: hasStarted ? () => setInformation('configuration') : null,
      }}
      leadingExtraActions={null}
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <FibStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      content={{
        kind: 'seats',
        identityBoard:
          screen.phase === 'lobby' || screen.viewingProgress
            ? { progress: screen.viewingProgress }
            : null,
        contextHeader: null,
        beforeSeatBoard: (
          <>
            <FibRoomSummary
              lineup={lineup}
              phase={screen.phase}
              playerCount={screen.playerCount}
              settings={screen.settings}
              preparationStage={screen.preparationStage}
              preparationFailureCode={screen.preparationFailureCode}
            />
            {screen.roundView?.phase === 'ended' && (
              <WordEntry
                entry={{
                  word: screen.roundView.word,
                  meaning: screen.roundView.definition.coreMeaning,
                  usage: screen.roundView.definition.usageNote,
                }}
              />
            )}
          </>
        ),
      }}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="瞎掰王"
            playerCount={screen.playerCount}
            guide={<GameRules doc={FIBKING_RULES} placement="room" room={null} />}
            configuration={
              <>
                <BoardInfoContent {...lineup} footer={null} />
                <RoomGameSettings settings={screen.settings} />
              </>
            }
            onClose={() => setInformation(null)}
          />
          <FibIdentityReveal
            viewing={screen.roleViewing}
            view={screen.roundView}
            seat={screen.effectiveSeat}
          />
          {publicView.content !== null && (
            <RoleIntroDialog
              open={publicView.open}
              onExitComplete={publicView.onExitComplete}
              intro={toFibPublicView(publicView.content)}
              gameType="fibking"
              actions={NO_INTRO_ACTIONS}
              onClose={screen.closePublicView}
              testIds={{ dialog: TESTIDS.fibIdentityModal, name: TESTIDS.fibIdentityRole }}
            />
          )}
          {rolePreview.content !== null && (
            <RoleIntroDialog
              open={rolePreview.open}
              onExitComplete={rolePreview.onExitComplete}
              intro={toFibRoleIntro(rolePreview.content)}
              gameType="fibking"
              actions={NO_INTRO_ACTIONS}
              onClose={() => setPreviewRole(null)}
              testIds={ROLE_INTRO_TEST_IDS}
            />
          )}
          {screen.reviewOverlay}
        </>
      }
    />
  );
}
