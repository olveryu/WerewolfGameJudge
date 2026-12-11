/** 解码战房间：大厅复用共享座位表，开局后进入舞台工作区。 */
import './DecryptoRoomScreen.css';

import {
  DECRYPTO_MAX_ROUNDS,
  type DecryptoTeam,
  type DecryptoView,
  getDecryptoOccupiedSeatCount,
} from '@game-judge/game-engine/games/decrypto/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { GameRules } from '@/components/GameRules';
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
import type { RoomStageChip, RoomStageRosterSections } from '@/features/room/model/RoomStage';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import type { DecryptoRoomSession } from '@/games/decrypto/model/DecryptoRoomSession';
import { TESTIDS } from '@/testids';

import { DecryptoStatsPanel } from '../components/DecryptoStatsPanel';
import { DECRYPTO_TEAM_NAMES } from '../model/decryptoTask';
import { DECRYPTO_RULES } from '../rules';
import { createDecryptoRoomSummarySettings } from './decryptoRoomAdapter';
import { DecryptoStage } from './DecryptoStage';
import { type DecryptoRoomScreenState, useDecryptoRoomState } from './hooks/useDecryptoRoomState';

type DecryptoRoomScreenProps = GameRoomScreenProps<'decrypto'> & {
  readonly session: DecryptoRoomSession;
  readonly review: RoomReviewContribution<DecryptoView>;
};

/** HUD: the round, then each team's interceptions and miscommunications. */
function buildHudChips(screen: DecryptoRoomScreenState): readonly RoomStageChip[] {
  const game = screen.viewModel.game;
  if (game === null) return [];
  return [
    {
      key: 'round',
      label: `第 ${game.round}/${DECRYPTO_MAX_ROUNDS} 轮`,
      detail: null,
      tone: 'accent',
    },
    ...(['blue', 'purple'] as const).map((team) => ({
      key: team,
      label: `${screen.viewModel.myTeam === team ? '我方' : ''}${DECRYPTO_TEAM_NAMES[team]}`,
      detail: `拦${game.interceptions[team]} 误${game.miscommunications[team]}`,
      tone: 'neutral' as const,
    })),
  ];
}

/** Roster sheet: one section per team, seats from the engine's team assignments. */
function buildRosterSections(screen: DecryptoRoomScreenState): RoomStageRosterSections {
  const game = screen.viewModel.game;
  if (game === null) throw new Error('[FAIL-FAST] Decrypto roster outside a game');
  const seatsOf = (team: DecryptoTeam) =>
    Object.entries(game.assignments)
      .filter(([, assigned]) => assigned === team)
      .map(([seat]) => Number(seat));
  return {
    kind: 'teams',
    teams: [
      { key: 'blue', title: DECRYPTO_TEAM_NAMES.blue, tone: 'teamA', seats: seatsOf('blue') },
      { key: 'purple', title: DECRYPTO_TEAM_NAMES.purple, tone: 'teamB', seats: seatsOf('purple') },
    ],
  };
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
  const screen = useDecryptoRoomState(props);
  const config = screen.state.config;
  const isLobby = screen.state.phase.kind === 'lobby';
  const [information, setInformation] = useState<RoomInformation>(null);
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
                hud: {
                  rosterPlacement: 'primary',
                  chips: buildHudChips(screen),
                  secondaryChips: [],
                  timer: null,
                  roster: {
                    chipLabel: `名单 ${screen.viewModel.seats.length} 人`,
                    title: '本局玩家',
                    sections: buildRosterSections(screen),
                    pendingLabel: '参与中',
                    isUrgent: false,
                  },
                },
                element: <DecryptoStage screen={screen} />,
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
            guideTitle="解码战玩法"
            guide={<GameRules doc={DECRYPTO_RULES} placement="room" room={null} />}
            configuration={
              <>
                <p>{`解码战（${config.numberOfPlayers}人）`}</p>
                <RoomGameSettings settings={settings} />
              </>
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
