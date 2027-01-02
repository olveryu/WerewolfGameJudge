import {
  chooseDrawbluffWord,
  commitDrawbluffArtwork,
  createDrawbluffMatch,
  dealDrawbluffPrompts,
  type DrawbluffMatchResult,
  reserveDrawbluffArtwork,
  settleDrawbluffStage,
  submitDrawbluffAnswer,
} from '../domain/match';
import { projectDrawbluffMatch } from '../domain/matchView';

function accepted(result: DrawbluffMatchResult) {
  if (result.kind !== 'accepted') throw new Error(result.reason);
  return result.match;
}

describe('Drawbluff private match projection', () => {
  it('exposes candidates only for controlled seats', () => {
    const match = accepted(
      dealDrawbluffPrompts(
        createDrawbluffMatch([0, 1, 2, 3], 1),
        Array.from({ length: 12 }, (_, index) => `题${index}`),
      ),
    );
    expect(projectDrawbluffMatch(match, [1]).privateWordChoices).toEqual([
      { seat: 1, options: ['题3', '题4', '题5'], selected: null },
    ]);
    expect(projectDrawbluffMatch(match, []).privateWordChoices).toEqual([]);
    expect(projectDrawbluffMatch(match, [0, 2, 3]).privateWordChoices).toHaveLength(3);
  });

  it('does not send other private prompts, media keys, answers or option authors', () => {
    let match = accepted(
      dealDrawbluffPrompts(createDrawbluffMatch([0, 1, 2, 3], 1), [
        ...[0, 1, 2, 3].flatMap((seat) => [`真题${seat}`, `备选${seat}-1`, `备选${seat}-2`]),
      ]),
    );
    for (const seat of match.seats) {
      match = accepted(chooseDrawbluffWord(match, seat, `真题${seat}`));
    }
    for (const seat of match.seats) {
      match = accepted(reserveDrawbluffArtwork(match, seat, `submission-${seat}`, `entry-${seat}`));
      match = accepted(
        commitDrawbluffArtwork(match, seat, {
          entryId: `entry-${seat}`,
          objectKey: `private-key-${seat}`,
          byteLength: 1,
          sha256: 'a'.repeat(64),
        }),
      );
    }
    match = accepted(
      settleDrawbluffStage({ ...match, collecting: true, readySeats: match.seats }, 'seed'),
    );
    match = accepted(submitDrawbluffAnswer(match, 1, '答案1'));
    match = accepted(submitDrawbluffAnswer(match, 2, '答案2'));
    const writing = projectDrawbluffMatch(match, [1]);
    expect(writing.privatePictures).toEqual([
      {
        artistSeat: 1,
        prompt: '真题1',
        entryId: 'entry-1',
        reservation: { submissionId: 'submission-1', entryId: 'entry-1' },
      },
    ]);
    expect(writing.ownAnswers).toEqual([{ seat: 1, text: '答案1' }]);
    expect(JSON.stringify(writing)).not.toContain('答案2');
    expect(JSON.stringify(writing)).not.toContain('private-key');
    expect(JSON.stringify(writing)).not.toContain('真题0');
    expect(JSON.stringify(writing)).not.toContain('真题2');

    match = accepted(submitDrawbluffAnswer(match, 3, '答案3'));
    match = accepted(
      settleDrawbluffStage(
        { ...match, collecting: true, readySeats: match.answers.map((answer) => answer.seat) },
        'seed',
      ),
    );
    const voting = projectDrawbluffMatch(match, [1]);
    expect(voting.choices).toHaveLength(4);
    expect(
      voting.choices.every((choice) => !choice.authorSeats.length && choice.isTruth === null),
    ).toBe(true);
    expect(voting.choices.find((choice) => choice.text === '答案1')?.ownSeats).toEqual([1]);
    expect(voting.choices.find((choice) => choice.text === '答案2')?.ownSeats).toEqual([]);
    expect(projectDrawbluffMatch(match, []).privatePictures).toEqual([]);
  });
});
