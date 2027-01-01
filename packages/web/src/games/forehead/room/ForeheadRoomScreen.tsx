/** 猜猜我是谁房间：大厅走共享座位表；开局后是牌桌舞台，终局是结果页。 */
import {
  type ForeheadView,
  getForeheadOccupiedSeatCount,
  isBotSeat,
} from '@game-judge/game-engine/games/forehead/public';
import { type ComponentProps, useState } from 'react';
import { useNavigate } from 'react-router';

import { GameRules, roomSettingsRules } from '@/components/GameRules';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings, RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomShell } from '@/features/room/components/RoomShell';
import { RoomViewerNotice } from '@/features/room/components/RoomViewerNotice';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import {
  buildGuideAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import type { ForeheadRoomSession } from '@/games/forehead/model/ForeheadRoomSession';
import { TESTIDS } from '@/testids';

import { ForeheadStatsPanel } from '../components/ForeheadStatsPanel';
import { ForeheadThemes } from '../components/ForeheadThemes';
import { FOREHEAD_RULES } from '../rules';
import { ForeheadLobbyThemes } from './ForeheadLobbyThemes';
import { ForeheadResults } from './ForeheadResults';
import { createForeheadSummarySettings } from './foreheadRoomAdapter';
import { ForeheadSolvedDialog } from './ForeheadSolvedDialog';
import { ForeheadStage } from './ForeheadStage';
import { type ForeheadRoomScreenState, useForeheadRoomState } from './hooks/useForeheadRoomState';

type ForeheadRoomScreenProps = GameRoomScreenProps<'forehead'> & {
  readonly session: ForeheadRoomSession;
  /** 模块声明的本局复盘（defineClientGameModule 的 review）；房间只渲染这一份。 */
  readonly review: RoomReviewContribution<ForeheadView>;
};

/** 使用平台入场生命周期处理直链、加入与重连。 */
export function ForeheadRoomScreen(props: ForeheadRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <ForeheadRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

function ForeheadRoomContent(
  props: ForeheadRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  const [information, setInformation] = useState<RoomInformation>(null);
  const screen = useForeheadRoomState({ ...props, readingInformation: information !== null });
  const { config, phase } = screen.state;
  const isLobby = phase.kind === 'lobby';
  const openGuide = () => setInformation('guide');
  const openConfiguration = () => setInformation('configuration');
  return (
    <RoomShell
      model={screen.shellModel}
      phaseLabel={isLobby ? '待开局' : null}
      round={
        isLobby
          ? roomLobby({
              label: '开始游戏',
              occupiedSeats: getForeheadOccupiedSeatCount(screen.state),
            })
          : ROOM_ROUND_DEALT
      }
      // No shared night steps in this game.
      stepHeading={null}
      directory={{
        main: screen.restoreMarksEntry === null ? [] : [screen.restoreMarksEntry],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('forehead'),
          onPress: openGuide,
        }),
        strategy: null,
        manual: [],
        openConfiguration: isLobby ? null : openConfiguration,
      }}
      content={toShellContent(screen)}
      leadingExtraActions={null}
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <ForeheadStatsPanel
          userId={userId}
          onGamesPlayedChange={onGamesPlayedChange}
          finishedRound={userId === screen.userId ? screen.finishedRound : null}
        />
      )}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="猜猜我是谁"
            playerCount={config.numberOfPlayers}
            guide={
              <GameRules
                doc={FOREHEAD_RULES}
                placement="room"
                room={roomSettingsRules(createForeheadSummarySettings(config))}
              />
            }
            configuration={
              <>
                <ForeheadThemes themes={config.themes} />
                <RoomGameSettings settings={createForeheadSummarySettings(config)} />
              </>
            }
            onClose={() => setInformation(null)}
          />
          <ForeheadSolvedDialog announcer={screen.solved} />
          {screen.reviewOverlay}
        </>
      }
    />
  );
}

/** Seats in the lobby, the stage while a game runs, the result once it ended. */
function toShellContent(
  screen: ForeheadRoomScreenState,
): ComponentProps<typeof RoomShell>['content'] {
  const { state, stage, stageHud } = screen;
  const { phase, config, roster } = state;
  if (phase.kind === 'lobby') {
    const hasTestSeat = Object.keys(roster).some((seat) => isBotSeat(roster, Number(seat)));
    return {
      kind: 'seats',
      contextHeader: null,
      beforeSeatBoard: (
        <>
          {phase.endedWithoutSolver && (
            <RoomViewerNotice testId={TESTIDS.foreheadNoSolverNotice}>
              本局无人猜中，已结束，不计战绩
            </RoomViewerNotice>
          )}
          <RoomGameSummary
            title="猜猜我是谁"
            playerCount={config.numberOfPlayers}
            settings={createForeheadSummarySettings(config)}
          >
            <ForeheadLobbyThemes screen={screen} />
          </RoomGameSummary>
          {hasTestSeat && (
            <RoomViewerNotice testId={TESTIDS.foreheadTestNotice}>
              测试局，不计战绩和奖励
            </RoomViewerNotice>
          )}
        </>
      ),
    };
  }
  if (phase.kind === 'ended') {
    return {
      kind: 'workspace',
      element: <ForeheadResults config={config} userId={screen.userId} result={phase.result} />,
    };
  }
  if (stage === null || stageHud === null) {
    throw new Error('[FAIL-FAST] A running Forehead game has no stage model');
  }
  return {
    kind: 'stage',
    hud: stageHud,
    element: <ForeheadStage screen={screen} stage={stage} />,
    onOpenRosterProfile: screen.openSeatProfile,
  };
}
