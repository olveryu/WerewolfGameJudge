/** 聚会工具房间：独立骰盅、身份轮次和共用入座名单。 */
import './ToolboxRoomScreen.css';

import {
  hasEnoughToolboxCards,
  type ToolboxView,
} from '@game-judge/game-engine/games/toolbox/public';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';

import { GameRules } from '@/components/GameRules';
import { KeyLook } from '@/components/keyPress';
import { useOverlayContent } from '@/components/useOverlayContent';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import {
  NO_INTRO_ACTIONS,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { RoomBoardHeader } from '@/features/room/components/RoomActionStatus';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings, RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomShell } from '@/features/room/components/RoomShell';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { resolveLobbyTitle } from '@/features/room/model/resolveRoomBoardStatus';
import {
  buildGuideAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import { countSetting } from '@/features/room/model/RoomGameSetting';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { TESTIDS } from '@/testids';
import { useWarmImages } from '@/utils/useWarmImages';

import type { ToolboxRoomSession } from '../model/ToolboxRoomSession';
import { toolboxRoomRules } from '../rules';
import { ToolboxDiceDialog } from './ToolboxDiceCup';
import {
  createToolboxIdentityBoardSections,
  toolboxIdentityBackground,
  toToolboxIdentityIntro,
} from './toolboxIdentityBoard';
import { ToolboxIdentityViewDialog } from './ToolboxIdentityPanel';
import { describeToolboxSettings } from './toolboxRoomAdapter';
import { ToolboxRoster } from './ToolboxRoster';
import { type ToolboxRoomScreenState, useToolboxRoomState } from './useToolboxRoomState';

type ToolboxRoomScreenProps = GameRoomScreenProps<'toolbox'> & {
  readonly session: ToolboxRoomSession;
  readonly review: RoomReviewContribution<ToolboxView>;
};

/** 使用平台入场生命周期处理直链、加入与重连。 */
export function ToolboxRoomScreen(props: ToolboxRoomScreenProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary
      room={props.room}
      session={props.session}
      onExit={() => exitRoomFlow(navigate)}
    >
      {(entryController) => <ToolboxRoomContent {...props} entryController={entryController} />}
    </RoomEntryBoundary>
  );
}

function toolboxLobbyTitle({ view, shellModel }: ToolboxRoomScreenState) {
  if (view.phase.kind !== 'preparing') return null;
  if (!view.config.tools.includes('identity')) return '工具可用';
  const { seatedCount } = view.phase;
  if (shellModel.viewer.isHost && seatedCount > 0) {
    if (shellModel.commands.lookOf(HOST_ACTION_KEYS.startGame) === KeyLook.held)
      return '正在提交操作…';
    if (!hasEnoughToolboxCards(view.config.identity, seatedCount)) return '等待房主开始游戏';
  }
  return resolveLobbyTitle(shellModel, '开始游戏', seatedCount === 0);
}

function ToolboxRoomContent(
  props: ToolboxRoomScreenProps & { readonly entryController: RoomEntryController },
) {
  const screen = useToolboxRoomState(props);
  const [information, setInformation] = useState<RoomInformation>(null);
  const [previewRoleId, setPreviewRoleId] = useState<string | null>(null);
  const { view } = screen;
  const isPreparing = view.phase.kind === 'preparing';
  const settings = describeToolboxSettings(view.config);
  const identity = view.config.tools.includes('identity') ? view.config.identity : null;
  useWarmImages(
    identity === null ? [] : [toolboxIdentityBackground.url],
    'toolbox identity',
    'current',
  );
  const rolePreview = useOverlayContent(identity === null ? null : previewRoleId);
  const lineup = identity && {
    sections: createToolboxIdentityBoardSections(identity),
    onRolePress: setPreviewRoleId,
  };
  return (
    <RoomShell
      model={screen.shellModel}
      // No shared night steps in this game.
      stepHeading={null}
      phaseLabel="工具可用"
      // The lobby has no numbered seats, so it has no seat call.
      round={isPreparing ? roomLobby(null) : ROOM_ROUND_DEALT}
      directory={{
        main: [],
        guide: buildGuideAction({
          testID: TESTIDS.roomGuideButton('toolbox'),
          onPress: () => setInformation('guide'),
        }),
        strategy: null,
        manual: [],
        openConfiguration: isPreparing ? null : () => setInformation('configuration'),
      }}
      content={{
        kind: 'workspace',
        element: (
          <div className="toolbox-room">
            <div className="room-board-information">
              <RoomBoardHeader
                gameType={screen.shellModel.gameType}
                model={screen.shellModel.playerActions}
                isAudioPlaying={screen.shellModel.isAudioPlaying}
                identityBoard={lineup ? { progress: null } : null}
                board={{
                  phaseLabel: isPreparing ? null : '已发牌',
                  lobbyTitle: toolboxLobbyTitle(screen),
                  lobbyDetail:
                    view.phase.kind === 'preparing'
                      ? { label: '已入座', current: view.phase.seatedCount, unit: '人' }
                      : null,
                  icon: null,
                  gameStatus: null,
                  notices: [],
                }}
              />
              {isPreparing && (
                <RoomGameSummary
                  lineup={lineup}
                  title="聚会工具"
                  playerCount={view.memberCount}
                  settings={
                    identity
                      ? [countSetting('cards', '每人', identity.cardsPerPlayer, '张')]
                      : settings
                  }
                />
              )}
            </div>
            {screen.membershipFailed && (
              <div role="alert">
                <p>进入房间未成功，请重试。</p>
                <Button onClick={screen.retryMembership}>重试进入</Button>
              </div>
            )}
            <ToolboxLiveRoster screen={screen} />
          </div>
        ),
      }}
      leadingExtraActions={null}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            gameTitle="聚会工具"
            playerCount={null}
            guide={<GameRules doc={toolboxRoomRules(view.config)} placement="room" room={null} />}
            configuration={
              <>
                {lineup && <BoardInfoContent {...lineup} footer={null} />}
                <RoomGameSettings settings={settings} />
              </>
            }
            onClose={() => setInformation(null)}
          />
          {rolePreview.content !== null && identity !== null && (
            <RoleIntroDialog
              open={rolePreview.open}
              onExitComplete={rolePreview.onExitComplete}
              intro={toToolboxIdentityIntro(identity, rolePreview.content)}
              gameType="toolbox"
              actions={NO_INTRO_ACTIONS}
              onClose={() => setPreviewRoleId(null)}
              testIds={ROLE_INTRO_TEST_IDS}
            />
          )}
          <ToolboxDialogs screen={screen} />
        </>
      }
    />
  );
}

function ToolboxLiveRoster({ screen }: { readonly screen: ToolboxRoomScreenState }) {
  const { view } = screen;
  const members = view.roster.map((member) => {
    return {
      id: member.userId,
      name: member.profile.displayName,
      avatarUrl: member.profile.avatarUrl || null,
      seated: member.isSeated,
    };
  });
  return (
    <ToolboxRoster
      members={members}
      viewerId={view.viewerUserId}
      isHost={view.hostUserId === view.viewerUserId}
      isLocked={view.phase.kind === 'active' || screen.isLocked}
      removeKey={(userId) =>
        commandSubmitKey(`toolbox-seat-remove-${userId}`, '移出座位', (actionKey) =>
          screen.submit('移出座位', { type: 'toolbox.seat.remove', userId }, { actionKey }),
        )
      }
    />
  );
}

/**
 * 行动区与菜单打开的弹窗；每个弹窗只在对应工具可用时出现。关闭后弹窗带着原内容播完退场；
 * 本次使用结束时弹窗随之消失（那次使用的内容已不在）。
 */
function ToolboxDialogs({ screen }: { readonly screen: ToolboxRoomScreenState }): ReactNode {
  const { view, submit, isLocked, closeDialog } = screen;
  const shown = useOverlayContent(screen.dialog);
  const dialog = shown.content;
  if (dialog === null || screen.isDialogExpired) return null;
  const presence = { open: shown.open, onExitComplete: shown.onExitComplete };
  switch (dialog) {
    case 'dice': {
      if (view.dice === null) {
        if (!shown.open) return null;
        throw new Error('[FAIL-FAST] dice dialog requires an enabled dice tool');
      }
      const { cup, instanceId } = view.dice;
      return (
        <ToolboxDiceDialog
          {...presence}
          cup={cup}
          isLocked={isLocked}
          onClose={closeDialog}
          onRoll={(actionKey) =>
            submit(
              '摇骰',
              { type: 'toolbox.dice.roll', instanceId, cupVersion: cup.version },
              { actionKey },
            )
          }
          onReveal={(actionKey) =>
            submit(
              '掀开骰盅',
              { type: 'toolbox.dice.reveal', instanceId, cupVersion: cup.version },
              { actionKey },
            )
          }
          onSetCount={(count, actionKey) =>
            submit(
              '调整骰子数量',
              { type: 'toolbox.dice.setCount', instanceId, count, cupVersion: cup.version },
              { actionKey },
            )
          }
          onToggleHold={(dieId, actionKey) =>
            submit(
              '固定骰子',
              { type: 'toolbox.dice.toggleHold', instanceId, dieId, cupVersion: cup.version },
              { actionKey },
            )
          }
        />
      );
    }
    case 'draw': {
      if (view.phase.kind !== 'active' || view.phase.participation.kind !== 'participant') {
        if (!shown.open) return null;
        throw new Error('[FAIL-FAST] identity dialog requires a participant hand');
      }
      return (
        <ToolboxIdentityViewDialog
          {...presence}
          config={view.phase.identity.config}
          hand={view.phase.participation.hand}
          onClose={closeDialog}
        />
      );
    }
  }
}
import { Button } from '@/components/Button';
