/** Local display model derived from the complete Avalon state. */

import type { AudioEffect } from '../../../platform/audio';
import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import { getBotSeats, type RosterMap } from '../../../platform/room/seating';
import { avalonActionId } from '../commands/actionId';
import { hasViewedNightStep } from '../domain/nightSteps';
import { type AvalonViewModel, getAvalonViewModel } from '../domain/visibility';
import {
  type AvalonConfig,
  type AvalonHumanSeat,
  type AvalonState,
  getAvalonUserSeat,
} from './types';

type ActingView = AvalonViewModel & { readonly nightConfirmedSeats: readonly number[] };
type PrivateFields = Pick<
  ActingView,
  | 'mySeat'
  | 'myRole'
  | 'hasViewedRole'
  | 'evilPeers'
  | 'merlinSees'
  | 'percivalSees'
  | 'nightConfirmed'
  | 'nightConfirmedSeats'
  | 'step'
  | 'myBallot'
  | 'myPlay'
  | 'lady'
  | 'ladyCheckResult'
  | 'isAssassin'
  | 'canEarlyStrike'
>;

function privateFields(state: AvalonState, model: AvalonViewModel): PrivateFields {
  const { mySeat, nightStep } = model;
  // A non-actor must not receive the shared step's private completion count.
  const step = model.step?.isActor ? model.step : null;
  const participants = mySeat === null || step === null ? [] : [mySeat, ...(model.evilPeers ?? [])];
  return {
    mySeat,
    myRole: model.myRole,
    hasViewedRole: model.hasViewedRole,
    evilPeers: model.evilPeers,
    merlinSees: model.merlinSees,
    percivalSees: model.percivalSees,
    nightConfirmed: model.nightConfirmed,
    nightConfirmedSeats:
      nightStep === null
        ? []
        : participants.filter((seat) => hasViewedNightStep(state, nightStep, seat)),
    step,
    myBallot: model.myBallot,
    myPlay: model.myPlay,
    lady: model.lady,
    ladyCheckResult: model.ladyCheckResult,
    isAssassin: model.isAssassin,
    canEarlyStrike: model.canEarlyStrike,
  };
}

export interface AvalonView extends BaseGameState<'avalon'>, ActingView {
  readonly config: AvalonConfig;
  readonly roster: RosterMap<AvalonHumanSeat>;
  readonly gameSequence: number;
  readonly actionId: string;
  readonly deadlineAt: number | null;
  readonly ladyHolderSeat: number | null;
  readonly isAudioPlaying: boolean;
  readonly pendingAudioEffects: readonly AudioEffect[];
  readonly audioBatchId: number;
  /** Existing local test takeover: only the host receives bot-seat differences. */
  readonly bots: readonly PrivateFields[];
}

export function projectAvalonStateForUser(state: AvalonState, userId: string): AvalonView {
  const model = getAvalonViewModel(state, getAvalonUserSeat(state, userId));
  return {
    gameType: state.gameType,
    roomCode: state.roomCode,
    hostUserId: state.hostUserId,
    config: state.config,
    roster: state.roster,
    gameSequence: state.gameSequence,
    actionId: avalonActionId(state),
    deadlineAt: 'deadlineAt' in state.phase ? state.phase.deadlineAt : null,
    ladyHolderSeat: state.ladyHolderSeat,
    isAudioPlaying: state.isAudioPlaying,
    pendingAudioEffects: state.pendingAudioEffects,
    audioBatchId: state.audioBatchId,
    ...model,
    ...privateFields(state, model),
    bots:
      userId === state.hostUserId
        ? getBotSeats(state.roster).map((seat) =>
            privateFields(state, getAvalonViewModel(state, seat)),
          )
        : [],
  };
}

/** Local takeover changes the acting seat, never the assistant or the authenticated viewer. */
export function getAvalonActingView(view: AvalonView, seat: number | null): ActingView {
  if (seat === view.mySeat) return view;
  const bot = view.bots.find((candidate) => candidate.mySeat === seat);
  if (bot === undefined) throw new Error('[FAIL-FAST] Missing Avalon acting seat');
  return {
    ...view,
    ...bot,
    roundHistory: view.roundHistory.map((record) =>
      record.currentProposal === null
        ? record
        : {
            ...record,
            currentProposal: { ...record.currentProposal, myBallot: bot.myBallot },
          },
    ),
  };
}
