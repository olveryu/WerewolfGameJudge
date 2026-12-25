/** 画里有话房间：大厅走共享座位表；开局后是舞台工作区。 */

import {
  type DrawbluffView,
  getDrawbluffOccupiedSeatCount,
} from '@game-judge/game-engine/games/drawbluff/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { GameRules, roomSettingsRules } from '@/components/GameRules';
import { InkWash } from '@/components/InkWash';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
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
import type { RoomStageHudModel } from '@/features/room/model/RoomStage';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import type { DrawbluffRoomSession } from '@/games/drawbluff/model/DrawbluffRoomSession';
import { TESTIDS } from '@/testids';

import { DrawbluffStatsPanel } from '../components/DrawbluffStatsPanel';
import { DRAWBLUFF_RULES } from '../rules';
import type { DrawbluffMedia } from '../services/drawbluffMedia';
import { drawbluffMedia } from '../services/drawbluffMedia';
import { DrawbluffRoundStage } from './DrawbluffLiveStage';
import { createDrawbluffRoomSummarySettings } from './drawbluffRoomAdapter';
import { useDrawbluffRoomState } from './hooks/useDrawbluffRoomState';

type DrawbluffRoomScreenProps = GameRoomScreenProps<'drawbluff'> & {
  readonly session: DrawbluffRoomSession;
  /** 模块声明的本局复盘（defineClientGameModule 的 review）；房间只渲染这一份。 */
  readonly review: RoomReviewContribution<DrawbluffView>;
  readonly media?: DrawbluffMedia;
};

/** 使用平台入场生命周期处理直链、加入与重连。 */
export function DrawbluffRoomScreen(props: DrawbluffRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <DrawbluffRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

function DrawbluffRoomContent(
  props: DrawbluffRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  const [information, setInformation] = useState<RoomInformation>(null);
  const screen = useDrawbluffRoomState({ ...props, readingInformation: information !== null });
  const config = screen.state.config;
  const isLobby = screen.state.phase.kind === 'lobby';
  const settings = createDrawbluffRoomSummarySettings(config);
  const openGuide = () => setInformation('guide');
  const openConfiguration = () => setInformation('configuration');
  return (
    <RoomShell
      model={screen.shellModel}
      phaseLabel={
        isLobby ? '待开局' : screen.state.phase.kind === 'ended' ? '本局结束' : '游戏进行中'
      }
      round={
        isLobby
          ? roomLobby({
              label: '开始游戏',
              occupiedSeats: getDrawbluffOccupiedSeatCount(screen.state),
            })
          : ROOM_ROUND_DEALT
      }
      // No shared night steps in this game.
      stepHeading={null}
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('drawbluff'),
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
                  title="画里有话"
                  illustration={
                    <InkWash src={gameGuideCover('drawbluff')} className="ink-landscape" />
                  }
                  playerCount={config.numberOfPlayers}
                  settings={settings}
                />
              ),
            }
          : screen.state.phase.kind === 'ended'
            ? {
                kind: 'workspace',
                element: (
                  <DrawbluffRoundStage
                    key={`${screen.state.gameSequence}:${screen.state.match?.round}`}
                    screen={screen}
                    media={props.media ?? drawbluffMedia}
                  />
                ),
              }
            : {
                kind: 'stage',
                hud: requireStageHud(screen.stageHud),
                element: (
                  <DrawbluffRoundStage
                    key={`${screen.state.gameSequence}:${screen.state.match?.round}`}
                    screen={screen}
                    media={props.media ?? drawbluffMedia}
                  />
                ),
              }
      }
      leadingExtraActions={null}
      profileDetailsRenderer={(userId, onGamesPlayedChange) => (
        <DrawbluffStatsPanel userId={userId} onGamesPlayedChange={onGamesPlayedChange} />
      )}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="画里有话"
            playerCount={config.numberOfPlayers}
            guide={
              <GameRules
                doc={DRAWBLUFF_RULES}
                placement="room"
                room={roomSettingsRules(settings)}
              />
            }
            configuration={
              <RoomGameSettings settings={settings} flow={DRAWBLUFF_RULES.quickStart.flow} />
            }
            onClose={() => setInformation(null)}
          />
          {screen.reviewOverlay}
        </>
      }
    />
  );
}

/** The hook builds the bar for every in-play phase; a stage without one is a wiring bug. */
function requireStageHud(hud: RoomStageHudModel | null): RoomStageHudModel {
  if (hud === null) throw new Error('[FAIL-FAST] drawbluff(hud): in-play phase has no stage bar');
  return hud;
}
