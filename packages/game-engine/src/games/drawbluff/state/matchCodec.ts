import { z } from 'zod';

import { DRAWBLUFF_WORD_CHOICE_COUNT, type DrawbluffMatch } from '../domain/match';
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
  authorSeat: seat.nullable(),
});
const vote = z.strictObject({ seat, optionId: z.string().min(1) });
const picture = z.strictObject({
  round: z.int().positive(),
  artwork,
  choices: z.array(choice),
  votes: z.array(vote),
  reactions,
  gains: counts,
});
const matchSchema: z.ZodType<DrawbluffMatch> = z.strictObject({
  stage: z.enum([
    'waitingWords',
    'wordError',
    'wordSelect',
    'drawing',
    'collecting',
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
  readySeats: z.array(seat),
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
  deadlineAt: z.int().nonnegative().nullable(),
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
  if (
    match.stage === 'waitingWords' ||
    match.stage === 'wordError' ||
    match.stage === 'wordSelect'
  ) {
    if (match.artworks.length !== 0 || match.pictureIndex !== 0)
      throw new Error('Invalid Drawbluff pending round');
  } else if (
    match.artworks.length !== match.seats.length ||
    match.artworks.some((entry, index) => entry.artistSeat !== match.seats[index]) ||
    new Set(match.artworks.map((entry) => entry.prompt)).size !== match.artworks.length ||
    match.pictureIndex >= match.artworks.length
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
    match.artworks.some(
      (entry) => entry.media !== null && entry.media.entryId !== entry.reservation?.entryId,
    )
  ) {
    throw new Error('Drawbluff artwork lacks its reservation');
  }
  // Drawings stay on the artists' devices while drawing: nothing uploads before collection.
  if (
    match.stage === 'drawing' &&
    match.artworks.some((entry) => entry.reservation !== null || entry.media !== null)
  ) {
    throw new Error('Drawbluff artwork uploaded before collection');
  }
  if (
    match.readySeats.some(
      (value, index) =>
        !uniqueSeats.has(value) || (index > 0 && value <= (match.readySeats[index - 1] ?? -1)),
    ) ||
    (match.stage !== 'drawing' && match.readySeats.length !== 0)
  ) {
    throw new Error('Invalid Drawbluff ready artists');
  }
  if (
    match.stage !== 'waitingWords' &&
    match.stage !== 'wordError' &&
    match.stage !== 'wordSelect' &&
    match.stage !== 'drawing' &&
    match.stage !== 'collecting' &&
    match.artworks.some((entry) => entry.media === null)
  ) {
    throw new Error('Drawbluff round contains unfinished artwork');
  }
  const artist = match.artworks[match.pictureIndex]?.artistSeat;
  const isGuesser = (value: number) => uniqueSeats.has(value) && value !== artist;
  if (
    match.answers.some(
      (answer, index) => index > 0 && answer.seat <= (match.answers[index - 1]?.seat ?? -1),
    ) ||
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
      match.stage === 'drawing' ||
      match.stage === 'collecting') &&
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
    if (
      match.answers.length !== match.seats.length - 1 ||
      match.choices.length !== match.seats.length ||
      new Set(match.choices.map((entry) => entry.id)).size !== match.choices.length ||
      match.choices.filter((entry) => entry.authorSeat === null).length !== 1 ||
      match.votes.some((entry) => {
        const selected = match.choices.find((option) => option.id === entry.optionId);
        return selected === undefined || selected.authorSeat === entry.seat;
      }) ||
      (match.stage === 'reveal' && match.votes.length !== match.seats.length - 1)
    ) {
      throw new Error('Invalid Drawbluff voting state');
    }
  }
  // The settle countdown is armed exactly while a stage's whole submission set is in.
  if (
    (match.deadlineAt !== null) !==
    ((match.stage === 'drawing' && match.readySeats.length === match.seats.length) ||
      (match.stage === 'writing' && match.answers.length === match.seats.length - 1) ||
      (match.stage === 'voting' && match.votes.length === match.seats.length - 1))
  ) {
    throw new Error('Invalid Drawbluff settle countdown');
  }
  return match;
}
