/** A sheriff-election panel model built from a view, for the panel's and the ballot's tests. */

import { commandKeyPress } from '@/features/room/model/commandKeyPress';
import type { RoomCommandFlight } from '@/features/room/model/hostManagementActions';
import type { SheriffElectionViewModel } from '@/games/werewolf/room/day/sheriffElectionViewModel';
import {
  sheriffActionKey,
  type SheriffElectionPanelModel,
} from '@/games/werewolf/room/day/useSheriffElection';

const BASE_VIEW: SheriffElectionViewModel = {
  phase: 'registration',
  phaseTitle: '报名上警',
  phaseDescription: '想竞选警长的玩家可在手机上报名，系统随后将随机确定发言顺序。',
  candidateRecords: null,
  speakingInstruction: null,
  voteProgress: null,
  myBallot: null,
  candidateOptions: [],
  completedRounds: [],
  finalResult: null,
  canRegister: false,
  canCancelRegistration: false,
  canWithdraw: false,
  canVote: false,
  canAdvance: false,
  advanceLabel: null,
};

export const IDLE_FLIGHT: RoomCommandFlight = { isSubmitting: false, pendingActionKey: null };

/** The ballot keys read `flight` through the same `commandKeyPress` as `useSheriffElection`. */
export function createModel(
  viewOverrides: Partial<SheriffElectionViewModel> = {},
  flight: RoomCommandFlight = IDLE_FLIGHT,
  remainingSeconds: number | null = null,
): SheriffElectionPanelModel {
  const vote = vi.fn(async (_targetSeat: number | null, _actionKey: string) => undefined);
  return {
    view: { ...BASE_VIEW, ...viewOverrides },
    remainingSeconds,
    flight,
    register: vi.fn(async (_actionKey: string) => undefined),
    cancelRegistration: vi.fn(async (_actionKey: string) => undefined),
    withdraw: vi.fn(async (_actionKey: string) => undefined),
    vote,
    voteKey: (targetSeat) =>
      commandKeyPress(flight, sheriffActionKey({ kind: 'vote', targetSeat }), (actionKey) =>
        vote(targetSeat, actionKey),
      ),
    advance: vi.fn(async (_actionKey: string) => undefined),
    endBySelfDestruct: vi.fn((_actionKey: string) => Promise.resolve()),
  };
}
