import { rankByScore } from '../rankByScore';

describe('rankByScore', () => {
  it('ranks by score, sharing a rank on a tie and skipping the next', () => {
    const ranked = rankByScore(
      [
        { seat: 0, totalScore: 300 },
        { seat: 1, totalScore: 300 },
        { seat: 2, totalScore: 100 },
        { seat: 3, totalScore: 500 },
      ],
      (entry) => entry.totalScore,
    );
    expect(ranked).toEqual([
      { seat: 3, totalScore: 500, rank: 1 },
      { seat: 0, totalScore: 300, rank: 2 },
      { seat: 1, totalScore: 300, rank: 2 },
      { seat: 2, totalScore: 100, rank: 4 },
    ]);
  });

  it('keeps tied seats in the order they were given', () => {
    expect(
      rankByScore(
        [
          { seat: 2, totalScore: 0 },
          { seat: 0, totalScore: 0 },
        ],
        (entry) => entry.totalScore,
      ).map((entry) => [entry.seat, entry.rank]),
    ).toEqual([
      [2, 1],
      [0, 1],
    ]);
  });
});
