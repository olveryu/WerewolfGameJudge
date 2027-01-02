import {
  type DrawbluffMatch,
  type DrawbluffMatchVote,
  type DrawbluffReaction,
  drawbluffVoters,
} from './match';

export interface DrawbluffMatchView {
  readonly collecting: boolean;
  readonly skippedSeats: readonly number[];
  readonly directSeats: readonly number[];
  readonly voterCount: number;
  readonly ownVoterSeats: readonly number[];
  readonly deadlineAt: number | null;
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
    readonly hasReplay?: boolean;
    readonly reservation: { readonly submissionId: string; readonly entryId: string } | null;
  }[];
  readonly submittedDrawingSeats: readonly number[];
  readonly submittedAnswerSeats: readonly number[];
  readonly submittedVoteSeats: readonly number[];
  readonly voteCount: number;
  readonly ownAnswers: readonly { readonly seat: number; readonly text: string }[];
  readonly choices: readonly {
    readonly id: string;
    readonly text: string;
    readonly ownSeats: readonly number[];
    readonly authorSeats: readonly number[];
    readonly isTruth: boolean | null;
  }[];
  readonly votes: readonly DrawbluffMatchVote[];
  readonly reactions: Readonly<Record<number, DrawbluffReaction>>;
  readonly scores: Readonly<Record<number, number>>;
  readonly gains: Readonly<Record<number, number>>;
  readonly history: readonly {
    readonly round: number;
    readonly artistSeat: number;
    readonly directSeats: readonly number[];
    readonly prompt: string;
    readonly entryId: string;
    readonly hasReplay?: boolean;
    readonly choices: readonly {
      readonly id: string;
      readonly text: string;
      readonly authorSeats: readonly number[];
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
  const voters = match.stage === 'voting' ? drawbluffVoters(match) : [];
  return {
    collecting: match.collecting,
    skippedSeats: match.collecting
      ? match.readySeats.filter((seat) =>
          match.stage === 'drawing'
            ? !match.artworks.some((art) => art.artistSeat === seat && art.media !== null)
            : !match.answers.some((answer) => answer.seat === seat),
        )
      : [],
    directSeats: revealed ? match.directSeats : [],
    voterCount: voters.length,
    ownVoterSeats: voters.filter((seat) => controlled.has(seat)),
    deadlineAt: match.deadlineAt,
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
    pictureCount: match.artworks.length,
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
        ...(artwork.media?.replay ? { hasReplay: true } : {}),
        reservation: artwork.reservation,
      })),
    submittedDrawingSeats:
      match.stage === 'drawing'
        ? match.readySeats
        : match.artworks
            .filter((artwork) => artwork.media !== null)
            .map((artwork) => artwork.artistSeat),
    submittedAnswerSeats: match.stage === 'writing' ? match.readySeats : [],
    voteCount: match.votes.length,
    submittedVoteSeats: match.votes
      .filter((vote) => revealed || controlled.has(vote.seat))
      .map((vote) => vote.seat),
    ownAnswers: match.answers.filter((answer) => controlled.has(answer.seat)),
    choices: match.choices.map((choice) => ({
      id: choice.id,
      text: choice.text,
      ownSeats: choice.authorSeats.filter((seat) => controlled.has(seat)),
      authorSeats: revealed ? choice.authorSeats : [],
      isTruth: revealed ? choice.authorSeats.length === 0 : null,
    })),
    votes: revealed ? match.votes : match.votes.filter((vote) => controlled.has(vote.seat)),
    reactions: match.reactions,
    scores: match.scores,
    gains: revealed ? match.gains : {},
    history: match.history.map((picture) => {
      if (picture.artwork.media === null)
        throw new Error('Revealed Drawbluff picture has no media');
      return {
        round: picture.round,
        directSeats: picture.directSeats,
        artistSeat: picture.artwork.artistSeat,
        prompt: picture.artwork.prompt,
        entryId: picture.artwork.media.entryId,
        ...(match.stage === 'ended' && picture.artwork.media.replay ? { hasReplay: true } : {}),
        choices: picture.choices,
        votes: picture.votes,
        reactions: picture.reactions,
        gains: picture.gains,
      };
    }),
  };
}
