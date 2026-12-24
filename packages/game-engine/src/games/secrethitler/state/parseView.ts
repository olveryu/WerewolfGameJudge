import { z } from 'zod';

import { parseConfig } from '../../../platform/config/parseConfig';
import {
  createStateInvariant,
  type StateInvariant,
} from '../../../platform/protocol/stateInvariant';
import { parseRoomRoster } from '../../../platform/room/roster';
import { getBotSeats, isBotOccupant, isBotSeat } from '../../../platform/room/seating';
import { stepPresentationSchema } from '../../../platform/steps';
import { formatSecrethitlerActionId } from '../commands/actionId';
import { SECRETHITLER_NIGHT_VIEW_ACTION_KEY } from '../domain/nightSteps';
import { getSecrethitlerRoleCounts } from '../domain/rules';
import type { SecrethitlerPersonalView } from '../domain/visibility';
import { lastPublicResult } from './parseState';
import {
  getSecrethitlerUserSeat,
  SECRETHITLER_CHANCELLOR_HAND_SIZE,
  SECRETHITLER_CONFIG_SCHEMA,
  SECRETHITLER_ELECTION_FAILURE_LIMIT,
  SECRETHITLER_FASCIST_POLICIES_TO_WIN,
  SECRETHITLER_GAME_TYPE,
  SECRETHITLER_HITLER_KNOWS_MAX_PLAYERS,
  SECRETHITLER_LEGISLATIVE_HAND_SIZE,
  SECRETHITLER_LIBERAL_POLICIES_TO_WIN,
  SECRETHITLER_MAX_PLAYERS,
  SECRETHITLER_NIGHT_STEP_IDS,
  SECRETHITLER_PHASES,
  SECRETHITLER_POLICY_PEEK_COUNT,
  SECRETHITLER_ROLES,
  SECRETHITLER_VETO_FASCIST_POLICIES,
  SECRETHITLER_VOTE_MODES,
} from './types';
import type { SecrethitlerView } from './view';

const invariant: StateInvariant = createStateInvariant('Secrethitler view');
const count = z.int().nonnegative();
const seat = count.lt(SECRETHITLER_MAX_PLAYERS);
const seats = z.array(seat).refine((values) => new Set(values).size === values.length);
const text = z.string().min(1);
const role = z.enum(SECRETHITLER_ROLES);
const faction = z.enum(['liberal', 'fascist']);
const power = z.enum(['investigate', 'specialElection', 'execute', 'policyPeek']);
const reason = z.enum(['liberalPolicies', 'hitlerExecuted', 'fascistPolicies', 'hitlerElected']);
const vote = z.enum(['ja', 'nein']);
const ballots = z.array(z.strictObject({ seat, vote })).nullable();

const phaseSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.enum(['lobby', 'viewing', 'night']) }),
  z.strictObject({
    kind: z.literal('election'),
    presidentSeat: seat,
    preselectedChancellorSeat: seat.nullable(),
  }),
  z.strictObject({ kind: z.literal('voting'), deadlineAt: count.nullable() }),
  z.strictObject({
    kind: z.enum(['legislativePresident', 'vetoResponse', 'investigationResult']),
    presidentSeat: seat,
  }),
  z.strictObject({
    kind: z.literal('legislativeChancellor'),
    chancellorSeat: seat,
    vetoRejected: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('executive'),
    presidentSeat: seat,
    power,
    eligibleSeats: seats,
  }),
  z.strictObject({
    kind: z.literal('publicResult'),
    previousKind: z.enum(['voting', 'legislativeChancellor', 'vetoResponse']),
    policy: faction.nullable(),
    vetoApproved: z.boolean().nullable(),
    chaosPolicy: faction.nullable(),
    deadlineAt: count,
  }),
  z.strictObject({ kind: z.literal('ended'), winner: faction, reason }),
]);

const personal = z.strictObject({
  step: stepPresentationSchema.nullable(),
  hasViewedNight: z.boolean(),
  mySeat: seat.nullable(),
  myIdentity: role.nullable(),
  hasViewedRole: z.boolean(),
  myVote: vote.nullable(),
  myHand: z.array(faction).nullable(),
  policyPreview: z.array(faction).length(SECRETHITLER_POLICY_PEEK_COUNT).nullable(),
  knownFascistSeats: seats,
  knownFascists: z.array(z.strictObject({ seat, identity: z.enum(['fascist', 'hitler']) })),
  canRequestVeto: z.boolean(),
  myInvestigation: z.strictObject({ targetSeat: seat, faction }).nullable(),
});

const modelSchema = personal.extend({
  phase: z.enum(SECRETHITLER_PHASES),
  configuredPlayerCount: count,
  seats: z.array(
    z.strictObject({ seat, displayName: text, isBot: z.boolean(), identity: role.nullable() }),
  ),
  unviewedRoleSeats: seats,
  livingSeats: seats,
  presidentSeat: seat.nullable(),
  chancellorSeat: seat.nullable(),
  eligibleChancellorSeats: seats,
  pendingVoteSeats: seats.nullable(),
  electionTracker: count.lt(SECRETHITLER_ELECTION_FAILURE_LIMIT),
  liberalPolicies: count.max(SECRETHITLER_LIBERAL_POLICIES_TO_WIN),
  fascistPolicies: count.max(SECRETHITLER_FASCIST_POLICIES_TO_WIN),
  vetoUnlocked: z.boolean(),
  lastPresidentSeat: seat.nullable(),
  lastChancellorSeat: seat.nullable(),
  voteMode: z.enum(SECRETHITLER_VOTE_MODES),
  publicVoteResult: z
    .strictObject({
      yesCount: count,
      noCount: count,
      passed: z.boolean(),
      votes: ballots,
    })
    .nullable(),
  history: z.strictObject({
    governments: z.array(
      z.strictObject({
        presidentSeat: seat,
        chancellorSeat: seat,
        outcome: z.enum(['pending', 'passed', 'rejected']),
        votes: ballots,
        voteCounts: z.strictObject({ ja: count, nein: count }).nullable(),
      }),
    ),
    policies: z.array(z.strictObject({ policy: faction, source: z.enum(['government', 'chaos']) })),
    actions: z.array(
      z.strictObject({ action: power, presidentSeat: seat, targetSeat: seat.nullable() }),
    ),
  }),
  winner: faction.nullable(),
  endReason: reason.nullable(),
});

const schema = z.strictObject({
  gameType: z.literal(SECRETHITLER_GAME_TYPE),
  roomCode: text,
  hostUserId: text,
  userId: text,
  config: z.transform((value) =>
    parseConfig(SECRETHITLER_CONFIG_SCHEMA, value, 'SecrethitlerView.config'),
  ),
  roster: z.transform((value) => parseRoomRoster(value, 'SecrethitlerView.roster')),
  phase: phaseSchema,
  gameSequence: count,
  actionId: text,
  roleViewedSeats: seats,
  pendingAudioEffects: z.array(
    z.strictObject({
      audioKey: z.enum([
        'night_start',
        'evil_reveal_5_6',
        'fascist_reveal_7_10',
        'evil_close',
        'night_end',
      ]),
      isEndAudio: z.boolean().optional(),
    }),
  ),
  audioBatchId: count,
  isAudioPlaying: z.boolean(),
  lastPublicResult: z.transform((value) =>
    lastPublicResult(value, 'SecrethitlerView.lastPublicResult'),
  ),
  model: modelSchema,
  controlled: z.array(personal),
}) satisfies z.ZodType<SecrethitlerView>;

function checkPersonal(view: SecrethitlerView, panel: SecrethitlerPersonalView): void {
  const { phase, model, config } = view;
  const { mySeat, myIdentity, step, knownFascists, knownFascistSeats } = panel;
  invariant((myIdentity !== null) === (mySeat !== null && phase.kind !== 'lobby'), 'personal role');
  invariant(
    panel.hasViewedRole === (mySeat !== null && view.roleViewedSeats.includes(mySeat)),
    'viewed role',
  );
  if (phase.kind === 'ended' && mySeat !== null) {
    invariant(
      model.seats.find((player) => player.seat === mySeat)?.identity === myIdentity,
      'revealed role',
    );
  }
  const recognizes =
    phase.kind === 'night' &&
    (myIdentity === 'fascist' ||
      (myIdentity === 'hitler' && config.numberOfPlayers <= SECRETHITLER_HITLER_KNOWS_MAX_PLAYERS));
  invariant((step !== null) === (phase.kind === 'night'), 'night step');
  invariant(
    knownFascists.length ===
      (recognizes ? getSecrethitlerRoleCounts(config.numberOfPlayers).fascist : 0) &&
      knownFascists.length === knownFascistSeats.length &&
      knownFascists.every(
        (peer, index) =>
          peer.seat === knownFascistSeats[index] &&
          peer.seat !== mySeat &&
          view.roster[peer.seat] != null,
      ) &&
      knownFascists.filter((peer) => peer.identity === 'hitler').length ===
        (recognizes && myIdentity === 'fascist' ? 1 : 0),
    'recognition',
  );
  invariant(!panel.hasViewedNight || recognizes, 'night acknowledgement');
  if (step !== null) {
    invariant(
      step.stepId === SECRETHITLER_NIGHT_STEP_IDS[0] &&
        step.serial === 0 &&
        step.portraitRoleId === (recognizes ? myIdentity : null) &&
        step.isActor === recognizes &&
        step.pendingResult === null &&
        step.deadlineMs === null &&
        step.actions.length === (recognizes && !panel.hasViewedNight ? 1 : 0),
      'night presentation',
    );
    const action = step.actions[0];
    if (action) {
      invariant(
        action.kind === 'view' && action.key === SECRETHITLER_NIGHT_VIEW_ACTION_KEY,
        'night action',
      );
      const people = action.content?.recognition?.people;
      invariant(
        people?.length === knownFascists.length &&
          people.every((peer, index) => peer.seat === knownFascistSeats[index]),
        'night peers',
      );
    }
  }
  const voting = mySeat !== null && phase.kind === 'voting' && model.livingSeats.includes(mySeat);
  invariant(
    (panel.myVote !== null) === (voting && !model.pendingVoteSeats?.includes(mySeat)),
    'personal ballot',
  );
  const chancellor = mySeat !== null && mySeat === model.chancellorSeat;
  const president = mySeat !== null && mySeat === model.presidentSeat;
  const handSize =
    phase.kind === 'legislativePresident' && president
      ? SECRETHITLER_LEGISLATIVE_HAND_SIZE
      : (phase.kind === 'legislativeChancellor' || phase.kind === 'vetoResponse') && chancellor
        ? SECRETHITLER_CHANCELLOR_HAND_SIZE
        : null;
  invariant((panel.myHand?.length ?? null) === handSize, 'personal hand');
  invariant(
    panel.canRequestVeto ===
      (phase.kind === 'legislativeChancellor' &&
        chancellor &&
        model.vetoUnlocked &&
        !phase.vetoRejected),
    'veto',
  );
  invariant(
    (panel.policyPreview !== null) ===
      (phase.kind === 'executive' && phase.power === 'policyPeek' && president),
    'peek',
  );
  invariant(
    (panel.myInvestigation !== null) === (phase.kind === 'investigationResult' && president),
    'investigation',
  );
  if (panel.myInvestigation) {
    const action = model.history.actions.at(-1);
    invariant(
      action?.action === 'investigate' &&
        action.presidentSeat === mySeat &&
        action.targetSeat === panel.myInvestigation.targetSeat,
      'investigation target',
    );
  }
}

function checkBallots(view: SecrethitlerView): void {
  const { phase, model } = view;
  const isPublic = model.voteMode === 'public';
  const { publicVoteResult: result, pendingVoteSeats: pending } = model;
  invariant(
    (pending !== null) === (phase.kind === 'voting') &&
      (pending === null || pending.every((seat) => model.livingSeats.includes(seat))),
    'pending ballots',
  );
  invariant(
    (result !== null) === (phase.kind === 'publicResult' && phase.previousKind === 'voting'),
    'vote result',
  );
  if (result) {
    invariant(
      result.yesCount + result.noCount === model.livingSeats.length &&
        result.passed === result.yesCount > result.noCount &&
        (result.votes !== null) === isPublic &&
        (result.votes === null ||
          (result.votes.length === model.livingSeats.length &&
            result.votes.every((entry, index) => entry.seat === model.livingSeats[index]) &&
            result.votes.filter(({ vote }) => vote === 'ja').length === result.yesCount)),
      'revealed votes',
    );
  }
  for (const { presidentSeat, chancellorSeat, outcome, votes, voteCounts } of model.history
    .governments) {
    invariant(
      presidentSeat !== chancellorSeat &&
        view.roster[presidentSeat] != null &&
        view.roster[chancellorSeat] != null,
      'past government',
    );
    invariant(
      (voteCounts !== null) === (outcome !== 'pending') &&
        (votes !== null) === (isPublic && outcome !== 'pending'),
      'history ballots',
    );
    if (voteCounts) {
      invariant(
        (outcome === 'passed') === voteCounts.ja > voteCounts.nein &&
          voteCounts.ja + voteCounts.nein <= view.config.numberOfPlayers &&
          (votes === null ||
            (votes.length === voteCounts.ja + voteCounts.nein &&
              new Set(votes.map((entry) => entry.seat)).size === votes.length &&
              votes.every((entry) => view.roster[entry.seat] != null) &&
              votes.filter(({ vote }) => vote === 'ja').length === voteCounts.ja)),
        'history counts',
      );
    }
  }
}

function checkPhase(view: SecrethitlerView): void {
  const { phase, model } = view;
  const { presidentSeat, chancellorSeat, livingSeats } = model;
  const hasPresident =
    phase.kind !== 'lobby' &&
    phase.kind !== 'viewing' &&
    phase.kind !== 'night' &&
    phase.kind !== 'ended';
  const hasChancellor =
    phase.kind === 'voting' ||
    phase.kind === 'publicResult' ||
    phase.kind === 'legislativePresident' ||
    phase.kind === 'legislativeChancellor' ||
    phase.kind === 'vetoResponse';
  invariant(
    (presidentSeat === null
      ? !hasPresident
      : hasPresident && livingSeats.includes(presidentSeat)) &&
      (!('presidentSeat' in phase) || phase.presidentSeat === presidentSeat),
    'president',
  );
  invariant(
    (chancellorSeat === null
      ? !hasChancellor
      : hasChancellor &&
        chancellorSeat !== presidentSeat &&
        livingSeats.includes(chancellorSeat)) &&
      (!('chancellorSeat' in phase) || phase.chancellorSeat === chancellorSeat),
    'chancellor',
  );
  if (phase.kind === 'publicResult') {
    invariant(
      (phase.policy !== null) === (phase.previousKind === 'legislativeChancellor') &&
        (phase.vetoApproved !== null) === (phase.previousKind === 'vetoResponse'),
      'result',
    );
  }
  invariant(
    model.winner === (phase.kind === 'ended' ? phase.winner : null) &&
      model.endReason === (phase.kind === 'ended' ? phase.reason : null),
    'verdict',
  );
  if (phase.kind === 'ended') {
    invariant(
      (phase.winner === 'liberal') ===
        (phase.reason === 'liberalPolicies' || phase.reason === 'hitlerExecuted'),
      'winner',
    );
    const counts = getSecrethitlerRoleCounts(view.config.numberOfPlayers);
    for (const identity of SECRETHITLER_ROLES) {
      invariant(
        model.seats.filter((player) => player.identity === identity).length === counts[identity],
        'revealed roles',
      );
    }
  }
}

export function parseSecrethitlerView(value: unknown): SecrethitlerView {
  const view = schema.parse(value);
  const { model, phase, config, roster, userId, hostUserId } = view;
  const users = new Set<string>();
  const occupied = Object.keys(roster).map(Number);
  invariant(occupied.length === model.seats.length, 'seat count');
  for (const [index, seat] of occupied.entries()) {
    const occupant = roster[seat];
    const player = model.seats[index];
    invariant(
      occupant?.seat === seat &&
        seat < config.numberOfPlayers &&
        player?.seat === seat &&
        player.isBot === isBotSeat(roster, seat) &&
        (player.identity !== null) === (phase.kind === 'ended'),
      'roster',
    );
    if (!isBotOccupant(occupant)) {
      invariant(
        !users.has(occupant.userId) && player.displayName === occupant.profile.displayName,
        'user',
      );
      users.add(occupant.userId);
    }
  }
  invariant(
    model.phase === phase.kind &&
      model.configuredPlayerCount === config.numberOfPlayers &&
      model.voteMode === config.voteMode &&
      model.mySeat === getSecrethitlerUserSeat(view, userId),
    'viewer',
  );
  invariant(
    view.actionId ===
      formatSecrethitlerActionId(view.gameSequence, phase, model.history.governments.length),
    'action identity',
  );
  invariant(
    model.livingSeats.every((seat) => occupied.includes(seat)) &&
      view.roleViewedSeats.every((seat) => occupied.includes(seat)) &&
      (phase.kind === 'lobby'
        ? model.livingSeats.length === 0 && view.roleViewedSeats.length === 0
        : model.livingSeats.length > 0 && occupied.length === config.numberOfPlayers),
    'participants',
  );
  invariant(
    model.vetoUnlocked === model.fascistPolicies >= SECRETHITLER_VETO_FASCIST_POLICIES,
    'veto track',
  );
  const controlled = userId === hostUserId ? getBotSeats(roster) : [];
  invariant(
    view.controlled.length === controlled.length &&
      view.controlled.every((panel, index) => panel.mySeat === controlled[index]),
    'controlled seats',
  );
  invariant(userId === hostUserId || view.pendingAudioEffects.length === 0, 'narration');
  checkPhase(view);
  checkBallots(view);
  checkPersonal(view, model);
  for (const panel of view.controlled) checkPersonal(view, panel);
  return view;
}
