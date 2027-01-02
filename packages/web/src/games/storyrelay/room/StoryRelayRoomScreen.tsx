/** Hosts Story Relay inside the shared room entry, connection, seat and profile shell. */

import {
  getStoryRelayOccupiedSeatCount,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { GameRules, roomSettingsRules } from '@/components/GameRules';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings, RoomGameSummary } from '@/features/room/components/RoomGameSummary';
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
import { StoryRelayStatsPanel } from '@/games/storyrelay/components/StoryRelayStatsPanel';
import type { StoryRelayRoomSession } from '@/games/storyrelay/model/StoryRelayRoomSession';
import { TESTIDS } from '@/testids';

import { STORY_RELAY_RULES } from '../rules';
import { StoryRelayStage } from './components/StoryRelayStage';
import { useStoryRelayRoomState } from './hooks/useStoryRelayRoomState';
import { createStoryRelayRoomSummarySettings } from './storyRelayRoomAdapter';

interface StoryRelayRoomScreenProps extends GameRoomScreenProps<'storyrelay'> {
  readonly session: StoryRelayRoomSession;
  readonly review: RoomReviewContribution<StoryRelayState>;
}

/** Uses the platform entry lifecycle for direct links, joins and reconnects. */
export function StoryRelayRoomScreen(props: StoryRelayRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <StoryRelayRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

function StoryRelayRoomContent(
  props: StoryRelayRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  const [information, setInformation] = useState<RoomInformation>(null);
  const screen = useStoryRelayRoomState({ ...props, readingInformation: information !== null });
  const config = screen.state.config;
  const isLobby = screen.state.phase === 'lobby';
  const openGuide = () => setInformation('guide');
  const openConfiguration = () => setInformation('configuration');
  const settings = createStoryRelayRoomSummarySettings(config);
  const stage = (
    <StoryRelayStage
      live={screen.shellModel.connection.status.kind === 'live'}
      roomId={props.room.roomId}
      state={screen.state}
      effectiveSeat={screen.effectiveSeat}
      controlledSeat={screen.controlledSeat}
      userId={screen.userId}
      isHost={screen.isHost}
      remainingSeconds={screen.remainingSeconds}
      isOverdue={screen.isOverdue}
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
          ? roomLobby({
              label: '开始游戏',
              occupiedSeats: getStoryRelayOccupiedSeatCount(screen.state),
            })
          : ROOM_ROUND_DEALT
      }
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('storyrelay'),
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
                    <p role="alert">题目不足或抽题失败，请房主重试或切换自由出题。</p>
                  )}
                  <RoomGameSummary
                    title="轮流讲故事"
                    playerCount={config.numberOfPlayers}
                    settings={settings}
                  />
                </>
              ),
            }
          : screen.stageHud !== null
            ? { kind: 'stage', hud: screen.stageHud, element: stage }
            : { kind: 'workspace', element: stage }
      }
      leadingExtraActions={null}
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <StoryRelayStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="轮流讲故事"
            playerCount={config.numberOfPlayers}
            guide={
              <GameRules
                doc={STORY_RELAY_RULES}
                placement="room"
                room={roomSettingsRules(settings)}
              />
            }
            configuration={
              <RoomGameSettings settings={settings} flow={STORY_RELAY_RULES.quickStart.flow} />
            }
            onClose={() => setInformation(null)}
          />
          {screen.reviewOverlay}
        </>
      }
    />
  );
}
