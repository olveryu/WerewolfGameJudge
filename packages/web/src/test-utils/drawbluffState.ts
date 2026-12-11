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
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';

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
function driveDrawbluffTestCommand(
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

/** A full four-seat lobby: the host, one more player (`u1`) and two bots. */
export function buildDrawbluffTestLobby(): DrawbluffState {
  let state = drawbluffEngine.createInitialState(
    { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers: 4 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  state = driveDrawbluffTestCommand(state, {
    type: 'room.seat.take',
    seat: 0,
    profile: { displayName: '房主' },
  });
  state = driveDrawbluffTestCommand(
    state,
    { type: 'room.seat.take', seat: 1, profile: { displayName: '小明' } },
    'u1',
  );
  return driveDrawbluffTestCommand(state, { type: 'room.seat.fillBots' });
}

/** Starts a game from a full lobby or a finished game and plays it into its playing phase. */
export function startDrawbluffTestGame(from: DrawbluffState): DrawbluffState {
  const state = from;
  return driveDrawbluffTestCommand(state, { type: 'drawbluff.game.begin' });
}

/** Plays through the engine, including system word and media receipts. */
export function playDrawbluffTestGameToStage(
  playing: DrawbluffState,
  target: 'wordSelect' | 'drawing' | 'writing' | 'voting' | 'reveal' | 'ended',
): DrawbluffState {
  let state = playing;
  const system = (command: DrawbluffCommand) => {
    const decision = drawbluffEngine.decide(state, command, {
      actor: { kind: 'system', effectId: `preview:${command.type}` },
      controlledSeat: null,
      nowMs: 1000,
      commandId: `preview:${command.type}`,
      randomSeed: `preview:${command.type}`,
    });
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(drawbluffEngine.evolve, state);
  };
  const act = (seat: number, command: DrawbluffCommand) => {
    state = driveDrawbluffTestCommand(
      state,
      command,
      seat === 1 ? 'u1' : 'host',
      seat >= 2 ? seat : null,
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
        `第${round}轮题目${seat}`,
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
        word: `第${round}轮题目${seat}`,
      });
    }
    if (target === 'drawing') return state;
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
          type: 'drawbluff.answer.submit',
          gameSequence: state.gameSequence,
          round,
          pictureIndex: artist,
          text: `假答案${seat}`,
        });
      }
      if (target === 'voting') return state;
      const truth = state.match?.choices.find((choice) => choice.authorSeat === null);
      if (truth === undefined) throw new Error('Missing preview truth');
      for (const seat of match.seats.filter((value) => value !== artist)) {
        act(seat, {
          type: 'drawbluff.vote.submit',
          gameSequence: state.gameSequence,
          round,
          pictureIndex: artist,
          optionId: truth.id,
        });
      }
      if (target === 'reveal') return state;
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
