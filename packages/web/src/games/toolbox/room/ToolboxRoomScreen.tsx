/** 聚会工具房间：独立骰盅、身份轮次和共用入座名单。 */
import './ToolboxRoomScreen.css';

import type { ToolboxView } from '@game-judge/game-engine/games/toolbox/public';
import { type ReactNode, useState } from 'react';
import { useNavigate } from 'react-router';

import { useOverlayContent } from '@/components/useOverlayContent';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import {
  NO_INTRO_ACTIONS,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSettings, RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import {
  type RoomInformation,
  RoomInformationDialog,
} from '@/features/room/components/RoomInformationDialog';
import { RoomShell } from '@/features/room/components/RoomShell';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { commandKeyPress } from '@/features/room/model/commandKeyPress';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { RoomReviewContribution } from '@/features/room/review/types';
import { TESTIDS } from '@/testids';

import type { ToolboxRoomSession } from '../model/ToolboxRoomSession';
import { ToolboxGuide } from '../screens/ToolboxGuideScreen';
import {
  TOOLBOX_DICE_ACTION_KEYS,
  ToolboxDiceDialog,
  toolboxDiceHoldActionKey,
} from './ToolboxDiceCup';
import { createToolboxIdentityBoardSections, toToolboxIdentityIntro } from './toolboxIdentityBoard';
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
  const rolePreview = useOverlayContent(identity === null ? null : previewRoleId);
  const board =
    identity === null ? null : (
      <BoardInfoContent
        sections={createToolboxIdentityBoardSections(identity)}
        onRolePress={setPreviewRoleId}
        footer={null}
      />
    );
  return (
    <RoomShell
      model={screen.shellModel}
      // No shared night steps in this game.
      stepHeading={null}
      phaseLabel="工具可用"
      directory={{
        main: [],
        manual: [
          {
            key: 'guide',
            label: '玩法',
            category: 'resource',
            icon: 'book-outline',
            testID: TESTIDS.roomGuideButton('toolbox'),
            opensDialog: true,
            state: { kind: 'ready', onPress: () => setInformation('guide') },
          },
        ],
        openConfiguration: isPreparing ? null : () => setInformation('configuration'),
      }}
      content={{
        kind: 'workspace',
        element: (
          <div className="toolbox-room">
            <RoomGameSummary
              title="聚会工具"
              playerCount={view.memberCount}
              settings={settings}
              guide={null}
              collapsed={!isPreparing}
            >
              {board}
            </RoomGameSummary>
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
      trailingExtraActions={null}
      gameOverlays={
        <>
          <RoomInformationDialog
            information={information}
            guideTitle="聚会工具玩法"
            guide={<ToolboxGuide embedded />}
            configuration={
              <>
                {board}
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
      removeKey={(userId) => {
        const actionKey = `toolbox-seat-remove-${userId}`;
        return commandKeyPress(screen.submission, actionKey, () =>
          screen.submit('移出座位', { type: 'toolbox.seat.remove', userId }, { actionKey }),
        );
      }}
    />
  );
}

/**
 * 行动区与菜单打开的弹窗；每个弹窗只在对应工具可用时出现。关闭后弹窗带着原内容播完退场；
 * 本次使用结束时弹窗随之消失（那次使用的内容已不在）。
 */
function ToolboxDialogs({ screen }: { readonly screen: ToolboxRoomScreenState }): ReactNode {
  const { view, submit, isLocked, submission, closeDialog } = screen;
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
          submission={submission}
          onClose={closeDialog}
          onRoll={() =>
            submit(
              '摇骰',
              { type: 'toolbox.dice.roll', instanceId, cupVersion: cup.version },
              { actionKey: TOOLBOX_DICE_ACTION_KEYS.roll },
            )
          }
          onReveal={() =>
            submit(
              '掀开骰盅',
              { type: 'toolbox.dice.reveal', instanceId, cupVersion: cup.version },
              { actionKey: TOOLBOX_DICE_ACTION_KEYS.reveal },
            )
          }
          onSetCount={(count, actionKey) =>
            submit(
              '调整骰子数量',
              { type: 'toolbox.dice.setCount', instanceId, count, cupVersion: cup.version },
              { actionKey },
            )
          }
          onToggleHold={(dieId) =>
            submit(
              '固定骰子',
              { type: 'toolbox.dice.toggleHold', instanceId, dieId, cupVersion: cup.version },
              { actionKey: toolboxDiceHoldActionKey(dieId) },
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
