/**
 * 画里有话 rounds played through the real engine for client tests: a full
 * four-seat lobby, a game started into its playing phase, and a game
 * ended through the engine's terminal seam.
 */

import {
  DEFAULT_DRAWBLUFF_CONFIG,
  type DrawbluffCommand,
  drawbluffEngine,
  type DrawbluffState,
  isBotOccupant,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';

import type { ReviewTestRounds } from './reviewTestRounds';

type CommandContext = Parameters<typeof drawbluffEngine.decide>[2];

function context(
  userId: string,
  commandId: string,
  controlledSeat: number | null,
  nowMs: number,
): CommandContext {
  return {
    actor: { kind: 'user', userId },
    controlledSeat,
    nowMs,
    commandId,
    randomSeed: commandId,
  };
}

/**
 * Applies one command as `userId` (the host by default) at `nowMs`; a rejected command fails the
 * test. The time matters only where the engine reads it, such as the vote settle countdown the last vote arms.
 */
export function driveDrawbluffTestCommand(
  state: DrawbluffState,
  command: DrawbluffCommand,
  userId = 'host',
  controlledSeat: number | null = null,
  nowMs = 1000,
): DrawbluffState {
  const decision = drawbluffEngine.decide(
    state,
    command,
    context(userId, `${command.type}:${userId}:${controlledSeat ?? 'self'}`, controlledSeat, nowMs),
  );
  if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
  return decision.events.reduce(drawbluffEngine.evolve, state);
}

/**
 * A full lobby: the first `names.length` seats are humans by those names, the rest are bots. The
 * host (`host`) sits at `hostSeat`, or watches without a seat when it is null; every other human
 * seat n is user `u<n>`. The default is the four-seat 房主 / 小明 / two bots table.
 */
export function buildDrawbluffTestLobby({
  names = ['房主', '小明'],
  numberOfPlayers = 4,
  hostSeat = 0,
}: {
  readonly names?: readonly string[];
  readonly numberOfPlayers?: number;
  readonly hostSeat?: number | null;
} = {}): DrawbluffState {
  if (names.length === 0 || names.length > numberOfPlayers)
    throw new Error(`Drawbluff test lobby needs 1..${numberOfPlayers} names, got ${names.length}`);
  if (hostSeat !== null && hostSeat >= names.length)
    throw new Error(`Drawbluff test lobby host seat ${hostSeat} is not a named seat`);
  let state = drawbluffEngine.createInitialState(
    { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  names.forEach((displayName, seat) => {
    state = driveDrawbluffTestCommand(
      state,
      { type: 'room.seat.take', seat, profile: { displayName } },
      seat === hostSeat ? 'host' : `u${seat}`,
    );
  });
  return names.length === numberOfPlayers
    ? state
    : driveDrawbluffTestCommand(state, { type: 'room.seat.fillBots' });
}

/** Starts a game from a full lobby or a finished game and plays it into its playing phase. */
export function startDrawbluffTestGame(from: DrawbluffState): DrawbluffState {
  const state = from;
  return driveDrawbluffTestCommand(state, { type: 'drawbluff.game.begin' });
}

/** Applies one system receipt (word deal, media commit); a rejected command fails the test. */
export function driveDrawbluffSystemCommand(
  state: DrawbluffState,
  command: DrawbluffCommand,
  nowMs = 1000,
): DrawbluffState {
  const decision = drawbluffEngine.decide(state, command, {
    actor: { kind: 'system', effectId: `preview:${command.type}` },
    controlledSeat: null,
    nowMs,
    commandId: `preview:${command.type}`,
    randomSeed: `preview:${command.type}`,
  });
  if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
  return decision.events.reduce(drawbluffEngine.evolve, state);
}

/**
 * Picks the option a guesser votes for on a picture; the default votes for the truth. `choices`
 * are the picture's options in engine order, the truth with `authorSeat` null.
 */
export type DrawbluffTestVoteChooser = (input: {
  readonly seat: number;
  readonly artistSeat: number;
  readonly choices: readonly { readonly id: string; readonly authorSeat: number | null }[];
}) => string;

const voteForTruth: DrawbluffTestVoteChooser = ({ choices }) => {
  const truth = choices.find((choice) => choice.authorSeat === null);
  if (truth === undefined) throw new Error('Missing preview truth');
  return truth.id;
};

/** Plays through the engine, including system word and media receipts. */
export function playDrawbluffTestGameToStage(
  playing: DrawbluffState,
  target: 'wordSelect' | 'drawing' | 'collecting' | 'writing' | 'voting' | 'reveal' | 'ended',
  {
    chooseVote = voteForTruth,
    writeAnswer = ({ seat }) => `假答案${seat}`,
    promptFor = ({ round, seat }) => `第${round}轮题目${seat}`,
    picture = 0,
  }: {
    readonly chooseVote?: DrawbluffTestVoteChooser;
    /** The fake answer `seat` writes for `artistSeat`'s picture; must be unique per picture. */
    readonly writeAnswer?: (input: {
      readonly seat: number;
      readonly artistSeat: number;
    }) => string;
    /** The prompt `seat` draws in `round` (the first of its three dealt); unique per round. */
    readonly promptFor?: (input: { readonly round: number; readonly seat: number }) => string;
    /** For `voting` and `reveal`: the picture (by index) to stop at; earlier ones are played. */
    readonly picture?: number;
  } = {},
): DrawbluffState {
  let state = playing;
  const system = (command: DrawbluffCommand) => {
    state = driveDrawbluffSystemCommand(state, command);
  };
  // A bot seat acts as the host taking it over; a human seat acts as its own user.
  const act = (seat: number, command: DrawbluffCommand) => {
    const occupant = state.roster[seat];
    if (occupant == null) throw new Error(`Drawbluff test seat ${seat} is empty`);
    state = isBotOccupant(occupant)
      ? driveDrawbluffTestCommand(state, command, 'host', seat)
      : driveDrawbluffTestCommand(state, command, occupant.userId);
  };
  /** Delivers the armed settle countdown's scheduled settle at its deadline. */
  const expireCountdown = () => {
    const deadlineAt = state.match?.deadlineAt ?? null;
    if (deadlineAt === null) throw new Error('Missing preview settle countdown');
    state = driveDrawbluffSystemCommand(
      state,
      { type: 'drawbluff.phase.settleExpired' },
      deadlineAt,
    );
  };
  const match = state.match;
  if (match === null) throw new Error('Missing Drawbluff match');
  for (let round = match.round; round <= match.rounds; round += 1) {
    system({
      type: 'drawbluff.words.dealt',
      gameSequence: state.gameSequence,
      round,
      prompts: match.seats.flatMap((seat) => [
        promptFor({ round, seat }),
        `第${round}轮题目${seat}-1`,
        `第${round}轮题目${seat}-2`,
      ]),
    });
    if (target === 'wordSelect') return state;
    for (const seat of match.seats) {
      act(seat, {
        type: 'drawbluff.word.choose',
        gameSequence: state.gameSequence,
        round,
        word: promptFor({ round, seat }),
      });
    }
    if (target === 'drawing') return state;
    // Every artist done arms the settle countdown; its scheduled settle starts the collection.
    for (const seat of match.seats)
      act(seat, {
        type: 'drawbluff.drawing.ready.set',
        gameSequence: state.gameSequence,
        round,
        isReady: true,
      });
    expireCountdown();
    if (target === 'collecting') return state;
    for (const seat of match.seats) {
      act(seat, { type: 'drawbluff.drawing.reserve', gameSequence: state.gameSequence, round });
      const reservation = state.match?.artworks.find(
        (item) => item.artistSeat === seat,
      )?.reservation;
      if (reservation === undefined || reservation === null)
        throw new Error('Missing preview reservation');
      system({
        type: 'drawbluff.drawing.committed',
        gameSequence: state.gameSequence,
        round,
        seat,
        media: {
          entryId: reservation.entryId,
          objectKey: `preview/${round}/${seat}`,
          byteLength: 1,
          sha256: 'a'.repeat(64),
        },
      });
    }
    if (target === 'writing') return state;
    for (const artist of match.seats) {
      for (const seat of match.seats.filter((value) => value !== artist)) {
        act(seat, {
          type: 'drawbluff.answer.ready.set',
          gameSequence: state.gameSequence,
          round,
          pictureIndex: artist,
          isReady: true,
          text: writeAnswer({ seat, artistSeat: artist }),
        });
      }
      // Every guesser done arms the countdown; its settle shuffles the answers into choices.
      expireCountdown();
      if (target === 'voting' && artist >= picture) return state;
      const choices = state.match?.choices;
      if (choices === undefined) throw new Error('Missing preview choices');
      for (const seat of match.seats.filter((value) => value !== artist)) {
        act(seat, {
          type: 'drawbluff.vote.submit',
          gameSequence: state.gameSequence,
          round,
          pictureIndex: artist,
          optionId: chooseVote({ seat, artistSeat: artist, choices }),
        });
      }
      // The last vote arms the settle countdown; the scheduled settle reveals the votes at its end.
      expireCountdown();
      if (target === 'reveal' && artist >= picture) return state;
      state = driveDrawbluffTestCommand(state, {
        type: 'drawbluff.picture.advance',
        gameSequence: state.gameSequence,
        round,
        pictureIndex: artist,
      });
    }
  }
  return state;
}

export function endDrawbluffTestGame(playing: DrawbluffState): DrawbluffState {
  return playDrawbluffTestGameToStage(playing, 'ended');
}

export const DRAWBLUFF_REVIEW_ROUNDS: ReviewTestRounds<
  ReturnType<typeof projectDrawbluffStateForUser>
> = {
  lobby: () => projectDrawbluffStateForUser(buildDrawbluffTestLobby(), 'host'),
  ended: () =>
    projectDrawbluffStateForUser(
      endDrawbluffTestGame(startDrawbluffTestGame(buildDrawbluffTestLobby())),
      'host',
    ),
  nextRound: (ended) => ({ ...ended, gameSequence: ended.gameSequence + 1 }),
};
