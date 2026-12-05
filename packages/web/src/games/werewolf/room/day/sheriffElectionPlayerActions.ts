/**
 * Pure sheriff-election player-action projection.
 *
 * Keeps room utilities separate from authoritative election commands and exposes at most one
 * prominent command. Voting opens the detailed ballot surface instead of changing seat taps.
 */

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import {
  AUDIO_PLAYBACK_LOCK_REASON,
  isAudioPlaybackLocked,
} from '@/features/room/model/audioPlaybackLock';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import {
  resolveCommandActionState,
  type RoomActionConfirmation,
  type RoomCommandIdleState,
  type RoomPlayerAction,
  type RoomPlayerStanding,
} from '@/features/room/model/RoomAction';
import type { RoomPlayerActionModel } from '@/features/room/model/RoomPlayerActions';
import { REVIEW_TITLE } from '@/features/room/review/reviewCopy';
import { TESTIDS } from '@/testids';

import {
  sheriffActionKey,
  type SheriffElectionCommand,
  type SheriffElectionPanelModel,
} from './useSheriffElection';

interface SheriffElectionPlayerActionsInput {
  readonly election: SheriffElectionPanelModel;
  readonly roomTools: readonly RoomPlayerAction[];
  /** The host's review lives in host management; the dock's trailing review tool is for everyone else. */
  readonly isHost: boolean;
  readonly isAudioPlaying: boolean;
  readonly openDetails: () => void;
}

interface SheriffElectionAction {
  readonly key: string;
  readonly label: string;
  readonly testID: string;
  /** The election command this key submits; null for a key that only opens the ballot. */
  readonly command: SheriffElectionCommand | null;
  /** Run under the key's `actionKey` (the opener ignores it: it submits nothing). */
  readonly execute: (actionKey: string) => void | Promise<void>;
  /** Asked before `execute`; the surface showing the action presents it. */
  readonly confirmation?: RoomActionConfirmation;
  readonly standing: RoomPlayerStanding;
}

function findRoomTool(actions: readonly RoomPlayerAction[], key: string): RoomPlayerAction | null {
  return actions.find((action) => action.key === key) ?? null;
}

function createCommandButton(
  action: SheriffElectionAction,
  model: SheriffElectionPanelModel,
  isAudioLocked: boolean,
): RoomPlayerAction {
  // A command key is busy while its own command is in flight; the ballot opener submits nothing,
  // so it reads the flight under its own key and is only ever held by another command.
  const key = action.command === null ? action.key : sheriffActionKey(action.command);
  const whenIdle: RoomCommandIdleState = isAudioLocked
    ? { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON }
    : {
        kind: 'ready',
        onPress: (actionKey) => {
          void action.execute(actionKey);
        },
      };
  const state = resolveCommandActionState({ key, ...model.flight, whenIdle });
  return {
    key: action.key,
    label: action.label,
    // Election commands are the viewer's own seat actions.
    audience: 'participant' as const,
    category: 'player',
    testID: action.testID,
    standing: action.standing,
    ...(action.key === 'sheriff-open-vote' ? { opensDialog: true } : {}),
    ...(action.confirmation === undefined ? {} : { confirmation: action.confirmation }),
    state,
  };
}

function getSheriffVoteButtonLabel(model: SheriffElectionPanelModel): string {
  const ballot = model.view.myBallot;
  if (ballot === null || ballot.kind === 'notSubmitted') return '选择投票';
  if (ballot.kind === 'abstained') return '修改弃票';
  return `改投${formatSeat(ballot.seat)}`;
}

function getPersonalAction(input: SheriffElectionPlayerActionsInput): SheriffElectionAction | null {
  const { election } = input;
  if (election.view.canRegister) {
    return {
      key: 'sheriff-register',
      label: '报名上警',
      testID: TESTIDS.sheriffRegisterButton,
      command: { kind: 'register' },
      confirmation: { title: '报名上警？' },
      standing: 'emphasized',
      execute: election.register,
    };
  }
  if (election.view.canCancelRegistration) {
    return {
      key: 'sheriff-cancel-registration',
      label: '撤回报名',
      testID: TESTIDS.sheriffCancelRegistrationButton,
      command: { kind: 'cancelRegistration' },
      confirmation: { title: '撤回报名？' },
      standing: 'available',
      execute: election.cancelRegistration,
    };
  }
  if (election.view.canWithdraw) {
    return {
      key: 'sheriff-withdraw',
      label: '退水',
      testID: TESTIDS.sheriffWithdrawButton,
      command: { kind: 'withdraw' },
      confirmation: { title: '退水？', body: '退水后将退出本次警长竞选。' },
      standing: 'available',
      execute: election.withdraw,
    };
  }
  if (election.view.canVote) {
    return {
      key: 'sheriff-open-vote',
      label: getSheriffVoteButtonLabel(election),
      testID: TESTIDS.sheriffOpenVoteButton,
      command: null,
      standing: election.view.myBallot?.kind === 'notSubmitted' ? 'awaited' : 'available',
      execute: input.openDetails,
    };
  }
  return null;
}

export function getSheriffWaitingMessage(model: SheriffElectionPanelModel): string {
  switch (model.view.phase) {
    case 'registration':
      return '报名进行中';
    case 'candidateSpeech':
    case 'runoffSpeech':
      return '按顺序发言中';
    case 'firstVote':
    case 'runoffVote':
      return '等待投票完成';
    case 'result':
      return '正在公布竞选结果';
    case 'completed':
      return '竞选已结束';
  }
}

/** Build the Day election actions from the election projection and ordinary room actions. */
export function createSheriffElectionPlayerActions(
  input: SheriffElectionPlayerActionsInput,
): RoomPlayerActionModel {
  const identityAction = findRoomTool(input.roomTools, 'viewRole');
  const leading =
    identityAction === null ? null : { ...identityAction, label: '查看身份' as const };
  const reviewAction = input.isHost ? null : findRoomTool(input.roomTools, HOST_ACTION_KEYS.review);
  const trailing = reviewAction === null ? null : { ...reviewAction, label: REVIEW_TITLE };

  const personalAction = getPersonalAction(input);
  const message = personalAction === null ? getSheriffWaitingMessage(input.election) : null;
  const primary =
    personalAction === null || message !== null
      ? null
      : createCommandButton(
          personalAction,
          input.election,
          isAudioPlaybackLocked(input.isAudioPlaying),
        );
  return {
    message,
    progress: null,
    actions: [leading, primary, trailing].filter(
      (action): action is RoomPlayerAction => action !== null,
    ),
    group: null,
  };
}
