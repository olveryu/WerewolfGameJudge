import { z } from 'zod';

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { finishObject, parseObject } from '../../../platform/protocol/runtimeDecoder';
import { isBotSeat } from '../../../platform/room/seating';
import { stepPresentationSchema } from '../../../platform/steps';
import { GameStatus } from '../domain/models/GameStatus';
import { readArmedDeadline, retryDecisionId } from '../domain/phaseExpiry';
import { getWerewolfUserSeat } from '../domain/playerHelpers';
import type { GameState, SheriffElectionState } from '../domain/protocol/types';
import { getWerewolfNightReview, type WerewolfNightReview } from '../domain/review/nightReview';
import { getSheriffVoteProgress } from '../domain/review/sheriffElectionRecord';
import { deriveSheriffSection } from '../domain/review/sheriffSection';
import { getWerewolfNightProgress, projectWerewolfStep } from '../domain/stepProjection';
import { buildWerewolfViewModel, type WerewolfViewer } from '../domain/visibility';
import { isValidRoleId } from '../roles/catalog';
import { getWerewolfDaytimeAnnouncements } from '../roles/daytimeAnnouncements';
import { deathCause } from '../roles/nightState';
import { getWerewolfPersonalDaytimeViews } from '../roles/personalDaytimeViews';
import { parseWerewolfRoomFields } from './parseState';

const seat = z.int().nonnegative();
const text = z.string();
const role = text.refine(isValidRoleId);
const perspective = z.strictObject({
  seat: seat.nullable(),
  step: stepPresentationSchema.nullable(),
  wolfPackSeats: z.array(seat).readonly().nullable(),
  seatStatuses: z.record(
    text.regex(/^(0|[1-9]\d*)$/),
    z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('ready') }),
      z.strictObject({ kind: z.literal('vote'), label: text }),
    ]),
  ),
  canAcknowledgeBots: z.boolean(),
  progressKind: z.enum(['vote', 'confirmation']).nullable(),
  personalDaytimeViews: z.array(
    z.strictObject({ key: text, label: text, prompt: text, title: text, text }),
  ),
});
const report: z.ZodType<Omit<WerewolfNightReview, 'sheriff'>> = z.strictObject({
  bottomCards: z.array(role),
  lines: z.array(
    z.discriminatedUnion('kind', [
      z.strictObject({
        kind: z.literal('action'),
        stepId: text,
        seat,
        roleId: role,
        subject: text,
        phrase: text,
        result: text.nullable(),
      }),
      z.strictObject({ kind: z.literal('explanation'), stepId: text.nullable(), text }),
    ]),
  ),
  identities: z.array(
    z.strictObject({
      seat,
      roleId: role.nullable(),
      isEmptySeat: z.boolean(),
      isAlive: z.boolean(),
    }),
  ),
  deaths: z.array(
    z.strictObject({
      seat,
      reason: deathCause.nullable(),
      note: z
        .discriminatedUnion('kind', [
          z.strictObject({ kind: z.literal('wolfVotes'), votes: seat }),
          z.strictObject({ kind: z.literal('poisonedBy'), actorRoleId: role }),
        ])
        .nullable(),
    }),
  ),
});
const display = z.strictObject({
  perspectives: z.array(perspective).min(1),
  progress: z.strictObject({ current: seat, total: seat, label: text }).nullable(),
  deadlineAt: z.int().nonnegative().nullable(),
  retryDecisionId: text.min(1).max(64).optional(),
  announcements: z.array(
    z.strictObject({
      key: text,
      title: text,
      timing: z.enum(['beforeSheriff', 'daySpeech', 'exileVote']),
      timingLabel: text,
      message: text,
    }),
  ),
  voteProgress: z
    .strictObject({ submittedCount: seat, eligibleCount: seat, pendingSeats: z.array(seat) })
    .nullable(),
  report: report.nullable(),
});

/** One authenticated viewer's snapshot. The night plan and resolution never cross the wire. */
export type WerewolfView = Omit<GameState, 'nightState' | 'deathReasons' | 'bottomCards'> & {
  readonly display: z.infer<typeof display>;
};

function electionFor(election: SheriffElectionState | undefined, visible: ReadonlySet<number>) {
  if (election?.phase === 'registration') {
    return {
      ...election,
      registeredSeats: election.registeredSeats.filter((seat) => visible.has(seat)),
    };
  }
  if (election?.phase === 'firstVote' || election?.phase === 'runoffVote') {
    return {
      ...election,
      ballots: Object.fromEntries(
        Object.entries(election.ballots).filter(([seat]) => visible.has(Number(seat))),
      ),
    };
  }
  return election;
}

/** The host must read the night and grant a reader first, even when unseated. */
function reviewFor(state: GameState, isHost: boolean, mySeat: number | null) {
  if (state.status !== GameStatus.Day && state.status !== GameStatus.Ended) return null;
  const granted = state.nightReviewAllowedSeats ?? [];
  if (
    isHost
      ? !state.lastNightInfoConfirmed || !granted.some((seat) => state.roster[seat] != null)
      : mySeat !== null && !granted.includes(mySeat)
  )
    return null;
  const { sheriff: _sheriff, ...review } = getWerewolfNightReview(state);
  return review;
}

/** Crop private facts before returning any sync, broadcast or command result. */
export function projectWerewolfStateForUser(state: GameState, userId: string): WerewolfView {
  const isHost = state.hostUserId === userId;
  const mySeat = getWerewolfUserSeat(state, userId);
  const visible = new Set<number>();
  if (mySeat !== null) visible.add(mySeat);
  if (isHost)
    for (const key of Object.keys(state.roster)) {
      if (isBotSeat(state.roster, Number(key))) visible.add(Number(key));
    }
  const players: GameState['players'] = {};
  for (const [key, player] of Object.entries(state.players)) {
    players[Number(key)] =
      player === null || visible.has(Number(key)) ? player : { seat: player.seat };
  }
  const seats = mySeat === null ? [null, ...visible] : [...visible];
  const perspectives = seats.map((seat) => ({
    seat,
    ...projectWerewolfStep(state, seat, isHost),
    personalDaytimeViews: [...getWerewolfPersonalDaytimeViews(state, seat)],
  }));
  const election = state.sheriffElection;
  const armed = readArmedDeadline(state);
  const voteProgress = election && getSheriffVoteProgress(election);
  const afterDawn = state.status === GameStatus.Day || state.status === GameStatus.Ended;
  return {
    gameType: state.gameType,
    roomCode: state.roomCode,
    hostUserId: state.hostUserId,
    status: state.status,
    templateRoles: state.templateRoles,
    rules: state.rules,
    players,
    roleViewedSeats: state.roleViewedSeats,
    roster: state.roster,
    startingParticipants: isHost ? state.startingParticipants : undefined,
    mvpUserId: state.mvpUserId,
    isAudioPlaying: state.isAudioPlaying,
    audioBatchId: state.audioBatchId,
    gameSequence: state.gameSequence,
    roleRevealRandomNonce: state.roleRevealRandomNonce,
    lastNightDeaths: isHost ? state.lastNightDeaths : undefined,
    lastNightInfoConfirmed: state.lastNightInfoConfirmed,
    sheriffElection: electionFor(election, visible),
    sheriffElectionResult: state.sheriffElectionResult,
    pendingAudioEffects: isHost ? state.pendingAudioEffects : [],
    seerLabelMap:
      state.seerLabelMap &&
      Object.fromEntries(
        [...visible].flatMap((seat) => {
          const roleId = players[seat]?.role;
          const label = roleId ? state.seerLabelMap?.[roleId] : undefined;
          return roleId && label !== undefined ? [[roleId, label]] : [];
        }),
      ),
    nightReviewAllowedSeats: isHost
      ? state.nightReviewAllowedSeats
      : state.nightReviewAllowedSeats?.filter((seat) => seat === mySeat),
    boardNominations: state.boardNominations,
    display: {
      perspectives,
      progress: getWerewolfNightProgress(state),
      deadlineAt: armed?.deadlineAt ?? null,
      ...(isHost && armed ? { retryDecisionId: retryDecisionId(state, armed) } : {}),
      announcements: afterDawn
        ? getWerewolfDaytimeAnnouncements(state).filter(
            (entry) => isHost || entry.timing === 'beforeSheriff',
          )
        : [],
      voteProgress: voteProgress
        ? { ...voteProgress, pendingSeats: [...voteProgress.pendingSeats] }
        : null,
      report: reviewFor(state, isHost, mySeat),
    },
  };
}

/** Select an existing projection; never recalculate private decisions in the browser. */
export function readWerewolfView(state: WerewolfView, viewer: WerewolfViewer) {
  const selected = state.display.perspectives.find((entry) => entry.seat === viewer.seat);
  if (!selected) throw new Error('[FAIL-FAST] Missing werewolf viewer presentation');
  return buildWerewolfViewModel(state, viewer, selected, selected.personalDaytimeViews);
}

/** Reuse the public election record rather than duplicating it in the report. */
export function readWerewolfReview(state: WerewolfView): WerewolfNightReview {
  if (!state.display.report) throw new Error('[FAIL-FAST] Missing authorized night report');
  const sheriff = deriveSheriffSection(state, state.display.voteProgress);
  return { ...state.display.report, ...(sheriff === undefined ? {} : { sheriff }) };
}

export const WEREWOLF_VIEW_CODEC = {
  gameType: 'werewolf',
  parse(value: unknown): WerewolfView {
    const raw = parseObject(value, 'WerewolfView');
    const parsed = finishObject(
      raw,
      { ...parseWerewolfRoomFields(raw), display: display.parse(raw.display) },
      'WerewolfView',
    );
    const visible = new Set(parsed.display.perspectives.map((view) => view.seat));
    const election = parsed.sheriffElection;
    if (
      (election?.phase === 'registration' &&
        election.registeredSeats.some((seat) => !visible.has(seat))) ||
      ((election?.phase === 'firstVote' || election?.phase === 'runoffVote') &&
        Object.keys(election.ballots).some((seat) => !visible.has(Number(seat)))) ||
      visible.size !== parsed.display.perspectives.length ||
      Object.values(parsed.players).some(
        (player) => player?.role != null && !visible.has(player.seat),
      )
    ) {
      throw new Error('[FAIL-FAST] Invalid werewolf viewer seats');
    }
    return parsed;
  },
} satisfies GameStateCodec<WerewolfView>;
