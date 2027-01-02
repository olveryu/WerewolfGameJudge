import {
  DRAWING_REPLAY_REFERENCE,
  type DrawingReplayReference,
} from '../../../platform/drawing/replay';
import { createSeededRng, shuffleArray } from '../../../platform/random';
import { DRAWING_WORD_CHOICE_COUNT } from '../../../platform/room/drawingWordChoices';
import { canVoteDrawbluff, DRAWBLUFF_ANSWER_MAX_LENGTH, scoreDrawbluffDrawing } from './rules';

export type DrawbluffReaction = 'flower' | 'egg' | 'tomato';

export interface DrawbluffMedia {
  readonly entryId: string;
  readonly objectKey: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly replay?: DrawingReplayReference | null | undefined;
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
  readonly authorSeats: readonly number[];
}

export interface DrawbluffMatchVote {
  readonly seat: number;
  readonly optionId: string;
}

export interface DrawbluffPictureResult {
  readonly directSeats: readonly number[];
  readonly round: number;
  readonly artwork: DrawbluffArtwork;
  readonly choices: readonly DrawbluffChoice[];
  readonly votes: readonly DrawbluffMatchVote[];
  readonly reactions: Readonly<Record<number, DrawbluffReaction>>;
  readonly gains: Readonly<Record<number, number>>;
}

export interface DrawbluffMatch {
  readonly readySeats: readonly number[];
  readonly collecting: boolean;
  readonly directSeats: readonly number[];
  readonly deadlineAt: number | null;
  readonly stage:
    | 'waitingWords'
    | 'wordError'
    | 'wordSelect'
    | 'drawing'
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
  /** Skipped drawings have no history page, but their chosen prompts cannot be dealt again. */
  readonly skippedPrompts: readonly string[];
  readonly pictureIndex: number;
  readonly answers: readonly DrawbluffAnswer[];
  readonly choices: readonly DrawbluffChoice[];
  readonly votes: readonly DrawbluffMatchVote[];
  readonly reactions: Readonly<Record<number, DrawbluffReaction>>;
  readonly scores: Readonly<Record<number, number>>;
  readonly streaks: Readonly<Record<number, number>>;
  readonly gains: Readonly<Record<number, number>>;
  readonly history: readonly DrawbluffPictureResult[];
}

export type DrawbluffMatchResult =
  | { readonly kind: 'accepted'; readonly match: DrawbluffMatch }
  | { readonly kind: 'rejected'; readonly reason: string };

function accepted(match: DrawbluffMatch): DrawbluffMatchResult {
  return { kind: 'accepted', match };
}

function rejected(reason: string): DrawbluffMatchResult {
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
    deadlineAt: null,
    readySeats: [],
    collecting: false,
    directSeats: [],
    stage: 'waitingWords',
    round: 1,
    rounds,
    seats: orderedSeats,
    wordError: null,
    wordChoices: [],
    artworks: [],
    skippedPrompts: [],
    pictureIndex: 0,
    answers: [],
    choices: [],
    votes: [],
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
    deadlineAt: null,
    wordChoices: [],
    artworks: wordChoices.map((entry) => {
      if (entry.selected === null) throw new Error('Missing Drawbluff selected word');
      return { artistSeat: entry.seat, prompt: entry.selected, reservation: null, media: null };
    }),
  });
}

export function reserveDrawbluffArtwork(
  match: DrawbluffMatch,
  seat: number,
  submissionId: string,
  entryId: string,
): DrawbluffMatchResult {
  if (match.stage !== 'drawing') return rejected('drawbluff_phase_invalid');
  const artwork = match.artworks.find((entry) => entry.artistSeat === seat);
  if (artwork === undefined) return rejected('drawbluff_not_participant');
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
  if (match.stage !== 'drawing') return rejected('drawbluff_phase_invalid');
  const artwork = match.artworks.find((entry) => entry.artistSeat === seat);
  if (artwork === undefined) return rejected('drawbluff_not_participant');
  if (artwork.media?.entryId === media.entryId) return rejected('drawbluff_already_submitted');
  if (artwork.reservation === null || artwork.reservation.entryId !== media.entryId)
    return rejected('drawbluff_reservation_invalid');
  if (
    media.entryId.length === 0 ||
    media.objectKey.length === 0 ||
    !Number.isSafeInteger(media.byteLength) ||
    media.byteLength <= 0 ||
    !/^[0-9a-f]{64}$/.test(media.sha256) ||
    !DRAWING_REPLAY_REFERENCE.nullish().safeParse(media.replay).success
  ) {
    throw new Error('Invalid committed Drawbluff media');
  }
  const artworks = match.artworks.map((entry) =>
    entry.artistSeat === seat ? { ...entry, media } : entry,
  );
  return accepted({ ...match, artworks });
}

export function submitDrawbluffAnswer(
  match: DrawbluffMatch,
  seat: number,
  text: string,
): DrawbluffMatchResult {
  if (match.stage !== 'writing') return rejected('drawbluff_phase_invalid');
  if (!isGuesser(match, seat)) return rejected('drawbluff_not_guesser');
  if (text.length > DRAWBLUFF_ANSWER_MAX_LENGTH) return rejected('drawbluff_answer_too_long');
  const answer = text.trim();
  if (answer.length === 0) return rejected('drawbluff_answer_empty');
  if (match.answers.some((entry) => entry.seat === seat))
    return rejected('drawbluff_already_submitted');
  return accepted({ ...match, answers: [...match.answers, { seat, text: answer }] });
}

function openVoting(match: DrawbluffMatch, randomSeed: string): DrawbluffMatchResult {
  const artwork = currentArtwork(match);
  const groups = new Map<string, number[]>();
  for (const { seat, text } of [...match.answers].sort((a, b) => a.seat - b.seat)) {
    groups.set(text, [...(groups.get(text) ?? []), seat]);
  }
  const directSeats = groups.get(artwork.prompt) ?? [];
  groups.delete(artwork.prompt);
  const shuffled = shuffleArray(
    [
      { text: artwork.prompt, authorSeats: [] },
      ...Array.from(groups, ([text, authorSeats]) => ({ text, authorSeats })),
    ],
    createSeededRng(`${randomSeed}:drawbluff-choices`),
  );
  const ballot: DrawbluffMatch = {
    ...match,
    stage: 'voting',
    directSeats,
    choices: shuffled.map((choice, index) => ({ ...choice, id: `choice-${index}` })),
  };
  return drawbluffVoters(ballot).length ? accepted(ballot) : revealDrawing(ballot);
}

/** Only real alternatives create a voting task. */
export function drawbluffVoters(match: DrawbluffMatch) {
  const artist = currentArtwork(match).artistSeat;
  return match.seats.filter((seat) =>
    canVoteDrawbluff(seat, artist, match.directSeats, match.choices),
  );
}

export function voteDrawbluffAnswer(
  match: DrawbluffMatch,
  seat: number,
  optionId: string,
): DrawbluffMatchResult {
  if (match.stage !== 'voting') return rejected('drawbluff_phase_invalid');
  if (!isGuesser(match, seat)) return rejected('drawbluff_not_guesser');
  const choice = match.choices.find((option) => option.id === optionId);
  if (choice === undefined) return rejected('drawbluff_option_invalid');
  if (choice.authorSeats.includes(seat)) return rejected('drawbluff_own_answer');
  if (!drawbluffVoters(match).includes(seat)) return rejected('drawbluff_not_guesser');
  const votes = [...match.votes.filter((entry) => entry.seat !== seat), { seat, optionId }];
  return accepted({ ...match, votes });
}

export function isDrawbluffTimedStage(stage: DrawbluffMatch['stage']) {
  return stage === 'drawing' || stage === 'writing' || stage === 'voting';
}

export function isDrawbluffStageComplete(match: DrawbluffMatch): boolean {
  switch (match.stage) {
    case 'drawing':
      return match.readySeats.length === match.seats.length;
    case 'writing':
      return match.readySeats.length === match.seats.length - 1;
    case 'voting':
      return match.votes.length === drawbluffVoters(match).length;
    default:
      return false;
  }
}

export function settleDrawbluffStage(
  current: DrawbluffMatch,
  randomSeed: string,
): DrawbluffMatchResult {
  if (
    !isDrawbluffTimedStage(current.stage) ||
    (current.deadlineAt === null && !isDrawbluffStageComplete(current))
  )
    return rejected('drawbluff_phase_invalid');
  if (current.stage !== 'voting' && !current.collecting)
    return accepted({ ...current, deadlineAt: null, collecting: true, readySeats: [] });
  const match = { ...current, deadlineAt: null, collecting: false, readySeats: [] };
  if (match.stage === 'drawing') {
    const submitted = {
      ...match,
      skippedPrompts: [
        ...match.skippedPrompts,
        ...match.artworks.filter((entry) => entry.media === null).map((entry) => entry.prompt),
      ],
      artworks: match.artworks
        .filter((entry) => entry.media !== null)
        .map((entry) =>
          entry.reservation?.entryId === entry.media?.entryId
            ? entry
            : { ...entry, reservation: null },
        ),
    };
    return submitted.artworks.length === 0
      ? finishRound(submitted)
      : accepted({ ...submitted, stage: 'writing' });
  }
  if (match.stage === 'writing') return openVoting(match, randomSeed);
  return revealDrawing(match);
}

function revealDrawing(match: DrawbluffMatch): DrawbluffMatchResult {
  const { votes } = match;
  const result = scoreDrawbluffDrawing({
    directSeats: match.directSeats,
    seats: match.seats,
    artistSeat: currentArtwork(match).artistSeat,
    options: match.choices,
    votes,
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
    votes,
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
      directSeats: match.directSeats,
      choices: match.choices,
      votes: match.votes,
      reactions: match.reactions,
      gains: match.gains,
    },
  ];
  const cleared = {
    ...match,
    history,
    directSeats: [],
    answers: [],
    choices: [],
    votes: [],
    reactions: {},
    gains: {},
  };
  if (match.pictureIndex + 1 < match.artworks.length)
    return accepted({ ...cleared, stage: 'writing', pictureIndex: match.pictureIndex + 1 });
  return finishRound(cleared);
}

function finishRound(cleared: DrawbluffMatch): DrawbluffMatchResult {
  if (cleared.round < cleared.rounds)
    return accepted({
      ...cleared,
      stage: 'waitingWords',
      round: cleared.round + 1,
      pictureIndex: 0,
      artworks: [],
    });
  return accepted({ ...cleared, stage: 'ended' });
}
