/** 画里有话房间：大厅走共享座位表；开局后是舞台工作区。 */

import {
  type DrawbluffView,
  getDrawbluffOccupiedSeatCount,
} from '@game-judge/game-engine/games/drawbluff/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { GameRules } from '@/components/GameRules';
import type { DrawingMediaTransport } from '@/features/drawing/services/createDrawingMediaTransport';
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
import { createAdultWordsSettingRow } from '@/features/room/model/RoomGameSetting';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import type { DrawbluffRoomSession } from '@/games/drawbluff/model/DrawbluffRoomSession';
import { TESTIDS } from '@/testids';

import { DrawbluffStatsPanel } from '../components/DrawbluffStatsPanel';
import { DRAWBLUFF_RULES } from '../rules';
import { drawbluffMedia } from '../services/drawbluffMedia';
import { DrawbluffRoundStage } from './DrawbluffLiveStage';
import { useDrawbluffRoomState } from './hooks/useDrawbluffRoomState';

type DrawbluffRoomScreenProps = GameRoomScreenProps<'drawbluff'> & {
  readonly session: DrawbluffRoomSession;
  /** 模块声明的本局复盘（defineClientGameModule 的 review）；房间只渲染这一份。 */
  readonly review: RoomReviewContribution<DrawbluffView>;
  readonly media?: DrawingMediaTransport<DrawbluffView>;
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
  const screen = useDrawbluffRoomState(props);
  const config = screen.state.config;
  const isLobby = screen.state.phase.kind === 'lobby';
  const [information, setInformation] = useState<RoomInformation>(null);
  const openGuide = () => setInformation('guide');
  const openConfiguration = () => setInformation('configuration');
  const settings = [createAdultWordsSettingRow(config)];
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
                hud: {
                  chips: [
                    {
                      key: 'round',
                      label: `第 ${screen.state.match?.round ?? 1} 轮`,
                      detail: null,
                      tone: 'neutral',
                    },
                  ],
                  roster: {
                    chipLabel: '玩家',
                    title: '本轮玩家',
                    sections: {
                      kind: 'progress',
                      groupTitles: { acting: '画手', pending: '等待', done: '已完成' },
                      actingSeat: screen.state.match?.currentPicture?.artistSeat ?? null,
                    },
                    pendingLabel: '等待',
                    isUrgent: false,
                  },
                  timer: { label: '行动', remainingSeconds: null, totalSeconds: null },
                  secondaryChips: [],
                },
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
            guideTitle="画里有话玩法"
            guide={<GameRules doc={DRAWBLUFF_RULES} placement="room" room={null} />}
            configuration={
              <>
                <p>{`画里有话（${config.numberOfPlayers}人）`}</p>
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
