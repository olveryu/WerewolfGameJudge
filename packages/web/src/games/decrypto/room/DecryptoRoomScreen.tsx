/** 解码战房间：大厅复用共享座位表，开局后进入舞台工作区。 */
import './DecryptoRoomScreen.css';

import {
  type DecryptoGame,
  type DecryptoView,
  getDecryptoOccupiedSeatCount,
} from '@game-judge/game-engine/games/decrypto/public';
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
import type { DecryptoRoomSession } from '@/games/decrypto/model/DecryptoRoomSession';
import { TESTIDS } from '@/testids';

import { DecryptoStatsPanel } from '../components/DecryptoStatsPanel';
import { DECRYPTO_RULES } from '../rules';
import { createDecryptoRoomSummarySettings } from './decryptoRoomAdapter';
import { DecryptoStage } from './DecryptoStage';
import { buildDecryptoStageHud } from './decryptoStageHud';
import { type DecryptoRoomScreenState, useDecryptoRoomState } from './hooks/useDecryptoRoomState';

type DecryptoRoomScreenProps = GameRoomScreenProps<'decrypto'> & {
  readonly session: DecryptoRoomSession;
  readonly review: RoomReviewContribution<DecryptoView>;
};

/** The playing phase's game; the view model carries one there, so null is a broken projection. */
function requirePlayingGame(game: DecryptoGame | null): DecryptoGame {
  if (game === null) throw new Error('[FAIL-FAST] Decrypto stage HUD outside a game');
  return game;
}

/** Uses the shared room-entry lifecycle for deep links, joining, and reconnects. */
export function DecryptoRoomScreen(props: DecryptoRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <DecryptoRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

function DecryptoRoomContent(
  props: DecryptoRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  const [information, setInformation] = useState<RoomInformation>(null);
  const screen = useDecryptoRoomState({ ...props, readingInformation: information !== null });
  const config = screen.state.config;
  const isLobby = screen.state.phase.kind === 'lobby';
  const openGuide = () => setInformation('guide');
  const openConfiguration = () => setInformation('configuration');
  const settings = createDecryptoRoomSummarySettings(config);
  return (
    <RoomShell
      model={screen.shellModel}
      // No shared night steps in this game.
      stepHeading={null}
      phaseLabel={
        isLobby ? '待开局' : screen.state.phase.kind === 'ended' ? '本局结束' : '游戏进行中'
      }
      round={
        isLobby
          ? roomLobby({
              label: '开始游戏',
              occupiedSeats: getDecryptoOccupiedSeatCount(screen.state),
            })
          : ROOM_ROUND_DEALT
      }
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('decrypto'),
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
                <RoomGameSummary
                  title="解码战"
                  playerCount={config.numberOfPlayers}
                  settings={settings}
                />
              ),
            }
          : screen.state.phase.kind === 'playing'
            ? {
                kind: 'stage',
                hud: buildDecryptoStageHud(
                  requirePlayingGame(screen.viewModel.game),
                  screen.viewModel.seats.length,
                ),
                element: (renderHud) => <DecryptoStage screen={screen} renderHud={renderHud} />,
              }
            : { kind: 'workspace', element: <DecryptoStage screen={screen} /> }
      }
      leadingExtraActions={null}
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <DecryptoStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="解码战"
            playerCount={config.numberOfPlayers}
            guide={
              <GameRules doc={DECRYPTO_RULES} placement="room" room={roomSettingsRules(settings)} />
            }
            configuration={
              <RoomGameSettings settings={settings} flow={DECRYPTO_RULES.quickStart.flow} />
            }
            onClose={() => setInformation(null)}
          />
          {screen.reviewOverlay}
        </>
      }
    />
  );
}

export type { DecryptoRoomScreenState };
