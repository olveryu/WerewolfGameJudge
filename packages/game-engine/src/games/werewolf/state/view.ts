import { isBotSeat } from '../../../platform/room/seating';
import { GameStatus } from '../domain/models/GameStatus';
import { readArmedDeadline, retryDecisionId } from '../domain/phaseExpiry';
import { getWerewolfUserSeat } from '../domain/playerHelpers';
import type { GameState, SheriffElectionState } from '../domain/protocol/types';
import { getWerewolfNightReview, type WerewolfNightReview } from '../domain/review/nightReview';
import {
  getSheriffVoteProgress,
  type SheriffVoteProgress,
} from '../domain/review/sheriffElectionRecord';
import { deriveSheriffSection } from '../domain/review/sheriffSection';
import {
  getWerewolfNightProgress,
  projectWerewolfStep,
  type WerewolfNightProgress,
  type WerewolfStepView,
} from '../domain/stepProjection';
import { buildWerewolfViewModel, type WerewolfViewer } from '../domain/visibility';
import {
  getWerewolfDaytimeAnnouncements,
  type WerewolfDaytimeAnnouncement,
} from '../roles/daytimeAnnouncements';
import {
  getWerewolfPersonalDaytimeViews,
  type WerewolfPersonalDaytimeView,
} from '../roles/personalDaytimeViews';

interface SeatPerspective extends WerewolfStepView {
  readonly seat: number | null;
  readonly personalDaytimeViews: readonly WerewolfPersonalDaytimeView[];
}

/** The display model is derived locally, not another wire format. */
export type WerewolfView = Omit<GameState, 'nightState' | 'deathReasons' | 'bottomCards'> & {
  readonly display: {
    readonly perspectives: readonly SeatPerspective[];
    readonly progress: WerewolfNightProgress | null;
    readonly deadlineAt: number | null;
    readonly retryDecisionId?: string;
    readonly announcements: readonly WerewolfDaytimeAnnouncement[];
    readonly voteProgress: SheriffVoteProgress | null;
    readonly report: Omit<WerewolfNightReview, 'sheriff'> | null;
  };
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

/** Derive only the facts used by this viewer’s room UI. */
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
    personalDaytimeViews: getWerewolfPersonalDaytimeViews(state, seat),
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
      voteProgress: voteProgress ?? null,
      report: reviewFor(state, isHost, mySeat),
    },
  };
}

/** Select a seat from the local projection. */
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
