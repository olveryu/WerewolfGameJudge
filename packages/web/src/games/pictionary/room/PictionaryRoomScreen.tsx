/** Pictionary room hosted by the shared entry boundary and room shell. */

import type { PictionaryState } from '@game-judge/game-engine/games/pictionary/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { GameRules, roomSettingsRules } from '@/components/GameRules';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings } from '@/features/room/components/RoomGameSummary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomShell } from '@/features/room/components/RoomShell';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import {
  buildGuideAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { PictionaryStatsPanel } from '@/games/pictionary/components/PictionaryStatsPanel';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import { TESTIDS } from '@/testids';

import { PICTIONARY_RULES } from '../rules';
import {
  createPictionaryRoomSummarySettings,
  PictionaryRoomSummary,
} from './components/PictionaryRoomSummary';
import { PictionaryStage } from './components/PictionaryStage';
import { usePictionaryRoomState } from './hooks/usePictionaryRoomState';

interface PictionaryRoomScreenProps extends GameRoomScreenProps<'pictionary'> {
  readonly session: PictionaryRoomSession;
  readonly review: RoomReviewContribution<PictionaryState>;
}

/** Uses the platform entry lifecycle for direct links, joins and reconnects. */
export function PictionaryRoomScreen(props: PictionaryRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <PictionaryRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

interface PictionaryRoomContentProps extends PictionaryRoomScreenProps {
  readonly entryController: RoomEntryController;
}

function PictionaryRoomContent({ entryController, ...props }: PictionaryRoomContentProps) {
  const [information, setInformation] = useState<RoomInformation>(null);
  const screen = usePictionaryRoomState({
    ...props,
    entryController,
    readingInformation: information !== null,
  });
  const config = screen.state.config;
  const isLobby = screen.state.phase === 'lobby';
  const openGuide = () => setInformation('guide');
  const openConfiguration = () => setInformation('configuration');
  const stage = (
    <PictionaryStage
      live={screen.shellModel.connection.status.kind === 'live'}
      roomId={props.room.roomId}
      state={screen.state}
      effectiveSeat={screen.effectiveSeat}
      controlledSeat={screen.controlledSeat}
      userId={screen.userId}
      isHost={screen.isHost}
      remainingSeconds={screen.remainingSeconds}
      isOverdue={screen.isOverdue}
      session={screen.session}
      submitSequence={screen.submitSequence}
      submit={screen.submit}
      openReview={screen.openReview}
    />
  );
  return (
    <RoomShell
      model={screen.shellModel}
      // No shared night steps in this game.
      stepHeading={null}
      phaseLabel={isLobby ? '待开局' : null}
      round={
        isLobby
          ? roomLobby({ label: '开始游戏', occupiedSeats: screen.occupiedSeatCount })
          : ROOM_ROUND_DEALT
      }
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('pictionary'),
          onPress: openGuide,
        }),
        strategy: null,
        manual: [],
        openConfiguration: isLobby ? null : openConfiguration,
      }}
      content={
        isLobby
          ? {
              kind: 'seats',
              contextHeader: null,
              beforeSeatBoard: (
                <>
                  {screen.state.dealFailed && (
                    <p role="alert">题目不足或抽题失败，请房主重试或切换玩家出题。</p>
                  )}
                  <PictionaryRoomSummary config={config} />
                </>
              ),
            }
          : screen.stageHud !== null
            ? { kind: 'stage', hud: screen.stageHud, element: stage }
            : { kind: 'workspace', element: stage }
      }
      leadingExtraActions={null}
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <PictionaryStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="画画接龙"
            playerCount={config.numberOfPlayers}
            guide={
              <GameRules
                doc={PICTIONARY_RULES}
                placement="room"
                room={roomSettingsRules(createPictionaryRoomSummarySettings(config))}
              />
            }
            configuration={
              <RoomGameSettings
                settings={createPictionaryRoomSummarySettings(config)}
                flow={PICTIONARY_RULES.quickStart.flow}
              />
            }
            onClose={() => setInformation(null)}
          />
          {screen.reviewOverlay}
        </>
      }
    />
  );
}
