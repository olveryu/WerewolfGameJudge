/** A 4-seat Drawbluff session driven by authoritative commands up to the first picture's vote. */

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import type { DrawbluffCommand } from '../commands/types';
import { drawbluffEngine } from '../engine';
import { parseDrawbluffState } from '../state/parseState';
import { DEFAULT_DRAWBLUFF_CONFIG } from '../state/types';

const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);

/**
 * Seats four humans, plays words, drawings and answers (each 「完成编辑」 by everyone, then the
 * settle countdown); seat 0 drew the picture on the table.
 */
export function drawbluffVotingSession() {
  const session = createEngineSession(drawbluffEngine, {
    config: { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers: 4 },
    parse: parseDrawbluffState,
  });
  for (let seat = 0; seat < 4; seat += 1)
    session.send(
      { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
      seatUser(seat),
    );
  session.send({ type: 'drawbluff.game.begin' }, 'host');
  const { gameSequence } = session.state;
  const round = 1;
  const system = (command: DrawbluffCommand) =>
    session.sendAs(command, session.systemContext(command.type));
  system({
    type: 'drawbluff.words.dealt',
    gameSequence,
    round,
    prompts: Array.from({ length: 12 }, (_, index) => `画题${index}`),
  });
  for (let seat = 0; seat < 4; seat += 1)
    session.send(
      { type: 'drawbluff.word.choose', gameSequence, round, word: `画题${seat * 3}` },
      seatUser(seat),
    );
  /** The armed settle countdown expires: the scheduled settle closes the stage. */
  const expireCountdown = () => {
    const deadlineAt = session.state.match?.deadlineAt;
    if (deadlineAt == null) throw new Error('Expected an armed settle countdown');
    session.setNow(deadlineAt);
    system({ type: 'drawbluff.phase.settleExpired' });
  };
  for (let seat = 0; seat < 4; seat += 1)
    session.send(
      { type: 'drawbluff.drawing.ready.set', gameSequence, round, isReady: true },
      seatUser(seat),
    );
  expireCountdown();
  for (let seat = 0; seat < 4; seat += 1) {
    session.send({ type: 'drawbluff.drawing.reserve', gameSequence, round }, seatUser(seat));
    const reservation = session.state.match?.artworks.find(
      (item) => item.artistSeat === seat,
    )?.reservation;
    if (reservation === undefined || reservation === null) throw new Error('Missing reservation');
    system({
      type: 'drawbluff.drawing.committed',
      gameSequence,
      round,
      seat,
      media: {
        entryId: reservation.entryId,
        objectKey: `key-${seat}`,
        byteLength: 1,
        sha256: 'a'.repeat(64),
      },
    });
  }
  for (let seat = 1; seat < 4; seat += 1)
    session.send(
      {
        type: 'drawbluff.answer.ready.set',
        gameSequence,
        round,
        pictureIndex: 0,
        isReady: true,
        text: `假${seat}`,
      },
      seatUser(seat),
    );
  expireCountdown();
  const choiceBy = (author: number | null) => {
    const choice = session.state.match?.choices.find((item) => item.authorSeat === author);
    if (choice === undefined) throw new Error(`Missing choice by ${author}`);
    return choice.id;
  };
  const vote = (optionId: string): DrawbluffCommand => ({
    type: 'drawbluff.vote.submit',
    gameSequence,
    round,
    pictureIndex: 0,
    optionId,
  });
  return { session, choiceBy, vote };
}

/** Every guesser voted for the truth: the vote settle countdown is armed. */
export function drawbluffArmedVoteSession() {
  const voting = drawbluffVotingSession();
  for (const seat of [1, 2, 3])
    voting.session.send(voting.vote(voting.choiceBy(null)), seatUser(seat));
  const deadlineAt = voting.session.state.match?.deadlineAt;
  if (deadlineAt == null) throw new Error('Expected an armed vote countdown');
  return { ...voting, deadlineAt };
}
