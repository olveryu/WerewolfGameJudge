import { canVoteDrawbluff, scoreDrawbluffDrawing } from '../domain/rules';

const options = [
  { id: 'truth', authorSeats: [] },
  { id: 'one', authorSeats: [1] },
  { id: 'two', authorSeats: [2] },
  { id: 'three', authorSeats: [3] },
];

describe('Drawbluff drawing scoring', () => {
  it('awards guesses, drawing and fooled votes while preserving the artist streak', () => {
    expect(
      scoreDrawbluffDrawing({
        seats: [0, 1, 2, 3],
        artistSeat: 0,
        directSeats: [],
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
      directSeats: [],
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

  it('gives direct and streak bonuses, and awards every coauthor without forcing a vote', () => {
    const merged = [
      { id: 'truth', authorSeats: [] },
      { id: 'fake', authorSeats: [1, 2] },
    ];
    expect([0, 1, 2, 3, 4].filter((seat) => canVoteDrawbluff(seat, 0, [3], merged))).toEqual([4]);
    expect(
      scoreDrawbluffDrawing({
        seats: [0, 1, 2, 3, 4],
        artistSeat: 0,
        options: merged,
        directSeats: [3],
        votes: [{ seat: 4, optionId: 'fake' }],
        streaks: { 0: 1, 1: 2, 2: 3, 3: 2, 4: 1 },
      }),
    ).toMatchObject({
      gains: { 0: 1000, 1: 500, 2: 500, 3: 2000, 4: 0 },
      streaks: { 0: 1, 1: 2, 2: 3, 3: 3, 4: 0 },
    });
  });

  it('keeps fooled points when the author votes after being chosen', () => {
    const result = scoreDrawbluffDrawing({
      directSeats: [],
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
