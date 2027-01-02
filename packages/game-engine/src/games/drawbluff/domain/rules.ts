/** The truth has no bluff authors. */

export const DRAWBLUFF_ANSWER_MAX_LENGTH = 32;
export const DRAWBLUFF_POINTS = {
  correct: 1000,
  direct: 500,
  artist: 1000,
  bluff: 500,
  streak: 250,
  streakLimit: 1000,
} as const;

export interface DrawbluffScoringOption {
  readonly id: string;
  readonly authorSeats: readonly number[];
}

export interface DrawbluffVote {
  readonly seat: number;
  readonly optionId: string;
}

export interface DrawbluffDrawingScore {
  readonly gains: Readonly<Record<number, number>>;
  readonly streaks: Readonly<Record<number, number>>;
  readonly correctSeats: readonly number[];
  readonly fooledBySeat: Readonly<Record<number, number>>;
}

/** Never award a point for the sole remaining choice. */
export function canVoteDrawbluff(
  seat: number,
  artistSeat: number,
  direct: readonly number[],
  choices: readonly DrawbluffScoringOption[],
) {
  return (
    seat !== artistSeat &&
    !direct.includes(seat) &&
    choices.filter((choice) => !choice.authorSeats.includes(seat)).length >= 2
  );
}

function addSeatValue(values: Record<number, number>, seat: number, amount: number): void {
  const previous = values[seat];
  if (previous === undefined) throw new Error(`Missing Drawbluff scoring seat ${seat}`);
  values[seat] = previous + amount;
}

/**
 * Scores submitted votes only. A wrong vote resets a streak; abstentions
 * and the artist's turn do not count as guesses.
 */
export function scoreDrawbluffDrawing(input: {
  readonly seats: readonly number[];
  readonly artistSeat: number;
  readonly options: readonly DrawbluffScoringOption[];
  readonly votes: readonly DrawbluffVote[];
  readonly directSeats: readonly number[];
  readonly streaks: Readonly<Record<number, number>>;
}): DrawbluffDrawingScore {
  const seats = new Set(input.seats);
  if (
    seats.size !== input.seats.length ||
    !seats.has(input.artistSeat) ||
    input.seats.some((seat) => !Number.isSafeInteger(seat) || seat < 0)
  ) {
    throw new Error('Invalid Drawbluff scoring seats');
  }
  const guessers = input.seats.filter((seat) => seat !== input.artistSeat);
  const byId = new Map(input.options.map((option) => [option.id, option]));
  const authors = [...input.directSeats, ...input.options.flatMap((option) => option.authorSeats)];
  if (
    byId.size !== input.options.length ||
    input.options.some((option) => option.id.length === 0) ||
    input.options.filter((option) => option.authorSeats.length === 0).length !== 1 ||
    new Set(authors).size !== authors.length ||
    authors.some((seat) => !guessers.includes(seat))
  ) {
    throw new Error('Invalid Drawbluff scoring options');
  }
  if (
    new Set(input.votes.map((vote) => vote.seat)).size !== input.votes.length ||
    input.votes.some((vote) => {
      const option = byId.get(vote.optionId);
      return (
        !guessers.includes(vote.seat) ||
        option === undefined ||
        option.authorSeats.includes(vote.seat) ||
        !canVoteDrawbluff(vote.seat, input.artistSeat, input.directSeats, input.options)
      );
    })
  ) {
    throw new Error('Invalid Drawbluff scoring votes');
  }

  const gains: Record<number, number> = {};
  const streaks: Record<number, number> = {};
  const fooledBySeat: Record<number, number> = {};
  for (const seat of input.seats) {
    const streak = input.streaks[seat];
    if (streak === undefined || !Number.isSafeInteger(streak) || streak < 0) {
      throw new Error(`Invalid Drawbluff streak for seat ${seat}`);
    }
    gains[seat] = 0;
    streaks[seat] = streak;
    fooledBySeat[seat] = 0;
  }
  const correctSeats: number[] = [];
  const truth = input.options.find((choice) => !choice.authorSeats.length);
  if (!truth) throw new Error('Missing Drawbluff truth');
  const guesses = input.directSeats.map((seat) => ({ seat, optionId: truth.id }));
  for (const vote of [...guesses, ...input.votes]) {
    const option = byId.get(vote.optionId);
    if (option === undefined) throw new Error('Drawbluff scoring option disappeared');
    if (!option.authorSeats.length) {
      const streak = input.streaks[vote.seat];
      if (streak === undefined) throw new Error('Drawbluff scoring streak disappeared');
      const nextStreak = streak + 1;
      streaks[vote.seat] = nextStreak;
      addSeatValue(
        gains,
        vote.seat,
        DRAWBLUFF_POINTS.correct +
          (input.directSeats.includes(vote.seat) ? DRAWBLUFF_POINTS.direct : 0) +
          Math.min((nextStreak - 1) * DRAWBLUFF_POINTS.streak, DRAWBLUFF_POINTS.streakLimit),
      );
      addSeatValue(gains, input.artistSeat, DRAWBLUFF_POINTS.artist);
      correctSeats.push(vote.seat);
    } else {
      streaks[vote.seat] = 0;
      for (const author of option.authorSeats) {
        addSeatValue(gains, author, DRAWBLUFF_POINTS.bluff);
        addSeatValue(fooledBySeat, author, 1);
      }
    }
  }
  return { gains, streaks, correctSeats, fooledBySeat };
}
