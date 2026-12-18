/** Authoritative Avalon engine; delegates persistence and delivery to the platform. */

import {
  acknowledgeAudioQueue,
  guardNarrationHold,
  type NarrationHoldPolicy,
} from '../../platform/audio';
import {
  buildGameCompletionPayloadV2,
  type CommandContext,
  type CommonGameLifecycle,
  type CreateGameContext,
  type GameEngineDefinition,
  reject,
  requireHost,
} from '../../platform/engine';
import { randomIntInclusive } from '../../platform/random';
import { resolveActingSeat } from '../../platform/room/actingSeat';
import {
  decideConfirmViewed,
  decideMarkBotsViewed,
  haveAllViewed,
} from '../../platform/room/identityViewing';
import {
  buildSettleDueEffect,
  guardPhaseExpiry,
  type PhaseExpiryActorChannel,
  rejectIfPastDeadline,
} from '../../platform/room/phaseDeadline';
import { getHumanSeatMap, isBotSeat, isRoomFull } from '../../platform/room/seating';
import { decideSettleCountdownArm } from '../../platform/room/settleCountdown';
import {
  decideBotAcknowledgements,
  decideStepSubmission,
  REASON_STEP_STALE,
  type StepSubmission,
} from '../../platform/steps';
import { avalonActionId } from './commands/actionId';
import type { AvalonCommand } from './commands/types';
import {
  AVALON_REASONS,
  type AvalonDecision,
  type AvalonEffect,
  type AvalonEvent,
  commitAvalon,
  resolveAvalonAssassin,
  teamSizeReason,
} from './domain/decision';
import { evolveAvalonState } from './domain/evolve';
import { evaluateAvalonNightProgress, queueAudio } from './domain/nightProgression';
import {
  createAvalonNightRuntime,
  getAvalonNightParticipants,
  getAvalonNightStepAudio,
} from './domain/nightSteps';
import {
  buildAvalonNightInfo,
  getAvalonFailsNeeded,
  getAvalonLadyInitialHolderSeat,
  getAvalonQuestSize,
  nextAvalonLeaderSeat,
} from './domain/rules';
import { dealAvalonRoles, decideAvalonRoom } from './domain/seating';
import { normalizeAvalonState } from './state/normalize';
import {
  AVALON_GAME_TYPE,
  AVALON_LADY_MIN_PLAYERS,
  AVALON_MIN_PLAYERS,
  AVALON_NIGHT_STEPS,
  AVALON_QUESTS_TO_WIN,
  type AvalonBallot,
  type AvalonConfig,
  type AvalonPlay,
  type AvalonQuestHistoryEntry,
  type AvalonState,
  getAvalonOccupiedSeatCount,
  getAvalonViewingParticipants,
  isAvalonEvilRole,
  isAvalonGoodRole,
  isAvalonOccupiedSeat,
  isAvalonQuestRound,
  isValidAvalonConfig,
} from './state/types';

function createInitialState(config: AvalonConfig, context: CreateGameContext): AvalonState {
  if (!isValidAvalonConfig(config)) throw new Error(AVALON_REASONS.config);
  return normalizeAvalonState({
    gameType: AVALON_GAME_TYPE,
    roomCode: context.roomCode,
    hostUserId: context.hostUserId,
    phase: { kind: 'lobby' },
    phaseRevision: 0,
    config: { ...config },
    roster: {},
    roles: {},
    roleViewedSeats: [],
    nightInfo: { evilPeers: {}, merlinSees: [], percivalSees: [] },
    leaderSeat: -1,
    rejectStreak: 0,
    questResults: [],
    questHistory: [],
    roundHistory: [],
    ladyHolderSeat: null,
    ladyExaminedSeats: [],
    ladyHistory: [],
    lastVoteResult: null,
    gameSequence: 0,
    xpSettled: false,
    pendingAudioEffects: [],
    isAudioPlaying: false,
    audioBatchId: 0,
  });
}

/**
 * The scheduled settle effect for one armed reveal countdown, built by
 * the platform constructor: the payload pins the exact arming so the
 * Worker handler can no-op a delivery that arrives after the phase
 * already settled or a new game began. The round's legality is an
 * Avalon game rule and is validated here, at the call site.
 */
function settleDueEffect(
  state: AvalonState,
  phase: 'vote' | 'quest' | 'voteResult' | 'questResult',
  round: number,
  deadlineAt: number,
): AvalonEffect {
  if (!isAvalonQuestRound(round)) throw new Error(`Invalid avalon quest round: ${round}`);
  return buildSettleDueEffect(AVALON_GAME_TYPE, {
    gameSequence: state.gameSequence,
    phase,
    round,
    deadlineAt,
  });
}

/** Builds settlement facts only after applying the terminal event(s). */
function completionEffect(
  state: AvalonState,
  terminalEvents: readonly AvalonEvent[],
  context: CommandContext,
): AvalonEffect | null {
  let completedState = state;
  for (const event of terminalEvents) completedState = evolveAvalonState(completedState, event);
  if (completedState.phase.kind !== 'ended') {
    throw new Error('Avalon completion requires a terminal state');
  }
  const winner = completedState.phase.winner;
  const humans = Object.values(
    getHumanSeatMap(completedState.roster, completedState.config.numberOfPlayers),
  );
  const stats = humans.map((human) => {
    const role = completedState.roles[human.seat];
    if (role === undefined)
      throw new Error(`Avalon completion is missing role for seat ${human.seat}`);
    return {
      userId: human.userId,
      role,
      won: isAvalonEvilRole(role) === (winner === 'evil'),
    };
  });
  const payload = buildGameCompletionPayloadV2({
    roundId: `avalon:game:${completedState.gameSequence}`,
    completedAt: context.nowMs,
    humans,
    minimumHumanPlayers: AVALON_MIN_PLAYERS,
    playerCount: completedState.config.numberOfPlayers,
    result: ({ role, won }) => ({
      role,
      team: isAvalonEvilRole(role) ? 'evil' : 'good',
      outcome: won ? 'win' : 'loss',
    }),
    stats,
  });
  if (payload === null) return null;
  return {
    type: 'avalon.game.completed',
    payload,
  };
}

function completionEffects(
  state: AvalonState,
  events: readonly AvalonEvent[],
  context: CommandContext,
): readonly AvalonEffect[] {
  const effect = completionEffect(state, events, context);
  return effect === null ? [] : [effect];
}

/**
 * Host deals the game from the lobby: assign roles, pick the
 * first leader, and enter the viewing stage. Dealing never starts
 * play — no night, no audio — until the host begins the game once
 * every seat has viewed its role (the werewolf two-step flow).
 */
function startGame(state: AvalonState, context: CommandContext): AvalonDecision {
  const hostRejection = requireHost<AvalonEvent, AvalonEffect>(
    context,
    state.hostUserId,
    AVALON_REASONS.notHostStart,
  );
  if (hostRejection !== null) return hostRejection;
  if (state.phase.kind !== 'lobby') return reject(AVALON_REASONS.phase);
  if (!isRoomFull(state.roster, state.config.numberOfPlayers)) return reject(AVALON_REASONS.full);
  const count = state.config.numberOfPlayers;
  const roles = dealAvalonRoles(count);
  const leaderSeat = randomIntInclusive(0, count - 1);
  const ladyHolderSeat =
    count >= AVALON_LADY_MIN_PLAYERS ? getAvalonLadyInitialHolderSeat(leaderSeat, count) : null;
  return commitAvalon([
    {
      type: 'avalon.game.started',
      roles,
      nightInfo: buildAvalonNightInfo(roles),
      leaderSeat,
      ladyHolderSeat,
      gameSequence: state.gameSequence + 1,
    },
  ]);
}

/**
 * Host begins play from the viewing stage: the identity checkpoint
 * must be complete (every seat, bots included, has a view record),
 * then the first night opens and its narration is queued — the first
 * audio of the game, exactly like werewolf's START_NIGHT.
 */
function beginGame(state: AvalonState, context: CommandContext): AvalonDecision {
  const hostRejection = requireHost<AvalonEvent, AvalonEffect>(
    context,
    state.hostUserId,
    AVALON_REASONS.notHostBegin,
  );
  if (hostRejection !== null) return hostRejection;
  if (state.phase.kind !== 'viewing') return reject(AVALON_REASONS.phase);
  if (!haveAllViewed(getAvalonViewingParticipants(state), state.roleViewedSeats))
    return reject(AVALON_REASONS.notAllViewed);
  return commitAvalon([
    { type: 'avalon.game.begun' },
    queueAudio([
      { audioKey: 'night' },
      { audioKey: getAvalonNightStepAudio(AVALON_NIGHT_STEPS[0]!, state.roles).begin },
    ]),
  ]);
}

/**
 * Night step submission through the shared step mechanism: records the
 * actor's view only. The decide entry's narration hold
 * (`guardNarrationHold`) rejects it while the narration plays
 * (AVALON_REASONS.audioPlaying), so a view is recorded only after
 * the host's audio ack opens the gate. Whether the step advances is
 * evaluated once at the decide exit (evaluateAvalonNightProgress). A
 * submission from an earlier game, step, or serial is stale.
 */
function submitNightStep(
  state: AvalonState,
  gameSequence: number,
  submission: StepSubmission,
  context: CommandContext,
): AvalonDecision {
  if (state.phase.kind !== 'night' || state.gameSequence !== gameSequence) {
    return reject(REASON_STEP_STALE);
  }
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  const decision = decideStepSubmission(
    createAvalonNightRuntime(),
    state,
    resolved.value,
    submission,
  );
  if (decision.kind === 'reject') return reject(decision.reason);
  return commitAvalon(decision.events.map((event) => ({ type: 'avalon.night.step', event })));
}

/** Records the host's explicit bot views for the current night step. */
function markAllBotsGroupConfirmed(state: AvalonState, context: CommandContext): AvalonDecision {
  const hostRejection = requireHost<AvalonEvent, AvalonEffect>(
    context,
    state.hostUserId,
    AVALON_REASONS.notHostMarkBots,
  );
  if (hostRejection !== null) return hostRejection;
  const phase = state.phase;
  if (phase.kind !== 'night') return reject(AVALON_REASONS.phase);
  const current = phase.steps.current;
  const botActors =
    current === null
      ? []
      : getAvalonNightParticipants(state.roles, current.stepId).filter((seat) =>
          isBotSeat(state.roster, seat),
        );
  const decision = decideBotAcknowledgements(
    createAvalonNightRuntime(),
    state,
    botActors,
    AVALON_REASONS.noBotSeats,
  );
  if (decision.kind === 'reject') return reject(decision.reason);
  return commitAvalon(decision.events.map((event) => ({ type: 'avalon.night.step', event })));
}

/**
 * Identity Viewing Protocol: records that the actor's seat viewed its
 * role card. Idempotent, and accepted in any in-game phase (re-opening
 * the card mid-game keeps recording harmlessly); the record only gates
 * the host's begin command in the viewing stage.
 */
function markRoleViewed(
  state: AvalonState,
  gameSequence: number,
  context: CommandContext,
): AvalonDecision {
  return decideConfirmViewed({
    actingSeat: resolveActingSeat(state, state.config.numberOfPlayers, context),
    viewedSeats: state.roleViewedSeats,
    // Avalon's phase policy: the record may be filled in any in-game
    // phase; lobby and ended never take confirmations of new records
    // (an already-viewed seat still short-circuits in the skeleton), and
    // a confirmation from an earlier deal never records the current one.
    phaseRejection:
      state.phase.kind === 'lobby' ||
      state.phase.kind === 'ended' ||
      state.gameSequence !== gameSequence
        ? reject(AVALON_REASONS.phase)
        : null,
    buildViewedEvent: (seat) => ({ type: 'avalon.role.viewed', seat }),
    commit: commitAvalon,
  });
}

/**
 * Identity Viewing Protocol scaffold action (host only): marks every
 * unviewed bot seat as viewed. Humans always mark themselves; the
 * engine never auto-marks at deal time.
 */
function markAllBotsViewed(state: AvalonState, context: CommandContext): AvalonDecision {
  return decideMarkBotsViewed({
    // Avalon's gates, in Avalon's order: any in-game phase may record
    // views, then the host gate with its per-command reason.
    gateRejection:
      state.phase.kind === 'lobby' || state.phase.kind === 'ended'
        ? reject(AVALON_REASONS.phase)
        : requireHost<AvalonEvent, AvalonEffect>(
            context,
            state.hostUserId,
            AVALON_REASONS.notHostMarkBots,
          ),
    participants: getAvalonViewingParticipants(state),
    viewedSeats: state.roleViewedSeats,
    noBotSeatsReason: AVALON_REASONS.noBotSeats,
    buildViewedEvent: (seat) => ({ type: 'avalon.role.viewed', seat }),
    commit: commitAvalon,
  });
}

/** Team-command leader gate: the acting seat must be the current leader. */
function requireAvalonLeader(state: AvalonState, context: CommandContext): AvalonDecision | null {
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  return resolved.value === state.leaderSeat ? null : reject(AVALON_REASONS.notLeader);
}

/**
 * Team-seat validation shared by the draft update and the proposal:
 * duplicated seats and out-of-range / unoccupied seats reject with the
 * same reasons for both commands (single copy, no drift).
 */
function validateTeamSeats(state: AvalonState, seats: readonly number[]): AvalonDecision | null {
  if (new Set(seats).size !== seats.length) return reject(AVALON_REASONS.duplicateSeats);
  const count = state.config.numberOfPlayers;
  if (
    !seats.every(
      (seat) =>
        Number.isSafeInteger(seat) &&
        seat >= 0 &&
        seat < count &&
        isAvalonOccupiedSeat(state, seat),
    )
  )
    return reject(AVALON_REASONS.invalidSeats);
  return null;
}

/** The leader's exact-size, valid team for a nomination command; null when accepted. */
function rejectTeam(
  state: AvalonState,
  requiredSize: number,
  seats: readonly number[],
  context: CommandContext,
): AvalonDecision | null {
  const leaderRejection = requireAvalonLeader(state, context);
  if (leaderRejection !== null) return leaderRejection;
  if (seats.length !== requiredSize) return reject(teamSizeReason(requiredSize));
  return validateTeamSeats(state, seats);
}

/**
 * Leader locks a full team as the preselect: the whole room sees it, and
 * it never changes afterwards (the final proposal may differ). Preselect
 * is a mandated first step, not UI guidance — propose below refuses
 * without it. The team travels on the command; picking happens in the
 * leader's modal and is not room state.
 */
function preselectTeam(
  state: AvalonState,
  seats: readonly number[],
  context: CommandContext,
): AvalonDecision {
  if (state.phase.kind !== 'nominate' || state.phase.preselectedSeats.length !== 0)
    return reject(AVALON_REASONS.phase);
  const rejection = rejectTeam(state, state.phase.requiredSize, seats, context);
  if (rejection !== null) return rejection;
  return commitAvalon([{ type: 'avalon.team.preselected', seats: [...seats] }]);
}

/**
 * Leader proposes the final team (may include the leader). It may differ
 * from the preselect, but proposing without any preselect is an illegal move.
 */
function proposeTeam(
  state: AvalonState,
  seats: readonly number[],
  context: CommandContext,
): AvalonDecision {
  if (state.phase.kind !== 'nominate') return reject(AVALON_REASONS.phase);
  const leaderRejection = requireAvalonLeader(state, context);
  if (leaderRejection !== null) return leaderRejection;
  if (state.phase.preselectedSeats.length === 0) return reject(AVALON_REASONS.notPreselected);
  const rejection = rejectTeam(state, state.phase.requiredSize, seats, context);
  if (rejection !== null) return rejection;
  if (state.rejectStreak >= state.config.vetoLimit - 1) {
    return armResultCountdown(state, context, 'voteResult', state.phase.round, [
      { type: 'avalon.team.autoApproved', seats: [...seats] },
    ]);
  }
  return commitAvalon([{ type: 'avalon.team.proposed', seats: [...seats] }]);
}

/** Builds the settlement event + effect for a ballot set (the countdown-timeout settle). */
function buildVoteSettlement(
  state: AvalonState,
  ballots: Readonly<Record<number, AvalonBallot>>,
): { readonly events: readonly AvalonEvent[]; readonly effects: readonly AvalonEffect[] } {
  const count = state.config.numberOfPlayers;
  let approveCount = 0;
  let rejectCount = 0;
  for (let seat = 0; seat < count; seat += 1) {
    if (!isAvalonOccupiedSeat(state, seat)) continue;
    const ballot = ballots[seat];
    if (ballot === 'approve') approveCount += 1;
    else if (ballot === 'reject') rejectCount += 1;
  }
  const abstainCount = getAvalonOccupiedSeatCount(state) - approveCount - rejectCount;
  const approved = approveCount > rejectCount;
  const events: AvalonEvent[] = [
    {
      type: 'avalon.vote.settled',
      approved,
      ballots: { ...ballots },
      approveCount,
      rejectCount,
      abstainCount,
    },
  ];
  return { events, effects: [] };
}

function completeResult(
  state: AvalonState,
  context: CommandContext,
  priorEvents: readonly AvalonEvent[] = [],
): AvalonDecision {
  const phase = state.phase;
  if (phase.kind !== 'voteResult' && phase.kind !== 'questResult')
    return reject(AVALON_REASONS.phase);
  const events: AvalonEvent[] = [
    ...priorEvents,
    phase.kind === 'voteResult'
      ? { type: 'avalon.voteResult.completed' }
      : { type: 'avalon.questResult.completed' },
  ];
  const questFailuresReached =
    phase.kind === 'questResult' &&
    state.questResults.filter((result) => result === 'fail').length >= AVALON_QUESTS_TO_WIN;
  return commitAvalon(
    events,
    questFailuresReached && !state.xpSettled ? completionEffects(state, events, context) : [],
  );
}

/**
 * Casts (or overwrites, D15) one ballot; every occupied seat votes. The ballot
 * that completes the set arms the reveal countdown (avalon.vote.allCast);
 * settlement happens when it expires — the only close for the phase.
 * Ballots stay changeable until settlement, and changing one never re-arms.
 */
function castVote(state: AvalonState, vote: AvalonBallot, context: CommandContext): AvalonDecision {
  if (state.phase.kind !== 'vote') return reject(AVALON_REASONS.notVotePhase);
  if (vote !== 'approve' && vote !== 'reject') return reject(AVALON_REASONS.invalidVote);
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  // A ballot at or after the deadline rejects: the vote settles on the ballots in at the deadline.
  const late = rejectIfPastDeadline<AvalonEvent, AvalonEffect>(
    state.phase.deadlineAt,
    context.nowMs,
    AVALON_REASONS.deadline,
  );
  if (late !== null) return late;
  const castEvent: AvalonEvent = { type: 'avalon.team.vote.cast', seat: resolved.value, vote };
  const prospective: Record<number, AvalonBallot> = {
    ...state.phase.ballots,
    [resolved.value]: vote,
  };
  let allCast = true;
  for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
    if (isAvalonOccupiedSeat(state, seat) && prospective[seat] === undefined) {
      allCast = false;
      break;
    }
  }
  const arm = decideSettleCountdownArm({
    complete: allCast,
    armedDeadlineAt: state.phase.deadlineAt,
    nowMs: context.nowMs,
  });
  // The skeleton decides set only for an unarmed phase (a changed ballot keeps the armed
  // deadline), so the settle.due effect below fires exactly once per arming (see the effect pin
  // in domain/decision.ts and the worker business key).
  if (arm.type !== 'set') return commitAvalon([castEvent]);
  const deadlineAt = arm.deadlineAt;
  return commitAvalon(
    [castEvent, { type: 'avalon.vote.allCast', deadlineAt }],
    [settleDueEffect(state, 'vote', state.phase.round, deadlineAt)],
  );
}

/**
 * Settles the current phase when the reveal countdown expires, via the
 * internal settleExpired command only (the scheduled `avalon.settle.due`
 * effect, which is the correctness path — D3, 2026-11-05, the public
 * expire command was deleted). The countdown is armed only once
 * every seat has voted / every team seat has played, so this settles
 * the final ballot or play set; dispatch is by the current phase.
 *
 * The host retry (`avalon.phase.retrySettle`) runs the same guard
 * sequence and the same dispatch, only on the uncontrolled-user
 * channel: the decide case gates the host first (with the game's own
 * not-host reason), then calls this with
 * `actorChannel: 'uncontrolledUser'`. It is not an expire send — the
 * retry re-drives the current phase's settle, never a client-sent
 * expiry.
 */
function timeoutSettle(
  state: AvalonState,
  context: CommandContext,
  actorChannel: PhaseExpiryActorChannel = 'system',
): AvalonDecision {
  const phase = state.phase;
  return guardPhaseExpiry(context, {
    phaseRejection:
      phase.kind === 'vote' ||
      phase.kind === 'quest' ||
      phase.kind === 'voteResult' ||
      phase.kind === 'questResult'
        ? null
        : reject(AVALON_REASONS.phase),
    actorChannel,
    deadlineAt:
      phase.kind === 'vote' ||
      phase.kind === 'quest' ||
      phase.kind === 'voteResult' ||
      phase.kind === 'questResult'
        ? phase.deadlineAt
        : null,
    notExpiredReason: AVALON_REASONS.deadline,
    dispatch: () => {
      if (phase.kind === 'voteResult' || phase.kind === 'questResult')
        return completeResult(state, context);
      if (phase.kind !== 'vote' && phase.kind !== 'quest') return reject(AVALON_REASONS.phase);
      const resultPhase = phase.kind === 'vote' ? 'voteResult' : 'questResult';
      if (phase.kind === 'vote') {
        const settlement = buildVoteSettlement(state, phase.ballots);
        return armResultCountdown(state, context, resultPhase, phase.round, settlement.events);
      }
      const settlement = settleQuest(state);
      if (settlement.kind === 'reject') return settlement;
      return armResultCountdown(state, context, resultPhase, phase.round, settlement.events);
    },
  });
}

function armResultCountdown(
  state: AvalonState,
  context: CommandContext,
  phase: 'voteResult' | 'questResult',
  round: number,
  priorEvents: readonly AvalonEvent[] = [],
): AvalonDecision {
  const arm = decideSettleCountdownArm({
    complete: true,
    armedDeadlineAt: null,
    nowMs: context.nowMs,
  });
  if (arm.type !== 'set') throw new Error('Failed to arm Avalon result countdown');
  return commitAvalon(
    [...priorEvents, { type: 'avalon.result.countdownStarted', deadlineAt: arm.deadlineAt }],
    [settleDueEffect(state, phase, round, arm.deadlineAt)],
  );
}

/**
 * Settles one quest: counts fails against the round threshold, appends history, and routes
 * to assassin (3 successes), evil win (3 fails), lady check (9/10 players, rounds 2-4) or
 * the next round. Reached only from the countdown timeout, with every play in.
 */
function commitQuestSettled(
  priorEvents: readonly AvalonEvent[],
  state: AvalonState,
  plays: Readonly<Record<number, AvalonPlay>>,
): AvalonDecision {
  if (state.phase.kind !== 'quest') return reject(AVALON_REASONS.phase);
  const count = state.config.numberOfPlayers;
  const failCount = Object.values(plays).filter((play) => play === 'fail').length;
  const successCount = state.phase.teamSeats.length - failCount;
  const failsNeeded = getAvalonFailsNeeded(count, state.phase.round);
  const result = failCount >= failsNeeded ? 'fail' : 'success';
  const historyEntry: AvalonQuestHistoryEntry = {
    round: state.phase.round,
    leaderSeat: state.leaderSeat,
    teamSeats: [...state.phase.teamSeats],
    ballots: { ...state.phase.ballots },
    approveCount: state.phase.approveCount,
    rejectCount: state.phase.rejectCount,
    abstainCount: state.phase.abstainCount,
    automatic: state.phase.automatic,
    result,
    successCount,
    failCount,
  };
  const events: readonly AvalonEvent[] = [
    ...priorEvents,
    {
      type: 'avalon.quest.settled',
      round: state.phase.round,
      successCount,
      failCount,
      result,
      historyEntry,
    },
  ];
  return commitAvalon(events);
}

/** Team member plays success/fail (good players cannot fail); overwrite allowed before settle. */
function playQuest(state: AvalonState, play: AvalonPlay, context: CommandContext): AvalonDecision {
  if (state.phase.kind !== 'quest') return reject(AVALON_REASONS.phase);
  if (play !== 'success' && play !== 'fail') return reject(AVALON_REASONS.invalidPlay);
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  if (!state.phase.teamSeats.includes(resolved.value)) return reject(AVALON_REASONS.notTeamMember);
  const role = state.roles[resolved.value];
  if (role === undefined) return reject(AVALON_REASONS.phase);
  if (play === 'fail' && isAvalonGoodRole(role)) return reject(AVALON_REASONS.goodMustSucceed);
  // As for the vote: a play at or after the deadline rejects.
  const late = rejectIfPastDeadline<AvalonEvent, AvalonEffect>(
    state.phase.deadlineAt,
    context.nowMs,
    AVALON_REASONS.deadline,
  );
  if (late !== null) return late;
  const plays = { ...state.phase.plays, [resolved.value]: play };
  const playedEvent: AvalonEvent = { type: 'avalon.quest.played', seat: resolved.value, play };
  // 收齐后武装揭晓倒计时（D16 洗混结算口径不变，结算推迟到倒计时到期）。
  const allPlayed = state.phase.teamSeats.every((seat) => plays[seat] !== undefined);
  const arm = decideSettleCountdownArm({
    complete: allPlayed,
    armedDeadlineAt: state.phase.deadlineAt,
    nowMs: context.nowMs,
  });
  // As for the vote: a changed play keeps the armed deadline, so set arrives once per arming.
  if (arm.type !== 'set') return commitAvalon([playedEvent]);
  const deadlineAt = arm.deadlineAt;
  return commitAvalon(
    [playedEvent, { type: 'avalon.quest.allPlayed', deadlineAt }],
    [settleDueEffect(state, 'quest', state.phase.round, deadlineAt)],
  );
}

/**
 * Settles the quest from the recorded plays. The countdown only arms
 * once every team seat has played and plays are never retracted, so
 * the play set here is always complete — there is no default fill.
 */
function settleQuest(state: AvalonState): AvalonDecision {
  if (state.phase.kind !== 'quest') return reject(AVALON_REASONS.phase);
  return commitQuestSettled([], state, state.phase.plays);
}

/** Lady holder picks a player who has never held the token (not the holder). */
function checkLady(state: AvalonState, target: number, context: CommandContext): AvalonDecision {
  if (state.phase.kind !== 'lady') return reject(AVALON_REASONS.phase);
  if (state.phase.targetSeat !== null) return reject(AVALON_REASONS.phase);
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  if (resolved.value !== state.phase.holderSeat) return reject(AVALON_REASONS.notLadyHolder);
  if (target === resolved.value) return reject(AVALON_REASONS.ladyCannotCheckSelf);
  const count = state.config.numberOfPlayers;
  if (
    !Number.isSafeInteger(target) ||
    target < 0 ||
    target >= count ||
    !isAvalonOccupiedSeat(state, target)
  )
    return reject(AVALON_REASONS.invalidTarget);
  if (state.phase.examinedSeats.includes(target)) return reject(AVALON_REASONS.ladyAlreadyExamined);
  return commitAvalon([{ type: 'avalon.lady.checked', targetSeat: target }]);
}

/** The holder acknowledges the result; the token then moves to the checked player. */
function acknowledgeLady(state: AvalonState, context: CommandContext): AvalonDecision {
  if (state.phase.kind !== 'lady') return reject(AVALON_REASONS.phase);
  const targetSeat = state.phase.targetSeat;
  if (targetSeat === null) return reject(AVALON_REASONS.phase);
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  if (resolved.value !== state.phase.holderSeat) return reject(AVALON_REASONS.notLadyHolder);
  const count = state.config.numberOfPlayers;
  const nextRoundNumber = state.phase.afterRound + 1;
  if (!isAvalonQuestRound(nextRoundNumber)) return reject(AVALON_REASONS.phase);
  return commitAvalon([
    {
      type: 'avalon.lady.acknowledged',
      targetSeat,
      nextRound: nextRoundNumber,
      nextRequiredSize: getAvalonQuestSize(count, nextRoundNumber),
      nextLeaderSeat: nextAvalonLeaderSeat(state.leaderSeat, count),
    },
  ]);
}

/** Validates an assassination target: any occupied seat except the assassin (D14). */
function checkAssassinationTarget(
  state: AvalonState,
  target: number,
  assassinSeat: number,
  selfReason: string,
): AvalonDecision | null {
  if (target === assassinSeat) return reject(selfReason);
  const count = state.config.numberOfPlayers;
  if (
    !Number.isSafeInteger(target) ||
    target < 0 ||
    target >= count ||
    !isAvalonOccupiedSeat(state, target)
  )
    return reject(AVALON_REASONS.invalidTarget);
  return null;
}

/**
 * Assassin accuses one seat of being Merlin (D5a). D14: the target is unrestricted by
 * faction — accusing an evil seat (including Oberon) counts as a miss, never a rejection,
 * so the rejection path cannot leak Oberon's identity to the assassin.
 */
function accuseAssassin(
  state: AvalonState,
  target: number,
  context: CommandContext,
): AvalonDecision {
  if (state.phase.kind !== 'assassin') return reject(AVALON_REASONS.phase);
  const resolved = resolveAvalonAssassin(state, context, AVALON_REASONS.notAssassinAccuse);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  const targetRejection = checkAssassinationTarget(
    state,
    target,
    resolved.value,
    AVALON_REASONS.cannotAccuseSelf,
  );
  if (targetRejection !== null) return targetRejection;
  const hit = state.roles[target] === 'merlin';
  const event: AvalonEvent = {
    type: 'avalon.game.ended',
    winner: hit ? 'evil' : 'good',
    reason: hit ? 'assassinationHit' : 'assassinationMiss',
    accusedSeat: target,
  };
  return commitAvalon([event], state.xpSettled ? [] : completionEffects(state, [event], context));
}

/**
 * Early strike (D13): after night, before the game ends, the assassin may strike in any
 * of nominate/vote/quest/lady. Hitting Merlin wins for evil; missing wins for good.
 */
function earlyStrike(state: AvalonState, target: number, context: CommandContext): AvalonDecision {
  if (state.phase.kind === 'night') return reject(AVALON_REASONS.noStrikeAtNight);
  if (
    state.phase.kind !== 'nominate' &&
    state.phase.kind !== 'vote' &&
    state.phase.kind !== 'quest' &&
    state.phase.kind !== 'lady'
  )
    return reject(AVALON_REASONS.phase);
  const resolved = resolveAvalonAssassin(state, context, AVALON_REASONS.notAssassinStrike);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  const targetRejection = checkAssassinationTarget(
    state,
    target,
    resolved.value,
    AVALON_REASONS.cannotStrikeSelf,
  );
  if (targetRejection !== null) return targetRejection;
  const hit = state.roles[target] === 'merlin';
  const event: AvalonEvent = {
    type: 'avalon.game.ended',
    winner: hit ? 'evil' : 'good',
    reason: hit ? 'earlyAssassinationHit' : 'earlyAssassinationMiss',
    accusedSeat: target,
  };
  return commitAvalon([event], state.xpSettled ? [] : completionEffects(state, [event], context));
}

function restartGame(
  state: AvalonState,
  command: Extract<AvalonCommand, { readonly type: 'avalon.game.restart' }>,
  context: CommandContext,
): AvalonDecision {
  const hostRejection = requireHost<AvalonEvent, AvalonEffect>(
    context,
    state.hostUserId,
    AVALON_REASONS.notHostAbort,
  );
  if (hostRejection !== null) return hostRejection;
  if (
    state.phase.kind === 'lobby' ||
    state.gameSequence !== command.gameSequence ||
    (state.phase.kind === 'ended') !== command.wasEnded
  )
    return reject(AVALON_REASONS.phase);
  return commitAvalon([{ type: 'avalon.game.returnedToLobby' }]);
}

/** 房主播完指定批次后提交 ack：当前批次清空队列、释放门控；旧批次幂等空转；未入队的批次拒绝。 */
function ackAudio(
  state: AvalonState,
  audioBatchId: number,
  context: CommandContext,
): AvalonDecision {
  const hostRejection = requireHost<AvalonEvent, AvalonEffect>(
    context,
    state.hostUserId,
    AVALON_REASONS.notHostAckAudio,
  );
  if (hostRejection !== null) return hostRejection;
  const ack = acknowledgeAudioQueue(state, audioBatchId);
  switch (ack.kind) {
    case 'alreadyAcknowledged':
      return commitAvalon([]);
    case 'unknownBatch':
      return reject(AVALON_REASONS.unknownAudioBatch);
    case 'cleared':
      return commitAvalon([{ type: 'avalon.audio.cleared', audioBatchId }]);
  }
}

function decideCommand(
  state: AvalonState,
  command: AvalonCommand,
  context: CommandContext,
): AvalonDecision {
  if ('actionId' in command && command.actionId !== avalonActionId(state))
    return reject(AVALON_REASONS.phase);
  switch (command.type) {
    case 'room.seat.take':
    case 'room.seat.leave':
    case 'room.seat.kick':
    case 'room.seat.clear':
    case 'room.seat.fillBots':
    case 'room.profile.update':
    case 'avalon.config.update':
      return decideAvalonRoom(state, command, context);
    case 'avalon.roles.assign':
      return startGame(state, context);
    case 'avalon.game.begin':
      return beginGame(state, context);
    case 'avalon.game.restart':
      return restartGame(state, command, context);
    case 'avalon.role.viewed':
      return markRoleViewed(state, command.gameSequence, context);
    case 'avalon.bots.markAllBotsViewed':
      return markAllBotsViewed(state, context);
    case 'avalon.bots.markAllBotsGroupConfirmed':
      return markAllBotsGroupConfirmed(state, context);
    case 'avalon.step.submit':
      return submitNightStep(state, command.gameSequence, command.submission, context);
    case 'avalon.team.preselect':
      return preselectTeam(state, command.seats, context);
    case 'avalon.team.propose':
      return proposeTeam(state, command.seats, context);
    case 'avalon.team.vote':
      return castVote(state, command.vote, context);
    case 'avalon.quest.play':
      return playQuest(state, command.play, context);
    case 'avalon.phase.settleExpired':
      return timeoutSettle(state, context);
    case 'avalon.phase.retrySettle': {
      // Host self-rescue (D3 follow-up): re-drives the current phase's
      // settle through the same guard sequence and dispatch as the
      // scheduled delivery, on the uncontrolled-user channel. A host
      // acting through a takeover seat is rejected by requireHost.
      const hostRejection = requireHost<AvalonEvent, AvalonEffect>(
        context,
        state.hostUserId,
        AVALON_REASONS.notHostRetrySettle,
      );
      if (hostRejection !== null) return hostRejection;
      return timeoutSettle(state, context, 'uncontrolledUser');
    }
    case 'avalon.lady.check':
      return checkLady(state, command.seat, context);
    case 'avalon.lady.acknowledge':
      return acknowledgeLady(state, context);
    case 'avalon.assassin.accuse':
      return accuseAssassin(state, command.seat, context);
    case 'avalon.assassin.earlyStrike':
      return earlyStrike(state, command.seat, context);
    case 'avalon.audio.ack':
      return ackAudio(state, command.audioBatchId, context);
    default:
      return reject(AVALON_REASONS.phase);
  }
}

/**
 * Narration hold: while narration plays (the night's steps and the
 * night-end batch that carries into the first nomination), every table
 * action waits. Exempt: the host's ack that ends the batch, a seated
 * player's account data, and the settle clock, whose own guards decide.
 */
const AVALON_NARRATION_HOLD: NarrationHoldPolicy<AvalonCommand['type']> = {
  'room.seat.take': 'held',
  'room.seat.leave': 'held',
  'room.seat.kick': 'held',
  'room.seat.clear': 'held',
  'room.seat.fillBots': 'held',
  'room.profile.update': 'exempt',
  'avalon.config.update': 'held',
  'avalon.roles.assign': 'held',
  'avalon.game.begin': 'held',
  'avalon.game.restart': 'held',
  'avalon.role.viewed': 'held',
  'avalon.bots.markAllBotsViewed': 'held',
  'avalon.bots.markAllBotsGroupConfirmed': 'held',
  'avalon.step.submit': 'held',
  'avalon.audio.ack': 'exempt',
  'avalon.team.preselect': 'held',
  'avalon.team.propose': 'held',
  'avalon.team.vote': 'held',
  'avalon.quest.play': 'held',
  'avalon.phase.retrySettle': 'exempt',
  'avalon.phase.settleExpired': 'exempt',
  'avalon.lady.check': 'held',
  'avalon.lady.acknowledge': 'held',
  'avalon.assassin.accuse': 'held',
  'avalon.assassin.earlyStrike': 'held',
};

/**
 * Decides public and worker-internal commands against the authoritative state.
 * Held commands wait for narration first (`AVALON_NARRATION_HOLD`).
 *
 * @remarks Night completion is evaluated here, at the engine's single
 * decide exit, for the commands that can complete a night step —
 * actor or bot views and the host's audio ack (the same
 * shape as werewolf's progressAfterSuccess): the command's own events
 * are evolved into an in-memory intermediate state, completion is
 * evaluated once against it, and any progression events join the same
 * decision. Rejections and unrelated commands pass through untouched.
 */
export function decideAvalonCommand(
  state: AvalonState,
  command: AvalonCommand,
  context: CommandContext,
): AvalonDecision {
  const heldReason = guardNarrationHold(
    state,
    command.type,
    AVALON_NARRATION_HOLD,
    AVALON_REASONS.audioPlaying,
  );
  if (heldReason !== null) return reject(heldReason);
  const decision = decideCommand(state, command, context);
  if (
    command.type !== 'avalon.step.submit' &&
    command.type !== 'avalon.bots.markAllBotsGroupConfirmed' &&
    command.type !== 'avalon.audio.ack'
  )
    return decision;
  if (decision.kind !== 'commit') return decision;
  let intermediate = state;
  for (const event of decision.events) intermediate = evolveAvalonState(intermediate, event);
  const progression = evaluateAvalonNightProgress(intermediate, context.nowMs);
  if (progression.length === 0) return decision;
  return commitAvalon([...decision.events, ...progression], decision.effects);
}

/** Projects domain phases into the shared room lifecycle. */
export function getAvalonLifecycle(state: AvalonState): CommonGameLifecycle {
  return state.phase.kind === 'lobby'
    ? 'setup'
    : state.phase.kind === 'ended'
      ? 'ended'
      : 'ongoing';
}

export const avalonEngine = {
  gameType: AVALON_GAME_TYPE,
  capabilities: {
    nightPhase: true,
    botsAndTakeover: true,
    identityViewing: true,
    revealAnimation: true,
    stageDeadline: true,
    audioOrchestration: true,
    wordLibrary: false,
    gallery: false,
    hostConfig: true,
    botBulkViewing: true,
  },
  createInitialState,
  decide: decideAvalonCommand,
  evolve: evolveAvalonState,
  normalize: normalizeAvalonState,
  getLifecycle: getAvalonLifecycle,
} satisfies GameEngineDefinition<
  typeof AVALON_GAME_TYPE,
  AvalonState,
  AvalonConfig,
  AvalonCommand,
  AvalonEvent,
  AvalonEffect
>;
