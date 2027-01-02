/**
 * The reveal model from the reveal projection: the truth with its artist and guessers, picked
 * fakes with whom they fooled, unpicked fakes; names by seat, choices in engine order; any broken
 * invariant throws naming the picture.
 */
import {
  buildDrawbluffRevealModel,
  type DrawbluffPerson,
  drawbluffResult,
} from '../drawbluffRevealModel';

const person = (seat: number): DrawbluffPerson => ({
  seat,
  displayName: `玩家${seat}`,
  avatar: { seed: `seed-${seat}`, url: null },
});

type Match = Parameters<typeof buildDrawbluffRevealModel>[0];

const base: Match = {
  directSeats: [],
  pictureIndex: 1,
  currentPicture: { artistSeat: 1, entryId: 'e1' },
  choices: [
    { id: 'f3', text: '假3', ownSeats: [], authorSeats: [3], isTruth: false },
    { id: 't', text: '真', ownSeats: [], authorSeats: [], isTruth: true },
    { id: 'f0', text: '假0', ownSeats: [], authorSeats: [0], isTruth: false },
    { id: 'f2', text: '假2', ownSeats: [], authorSeats: [2], isTruth: false },
  ],
  votes: [
    { seat: 3, optionId: 't' },
    { seat: 2, optionId: 'f3' },
    { seat: 0, optionId: 'f3' },
  ],
};

const seats = (people: readonly DrawbluffPerson[]) => people.map((item) => item.seat);

it('attributes a streak independently from bluff points earned by the same guesser', () => {
  expect(
    drawbluffResult(buildDrawbluffRevealModel(base, person), { 1: 1000, 3: 2250 }),
  ).toMatchObject({
    artistPoints: 1000,
    correct: [{ seat: 3, bonus: 250 }],
    picked: [{ points: 1000, authors: [{ seat: 3 }] }],
  });
});

it('orders by votes while keeping ballot order across ties', () => {
  const votes = [0, 2, 4, 5].map((seat, index) => ({
    seat,
    optionId: ['f3', 'f0', 'f2', 'f2'][index]!,
  }));
  expect(
    buildDrawbluffRevealModel({ ...base, votes }, person).picked.map((fake) => fake.id),
  ).toEqual(['f2', 'f3', 'f0']);
});

it('splits the truth, picked and unpicked fakes, with names sorted by seat', () => {
  const model = buildDrawbluffRevealModel(base, person);
  expect(model.truth.text).toBe('真');
  expect(model.truth.artist.seat).toBe(1);
  expect(seats(model.truth.guessers)).toEqual([3]);
  expect(model.picked.map((fake) => [fake.id, fake.authors[0]?.seat, seats(fake.fooled)])).toEqual([
    ['f3', 3, [0, 2]],
  ]);
  expect(model.unpicked.map((fake) => [fake.id, fake.authors[0]?.seat])).toEqual([
    ['f0', 0],
    ['f2', 2],
  ]);
});

it.each<[string, Match, string]>([
  ['no current picture', { ...base, currentPicture: null }, 'picture 1 has no current picture'],
  [
    'a vote for a missing choice',
    { ...base, votes: [{ seat: 0, optionId: 'gone' }] },
    'picture 1 seat 0 voted for missing choice gone',
  ],
  [
    'an unrevealed choice',
    { ...base, choices: base.choices.map((item) => ({ ...item, isTruth: null })) },
    'picture 1 choice f3 is not revealed',
  ],
  [
    'two truths',
    { ...base, choices: base.choices.map((item) => ({ ...item, isTruth: true })) },
    'picture 1 has more than one truth',
  ],
  [
    'a fake without an author',
    {
      ...base,
      choices: base.choices.map((item) => (item.id === 'f0' ? { ...item, authorSeats: [] } : item)),
    },
    'picture 1 fake choice f0 has no author',
  ],
  [
    'no truth',
    { ...base, choices: base.choices.filter((item) => item.id !== 't'), votes: [] },
    'picture 1 has no truth',
  ],
])('throws on %s', (_, match, message) => {
  expect(() => buildDrawbluffRevealModel(match, person)).toThrow(
    `[FAIL-FAST] drawbluff(reveal): ${message}`,
  );
});
