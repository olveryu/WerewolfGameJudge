import { z } from 'zod';

import { DRAWING_REPLAY_REFERENCE } from '../../../platform/drawing/replay';
import { DRAWBLUFF_WORD_CHOICE_COUNT, type DrawbluffMatch, drawbluffVoters } from '../domain/match';
import { DRAWBLUFF_ANSWER_MAX_LENGTH } from '../domain/rules';

const seat = z.int().nonnegative();
const seatKey = z.string().regex(/^(0|[1-9]\d*)$/);
const counts = z.record(seatKey, z.int().nonnegative());
const reaction = z.enum(['flower', 'egg', 'tomato']);
const reactions = z.record(seatKey, reaction);
const media = z.strictObject({
  entryId: z.string().min(1),
  objectKey: z.string().min(1),
  byteLength: z.int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  replay: DRAWING_REPLAY_REFERENCE.nullish(),
});
const artwork = z.strictObject({
  artistSeat: seat,
  prompt: z.string().min(1),
  reservation: z
    .strictObject({
      submissionId: z.string().min(1),
      entryId: z.string().min(1),
    })
    .nullable(),
  media: media.nullable(),
});
const choice = z.strictObject({
  id: z.string().min(1),
  text: z.string().min(1),
  authorSeats: z.array(seat),
});
const vote = z.strictObject({ seat, optionId: z.string().min(1) });
const picture = z.strictObject({
  directSeats: z.array(seat),
  round: z.int().positive(),
  artwork,
  choices: z.array(choice),
  votes: z.array(vote),
  reactions,
  gains: counts,
});
const matchSchema: z.ZodType<DrawbluffMatch> = z.strictObject({
  directSeats: z.array(seat),
  readySeats: z.array(seat),
  collecting: z.boolean(),
  deadlineAt: z.int().nonnegative().nullable(),
  stage: z.enum([
    'waitingWords',
    'wordError',
    'wordSelect',
    'drawing',
    'writing',
    'voting',
    'reveal',
    'ended',
  ]),
  round: z.int().positive(),
  rounds: z.int().min(1).max(3),
  seats: z.array(seat).min(4).max(15),
  wordError: z.enum(['inventory', 'failure']).nullable(),
  wordChoices: z.array(
    z.strictObject({
      seat,
      options: z.array(z.string().min(1)).length(DRAWBLUFF_WORD_CHOICE_COUNT),
      selected: z.string().min(1).nullable(),
    }),
  ),
  artworks: z.array(artwork),
  skippedPrompts: z.array(z.string().min(1)),
  pictureIndex: z.int().nonnegative(),
  answers: z.array(
    z.strictObject({
      seat,
      text: z
        .string()
        .min(1)
        .max(DRAWBLUFF_ANSWER_MAX_LENGTH)
        .refine((value) => value === value.trim()),
    }),
  ),
  choices: z.array(choice),
  votes: z.array(vote),
  reactions,
  scores: counts,
  streaks: counts,
  gains: counts,
  history: z.array(picture),
});

/** Strictly parses persisted authority state, including cross-field match invariants. */
export function parseDrawbluffMatch(value: unknown): DrawbluffMatch {
  const match = matchSchema.parse(value);
  const uniqueSeats = new Set(match.seats);
  if (
    (match.stage === 'wordError') !== (match.wordError !== null) ||
    uniqueSeats.size !== match.seats.length ||
    match.seats.some((value, index) => index > 0 && value <= (match.seats[index - 1] ?? -1)) ||
    match.round > match.rounds ||
    match.seats.some(
      (value) => match.scores[value] === undefined || match.streaks[value] === undefined,
    ) ||
    Object.keys(match.scores).length !== match.seats.length ||
    Object.keys(match.streaks).length !== match.seats.length
  ) {
    throw new Error('Invalid Drawbluff match participants or scores');
  }
  const pending =
    match.stage === 'waitingWords' || match.stage === 'wordError' || match.stage === 'wordSelect';
  const chosen = [
    ...match.history.filter((item) => item.round < match.round).map((item) => item.artwork.prompt),
    ...match.skippedPrompts,
    ...match.artworks.map((entry) => entry.prompt),
  ];
  if (
    new Set(chosen).size !== chosen.length ||
    chosen.length !== (pending ? match.round - 1 : match.round) * match.seats.length
  )
    throw new Error('Invalid Drawbluff selected prompts');
  if (pending) {
    if (match.artworks.length !== 0 || match.pictureIndex !== 0)
      throw new Error('Invalid Drawbluff pending round');
  } else if (
    (match.stage === 'drawing' && match.artworks.length !== match.seats.length) ||
    match.artworks.some(
      (entry, index) =>
        !uniqueSeats.has(entry.artistSeat) ||
        entry.artistSeat <= (match.artworks[index - 1]?.artistSeat ?? -1),
    ) ||
    (match.artworks.length === 0
      ? match.stage !== 'ended' || match.pictureIndex !== 0
      : match.pictureIndex >= match.artworks.length)
  ) {
    throw new Error('Invalid Drawbluff round artwork');
  }
  if (match.stage === 'wordSelect') {
    const options = match.wordChoices.flatMap((entry) => entry.options);
    if (
      match.wordChoices.length !== match.seats.length ||
      match.wordChoices.some(
        (entry, index) =>
          entry.seat !== match.seats[index] ||
          (entry.selected !== null && !entry.options.includes(entry.selected)),
      ) ||
      new Set(options).size !== options.length ||
      match.wordChoices.every((entry) => entry.selected !== null)
    )
      throw new Error('Invalid Drawbluff word choices');
  } else if (match.wordChoices.length !== 0) {
    throw new Error('Unexpected Drawbluff word choices');
  }
  if (
    match.artworks.some((entry) =>
      match.stage === 'drawing'
        ? entry.media !== null && entry.reservation === null
        : entry.reservation !== null && entry.media?.entryId !== entry.reservation.entryId,
    )
  ) {
    throw new Error('Drawbluff artwork lacks its reservation');
  }
  if (
    match.stage !== 'waitingWords' &&
    match.stage !== 'wordError' &&
    match.stage !== 'wordSelect' &&
    match.stage !== 'drawing' &&
    match.artworks.some((entry) => entry.media === null)
  ) {
    throw new Error('Drawbluff round contains unfinished artwork');
  }
  const artist = match.artworks[match.pictureIndex]?.artistSeat;
  const isGuesser = (value: number) => uniqueSeats.has(value) && value !== artist;
  if (
    new Set(match.answers.map((answer) => answer.seat)).size !== match.answers.length ||
    match.answers.some((answer) => !isGuesser(answer.seat)) ||
    new Set(match.votes.map((entry) => entry.seat)).size !== match.votes.length ||
    match.votes.some((entry) => !isGuesser(entry.seat)) ||
    Object.keys(match.reactions).some((value) => !isGuesser(Number(value)))
  ) {
    throw new Error('Invalid Drawbluff participant actions');
  }
  if (
    (match.stage === 'waitingWords' ||
      match.stage === 'wordError' ||
      match.stage === 'wordSelect' ||
      match.stage === 'drawing') &&
    (match.answers.length !== 0 ||
      match.choices.length !== 0 ||
      match.votes.length !== 0 ||
      Object.keys(match.reactions).length !== 0)
  ) {
    throw new Error('Invalid Drawbluff drawing actions');
  }
  if (match.stage === 'writing' && (match.choices.length !== 0 || match.votes.length !== 0))
    throw new Error('Invalid Drawbluff writing actions');
  if (match.stage === 'voting' || match.stage === 'reveal') {
    const truth = match.artworks[match.pictureIndex]?.prompt;
    const voters = drawbluffVoters(match);
    const authors = [
      ...match.directSeats,
      ...match.choices.flatMap((choice) => choice.authorSeats),
    ];
    if (
      (match.stage === 'voting' && !voters.length) ||
      authors.length !== match.answers.length ||
      new Set(authors).size !== authors.length ||
      match.directSeats.some(
        (seat) => !match.answers.some((answer) => answer.seat === seat && answer.text === truth),
      ) ||
      new Set(match.choices.map((choice) => choice.text)).size !== match.choices.length ||
      !match.choices.some((choice) => choice.text === truth) ||
      new Set(match.choices.map((entry) => entry.id)).size !== match.choices.length ||
      match.choices.some(
        (choice) =>
          (choice.authorSeats.length === 0) !== (choice.text === truth) ||
          choice.authorSeats.some(
            (seat) =>
              !match.answers.some((answer) => answer.seat === seat && answer.text === choice.text),
          ),
      ) ||
      match.votes.some((entry) => {
        const selected = match.choices.find((option) => option.id === entry.optionId);
        return (
          selected === undefined ||
          selected.authorSeats.includes(entry.seat) ||
          !voters.includes(entry.seat)
        );
      })
    ) {
      throw new Error('Invalid Drawbluff voting state');
    }
  }
  return match;
}
