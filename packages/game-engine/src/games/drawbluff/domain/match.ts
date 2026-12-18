import { createSeededRng, shuffleArray } from '../../../platform/random';
import { DRAWING_WORD_CHOICE_COUNT } from '../../../platform/room/drawingWordChoices';
import { decideReadyCountdown } from '../../../platform/room/readyCountdown';
import { decideSettleCountdownArm } from '../../../platform/room/settleCountdown';
import {
  DRAWBLUFF_ANSWER_MAX_LENGTH,
  isDuplicateDrawbluffAnswer,
  scoreDrawbluffDrawing,
} from './rules';

export type DrawbluffReaction = 'flower' | 'egg' | 'tomato';

export interface DrawbluffMedia {
  readonly entryId: string;
  readonly objectKey: string;
  readonly byteLength: number;
  readonly sha256: string;
}

export interface DrawbluffArtwork {
  readonly artistSeat: number;
  readonly prompt: string;
  readonly reservation: { readonly submissionId: string; readonly entryId: string } | null;
  readonly media: DrawbluffMedia | null;
}

export const DRAWBLUFF_WORD_CHOICE_COUNT = DRAWING_WORD_CHOICE_COUNT;

export interface DrawbluffWordChoices {
  readonly seat: number;
  readonly options: readonly string[];
  readonly selected: string | null;
}

export interface DrawbluffAnswer {
  readonly seat: number;
  readonly text: string;
}

export interface DrawbluffChoice {
  readonly id: string;
  readonly text: string;
  readonly authorSeat: number | null;
}

export interface DrawbluffMatchVote {
  readonly seat: number;
  readonly optionId: string;
}

export interface DrawbluffPictureResult {
  readonly round: number;
  readonly artwork: DrawbluffArtwork;
  readonly choices: readonly DrawbluffChoice[];
  readonly votes: readonly DrawbluffMatchVote[];
  readonly reactions: Readonly<Record<number, DrawbluffReaction>>;
  readonly gains: Readonly<Record<number, number>>;
}

export interface DrawbluffMatch {
  readonly stage:
    | 'waitingWords'
    | 'wordError'
    | 'wordSelect'
    | 'drawing'
    | 'collecting'
    | 'writing'
    | 'voting'
    | 'reveal'
    | 'ended';
  readonly round: number;
  readonly rounds: number;
  readonly seats: readonly number[];
  readonly wordError: 'inventory' | 'failure' | null;
  readonly wordChoices: readonly DrawbluffWordChoices[];
  readonly artworks: readonly DrawbluffArtwork[];
  /**
   * Artists marked done (「完成编辑」) while drawing, strictly ascending; drawings stay on the
   * artists' devices until the settle countdown every artist done armed expires, then the
   * `collecting` stage uploads them. Empty outside `drawing`.
   */
  readonly readySeats: readonly number[];
  readonly pictureIndex: number;
  /**
   * The fake answers of the guessers marked done, ascending by seat: an answer is sent with
   * 「完成编辑」 (so its duplicate check runs then) and withdrawn with 「继续编辑」; they shuffle into
   * the choices only when the settle countdown every guesser done armed expires.
   */
  readonly answers: readonly DrawbluffAnswer[];
  readonly choices: readonly DrawbluffChoice[];
  readonly votes: readonly DrawbluffMatchVote[];
  /**
   * The settle countdown's deadline, armed once every artist (drawing), every guesser's answer
   * (writing) or every guesser's vote (voting) is in. A withdrawal (「继续编辑」) clears it; a
   * changed vote keeps it. The scheduled settle then collects the drawings, shuffles the answers
   * into choices, or reveals the votes. Null while someone is still at work.
   */
  readonly deadlineAt: number | null;
  readonly reactions: Readonly<Record<number, DrawbluffReaction>>;
  readonly scores: Readonly<Record<number, number>>;
  readonly streaks: Readonly<Record<number, number>>;
  readonly gains: Readonly<Record<number, number>>;
  readonly history: readonly DrawbluffPictureResult[];
}

/** A refused domain change and its reason code. */
type DrawbluffRejection = { readonly kind: 'rejected'; readonly reason: string };

export type DrawbluffMatchResult =
  { readonly kind: 'accepted'; readonly match: DrawbluffMatch } | DrawbluffRejection;

function accepted(match: DrawbluffMatch): DrawbluffMatchResult {
  return { kind: 'accepted', match };
}

function rejected(reason: string): DrawbluffRejection {
  return { kind: 'rejected', reason };
}

function currentArtwork(match: DrawbluffMatch): DrawbluffArtwork {
  const artwork = match.artworks[match.pictureIndex];
  if (artwork === undefined) throw new Error('Missing current Drawbluff artwork');
  return artwork;
}

function isGuesser(match: DrawbluffMatch, seat: number): boolean {
  return match.seats.includes(seat) && currentArtwork(match).artistSeat !== seat;
}

export function createDrawbluffMatch(seats: readonly number[], rounds: number): DrawbluffMatch {
  if (
    seats.length < 4 ||
    seats.length > 15 ||
    new Set(seats).size !== seats.length ||
    seats.some((seat) => !Number.isSafeInteger(seat) || seat < 0) ||
    !Number.isSafeInteger(rounds) ||
    rounds < 1 ||
    rounds > 3
  ) {
    throw new Error('Invalid Drawbluff match setup');
  }
  const orderedSeats = [...seats].sort((a, b) => a - b);
  const zeroes = Object.fromEntries(orderedSeats.map((seat) => [seat, 0]));
  return {
    stage: 'waitingWords',
    round: 1,
    rounds,
    seats: orderedSeats,
    wordError: null,
    wordChoices: [],
    artworks: [],
    readySeats: [],
    pictureIndex: 0,
    answers: [],
    choices: [],
    votes: [],
    deadlineAt: null,
    reactions: {},
    scores: { ...zeroes },
    streaks: { ...zeroes },
    gains: {},
    history: [],
  };
}

export function dealDrawbluffPrompts(
  match: DrawbluffMatch,
  prompts: readonly string[],
): DrawbluffMatchResult {
  if (match.stage !== 'waitingWords') return rejected('drawbluff_phase_invalid');
  if (
    prompts.length !== match.seats.length * DRAWBLUFF_WORD_CHOICE_COUNT ||
    prompts.some((prompt) => prompt.length === 0) ||
    new Set(prompts).size !== prompts.length
  ) {
    throw new Error('Invalid Drawbluff dealt prompts');
  }
  return accepted({
    ...match,
    stage: 'wordSelect',
    wordChoices: match.seats.map((seat, index) => {
      const options = prompts.slice(
        index * DRAWBLUFF_WORD_CHOICE_COUNT,
        (index + 1) * DRAWBLUFF_WORD_CHOICE_COUNT,
      );
      return { seat, options, selected: null };
    }),
  });
}

export function chooseDrawbluffWord(
  match: DrawbluffMatch,
  seat: number,
  word: string,
): DrawbluffMatchResult {
  if (match.stage !== 'wordSelect') return rejected('drawbluff_phase_invalid');
  const choices = match.wordChoices.find((entry) => entry.seat === seat);
  if (choices === undefined) return rejected('drawbluff_not_participant');
  if (choices.selected !== null) return rejected('drawbluff_already_submitted');
  if (!choices.options.includes(word)) return rejected('drawbluff_option_invalid');
  const wordChoices = match.wordChoices.map((entry) =>
    entry.seat === seat ? { ...entry, selected: word } : entry,
  );
  if (wordChoices.some((entry) => entry.selected === null)) {
    return accepted({ ...match, wordChoices });
  }
  return accepted({
    ...match,
    stage: 'drawing',
    wordChoices: [],
    artworks: wordChoices.map((entry) => {
      if (entry.selected === null) throw new Error('Missing Drawbluff selected word');
      return { artistSeat: entry.seat, prompt: entry.selected, reservation: null, media: null };
    }),
  });
}

/**
 * A ready change's outcome: the accepted match plus the settle countdown this change armed (null
 * when it armed none), or unchanged for a repeated mark.
 */
export type DrawbluffReadyResult =
  | {
      readonly kind: 'accepted';
      readonly match: DrawbluffMatch;
      readonly armedDeadlineAt: number | null;
    }
  | { readonly kind: 'unchanged' }
  | DrawbluffRejection;

/**
 * 「完成编辑 / 继续编辑」 on an artwork, the shared ready countdown (as the relays run it): drawing is
 * untimed, every artist done arms the 5 s settle countdown, a withdrawal clears it, and only its
 * expiry starts collecting the drawings.
 */
export function setDrawbluffDrawingReady(
  match: DrawbluffMatch,
  seat: number,
  isReady: boolean,
  nowMs: number,
): DrawbluffReadyResult {
  if (match.stage !== 'drawing') return rejected('drawbluff_phase_invalid');
  if (!match.seats.includes(seat)) return rejected('drawbluff_not_participant');
  const decision = decideReadyCountdown({
    readySeats: match.readySeats,
    seat,
    isReady,
    requiredCount: match.seats.length,
    armedDeadlineAt: match.deadlineAt,
    nowMs,
  });
  if (decision.kind !== 'changed') return decision;
  return {
    kind: 'accepted',
    match: { ...match, readySeats: decision.readySeats, deadlineAt: decision.deadlineAt },
    armedDeadlineAt: decision.armed ? decision.deadlineAt : null,
  };
}

/**
 * 「完成编辑 / 继续编辑」 on a fake answer. The answer travels with 「完成编辑」, so its checks (length,
 * blank, a duplicate of the prompt or of an answer already done) run as the shared ready
 * decision's 「完成时校验」: of two duplicates marked done in turn, the later one is refused and
 * its writer changes it. 「继续编辑」 withdraws the answer. Every guesser done arms the 5 s settle
 * countdown; its expiry shuffles the answers into the choices.
 */
export function setDrawbluffAnswerReady(
  match: DrawbluffMatch,
  seat: number,
  ready: { readonly isReady: true; readonly text: string } | { readonly isReady: false },
  nowMs: number,
): DrawbluffReadyResult {
  if (match.stage !== 'writing') return rejected('drawbluff_phase_invalid');
  if (!isGuesser(match, seat)) return rejected('drawbluff_not_guesser');
  const text = ready.isReady ? ready.text.trim() : '';
  const decision = decideReadyCountdown({
    readySeats: match.answers.map((answer) => answer.seat),
    seat,
    isReady: ready.isReady,
    requiredCount: match.seats.length - 1,
    armedDeadlineAt: match.deadlineAt,
    nowMs,
    validateReady: () => {
      if (ready.isReady && ready.text.length > DRAWBLUFF_ANSWER_MAX_LENGTH)
        return 'drawbluff_answer_too_long';
      if (text.length === 0) return 'drawbluff_answer_empty';
      return isDuplicateDrawbluffAnswer(
        text,
        currentArtwork(match).prompt,
        match.answers.map((answer) => answer.text),
      )
        ? 'drawbluff_answer_duplicate'
        : null;
    },
  });
  if (decision.kind !== 'changed') return decision;
  const others = match.answers.filter((answer) => answer.seat !== seat);
  const answers = ready.isReady
    ? [...others, { seat, text }].sort((left, right) => left.seat - right.seat)
    : others;
  return {
    kind: 'accepted',
    match: { ...match, answers, deadlineAt: decision.deadlineAt },
    armedDeadlineAt: decision.armed ? decision.deadlineAt : null,
  };
}

/**
 * Closes a ready stage once its settle countdown expires (only the expired countdown calls this):
 * the drawings start uploading, or the answers shuffle with the truth into the voting choices.
 */
export function collectDrawbluffReadyStage(
  match: DrawbluffMatch,
  randomSeed: string,
): DrawbluffMatchResult {
  if (match.deadlineAt === null) return rejected('drawbluff_phase_invalid');
  if (match.stage === 'drawing')
    return accepted({ ...match, stage: 'collecting', readySeats: [], deadlineAt: null });
  if (match.stage !== 'writing') return rejected('drawbluff_phase_invalid');
  const shuffled = shuffleArray(
    [
      { text: currentArtwork(match).prompt, authorSeat: null },
      ...match.answers.map((answer) => ({ text: answer.text, authorSeat: answer.seat })),
    ],
    createSeededRng(`${randomSeed}:drawbluff-choices`),
  );
  return accepted({
    ...match,
    stage: 'voting',
    deadlineAt: null,
    choices: shuffled.map((choice, index) => ({ ...choice, id: `choice-${index}` })),
  });
}

export function reserveDrawbluffArtwork(
  match: DrawbluffMatch,
  seat: number,
  submissionId: string,
  entryId: string,
): DrawbluffMatchResult {
  if (match.stage !== 'collecting') return rejected('drawbluff_phase_invalid');
  const artwork = match.artworks.find((entry) => entry.artistSeat === seat);
  if (artwork === undefined) return rejected('drawbluff_not_participant');
  if (artwork.media !== null) return rejected('drawbluff_already_submitted');
  if (submissionId.length === 0 || entryId.length === 0)
    throw new Error('Invalid Drawbluff drawing reservation');
  return accepted({
    ...match,
    artworks: match.artworks.map((entry) =>
      entry.artistSeat === seat ? { ...entry, reservation: { submissionId, entryId } } : entry,
    ),
  });
}

export function commitDrawbluffArtwork(
  match: DrawbluffMatch,
  seat: number,
  media: DrawbluffMedia,
): DrawbluffMatchResult {
  if (match.stage !== 'collecting') return rejected('drawbluff_phase_invalid');
  const artwork = match.artworks.find((entry) => entry.artistSeat === seat);
  if (artwork === undefined) return rejected('drawbluff_not_participant');
  if (artwork.media !== null) return rejected('drawbluff_already_submitted');
  if (artwork.reservation === null || artwork.reservation.entryId !== media.entryId)
    return rejected('drawbluff_reservation_invalid');
  if (
    media.entryId.length === 0 ||
    media.objectKey.length === 0 ||
    !Number.isSafeInteger(media.byteLength) ||
    media.byteLength <= 0 ||
    !/^[0-9a-f]{64}$/.test(media.sha256)
  ) {
    throw new Error('Invalid committed Drawbluff media');
  }
  const artworks = match.artworks.map((entry) =>
    entry.artistSeat === seat ? { ...entry, media } : entry,
  );
  return accepted({
    ...match,
    artworks,
    stage: artworks.every((entry) => entry.media !== null) ? 'writing' : 'collecting',
  });
}

/** A vote's outcome: the accepted match, plus the deadline this vote armed (null if it armed none). */
export type DrawbluffVoteResult =
  | {
      readonly kind: 'accepted';
      readonly match: DrawbluffMatch;
      readonly armedDeadlineAt: number | null;
    }
  | DrawbluffRejection;

/**
 * Casts or changes one guesser's vote. The vote that completes the set arms the settle countdown
 * (`deadlineAt`); votes stay changeable until it settles, and changing one never re-arms it.
 */
export function voteDrawbluffAnswer(
  match: DrawbluffMatch,
  seat: number,
  optionId: string,
  nowMs: number,
): DrawbluffVoteResult {
  if (match.stage !== 'voting') return rejected('drawbluff_phase_invalid');
  if (!isGuesser(match, seat)) return rejected('drawbluff_not_guesser');
  const previous = match.votes.find((vote) => vote.seat === seat);
  if (previous?.optionId === optionId) return rejected('drawbluff_already_submitted');
  const choice = match.choices.find((option) => option.id === optionId);
  if (choice === undefined) return rejected('drawbluff_option_invalid');
  if (choice.authorSeat === seat) return rejected('drawbluff_own_answer');
  const votes =
    previous === undefined
      ? [...match.votes, { seat, optionId }]
      : match.votes.map((vote) => (vote.seat === seat ? { seat, optionId } : vote));
  const arm = decideSettleCountdownArm({
    complete: votes.length === match.seats.length - 1,
    armedDeadlineAt: match.deadlineAt,
    nowMs,
  });
  // Votes can be changed but never retracted, so completion never goes back: a clear would mean
  // that invariant broke.
  if (arm.type === 'clear') throw new Error('Drawbluff vote countdown cleared after arming');
  // The skeleton decides set only for an unarmed match, so a changed vote keeps the armed deadline.
  const armedDeadlineAt = arm.type === 'set' ? arm.deadlineAt : null;
  return {
    kind: 'accepted',
    match: { ...match, votes, deadlineAt: armedDeadlineAt ?? match.deadlineAt },
    armedDeadlineAt,
  };
}

/** Scores the final votes and reveals the picture; only the expired settle countdown calls this. */
export function revealDrawbluffVotes(match: DrawbluffMatch): DrawbluffMatchResult {
  if (match.stage !== 'voting' || match.deadlineAt === null)
    return rejected('drawbluff_phase_invalid');
  const result = scoreDrawbluffDrawing({
    seats: match.seats,
    artistSeat: currentArtwork(match).artistSeat,
    options: match.choices,
    votes: match.votes,
    streaks: match.streaks,
  });
  const scores: Record<number, number> = {};
  for (const playerSeat of match.seats) {
    const previous = match.scores[playerSeat];
    const gain = result.gains[playerSeat];
    if (previous === undefined || gain === undefined)
      throw new Error(`Missing Drawbluff score for seat ${playerSeat}`);
    scores[playerSeat] = previous + gain;
  }
  return accepted({
    ...match,
    stage: 'reveal',
    deadlineAt: null,
    scores,
    streaks: result.streaks,
    gains: result.gains,
  });
}

export function reactToDrawbluffArtwork(
  match: DrawbluffMatch,
  seat: number,
  reaction: DrawbluffReaction,
): DrawbluffMatchResult {
  if (match.stage !== 'writing' && match.stage !== 'voting' && match.stage !== 'reveal')
    return rejected('drawbluff_phase_invalid');
  if (!isGuesser(match, seat)) return rejected('drawbluff_not_guesser');
  if (match.reactions[seat] !== undefined) return rejected('drawbluff_already_reacted');
  return accepted({ ...match, reactions: { ...match.reactions, [seat]: reaction } });
}

export function advanceDrawbluffMatch(match: DrawbluffMatch): DrawbluffMatchResult {
  if (match.stage !== 'reveal') return rejected('drawbluff_phase_invalid');
  const history = [
    ...match.history,
    {
      round: match.round,
      artwork: currentArtwork(match),
      choices: match.choices,
      votes: match.votes,
      reactions: match.reactions,
      gains: match.gains,
    },
  ];
  const cleared = {
    ...match,
    history,
    answers: [],
    choices: [],
    votes: [],
    reactions: {},
    gains: {},
  };
  if (match.pictureIndex + 1 < match.artworks.length)
    return accepted({ ...cleared, stage: 'writing', pictureIndex: match.pictureIndex + 1 });
  if (match.round < match.rounds)
    return accepted({
      ...cleared,
      stage: 'waitingWords',
      round: match.round + 1,
      pictureIndex: 0,
      artworks: [],
    });
  return accepted({ ...cleared, stage: 'ended' });
}
