/**
 * Pure sheriff-election player-action projection.
 *
 * Keeps room utilities separate from authoritative election commands and exposes at most one
 * prominent command. Voting opens the ballot dialog instead of changing seat taps; the details
 * are the election's read-only record.
 */

import {
  AUDIO_PLAYBACK_LOCK_REASON,
  isAudioPlaybackLocked,
} from '@/features/room/model/audioPlaybackLock';
import {
  resolveCommandActionState,
  type RoomActionConfirmation,
  type RoomCommandIdleState,
  type RoomPlayerAction,
  type RoomPlayerStanding,
} from '@/features/room/model/RoomAction';
import type { RoomPlayerActionModel } from '@/features/room/model/RoomPlayerActions';
import { buildRoundRecordAction } from '@/features/room/model/roundRecordAction';
import { TESTIDS } from '@/testids';

import {
  sheriffActionKey,
  type SheriffElectionCommand,
  type SheriffElectionPanelModel,
} from './useSheriffElection';

/** 警长详情 (the election's record) and the ballot key: each the action and the panel it opens. */
export const SHERIFF_DETAILS_KEY = 'sheriff-details';
export const SHERIFF_OPEN_VOTE_KEY = 'sheriff-open-vote';

interface SheriffElectionPlayerActionsInput {
  readonly election: SheriffElectionPanelModel;
  /** The room's ordinary actions for this viewer, already built (createWerewolfStepActionList). */
  readonly roomTools: readonly RoomPlayerAction[];
  readonly isAudioPlaying: boolean;
  readonly openDetails: () => void;
  /** Opens the ballot dialog (选择投票 / 修改投票). */
  readonly openVote: () => void;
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
    ...(action.key === SHERIFF_OPEN_VOTE_KEY ? { opensDialog: true } : {}),
    ...(action.confirmation === undefined ? {} : { confirmation: action.confirmation }),
    state,
  };
}

function getSheriffVoteButtonLabel(model: SheriffElectionPanelModel): string {
  const ballot = model.view.myBallot;
  // 投过（含弃票）后统一「修改投票」，与阿瓦隆一致（用户 2026-12-05）。
  return ballot === null || ballot.kind === 'notSubmitted' ? '选择投票' : '修改投票';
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
      key: SHERIFF_OPEN_VOTE_KEY,
      label: getSheriffVoteButtonLabel(election),
      testID: TESTIDS.sheriffOpenVoteButton,
      command: null,
      standing: election.view.myBallot?.kind === 'notSubmitted' ? 'awaited' : 'available',
      execute: input.openVote,
    };
  }
  return null;
}

/**
 * Whether the election has a publicly settled record: a vote round has been revealed (首轮票型 from
 * the runoff speeches on) or the election has completed. The round still being voted on is never in
 * it — the details show only completed rounds (用户 2026-12-05 19:46).
 */
export function hasSheriffSettledRecord(election: SheriffElectionPanelModel): boolean {
  return election.view.phase === 'completed' || election.view.completedRounds.length > 0;
}

/** 警长详情: the election's record, open to anyone in the room once it has a settled round. */
export function buildSheriffDetailsAction(
  election: SheriffElectionPanelModel,
  openDetails: () => void,
): RoomPlayerAction {
  return buildRoundRecordAction({
    key: SHERIFF_DETAILS_KEY,
    label: '警长详情',
    testID: TESTIDS.sheriffDetailsButton,
    hasSettledRecord: hasSheriffSettledRecord(election),
    onPress: openDetails,
  });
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

/**
 * Build the Day election actions: the election's own command, then the room's ordinary actions in
 * the order they were declared (查看身份, 白天个人查看 such as 查看负伤状态, 本局复盘), then the
 * election's details. The room actions arrive fully built — their placement and weight are their
 * own declarations (slot, standing); the election adds nothing to them and drops none of them.
 */
export function createSheriffElectionPlayerActions(
  input: SheriffElectionPlayerActionsInput,
): RoomPlayerActionModel {
  const personalAction = getPersonalAction(input);
  const message = personalAction === null ? getSheriffWaitingMessage(input.election) : null;
  // The election command is the step's main flow: declared first, it stands left of an equal-weight
  // room action (同档按声明顺序、主流程在左，docs/room-action-zone-design.md §4.3).
  const primary =
    personalAction === null
      ? []
      : [
          createCommandButton(
            personalAction,
            input.election,
            isAudioPlaybackLocked(input.isAudioPlaying),
          ),
        ];
  // The election's details are the table's record: a lookup once a round has settled.
  const details = buildSheriffDetailsAction(input.election, input.openDetails);
  return {
    message,
    progress: null,
    actions: [...primary, ...input.roomTools, details],
    group: null,
  };
}
