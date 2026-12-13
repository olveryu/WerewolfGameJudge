import { toRankingScoreBar } from '../rankingBar';

describe('toRankingScoreBar', () => {
  it('splits the earlier total and this round as fractions of the leader', () => {
    expect(toRankingScoreBar({ total: 300, gain: 100, leader: 400 })).toEqual({
      base: 0.5,
      gain: 0.25,
    });
    expect(toRankingScoreBar({ total: 400, gain: 0, leader: 400 })).toEqual({ base: 1, gain: 0 });
  });

  it('draws an empty bar when nobody has scored', () => {
    expect(toRankingScoreBar({ total: 0, gain: 0, leader: 0 })).toEqual({ base: 0, gain: 0 });
  });

  it.each([
    { total: 10, gain: 20, leader: 30 },
    { total: 40, gain: 0, leader: 30 },
    { total: 10, gain: -1, leader: 30 },
  ])('fails fast on an impossible input %o', (input) => {
    expect(() => toRankingScoreBar(input)).toThrow(/\[FAIL-FAST\] ranking\(bar\)/);
  });
});
