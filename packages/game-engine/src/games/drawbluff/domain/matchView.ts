import type { DrawbluffMatch, DrawbluffMatchVote, DrawbluffReaction } from './match';

export interface DrawbluffMatchView {
  readonly stage: DrawbluffMatch['stage'];
  readonly round: number;
  readonly rounds: number;
  readonly seats: readonly number[];
  readonly wordError: DrawbluffMatch['wordError'];
  readonly privateWordChoices: readonly {
    readonly seat: number;
    readonly options: readonly string[];
    readonly selected: string | null;
  }[];
  readonly selectedWordSeats: readonly number[];
  readonly pictureIndex: number;
  readonly pictureCount: number;
  readonly currentPicture: { readonly artistSeat: number; readonly entryId: string } | null;
  readonly privatePictures: readonly {
    readonly artistSeat: number;
    readonly prompt: string;
    readonly entryId: string | null;
    readonly reservation: { readonly submissionId: string; readonly entryId: string } | null;
  }[];
  /** Artists marked done (「完成编辑」) while drawing; their drawings upload after the countdown. */
  readonly readyDrawingSeats: readonly number[];
  readonly submittedDrawingSeats: readonly number[];
  readonly submittedAnswerSeats: readonly number[];
  readonly submittedVoteSeats: readonly number[];
  readonly ownAnswers: readonly { readonly seat: number; readonly text: string }[];
  readonly choices: readonly {
    readonly id: string;
    readonly text: string;
    readonly ownSeats: readonly number[];
    readonly authorSeat: number | null;
    readonly isTruth: boolean | null;
  }[];
  readonly votes: readonly DrawbluffMatchVote[];
  /**
   * The settle countdown: every artist, answer or vote is in. Changes stay open until this time
   * (「继续编辑」 cancels it), then the stage closes.
   */
  readonly deadlineAt: number | null;
  readonly reactions: Readonly<Record<number, DrawbluffReaction>>;
  readonly scores: Readonly<Record<number, number>>;
  readonly gains: Readonly<Record<number, number>>;
  readonly history: readonly {
    readonly round: number;
    readonly artistSeat: number;
    readonly prompt: string;
    readonly entryId: string;
    readonly choices: readonly {
      readonly id: string;
      readonly text: string;
      readonly authorSeat: number | null;
    }[];
    readonly votes: readonly DrawbluffMatchVote[];
    readonly reactions: Readonly<Record<number, DrawbluffReaction>>;
    readonly gains: Readonly<Record<number, number>>;
  }[];
}

/**
 * `controlledSeats` contains only the viewer's seat and bot seats that the
 * host may take over. Callers must derive it from authenticated room state.
 */
export function projectDrawbluffMatch(
  match: DrawbluffMatch,
  controlledSeats: readonly number[],
): DrawbluffMatchView {
  const controlled = new Set(controlledSeats);
  if (
    controlled.size !== controlledSeats.length ||
    controlledSeats.some((seat) => !match.seats.includes(seat))
  ) {
    throw new Error('Invalid Drawbluff projection seats');
  }
  const current =
    match.stage === 'writing' || match.stage === 'voting' || match.stage === 'reveal'
      ? match.artworks[match.pictureIndex]
      : undefined;
  if (current !== undefined && current.media === null)
    throw new Error('Current Drawbluff picture has no committed media');
  const revealed = match.stage === 'reveal';
  return {
    stage: match.stage,
    round: match.round,
    rounds: match.rounds,
    seats: match.seats,
    wordError: match.wordError,
    privateWordChoices: match.wordChoices.filter((entry) => controlled.has(entry.seat)),
    selectedWordSeats: match.wordChoices
      .filter((entry) => entry.selected !== null)
      .map((entry) => entry.seat),
    pictureIndex: match.pictureIndex,
    pictureCount: match.seats.length,
    currentPicture:
      current === undefined || current.media === null
        ? null
        : { artistSeat: current.artistSeat, entryId: current.media.entryId },
    privatePictures: match.artworks
      .filter((artwork) => controlled.has(artwork.artistSeat))
      .map((artwork) => ({
        artistSeat: artwork.artistSeat,
        prompt: artwork.prompt,
        entryId: artwork.media?.entryId ?? null,
        reservation: artwork.reservation,
      })),
    readyDrawingSeats: match.readySeats,
    submittedDrawingSeats: match.artworks
      .filter((artwork) => artwork.media !== null)
      .map((artwork) => artwork.artistSeat),
    submittedAnswerSeats: match.answers.map((answer) => answer.seat),
    submittedVoteSeats: match.votes.map((vote) => vote.seat),
    ownAnswers: match.answers.filter((answer) => controlled.has(answer.seat)),
    choices: match.choices.map((choice) => ({
      id: choice.id,
      text: choice.text,
      ownSeats:
        choice.authorSeat !== null && controlled.has(choice.authorSeat) ? [choice.authorSeat] : [],
      authorSeat: revealed ? choice.authorSeat : null,
      isTruth: revealed ? choice.authorSeat === null : null,
    })),
    votes: revealed ? match.votes : match.votes.filter((vote) => controlled.has(vote.seat)),
    deadlineAt: match.deadlineAt,
    reactions: match.reactions,
    scores: match.scores,
    gains: revealed ? match.gains : {},
    history: match.history.map((picture) => {
      if (picture.artwork.media === null)
        throw new Error('Revealed Drawbluff picture has no media');
      return {
        round: picture.round,
        artistSeat: picture.artwork.artistSeat,
        prompt: picture.artwork.prompt,
        entryId: picture.artwork.media.entryId,
        choices: picture.choices,
        votes: picture.votes,
        reactions: picture.reactions,
        gains: picture.gains,
      };
    }),
  };
}
