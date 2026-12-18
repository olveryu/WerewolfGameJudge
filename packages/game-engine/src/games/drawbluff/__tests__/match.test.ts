import { SETTLE_COUNTDOWN_MS } from '../../../platform/room/settleCountdown';
import {
  advanceDrawbluffMatch,
  chooseDrawbluffWord,
  commitDrawbluffArtwork,
  createDrawbluffMatch,
  dealDrawbluffPrompts,
  type DrawbluffMatch,
  type DrawbluffMatchResult,
  reactToDrawbluffArtwork,
  reserveDrawbluffArtwork,
  revealDrawbluffVotes,
  submitDrawbluffAnswer,
  voteDrawbluffAnswer,
} from '../domain/match';

function accepted(result: DrawbluffMatchResult) {
  if (result.kind !== 'accepted') throw new Error(result.reason);
  return result.match;
}

function dealForDrawing(match: DrawbluffMatch, prompts: readonly string[]): DrawbluffMatch {
  let dealt = accepted(
    dealDrawbluffPrompts(
      match,
      prompts.flatMap((word) => [word, `${word}-1`, `${word}-2`]),
    ),
  );
  for (const [index, seat] of match.seats.entries()) {
    const word = prompts[index];
    if (word === undefined) throw new Error('Missing test prompt');
    dealt = accepted(chooseDrawbluffWord(dealt, seat, word));
  }
  return dealt;
}

const media = { entryId: 'entry', objectKey: 'key', byteLength: 1, sha256: 'a'.repeat(64) };

describe('Drawbluff match', () => {
  it('keeps three distinct choices per seat and waits for every player', () => {
    let match = accepted(
      dealDrawbluffPrompts(
        createDrawbluffMatch([0, 1, 2, 3], 1),
        Array.from({ length: 12 }, (_, index) => `题${index}`),
      ),
    );
    expect(match.stage).toBe('wordSelect');
    expect(match.wordChoices.map((entry) => entry.options)).toEqual([
      ['题0', '题1', '题2'],
      ['题3', '题4', '题5'],
      ['题6', '题7', '题8'],
      ['题9', '题10', '题11'],
    ]);
    expect(chooseDrawbluffWord(match, 0, '题3')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_option_invalid',
    });
    match = accepted(chooseDrawbluffWord(match, 0, '题1'));
    expect(chooseDrawbluffWord(match, 0, '题2')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_already_submitted',
    });
    for (const [seat, word] of [
      [1, '题3'],
      [2, '题6'],
      [3, '题9'],
    ] as const) {
      match = accepted(chooseDrawbluffWord(match, seat, word));
    }
    expect(match.stage).toBe('drawing');
    expect(match.artworks.map((entry) => entry.prompt)).toEqual(['题1', '题3', '题6', '题9']);
  });

  it('lets an unfinished upload be retried without accepting its superseded reservation', () => {
    let match = dealForDrawing(createDrawbluffMatch([0, 1, 2, 3], 1), ['a', 'b', 'c', 'd']);
    match = accepted(reserveDrawbluffArtwork(match, 0, 'first', 'first-entry'));
    match = accepted(reserveDrawbluffArtwork(match, 0, 'retry', 'retry-entry'));
    expect(commitDrawbluffArtwork(match, 0, { ...media, entryId: 'first-entry' })).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_reservation_invalid',
    });
    match = accepted(commitDrawbluffArtwork(match, 0, { ...media, entryId: 'retry-entry' }));
    expect(reserveDrawbluffArtwork(match, 0, 'again', 'again-entry')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_already_submitted',
    });
  });

  it('waits for all drawings, answers and votes, then lets the host advance', () => {
    let match = createDrawbluffMatch([3, 0, 2, 1], 2);
    match = dealForDrawing(match, ['猫', '狗', '鸟', '鱼']);
    for (const seat of [0, 1, 2]) {
      match = accepted(reserveDrawbluffArtwork(match, seat, `submission-${seat}`, `entry-${seat}`));
      match = accepted(commitDrawbluffArtwork(match, seat, { ...media, entryId: `entry-${seat}` }));
      expect(match.stage).toBe('drawing');
    }
    match = accepted(reserveDrawbluffArtwork(match, 3, 'submission-3', 'entry-3'));
    match = accepted(commitDrawbluffArtwork(match, 3, { ...media, entryId: 'entry-3' }));
    expect(match.stage).toBe('writing');
    expect(submitDrawbluffAnswer(match, 1, ' 猫 ', 'seed')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_answer_duplicate',
    });
    expect(submitDrawbluffAnswer(match, 1, '   ', 'seed')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_answer_empty',
    });
    expect(submitDrawbluffAnswer(match, 1, '字'.repeat(33), 'seed')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_answer_too_long',
    });
    match = accepted(submitDrawbluffAnswer(match, 1, ' 兔 ', 'seed'));
    expect(match.answers[0]?.text).toBe('兔');
    expect(submitDrawbluffAnswer(match, 2, ' 兔 ', 'seed')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_answer_duplicate',
    });
    match = accepted(submitDrawbluffAnswer(match, 2, '猪', 'seed'));
    expect(match.stage).toBe('writing');
    match = accepted(submitDrawbluffAnswer(match, 3, '马', 'seed'));
    expect(match.stage).toBe('voting');
    const truth = match.choices.find((choice) => choice.authorSeat === null);
    const own = match.choices.find((choice) => choice.authorSeat === 1);
    if (truth === undefined || own === undefined) throw new Error('Missing choices');
    expect(voteDrawbluffAnswer(match, 1, own.id, 0)).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_own_answer',
    });
    match = accepted(reactToDrawbluffArtwork(match, 1, 'flower'));
    expect(reactToDrawbluffArtwork(match, 1, 'egg')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_already_reacted',
    });
    for (const seat of [1, 2, 3]) {
      match = accepted(voteDrawbluffAnswer(match, seat, truth.id, 5000));
    }
    expect(match.stage).toBe('voting');
    expect(match.deadlineAt).toBe(5000 + SETTLE_COUNTDOWN_MS);
    match = accepted(revealDrawbluffVotes(match));
    expect(match.stage).toBe('reveal');
    expect(match.deadlineAt).toBeNull();
    expect(match.scores).toEqual({ 0: 3000, 1: 1000, 2: 1000, 3: 1000 });
    match = accepted(advanceDrawbluffMatch(match));
    expect(match.stage).toBe('writing');
    expect(match.pictureIndex).toBe(1);
    expect(match.history[0]?.reactions).toEqual({ 1: 'flower' });
    expect(match.reactions).toEqual({});
  });

  it('arms the settle countdown once every guesser has voted and keeps votes changeable', () => {
    let match = dealForDrawing(createDrawbluffMatch([0, 1, 2, 3], 1), ['a', 'b', 'c', 'd']);
    for (const seat of match.seats) {
      match = accepted(reserveDrawbluffArtwork(match, seat, `submission-${seat}`, `entry-${seat}`));
      match = accepted(commitDrawbluffArtwork(match, seat, { ...media, entryId: `entry-${seat}` }));
    }
    for (const seat of [1, 2, 3])
      match = accepted(submitDrawbluffAnswer(match, seat, `假${seat}`, 'seed'));
    const choiceOf = (author: number | null) => {
      const choice = match.choices.find((option) => option.authorSeat === author);
      if (choice === undefined) throw new Error(`Missing choice by ${author}`);
      return choice.id;
    };
    expect(revealDrawbluffVotes(match)).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_phase_invalid',
    });

    match = accepted(voteDrawbluffAnswer(match, 1, choiceOf(2), 100));
    expect(voteDrawbluffAnswer(match, 1, choiceOf(2), 200)).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_already_submitted',
    });
    // Changing back and forth keeps one vote per seat and never arms the countdown early.
    match = accepted(voteDrawbluffAnswer(match, 1, choiceOf(3), 200));
    match = accepted(voteDrawbluffAnswer(match, 1, choiceOf(null), 300));
    match = accepted(voteDrawbluffAnswer(match, 2, choiceOf(1), 400));
    expect(match.votes).toEqual([
      { seat: 1, optionId: choiceOf(null) },
      { seat: 2, optionId: choiceOf(1) },
    ]);
    expect(match.deadlineAt).toBeNull();

    // The last vote arms the shared five-second countdown, and says so.
    const arming = voteDrawbluffAnswer(match, 3, choiceOf(1), 1000);
    expect(arming).toMatchObject({ armedDeadlineAt: 1000 + SETTLE_COUNTDOWN_MS });
    match = accepted(arming);
    expect(match.stage).toBe('voting');
    expect(match.deadlineAt).toBe(1000 + SETTLE_COUNTDOWN_MS);
    // Votes still change while it runs; a change arms nothing and never moves the deadline.
    expect(voteDrawbluffAnswer(match, 2, choiceOf(3), 3000)).toMatchObject({
      armedDeadlineAt: null,
    });
    match = accepted(voteDrawbluffAnswer(match, 2, choiceOf(3), 3000));
    match = accepted(voteDrawbluffAnswer(match, 2, choiceOf(1), 4000));
    expect(match.deadlineAt).toBe(1000 + SETTLE_COUNTDOWN_MS);
    match = accepted(voteDrawbluffAnswer(match, 1, choiceOf(2), 5000));
    match = accepted(voteDrawbluffAnswer(match, 1, choiceOf(null), 5500));
    expect(match.deadlineAt).toBe(1000 + SETTLE_COUNTDOWN_MS);

    match = accepted(revealDrawbluffVotes(match));
    expect(match.stage).toBe('reveal');
    // Each seat scores for its final choice: seat 1 the truth, the earlier ones not counted.
    expect(match.gains).toEqual({ 0: 1000, 1: 2000, 2: 0, 3: 0 });
  });

  it('rejects spectators and the artist from answering or reacting', () => {
    let match = dealForDrawing(createDrawbluffMatch([0, 1, 2, 3], 1), ['a', 'b', 'c', 'd']);
    for (const seat of match.seats) {
      match = accepted(reserveDrawbluffArtwork(match, seat, `submission-${seat}`, `entry-${seat}`));
      match = accepted(commitDrawbluffArtwork(match, seat, { ...media, entryId: `entry-${seat}` }));
    }
    expect(submitDrawbluffAnswer(match, 0, 'answer', 'seed')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_not_guesser',
    });
    expect(reactToDrawbluffArtwork(match, 4, 'tomato')).toEqual({
      kind: 'rejected',
      reason: 'drawbluff_not_guesser',
    });
  });

  it('plays all pictures across rounds and preserves streaks on the artist’s turn', () => {
    let match = createDrawbluffMatch([0, 1, 2, 3], 2);
    for (let round = 1; round <= 2; round += 1) {
      expect(match.stage).toBe('waitingWords');
      match = dealForDrawing(
        match,
        [0, 1, 2, 3].map((seat) => `题${round}-${seat}`),
      );
      for (const seat of match.seats) {
        match = accepted(
          reserveDrawbluffArtwork(match, seat, `submission-${round}-${seat}`, `${round}-${seat}`),
        );
        match = accepted(
          commitDrawbluffArtwork(match, seat, { ...media, entryId: `${round}-${seat}` }),
        );
      }
      for (const artist of match.seats) {
        for (const seat of match.seats.filter((player) => player !== artist)) {
          match = accepted(
            submitDrawbluffAnswer(match, seat, `假答案${seat}`, `${round}-${artist}`),
          );
        }
        const truth = match.choices.find((choice) => choice.authorSeat === null);
        if (truth === undefined) throw new Error('Missing truth');
        for (const seat of match.seats.filter((player) => player !== artist)) {
          match = accepted(voteDrawbluffAnswer(match, seat, truth.id, 0));
        }
        match = accepted(revealDrawbluffVotes(match));
        match = accepted(advanceDrawbluffMatch(match));
      }
    }
    expect(match.stage).toBe('ended');
    expect(match.history).toHaveLength(8);
    expect(match.streaks).toEqual({ 0: 6, 1: 6, 2: 6, 3: 6 });
    expect(match.scores).toEqual({ 0: 15500, 1: 15500, 2: 15500, 3: 15500 });
  });
});
