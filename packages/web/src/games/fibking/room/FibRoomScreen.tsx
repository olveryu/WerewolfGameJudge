/** FibKing room rendered entirely through the shared RoomEntryBoundary and RoomShell. */
import type { FibRole, FibState } from '@game-judge/game-engine/games/fibking/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { useOverlayContent } from '@/components/useOverlayContent';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import { RoleIntroSheet } from '@/features/room/components/RoleIntroSheet';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomShell } from '@/features/room/components/RoomShell';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { FibStatsPanel } from '@/games/fibking/components/FibStatsPanel';
import { TESTIDS } from '@/testids';

import type { FibRoomSession } from '../model/FibRoomSession';
import { FibRules } from '../screens/FibRulesScreen';
import { FibIdentityModal } from './components/FibIdentityModal';
import { isFibRole, toFibRolePreviewData } from './components/FibRoleCardAdapter';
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
  const screen = useFibRoomState(props);
  // BoardInfo 角色预览（纯展示状态）：只显示种类说明，不走身份查看协议。
  const [previewRole, setPreviewRole] = useState<FibRole | null>(null);
  const rolePreview = useOverlayContent(previewRole);
  const [information, setInformation] = useState<RoomInformation>(null);
  const hasStarted = screen.phase === 'ongoing' || screen.phase === 'ended';
  const board = (
    <BoardInfoContent
      sections={createFibBoardInfoSections(screen.playerCount)}
      onRolePress={(roleId) => {
        if (isFibRole(roleId)) setPreviewRole(roleId);
      }}
      footer={null}
    />
  );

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
            ? '查看身份'
            : screen.phase === 'preparing' || screen.phase === 'preparationFailed'
              ? '准备词语'
              : screen.phase === 'ended'
                ? '本局结束'
                : '游戏进行中'
      }
      lobbyAction={
        screen.phase === 'lobby'
          ? { label: '分配角色', occupiedSeats: screen.occupiedSeatCount }
          : null
      }
      directory={{
        main: [],
        manual: [
          {
            key: 'guide',
            label: '玩法',
            category: 'resource',
            icon: 'book-outline',
            testID: TESTIDS.fibRulesButton,
            opensDialog: true,
            state: { kind: 'ready', onPress: () => setInformation('guide') },
          },
        ],
        openConfiguration: hasStarted ? () => setInformation('configuration') : null,
      }}
      leadingExtraActions={null}
      trailingExtraActions={null}
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <FibStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      content={{
        kind: 'seats',
        contextHeader: null,
        afterSeatBoard: null,
        beforeSeatBoard: (
          <FibRoomSummary
            phase={screen.phase}
            playerCount={screen.playerCount}
            preparationStage={screen.preparationStage}
            preparationFailureCode={screen.preparationFailureCode}
            guide={null}
          >
            {board}
          </FibRoomSummary>
        ),
      }}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            guideTitle="瞎掰王玩法"
            guide={<FibRules embedded />}
            configuration={
              <>
                <p>{`瞎掰王（${screen.playerCount}人）`}</p>
                {board}
              </>
            }
            onClose={() => setInformation(null)}
          />
          <FibIdentityModal
            view={screen.roleViewing.isOpen ? screen.roundView : null}
            effectType={screen.isBotTakeoverActive ? null : screen.equippedRevealEffect}
            shouldPlay={screen.roleViewing.shouldPlayAnimation}
            allRoles={screen.identityAllRoles}
            remainingCards={screen.roleViewing.remainingCards}
            requireConfirmation
            confirmDisabled={screen.roleViewing.isConfirmationDisabled}
            onClose={screen.roleViewing.close}
          />
          <FibIdentityModal
            view={screen.isPublicViewOpen ? screen.roundView : null}
            effectType={null}
            shouldPlay={false}
            allRoles={screen.identityAllRoles}
            remainingCards={0}
            onClose={screen.closePublicView}
          />
          {rolePreview.content !== null && (
            <RoleIntroSheet
              open={rolePreview.open}
              onExitComplete={rolePreview.onExitComplete}
              role={toFibRolePreviewData(rolePreview.content)}
              onClose={() => setPreviewRole(null)}
            />
          )}
          {screen.reviewOverlay}
        </>
      }
    />
  );
}
