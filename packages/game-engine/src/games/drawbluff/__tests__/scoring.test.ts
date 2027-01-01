import { isDuplicateDrawbluffAnswer, scoreDrawbluffDrawing } from '../domain/rules';

const options = [
  { id: 'truth', authorSeat: null },
  { id: 'one', authorSeat: 1 },
  { id: 'two', authorSeat: 2 },
  { id: 'three', authorSeat: 3 },
];

describe('Drawbluff drawing scoring', () => {
  it('awards guesses, drawing and fooled votes while preserving the artist streak', () => {
    expect(
      scoreDrawbluffDrawing({
        seats: [0, 1, 2, 3],
        artistSeat: 0,
        options,
        votes: [
          { seat: 1, optionId: 'truth' },
          { seat: 2, optionId: 'one' },
          { seat: 3, optionId: 'truth' },
        ],
        streaks: { 0: 3, 1: 1, 2: 2, 3: 8 },
      }),
    ).toEqual({
      gains: { 0: 2000, 1: 1750, 2: 0, 3: 2000 },
      streaks: { 0: 3, 1: 2, 2: 0, 3: 9 },
      correctSeats: [1, 3],
      fooledBySeat: { 0: 0, 1: 1, 2: 0, 3: 0 },
    });
  });

  it('rejects own-answer votes and counts no points for an empty ballot', () => {
    const input = {
      seats: [0, 1, 2, 3],
      artistSeat: 0,
      options,
      streaks: { 0: 0, 1: 0, 2: 0, 3: 0 },
    };
    expect(() =>
      scoreDrawbluffDrawing({
        ...input,
        votes: [
          { seat: 1, optionId: 'one' },
          { seat: 2, optionId: 'truth' },
          { seat: 3, optionId: 'truth' },
        ],
      }),
    ).toThrow('Invalid Drawbluff scoring votes');
    expect(scoreDrawbluffDrawing({ ...input, votes: [] })).toMatchObject({
      gains: { 0: 0, 1: 0, 2: 0, 3: 0 },
      correctSeats: [],
    });
  });

  describe('Drawbluff duplicate answers', () => {
    it('rejects exact matches to the truth or a submitted answer without normalizing text', () => {
      expect(isDuplicateDrawbluffAnswer('小猫', '小猫', ['小狗'])).toBe(true);
      expect(isDuplicateDrawbluffAnswer('小狗', '小猫', ['小狗'])).toBe(true);
      expect(isDuplicateDrawbluffAnswer(' 小猫', '小猫', ['小狗'])).toBe(false);
      expect(isDuplicateDrawbluffAnswer('小猫！', '小猫', ['小狗'])).toBe(false);
    });
  });

  it('keeps fooled points when the author votes after being chosen', () => {
    const result = scoreDrawbluffDrawing({
      seats: [0, 1, 2, 3],
      artistSeat: 0,
      options,
      votes: [
        { seat: 2, optionId: 'one' },
        { seat: 1, optionId: 'truth' },
        { seat: 3, optionId: 'truth' },
      ],
      streaks: { 0: 0, 1: 0, 2: 0, 3: 0 },
    });
    expect(result.gains[1]).toBe(1500);
  });
});
