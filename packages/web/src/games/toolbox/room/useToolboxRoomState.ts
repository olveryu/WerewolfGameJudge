/**
 * 组装共享房间控制器与聚会工具的观看者视图；Screen 只消费本接口渲染。
 */

import type {
  ToolboxPublicCommand,
  ToolboxView,
} from '@game-judge/game-engine/games/toolbox/public';
import { useEffect, useRef, useState } from 'react';

import type { User } from '@/contexts/AuthContext';
import {
  type ReadyRoomSession,
  useReadyRoomSession,
} from '@/features/room/controllers/useReadyRoomSession';
import type { RoomEntryController } from '@/features/room/controllers/useRoomEntryController';
import { useRoomPresentationController } from '@/features/room/controllers/useRoomPresentationController';
import { useRoomProfileController } from '@/features/room/controllers/useRoomProfileController';
import { commandKeyPress } from '@/features/room/model/commandKeyPress';
import { createPublicRoomProfile } from '@/features/room/model/createSeatProfile';
import { createViewProfilesCapability } from '@/features/room/model/RoomCapabilities';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { showNoticeToast } from '@/utils/alertPresets';

import type { ToolboxRoomSession } from '../model/ToolboxRoomSession';
import {
  createToolboxCapabilities,
  createToolboxHostManagement,
  createToolboxPlayerActions,
  createToolboxRoomShellModel,
  type ToolboxRoomDialog,
} from './toolboxRoomAdapter';
import { getToolboxRoomCommandFailureMessage } from './toolboxRoomCommandFailureMessage';

/** 离开房间（壳层返回键）提交时的 actionKey：返回键在途时 busy，别的命令在途时被锁住。 */
const TOOLBOX_LEAVE_ACTION_KEY = 'toolbox-leave-room';

/** 房间 Screen 的显式契约。 */
export interface ToolboxRoomScreenState {
  readonly view: ToolboxView;
  readonly user: User;
  readonly shellModel: RoomShellModel;
  readonly submit: ReadyRoomSession<ToolboxView, ToolboxPublicCommand>['submit'];
  /** 连接不可提交或本人不在房间时为 true（命令在途由各键的 commandKeyPress 处理）。 */
  readonly isLocked: boolean;
  /** 房间单飞提交的在途状态，供 commandKeyPress 区分 busy 键与被锁住的键。 */
  readonly submission: { readonly isSubmitting: boolean; readonly pendingActionKey: string | null };
  readonly membershipFailed: boolean;
  readonly retryMembership: () => void;
  readonly openOwnProfile: () => void;
  /** 当前打开的工具弹窗。 */
  readonly dialog: ToolboxRoomDialog | null;
  readonly isDialogExpired: boolean;
  readonly openDialog: (dialog: ToolboxRoomDialog) => void;
  readonly closeDialog: () => void;
}

/** 弹窗绑定工具实例；工具关闭或重新启用时旧弹窗不会再出现。 */
function useToolboxDialog(view: ToolboxView) {
  const [opened, setOpened] = useState<{
    readonly instanceId: string;
    readonly dialog: ToolboxRoomDialog;
  } | null>(null);
  const notifiedRef = useRef<typeof opened>(null);
  const diceId = view.dice?.instanceId ?? null;
  const identityId = view.phase.kind === 'active' ? view.phase.sessionId : null;
  const currentId = opened?.dialog === 'dice' ? diceId : identityId;
  const dialog = opened !== null && opened.instanceId === currentId ? opened.dialog : null;
  useEffect(() => {
    if (opened === null || opened.instanceId === currentId || notifiedRef.current === opened)
      return;
    notifiedRef.current = opened;
    showNoticeToast(
      opened.dialog === 'dice' ? '骰子已关闭' : '身份已结束',
      opened.dialog === 'dice' ? '房主已取消选择骰子。' : '本次身份已清空。',
    );
  }, [opened, currentId]);
  const openDialog = (next: ToolboxRoomDialog) => {
    const instanceId = next === 'dice' ? diceId : identityId;
    if (instanceId === null)
      throw new Error(`[FAIL-FAST] toolbox dialog ${next} requires an active tool`);
    setOpened({ instanceId, dialog: next });
  };
  return {
    dialog,
    isDialogExpired: opened !== null && opened.instanceId !== currentId,
    openDialog,
    closeDialog: () => setOpened(null),
  };
}

/** 进入房间即以账号成为成员；成员身份决定能否入座。 */
function useToolboxMembership(
  view: ToolboxView,
  user: User,
  isLive: boolean,
  submit: ToolboxRoomScreenState['submit'],
  isExiting: boolean,
  isSubmitting: boolean,
): { readonly membershipFailed: boolean; readonly retryMembership: () => void } {
  const joinRequestedRef = useRef(false);
  const [membershipFailed, setMembershipFailed] = useState(false);
  const [retryGeneration, setRetryGeneration] = useState(0);
  if (view.viewerUserId !== user.id)
    throw new Error('[FAIL-FAST] Auth profile does not match the active room identity');
  useEffect(() => {
    if (!isLive) {
      joinRequestedRef.current = false;
      return;
    }
    if (view.isViewerMember || isExiting || isSubmitting || joinRequestedRef.current) return;
    joinRequestedRef.current = true;
    void submit(
      '进入房间',
      { type: 'toolbox.member.join', profile: createPublicRoomProfile(user) },
      { actionKey: null },
    ).then((success) => setMembershipFailed(!success));
  }, [isExiting, isLive, isSubmitting, retryGeneration, submit, user, view.isViewerMember]);
  return {
    membershipFailed: membershipFailed && !view.isViewerMember,
    retryMembership: () => {
      joinRequestedRef.current = false;
      setRetryGeneration((generation) => generation + 1);
    },
  };
}

/** 把当前就绪 session 绑定到房间壳控制器与命令上。 */
export function useToolboxRoomState(
  props: GameRoomScreenProps<'toolbox'> & {
    readonly session: ToolboxRoomSession;
    readonly entryController: RoomEntryController;
  },
): ToolboxRoomScreenState {
  const { room, entryController } = props;
  const { user, state, submit, submitOperation, isSubmitting, pendingActionKey } =
    useReadyRoomSession(props.session, getToolboxRoomCommandFailureMessage);
  const dialogs = useToolboxDialog(state);
  const isHost = state.hostUserId === user.id;
  const isLive = entryController.connection.status.kind === 'live';
  const [isExiting, setIsExiting] = useState(false);
  const membership = useToolboxMembership(state, user, isLive, submit, isExiting, isSubmitting);
  const { share, titleActions, gachaStatus } = useRoomPresentationController({
    roomCode: room.roomCode,
    gameDisplayName: '聚会工具',
    isHost,
    entryReason: props.entryReason,
  });
  // Toolbox members have no seats: the card carries no seat action, only the room's submission.
  const profile = useRoomProfileController<ToolboxView>({
    myUserId: user.id,
    submission: { isSubmitting, pendingActionKey, submit: submitOperation },
  });
  const capabilities = createToolboxCapabilities({
    view: state,
    configureGame: props.onOpenRoomSettings,
    canViewProfiles: createViewProfilesCapability(true, profile.open),
    shareRoom: share.open,
  });
  const back = commandKeyPress(
    { isSubmitting, pendingActionKey },
    TOOLBOX_LEAVE_ACTION_KEY,
    async (actionKey) => {
      if (!state.isViewerMember) {
        entryController.requestExit(false);
        return;
      }
      setIsExiting(true);
      const isLeft = await submit('离开房间', { type: 'toolbox.member.leave' }, { actionKey });
      if (isLeft) entryController.requestExit(false);
      else setIsExiting(false);
    },
  );
  const shellModel = createToolboxRoomShellModel({
    view: state,
    roomCode: room.roomCode,
    isSubmitting,
    pendingActionKey,
    capabilities,
    onBack: back,
    onTitlePress: titleActions.handleTitlePress,
    onTitleLongPress: titleActions.handleTitleLongPress,
    user,
    gachaStatus,
    onUserActionPress: props.onOpenUserSettings,
    connection: entryController.connection,
    share,
    playerActions: createToolboxPlayerActions({
      view: state,
      isSubmitting,
      pendingActionKey,
      submit,
      openDialog: dialogs.openDialog,
    }),
    profileSelection: profile.selection,
    onProfileClose: profile.close,
    buildHostManagement: () =>
      createToolboxHostManagement({
        view: state,
        capabilities,
        flight: { isSubmitting, pendingActionKey },
        submit,
        openDialog: dialogs.openDialog,
      }),
  });
  return {
    view: state,
    user,
    shellModel,
    submit,
    isLocked: !isLive || !state.isViewerMember,
    submission: { isSubmitting, pendingActionKey },
    ...membership,
    openOwnProfile: () =>
      profile.open({
        seat: null,
        occupant: { kind: 'human', userId: user.id },
        rosterName: user.displayName ?? '匿名玩家',
      }),
    ...dialogs,
  };
}
