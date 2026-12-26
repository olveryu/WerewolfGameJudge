import '@/games/toolbox/room/ToolboxRoomScreen.css';
import '@/games/toolbox/room/ToolboxIdentityPanel.css';
import '@/games/toolbox/config/ToolboxConfigScreen.css';

import {
  countToolboxIdentityCards,
  projectToolboxStateForUser,
  type ToolboxConfig,
  type ToolboxIdentityConfig,
  type ToolboxPublicCommand,
  type ToolboxState,
  type ToolboxTool,
} from '@game-judge/game-engine/games/toolbox/public';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import { PanelDialog } from '@/components/PanelDialog';
import { useOverlayContent } from '@/components/useOverlayContent';
import { RoomEntryBoundary } from '@/features/room/components/RoomEntryBoundary';
import { RoomGameSummary } from '@/features/room/components/RoomGameSummary';
import { RoomShell } from '@/features/room/components/RoomShell';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { createRoomShellModel } from '@/features/room/model/createRoomShellModel';
import { buildStartGameAction, hostActionTask } from '@/features/room/model/hostManagementActions';
import type { RoomPlayerAction } from '@/features/room/model/RoomAction';
import type { RoomRecord } from '@/features/room/model/RoomDirectory';
import {
  buildGuideAction,
  ROOM_ROUND_DEALT,
  roomLobby,
} from '@/features/room/model/roomDirectoryActions';
import { ToolboxIdentitySetupDialog } from '@/games/toolbox/config/ToolboxIdentityEditor';
import type { ToolboxRoomSession } from '@/games/toolbox/model/ToolboxRoomSession';
import { ToolboxDiceDialog } from '@/games/toolbox/room/ToolboxDiceCup';
import { ToolboxIdentityViewDialog } from '@/games/toolbox/room/ToolboxIdentityPanel';
import { ToolboxRoster, type ToolboxRosterMember } from '@/games/toolbox/room/ToolboxRoster';
import { useToolboxRoomState } from '@/games/toolbox/room/useToolboxRoomState';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import type { PreviewPopulation } from './previewGames';

/** The mock applies every change locally: a submit key's command resolves at once. */
const applyLocally = (apply: () => void) => async (): Promise<void> => {
  apply();
};

interface MockProps {
  readonly room: RoomRecord<'toolbox'>;
  readonly session: ToolboxRoomSession;
  readonly phase: string;
  readonly viewer: string;
  readonly population: PreviewPopulation;
  readonly initialDiceState: ToolboxState;
  readonly resetDiceState: ToolboxState;
  readonly initialConfig: ToolboxConfig;
  readonly applyCommand: (
    state: ToolboxState,
    userId: string,
    command: ToolboxPublicCommand,
  ) => ToolboxState;
}

interface IdentitySample {
  readonly config: ToolboxIdentityConfig;
  readonly hand: readonly number[] | null;
}

function initialMembers(population: PreviewPopulation): ToolboxRosterMember[] {
  return [
    { id: 'host', name: '房主', avatarUrl: null, seated: true },
    { id: 'u1', name: '小明', avatarUrl: null, seated: true },
    { id: 'spectator', name: '预览玩家', avatarUrl: null, seated: false },
    ...Array.from({ length: population.otherPlayers }, (_, index) => ({
      id: `preview-member-${index + 1}`,
      name: `玩家 ${index + 1}`,
      avatarUrl: null,
      seated: index < population.seatedOthers,
    })),
  ];
}

function createIdentitySample(
  config: ToolboxIdentityConfig,
  viewerSeated: boolean,
): IdentitySample {
  if (!viewerSeated) return { config, hand: null };
  const cards = config.identities.flatMap((identity, index) =>
    Array.from({ length: identity.count }, () => index),
  );
  if (cards.length < config.cardsPerPlayer)
    throw new Error('[FAIL-FAST] identity preview has too few cards');
  return { config, hand: cards.slice(0, config.cardsPerPlayer) };
}

function participantDice(state: ToolboxState) {
  const { dice } = projectToolboxStateForUser(state, 'u1');
  if (dice === null) throw new Error('[FAIL-FAST] independent toolbox mock requires a dice cup');
  return dice;
}

export function IndependentToolboxRoom(props: MockProps) {
  const navigate = useNavigate();
  return (
    <RoomEntryBoundary room={props.room} session={props.session} onExit={() => void navigate('/')}>
      {(entryController) => (
        <IndependentToolboxContent {...props} entryController={entryController} />
      )}
    </RoomEntryBoundary>
  );
}

function IndependentToolboxContent(
  props: MockProps & { readonly entryController: RoomEntryController },
) {
  const [members, setMembers] = useState(() => initialMembers(props.population));
  const [config, setConfig] = useState(props.initialConfig);
  const [diceState, setDiceState] = useState(props.initialDiceState);
  const [round, setRound] = useState<IdentitySample | null>(() => {
    if (props.phase === 'preparing') return null;
    const viewer = initialMembers(props.population).find((member) => member.id === props.viewer);
    if (viewer === undefined)
      throw new Error('[FAIL-FAST] toolbox mock viewer is not a room member');
    return createIdentitySample(props.initialConfig.identity, viewer.seated);
  });
  const [dialog, setDialog] = useState<'dice' | 'viewIdentity' | 'settings' | 'editor' | null>(
    null,
  );
  const shown = useOverlayContent(dialog);
  const screen = useToolboxRoomState({
    room: props.room,
    session: props.session,
    entryController: props.entryController,
    entryReason: null,
    onOpenMusicSettings: () => showNoticeToast('离线预览', '此入口未接入预览。'),
    onOpenUserSettings: () => showNoticeToast('离线预览', '此入口未接入预览。'),
    onOpenRoomSettings: () => setDialog('settings'),
  });
  const me = members.find((member) => member.id === props.viewer);
  if (me === undefined) throw new Error('[FAIL-FAST] toolbox mock viewer is not a room member');
  const isHost = props.viewer === 'host';
  const isActive = round !== null;
  const seatedCount = members.filter((member) => member.seated).length;
  const required = seatedCount * config.identity.cardsPerPlayer;
  const total = countToolboxIdentityCards(config.identity);
  const startReason =
    seatedCount === 0 ? '请先入座' : total < required ? `身份牌还差 ${required - total} 张` : null;
  const { cup, instanceId } = participantDice(diceState);
  const hand = round?.hand ?? null;

  const changeSeat = (id: string, seated: boolean) => {
    if (isActive) throw new Error('[FAIL-FAST] identity round locks the roster');
    setMembers((previous) =>
      previous.map((member) => (member.id === id ? { ...member, seated } : member)),
    );
  };
  const toggleTool = (tool: ToolboxTool) => {
    if (tool === 'identity' && isActive)
      throw new Error('[FAIL-FAST] cannot disable identity during a round');
    const enabled = config.tools.includes(tool);
    setConfig({
      ...config,
      tools: enabled ? config.tools.filter((item) => item !== tool) : [...config.tools, tool],
    });
    if (tool === 'dice' && enabled) {
      setDiceState(props.resetDiceState);
      if (dialog === 'dice') {
        setDialog(null);
        showNoticeToast('骰子已关闭', '房主已取消选择骰子。');
      }
    }
  };
  const startRound = () => {
    if (seatedCount === 0 || total < required) {
      showNoticeToast(
        '无法开始游戏',
        seatedCount === 0 ? '请先入座。' : `身份牌还差 ${required - total} 张。`,
      );
      return;
    }
    setRound(createIdentitySample(config.identity, me.seated));
  };
  const endRound = () => {
    setRound(null);
    setDialog(null);
    showNoticeToast('身份已结束', '本次身份已清空。');
  };
  const updateDice = (command: ToolboxPublicCommand) =>
    setDiceState((current) => props.applyCommand(current, 'u1', command));
  const actions: RoomPlayerAction[] = [
    ...(!isActive
      ? [
          {
            key: 'seat',
            label: me.seated ? '离座' : '入座',
            category: 'player' as const,
            audience: 'anyone' as const,
            standing: 'available' as const,
            press: {
              kind: 'submit' as const,
              submit: commandSubmitKey(
                'seat',
                me.seated ? '离座' : '入座',
                applyLocally(() => changeSeat(me.id, !me.seated)),
              ),
            },
          },
        ]
      : []),
    ...(config.tools.includes('dice')
      ? [
          {
            key: 'dice',
            label: '骰子',
            category: 'player' as const,
            audience: 'anyone' as const,
            standing: 'available' as const,
            press: { kind: 'open' as const, onPress: () => setDialog('dice') },
          },
        ]
      : []),
    ...(isActive && hand !== null
      ? [
          {
            key: 'viewIdentity',
            label: '查看身份',
            category: 'player' as const,
            audience: 'anyone' as const,
            standing: 'available' as const,
            press: { kind: 'open' as const, onPress: () => setDialog('viewIdentity') },
          },
        ]
      : []),
  ];
  const base = screen.shellModel;
  const viewer = me.seated
    ? { userId: me.id, isHost, seat: null, participation: 'seatless' as const }
    : { userId: me.id, isHost, seat: null };
  const model = createRoomShellModel({
    ...base,
    viewer,
    phase: isActive ? 'identity-active' : 'ready',
    seatSource: base.seats.source,
    seatsVisuallyDisabled: base.seats.visuallyDisabled,
    onSeatPress: base.seats.onSeatPress,
    onBotSeatLongPress: base.seats.onBotSeatLongPress,
    playerActions: { actions, group: null, message: null, progress: null },
    buildHostManagement: () => ({
      task: config.tools.includes('identity') && !isActive ? hostActionTask('start-game') : null,
      actions: [
        ...(config.tools.includes('identity') && !isActive
          ? [
              buildStartGameAction({
                submit: applyLocally(startRound),
                isEnabled: startReason === null,
                disabledReason: startReason,
              }),
            ]
          : []),
        ...(isActive
          ? [
              {
                key: 'endIdentity',
                label: '结束身份',
                category: 'danger' as const,
                icon: 'stop-circle-outline' as const,
                confirmation: {
                  title: '结束身份？',
                  body: '结束后将清空本次身份。',
                  tone: 'danger' as const,
                  confirmLabel: '结束身份',
                },
                press: {
                  kind: 'submit' as const,
                  submit: commandSubmitKey('endIdentity', '结束身份', applyLocally(endRound)),
                },
              },
            ]
          : []),
        {
          key: 'settings',
          label: '设置工具',
          category: 'host',
          icon: 'options-outline',
          press: { kind: 'open', onPress: () => setDialog('settings') },
        },
      ],
    }),
  });
  const overlay = { open: shown.open, onExitComplete: shown.onExitComplete };
  return (
    <RoomShell
      model={model}
      stepHeading={null}
      phaseLabel="工具可用"
      // The lobby has no numbered seats, so it has no seat call.
      round={isActive ? ROOM_ROUND_DEALT : roomLobby(null)}
      directory={{
        main: [],
        guide: buildGuideAction({ testID: TESTIDS.roomGuideButton('toolbox'), onPress: () => {} }),
        strategy: null,
        manual: [],
        openConfiguration: null,
      }}
      content={{
        kind: 'workspace',
        element: (
          <div className="toolbox-room">
            <RoomGameSummary
              title="聚会工具"
              playerCount={members.length}
              settings={[
                {
                  icon: 'dice',
                  label: '已选工具',
                  value:
                    config.tools.map((tool) => (tool === 'dice' ? '骰子' : '身份牌')).join('、') ||
                    '无',
                },
              ]}
            />
            <ToolboxRoster
              members={members}
              viewerId={me.id}
              isHost={isHost}
              isLocked={isActive}
              removeKey={(id) =>
                commandSubmitKey(
                  `toolbox-seat-remove-${id}`,
                  '移出座位',
                  applyLocally(() => changeSeat(id, false)),
                )
              }
            />
          </div>
        ),
      }}
      leadingExtraActions={null}
      gameOverlays={
        <>
          {shown.content === 'dice' && (
            <ToolboxDiceDialog
              {...overlay}
              cup={cup}
              isLocked={false}
              onClose={() => setDialog(null)}
              onRoll={async () => {
                updateDice({ type: 'toolbox.dice.roll', instanceId, cupVersion: cup.version });
                return true;
              }}
              onReveal={async () => {
                updateDice({ type: 'toolbox.dice.reveal', instanceId, cupVersion: cup.version });
                return true;
              }}
              onSetCount={async (count) => {
                updateDice({
                  type: 'toolbox.dice.setCount',
                  instanceId,
                  count,
                  cupVersion: cup.version,
                });
                return true;
              }}
              onToggleHold={async (dieId) => {
                updateDice({
                  type: 'toolbox.dice.toggleHold',
                  instanceId,
                  dieId,
                  cupVersion: cup.version,
                });
                return true;
              }}
            />
          )}
          {shown.content === 'viewIdentity' && round !== null && hand !== null && (
            <ToolboxIdentityViewDialog
              {...overlay}
              config={round.config}
              hand={hand}
              onClose={() => setDialog(null)}
            />
          )}
          {shown.content === 'settings' && (
            <PanelDialog
              {...overlay}
              height="full"
              unsavedChanges={null}
              title="设置工具"
              onClose={() => setDialog(null)}
              footer={<Button onClick={() => setDialog(null)}>完成</Button>}
            >
              <fieldset className="toolbox-tool-options">
                <legend>本次工具</legend>
                <label className="toolbox-tool-option">
                  <Checkbox
                    checked={config.tools.includes('dice')}
                    onChange={() => toggleTool('dice')}
                  />
                  <span>
                    <strong>骰子</strong>
                    <small>摇骰并固定点数</small>
                  </span>
                </label>
                <label className="toolbox-tool-option">
                  <Checkbox
                    checked={config.tools.includes('identity')}
                    disabled={isActive}
                    onChange={() => toggleTool('identity')}
                  />
                  <span>
                    <strong>身份牌</strong>
                    <small>{isActive ? '身份进行中不能修改' : '开始游戏后自动分配身份'}</small>
                  </span>
                </label>
              </fieldset>
              {config.tools.includes('identity') && (
                <Button variant="secondary" disabled={isActive} onClick={() => setDialog('editor')}>
                  配置身份牌
                </Button>
              )}
            </PanelDialog>
          )}
          {shown.content === 'editor' && (
            <ToolboxIdentitySetupDialog
              {...overlay}
              initial={config.identity}
              title="配置身份牌"
              cardCountLabel="每人身份牌数量"
              requirement={{ playerCount: seatedCount, label: `已入座 ${seatedCount} 人` }}
              isAnonymous
              onDone={(identity) => {
                setConfig({ ...config, identity });
                setDialog('settings');
              }}
              onClose={() => setDialog('settings')}
            />
          )}
        </>
      }
    />
  );
}
