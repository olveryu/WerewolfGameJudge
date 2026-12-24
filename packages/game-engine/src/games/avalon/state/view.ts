/** The transport carries the player's projection, never a partial AvalonState. */
import { z } from 'zod';

import type { AudioEffect } from '../../../platform/audio';
import { parseConfig } from '../../../platform/config/parseConfig';
import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import {
  createStateInvariant,
  type StateInvariant,
} from '../../../platform/protocol/stateInvariant';
import { parseRoomRoster } from '../../../platform/room/roster';
import {
  getBotSeats,
  isBotOccupant,
  isBotSeat,
  type RosterMap,
} from '../../../platform/room/seating';
import { stepPresentationSchema } from '../../../platform/steps';
import { avalonActionId } from '../commands/actionId';
import { AVALON_NIGHT_VIEW_ACTION_KEY, hasViewedNightStep } from '../domain/nightSteps';
import { type AvalonViewModel, getAvalonViewModel } from '../domain/visibility';
import {
  AVALON_BALLOTS,
  AVALON_CONFIG_SCHEMA,
  AVALON_END_REASONS,
  AVALON_GAME_TYPE,
  AVALON_LADY_ROUNDS,
  AVALON_MAX_PLAYERS,
  AVALON_NIGHT_STEPS,
  AVALON_PHASES,
  AVALON_PLAYS,
  AVALON_QUEST_ROUNDS,
  AVALON_ROLES,
  AVALON_VOTE_MODES,
  type AvalonConfig,
  type AvalonHumanSeat,
  type AvalonState,
  getAvalonUserSeat,
  isAvalonEvilRole,
} from './types';

type ActingView = AvalonViewModel & { readonly nightConfirmedSeats: readonly number[] };
type PrivateFields = Pick<ActingView, keyof z.infer<typeof personal>>;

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

const count = z.int().nonnegative();
const seat = count.lt(AVALON_MAX_PLAYERS);
const seats = z.array(seat).refine((items) => new Set(items).size === items.length);
const role = z.enum(AVALON_ROLES);
const faction = z.enum(['good', 'evil']);
const ballot = z.enum(AVALON_BALLOTS);
const ballots = z.record(z.string().regex(/^[0-9]$/), ballot).nullable();
const round = z.literal(AVALON_QUEST_ROUNDS);
const tally = {
  ballots,
  approveCount: count,
  rejectCount: count,
  abstainCount: count,
  automatic: z.boolean(),
};
const proposal = { leaderSeat: seat, teamSeats: seats };
const quest = { result: z.enum(AVALON_PLAYS), successCount: count, failCount: count };
const roundRecord = z.strictObject({
  round,
  proposals: z.array(z.strictObject({ ...proposal, ...tally, approved: z.boolean() })),
  quest: z.strictObject(quest).nullable(),
  vetoEnded: z.boolean(),
  questProgress: z
    .strictObject({ playedCount: count, teamSize: count, pendingSeats: seats })
    .nullable(),
  currentProposal: z
    .strictObject({
      ...proposal,
      castCount: count,
      totalCount: count,
      pendingSeats: seats,
      myBallot: ballot.nullable(),
    })
    .nullable(),
});
const personal = z.strictObject({
  mySeat: seat.nullable(),
  myRole: role.nullable(),
  hasViewedRole: z.boolean(),
  evilPeers: seats.nullable(),
  merlinSees: seats.nullable(),
  percivalSees: seats.nullable(),
  nightConfirmed: z.boolean(),
  nightConfirmedSeats: seats,
  step: stepPresentationSchema.nullable(),
  myBallot: ballot.nullable(),
  myPlay: z.enum(AVALON_PLAYS).nullable(),
  lady: z
    .strictObject({
      holderSeat: seat,
      examinedSeats: seats,
      targetSeat: seat.nullable(),
      canCheck: z.boolean(),
      needsAcknowledge: z.boolean(),
    })
    .nullable(),
  ladyCheckResult: z.strictObject({ targetSeat: seat, faction }).nullable(),
  isAssassin: z.boolean(),
  canEarlyStrike: z.boolean(),
});
const text = z.string().min(1);
const schema = z.strictObject({
  gameType: z.literal(AVALON_GAME_TYPE),
  roomCode: text,
  hostUserId: text,
  config: z.transform((value) => parseConfig(AVALON_CONFIG_SCHEMA, value, 'AvalonView.config')),
  roster: z.transform((value) => parseRoomRoster(value, 'AvalonView.roster')),
  gameSequence: count,
  actionId: text,
  deadlineAt: count.nullable(),
  ladyHolderSeat: seat.nullable(),
  isAudioPlaying: z.boolean(),
  pendingAudioEffects: z.array(
    z.strictObject({ audioKey: text, isEndAudio: z.boolean().optional() }),
  ),
  audioBatchId: count,
  phase: z.enum(AVALON_PHASES),
  seats: z.array(
    z.strictObject({
      seat,
      displayName: text,
      isBot: z.boolean(),
      isLeader: z.boolean(),
      role: role.nullable(),
    }),
  ),
  leaderSeat: seat.nullable(),
  nightStep: z.enum(AVALON_NIGHT_STEPS).nullable(),
  unviewedRoleSeats: seats,
  requiredSize: count.nullable(),
  preselectedSeats: seats.nullable(),
  proposedSeats: seats.nullable(),
  teamSeats: seats.nullable(),
  pendingVoteSeats: seats.nullable(),
  pendingPlaySeats: seats.nullable(),
  ballots,
  voteCounts: z.strictObject({ approve: count, reject: count, abstain: count }).nullable(),
  questResults: z.array(z.enum(AVALON_PLAYS)),
  questHistory: z.array(z.strictObject({ round, ...proposal, ...tally, ...quest })),
  roundHistory: z.array(roundRecord),
  ladyHistory: z.array(
    z.strictObject({
      afterRound: z.literal(AVALON_LADY_ROUNDS),
      holderSeat: seat,
      targetSeat: seat,
    }),
  ),
  accusedSeat: seat.nullable(),
  winner: faction.nullable(),
  endReason: z.enum(AVALON_END_REASONS).nullable(),
  rejectStreak: count,
  vetoLimit: count,
  voteMode: z.enum(AVALON_VOTE_MODES),
  playerCount: count,
  lastVoteResult: z
    .strictObject({ ...tally, approved: z.boolean(), rejectStreak: count })
    .nullable(),
  ...personal.shape,
  bots: z.array(personal),
});

const invariant: StateInvariant = createStateInvariant('AvalonView');

function checkPrivate(view: AvalonView, player: PrivateFields, bot: boolean): void {
  const { mySeat, myRole, step, lady, ladyCheckResult } = player;
  invariant(
    mySeat === null ? !bot : view.roster[mySeat] != null && isBotSeat(view.roster, mySeat) === bot,
    'viewer seat',
  );
  invariant((myRole !== null) === (mySeat !== null && view.phase !== 'lobby'), 'viewer role');
  invariant(player.isAssassin === (myRole === 'assassin'), 'assassin');
  invariant(!player.canEarlyStrike || player.isAssassin, 'early strike');
  invariant(
    (player.myBallot !== null) ===
      (mySeat !== null && view.pendingVoteSeats?.includes(mySeat) === false),
    'own vote',
  );
  invariant(
    (player.myPlay !== null) ===
      (mySeat !== null &&
        view.teamSeats?.includes(mySeat) === true &&
        view.pendingPlaySeats?.includes(mySeat) === false),
    'own play',
  );
  invariant((lady !== null) === (view.phase === 'lady'), 'lady phase');
  if (lady !== null) {
    const isHolder = lady.holderSeat === mySeat;
    const hasResult = isHolder && lady.targetSeat !== null;
    invariant(
      lady.canCheck === (isHolder && lady.targetSeat === null) &&
        lady.needsAcknowledge === hasResult,
      'lady action',
    );
    invariant(
      hasResult ? ladyCheckResult?.targetSeat === lady.targetSeat : ladyCheckResult === null,
      'lady result',
    );
  } else invariant(ladyCheckResult === null, 'expired lady result');
  const evil = myRole !== null && isAvalonEvilRole(myRole) && myRole !== 'oberon';
  invariant(
    (player.evilPeers !== null) === (view.nightStep === 'evilReveal' && evil),
    'evil peers',
  );
  invariant(
    (player.merlinSees !== null) === (view.nightStep === 'merlinReveal' && myRole === 'merlin'),
    'Merlin',
  );
  invariant(
    (player.percivalSees !== null) ===
      (view.nightStep === 'percivalReveal' && myRole === 'percival'),
    'Percival',
  );
  const sight = player.evilPeers ?? player.merlinSees ?? player.percivalSees;
  if (sight === null) {
    invariant(
      step === null && !player.nightConfirmed && player.nightConfirmedSeats.length === 0,
      'private night',
    );
    return;
  }
  invariant(
    step !== null &&
      step.isActor &&
      step.stepId === view.nightStep &&
      step.portraitRoleId === myRole &&
      step.serial === AVALON_NIGHT_STEPS.indexOf(step.stepId) &&
      step.pendingResult === null &&
      step.actions.length === (player.nightConfirmed ? 0 : 1),
    'night presentation',
  );
  for (const action of step.actions) {
    invariant(
      action.kind === 'view' && action.key === AVALON_NIGHT_VIEW_ACTION_KEY,
      'night action',
    );
    const people = action.content?.recognition?.people;
    invariant(
      people !== undefined &&
        people.length === sight.length &&
        people.every(
          (person, index) => person.seat === sight[index] && person.identity === undefined,
        ),
      'recognition',
    );
  }
  invariant(
    player.nightConfirmedSeats.every(
      (target) => target === mySeat || player.evilPeers?.includes(target),
    ),
    'private confirmations',
  );
  invariant(
    player.nightConfirmed === (mySeat !== null && player.nightConfirmedSeats.includes(mySeat)),
    'own confirmation',
  );
}

export function parseAvalonView(value: unknown): AvalonView {
  const view = schema.parse(value);
  const { config, phase, roster, playerCount } = view;
  invariant(view.actionId === avalonActionId(view), 'action id');
  invariant(
    config.numberOfPlayers === playerCount &&
      config.voteMode === view.voteMode &&
      config.vetoLimit === view.vetoLimit,
    'config',
  );
  const users = new Set<string>();
  for (const [key, occupant] of Object.entries(roster)) {
    invariant(occupant.seat === Number(key) && occupant.seat < playerCount, 'roster seat');
    if (!isBotOccupant(occupant)) {
      invariant(!users.has(occupant.userId), 'unique user');
      users.add(occupant.userId);
    }
  }
  const occupied = Object.keys(roster);
  invariant(
    view.seats.length === occupied.length &&
      view.seats.every(
        (entry, index) =>
          entry.seat === Number(occupied[index]) &&
          entry.isBot === isBotSeat(roster, entry.seat) &&
          (entry.role !== null) === (phase === 'ended'),
      ),
    'public seats',
  );
  invariant((view.nightStep !== null) === (phase === 'night'), 'night step');
  invariant(
    (view.preselectedSeats !== null) === (phase === 'nominate') &&
      (view.requiredSize !== null) === (phase === 'nominate'),
    'nomination',
  );
  invariant(
    (view.proposedSeats !== null) === (phase === 'vote' || phase === 'voteResult') &&
      (view.pendingVoteSeats !== null) === (phase === 'vote'),
    'vote',
  );
  invariant(
    (view.teamSeats !== null) === (phase === 'quest') &&
      (view.pendingPlaySeats !== null) === (phase === 'quest'),
    'quest',
  );
  const inRound =
    phase === 'nominate' ||
    phase === 'vote' ||
    phase === 'voteResult' ||
    phase === 'quest' ||
    phase === 'questResult' ||
    phase === 'lady';
  invariant(!inRound || view.roundHistory.length > 0, 'current round');
  invariant(
    view.roundHistory.every(
      (record, index) =>
        record.round === index + 1 &&
        (record.currentProposal !== null) ===
          (phase === 'vote' && index === view.roundHistory.length - 1) &&
        (record.questProgress !== null) ===
          (phase === 'quest' && index === view.roundHistory.length - 1),
    ),
    'round progress',
  );
  invariant(
    (view.winner !== null) === (phase === 'ended') &&
      (view.endReason !== null) === (phase === 'ended'),
    'end result',
  );
  const publicVote = view.voteMode === 'public';
  invariant(
    (view.ballots !== null) === (publicVote && phase === 'quest' && view.voteCounts !== null),
    'revealed ballots',
  );
  const settled = [
    ...view.questHistory,
    ...view.roundHistory.flatMap((record) => record.proposals),
    ...(view.lastVoteResult ? [view.lastVoteResult] : []),
  ];
  invariant(
    settled.every((item) => (item.ballots !== null) === (publicVote && !item.automatic)),
    'settled ballots',
  );
  invariant(
    view.roundHistory.every(
      ({ currentProposal }) =>
        currentProposal === null ||
        (phase === 'vote' && currentProposal.myBallot === view.myBallot),
    ),
    'pending ballot',
  );
  checkPrivate(view, view, false);
  const botSeats = getBotSeats(roster);
  invariant(
    view.bots.length === 0 ||
      (view.mySeat === getAvalonUserSeat(view, view.hostUserId) &&
        view.bots.length === botSeats.length),
    'host tools',
  );
  view.bots.forEach((bot, index) => {
    invariant(bot.mySeat === botSeats[index], 'bot seat');
    checkPrivate(view, bot, true);
  });
  return view;
}
