/** Pure per-drawing scoring rules. A null author identifies the true answer. */

export const DRAWBLUFF_ANSWER_MAX_LENGTH = 32;
export const DRAWBLUFF_POINTS = {
  correct: 1000,
  artist: 1000,
  bluff: 500,
  streak: 250,
  streakLimit: 1000,
} as const;

export interface DrawbluffScoringOption {
  readonly id: string;
  readonly authorSeat: number | null;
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

/** Reject exact duplicates without revealing whether the conflict is the real answer. */
export function isDuplicateDrawbluffAnswer(
  answer: string,
  truth: string,
  submittedAnswers: readonly string[],
): boolean {
  return answer === truth || submittedAnswers.includes(answer);
}

function addSeatValue(values: Record<number, number>, seat: number, amount: number): void {
  const previous = values[seat];
  if (previous === undefined) throw new Error(`Missing Drawbluff scoring seat ${seat}`);
  values[seat] = previous + amount;
}

/**
 * Scores one fully submitted drawing. A player does not lose a streak when
 * their own drawing is shown; a wrong vote resets it.
 */
export function scoreDrawbluffDrawing(input: {
  readonly seats: readonly number[];
  readonly artistSeat: number;
  readonly options: readonly DrawbluffScoringOption[];
  readonly votes: readonly DrawbluffVote[];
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
  const authors = input.options
    .map((option) => option.authorSeat)
    .filter((seat): seat is number => seat !== null);
  if (
    input.options.length !== input.seats.length ||
    byId.size !== input.options.length ||
    input.options.some((option) => option.id.length === 0) ||
    input.options.filter((option) => option.authorSeat === null).length !== 1 ||
    new Set(authors).size !== guessers.length ||
    guessers.some((seat) => !authors.includes(seat))
  ) {
    throw new Error('Invalid Drawbluff scoring options');
  }
  if (
    input.votes.length !== guessers.length ||
    new Set(input.votes.map((vote) => vote.seat)).size !== guessers.length ||
    input.votes.some((vote) => {
      const option = byId.get(vote.optionId);
      return (
        !guessers.includes(vote.seat) || option === undefined || option.authorSeat === vote.seat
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
  for (const vote of input.votes) {
    const option = byId.get(vote.optionId);
    if (option === undefined) throw new Error('Drawbluff scoring option disappeared');
    if (option.authorSeat === null) {
      const streak = input.streaks[vote.seat];
      if (streak === undefined) throw new Error('Drawbluff scoring streak disappeared');
      const nextStreak = streak + 1;
      streaks[vote.seat] = nextStreak;
      addSeatValue(
        gains,
        vote.seat,
        DRAWBLUFF_POINTS.correct +
          Math.min((nextStreak - 1) * DRAWBLUFF_POINTS.streak, DRAWBLUFF_POINTS.streakLimit),
      );
      addSeatValue(gains, input.artistSeat, DRAWBLUFF_POINTS.artist);
      correctSeats.push(vote.seat);
    } else {
      streaks[vote.seat] = 0;
      addSeatValue(gains, option.authorSeat, DRAWBLUFF_POINTS.bluff);
      addSeatValue(fooledBySeat, option.authorSeat, 1);
    }
  }
  return { gains, streaks, correctSeats, fooledBySeat };
}
