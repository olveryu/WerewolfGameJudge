/**
 * Variant A, today's hand: the production hand projection, navigation and card component, fed the
 * way the werewolf adapter feeds them (one action is a card, several fold into a group).
 */
import { RoomActionHand } from '@/features/room/components/RoomActionHand';
import { RoomHostTaskHeader } from '@/features/room/components/RoomHostTaskHeader';
import { useRoomHandNavigation } from '@/features/room/hooks/useRoomHandNavigation';
import type { RoomHostAction, RoomPlayerAction } from '@/features/room/model/RoomAction';
import {
  buildRoomHand,
  type RoomHandDirectory,
  type RoomSelectionMode,
  selectionEscapeCardId,
} from '@/features/room/model/RoomHand';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import type { RoomPlayerActionModel } from '@/features/room/model/RoomPlayerActions';

import { LabFrame, openLabEntry } from './LabFrame';
import { LAB_HOST_TOOL_LABELS, type LabAction } from './scenarios';
import {
  confirmSeatInDialog,
  type LabSession,
  pressActionInDialog,
  useResultDialog,
} from './useLabSession';

const CANCEL_SELECTION_KEY = 'cancelSeatSelection';

function listStepActions(session: LabSession): readonly LabAction[] {
  const { scenario, outcome } = session;
  return outcome.kind === 'acting' ? scenario.actions : [];
}

function toPlayerAction(session: LabSession, action: LabAction): RoomPlayerAction {
  return {
    key: action.key,
    label: action.label,
    audience: 'participant',
    category: 'player',
    icon: action.kind === 'view' ? 'eye-outline' : 'hand-left-outline',
    opensDialog: action.kind !== 'pickSeat',
    state: {
      kind: 'ready',
      onPress: () =>
        action.kind === 'pickSeat' ? session.arm(action) : pressActionInDialog(session, action),
    },
  };
}

function buildPlayerActions(session: LabSession): RoomPlayerActionModel {
  const { scenario } = session;
  const base = { message: null, progress: null } as const;
  if (session.armed !== null) {
    const cancel: RoomPlayerAction = {
      key: CANCEL_SELECTION_KEY,
      label: '取消',
      audience: 'participant',
      category: 'player',
      icon: 'arrow-back',
      state: { kind: 'ready', onPress: () => session.arm(null) },
    };
    return { ...base, actions: [cancel], group: null };
  }
  const identity: readonly RoomPlayerAction[] = scenario.isLobby
    ? []
    : [
        {
          key: 'viewRole',
          label: '查看身份',
          audience: 'participant',
          category: 'resource',
          icon: 'eye-outline',
          opensDialog: true,
          state: { kind: 'ready', onPress: () => openLabEntry('查看身份') },
        },
      ];
  const stepActions = listStepActions(session)
    .filter((action) => action.key !== scenario.hostTaskKey)
    .map((action) => toPlayerAction(session, action));
  if (stepActions.length <= 1) {
    return {
      ...base,
      actions: [...stepActions.map((action) => ({ ...action, isPending: true })), ...identity],
      group: null,
    };
  }
  return {
    ...base,
    actions: identity,
    group: {
      key: `${scenario.id}:step`,
      label: scenario.stepTitle,
      icon: 'sparkles-outline',
      audience: 'participant',
      isPending: true,
      actions: stepActions,
    },
  };
}

function buildHostManagement(session: LabSession): RoomHostManagementModel | null {
  const { scenario } = session;
  if (!scenario.isHost) return null;
  const taskActions: readonly RoomHostAction[] = listStepActions(session).flatMap((action) =>
    action.key === scenario.hostTaskKey && action.kind === 'direct'
      ? [
          {
            key: action.key,
            label: action.label,
            category: 'host',
            icon: 'people-outline',
            opensDialog: true,
            state: { kind: 'ready', onPress: () => pressActionInDialog(session, action) },
          },
        ]
      : [],
  );
  const tools: readonly RoomHostAction[] = LAB_HOST_TOOL_LABELS.map((label) => ({
    key: label,
    label,
    category: label === '重新开始' ? 'danger' : 'host',
    icon: label === '重新开始' ? 'refresh-outline' : 'musical-notes-outline',
    opensDialog: true,
    state: { kind: 'ready', onPress: () => openLabEntry(label) },
  }));
  const [task] = taskActions;
  return {
    task: task === undefined ? null : { kind: 'action', actionKey: task.key },
    pendingActionKeys: taskActions.map((action) => action.key),
    actions: [...taskActions, ...tools],
  };
}

const DIRECTORY: RoomHandDirectory = {
  main: [],
  manual: ['玩法', '攻略', '笔记'].map((label) => ({
    key: label,
    label,
    category: 'resource',
    opensDialog: true,
    state: { kind: 'ready', onPress: () => openLabEntry(label) },
  })),
  openConfiguration: () => openLabEntry('本局配置'),
};

export function HandVariant({ session }: { readonly session: LabSession }) {
  useResultDialog(session);
  const { scenario, armed } = session;
  const playerActions = buildPlayerActions(session);
  const hostManagement = buildHostManagement(session);
  const selectionMode: RoomSelectionMode | undefined =
    armed === null ? undefined : { kind: 'player', escapeActionKey: CANCEL_SELECTION_KEY };
  const navigation = useRoomHandNavigation({
    surface: 'hand',
    selection:
      selectionMode === undefined
        ? null
        : { escapeCardId: selectionEscapeCardId(selectionMode, hostManagement) },
    hasManual: true,
    hasHost: hostManagement !== null,
    groupKey: playerActions.group?.key ?? null,
  });
  const hand = buildRoomHand({
    phase: scenario.id,
    isSubmitting: false,
    pendingActionKey: null,
    face: navigation.face,
    playerActions,
    hostManagement,
    directory: DIRECTORY,
    share: scenario.isLobby
      ? { isAllowed: true, execute: () => openLabEntry('分享房间') }
      : { isAllowed: false, reason: null },
    selectionMode,
    navigation,
  });
  return (
    <LabFrame
      session={session}
      seats={{
        eligible: armed?.eligible ?? null,
        selected: session.selectedSeat,
        onSeatTap: (seat) => {
          if (armed !== null) confirmSeatInDialog(session, armed, seat);
        },
      }}
    >
      <div className="lab-hand-dock">
        {hand.face.kind === 'host' && <RoomHostTaskHeader model={hostManagement} />}
        <RoomActionHand
          hand={hand}
          focusCardId={navigation.focus}
          onFocusTargetSettled={navigation.clearFocus}
          onBack={navigation.back}
        />
      </div>
    </LabFrame>
  );
}
