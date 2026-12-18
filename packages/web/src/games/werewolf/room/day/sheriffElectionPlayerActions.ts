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
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import type {
  RoomActionConfirmation,
  RoomKeyPress,
  RoomPlayerAction,
  RoomPlayerStanding,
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
  /**
   * What the key does: submit its election command under the command's action key, or (the
   * ballot opener) open the ballot dialog and submit nothing.
   */
  readonly press:
    | {
        readonly kind: 'submit';
        readonly command: SheriffElectionCommand;
        readonly execute: (actionKey: string) => Promise<void>;
      }
    | { readonly kind: 'open'; readonly onPress: () => void };
  /** Asked before `execute`; the surface showing the action presents it. */
  readonly confirmation?: RoomActionConfirmation;
  readonly standing: RoomPlayerStanding;
}

function createCommandButton(
  action: SheriffElectionAction,
  isAudioLocked: boolean,
): RoomPlayerAction {
  // A command key submits under its command's action key (busy while that command runs, held while
  // another does); the ballot opener only opens the ballot, whose keys submit the vote.
  const { press: declared } = action;
  const press: RoomKeyPress = isAudioLocked
    ? { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON }
    : declared.kind === 'open'
      ? declared
      : {
          kind: 'submit',
          submit: commandSubmitKey(
            sheriffActionKey(declared.command),
            action.label,
            declared.execute,
          ),
        };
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
    press,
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
      confirmation: { title: '报名上警？' },
      standing: 'emphasized',
      press: { kind: 'submit', command: { kind: 'register' }, execute: election.register },
    };
  }
  if (election.view.canCancelRegistration) {
    return {
      key: 'sheriff-cancel-registration',
      label: '撤回报名',
      testID: TESTIDS.sheriffCancelRegistrationButton,
      confirmation: { title: '撤回报名？' },
      standing: 'available',
      press: {
        kind: 'submit',
        command: { kind: 'cancelRegistration' },
        execute: election.cancelRegistration,
      },
    };
  }
  if (election.view.canWithdraw) {
    return {
      key: 'sheriff-withdraw',
      label: '退水',
      testID: TESTIDS.sheriffWithdrawButton,
      confirmation: { title: '退水？', body: '退水后将退出本次警长竞选。' },
      standing: 'available',
      press: { kind: 'submit', command: { kind: 'withdraw' }, execute: election.withdraw },
    };
  }
  if (election.view.canVote) {
    return {
      key: SHERIFF_OPEN_VOTE_KEY,
      label: getSheriffVoteButtonLabel(election),
      testID: TESTIDS.sheriffOpenVoteButton,
      standing: election.view.myBallot?.kind === 'notSubmitted' ? 'awaited' : 'available',
      press: { kind: 'open', onPress: input.openVote },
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
      : [createCommandButton(personalAction, isAudioPlaybackLocked(input.isAudioPlaying))];
  // The election's details are the table's record: a lookup once a round has settled.
  const details = buildSheriffDetailsAction(input.election, input.openDetails);
  return {
    message,
    progress: null,
    actions: [...primary, ...input.roomTools, details],
    group: null,
    // Once every ballot is in, the countdown stands beside 「修改投票」.
    settleCountdown: input.election.view.canVote ? input.election.settleCountdown : null,
  };
}
