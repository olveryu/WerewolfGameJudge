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
import type { DrawingReplayReference } from '@game-judge/game-engine/platform/drawing/replay';

import type { ReviewTestRounds } from './reviewTestRounds';

type CommandContext = Parameters<typeof drawbluffEngine.decide>[2];

function context(
  userId: string,
  commandId: string,
  controlledSeat: number | null = null,
): CommandContext {
  return {
    actor: { kind: 'user', userId },
    controlledSeat,
    nowMs: 1000,
    commandId,
    randomSeed: commandId,
  };
}

/** Applies one command as `userId` (the host by default); a rejected command fails the test. */
export function driveDrawbluffTestCommand(
  state: DrawbluffState,
  command: DrawbluffCommand,
  userId = 'host',
  controlledSeat: number | null = null,
): DrawbluffState {
  const decision = drawbluffEngine.decide(
    state,
    command,
    context(userId, `${command.type}:${userId}:${controlledSeat ?? 'self'}`, controlledSeat),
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
  stageLimitSeconds = null,
  hostSeat = 0,
}: {
  readonly names?: readonly string[];
  readonly numberOfPlayers?: number;
  readonly stageLimitSeconds?: number | null;
  readonly hostSeat?: number | null;
} = {}): DrawbluffState {
  if (names.length === 0 || names.length > numberOfPlayers)
    throw new Error(`Drawbluff test lobby needs 1..${numberOfPlayers} names, got ${names.length}`);
  if (hostSeat !== null && hostSeat >= names.length)
    throw new Error(`Drawbluff test lobby host seat ${hostSeat} is not a named seat`);
  let state = drawbluffEngine.createInitialState(
    {
      ...DEFAULT_DRAWBLUFF_CONFIG,
      numberOfPlayers,
      drawingLimitSeconds: stageLimitSeconds,
      writingLimitSeconds: stageLimitSeconds,
      votingLimitSeconds: stageLimitSeconds,
    },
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
): DrawbluffState {
  const decision = drawbluffEngine.decide(state, command, {
    actor: { kind: 'system', effectId: `preview:${command.type}` },
    controlledSeat: null,
    nowMs:
      command.type === 'drawbluff.phase.settleExpired' ? (state.match?.deadlineAt ?? 1000) : 1000,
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
  readonly choices: readonly { readonly id: string; readonly authorSeats: readonly number[] }[];
}) => string;

const voteForTruth: DrawbluffTestVoteChooser = ({ choices }) => {
  const truth = choices.find((choice) => !choice.authorSeats.length);
  if (truth === undefined) throw new Error('Missing preview truth');
  return truth.id;
};

/** Plays through the engine, including system word and media receipts. */
export function playDrawbluffTestGameToStage(
  playing: DrawbluffState,
  target:
    | 'wordSelect'
    | 'drawing'
    | 'writing'
    | 'partialCollection'
    | 'voteCountdown'
    | 'collecting'
    | 'voting'
    | 'reveal'
    | 'ended',
  {
    chooseVote = voteForTruth,
    writeAnswer = ({ seat }) => `假答案${seat}`,
    promptFor = ({ round, seat }) => `第${round}轮题目${seat}`,
    picture = 0,
    replay,
  }: {
    readonly chooseVote?: DrawbluffTestVoteChooser;
    /** The answer `seat` writes for `artistSeat`'s picture. */
    readonly writeAnswer?: (input: {
      readonly seat: number;
      readonly artistSeat: number;
    }) => string;
    /** The prompt `seat` draws in `round` (the first of its three dealt); unique per round. */
    readonly promptFor?: (input: { readonly round: number; readonly seat: number }) => string;
    /** For `voting` and `reveal`: the picture (by index) to stop at; earlier ones are played. */
    readonly picture?: number;
    readonly replay?: DrawingReplayReference;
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
    for (const seat of match.seats)
      act(seat, {
        type: 'drawbluff.task.ready',
        stage: 'drawing',
        gameSequence: state.gameSequence,
        round,
        pictureIndex: 0,
        ready: true,
      });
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
          replay: replay ?? null,
        },
      });
    }
    if (target === 'writing') return state;
    for (const artist of match.seats) {
      for (const seat of match.seats.filter((value) => value !== artist))
        act(seat, {
          type: 'drawbluff.task.ready',
          stage: 'writing',
          gameSequence: state.gameSequence,
          round,
          pictureIndex: artist,
          ready: true,
        });
      if (target === 'collecting') return state;
      for (const seat of match.seats.filter((value) => value !== artist)) {
        if (target === 'partialCollection' && seat === match.seats.at(-1)) return state;
        act(seat, {
          type: 'drawbluff.answer.submit',
          gameSequence: state.gameSequence,
          round,
          pictureIndex: artist,
          text: writeAnswer({ seat, artistSeat: artist }),
        });
      }
      if (target === 'voting' && artist >= picture) return state;
      const choices = state.match?.choices;
      if (choices === undefined) throw new Error('Missing preview choices');
      for (const seat of match.seats.filter((value) => value !== artist)) {
        if (
          state.match?.directSeats.includes(seat) ||
          choices.filter((choice) => !choice.authorSeats.includes(seat)).length < 2
        )
          continue;
        act(seat, {
          type: 'drawbluff.vote.submit',
          gameSequence: state.gameSequence,
          round,
          pictureIndex: artist,
          optionId: chooseVote({ seat, artistSeat: artist, choices }),
        });
      }
      if (target === 'voteCountdown') return state;
      if (state.match?.stage === 'voting') system({ type: 'drawbluff.phase.settleExpired' });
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
