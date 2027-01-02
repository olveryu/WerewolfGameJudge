/** The reveal of one picture, structured for `DrawbluffReveal`: the truth, picked fakes, unpicked fakes. */

import {
  DRAWBLUFF_POINTS,
  type DrawbluffMatchView,
} from '@game-judge/game-engine/games/drawbluff/public';

import type { DrawingPerson, DrawingResult } from '@/features/drawing/model/drawingResult';

/** A player named on the reveal: avatar plus name. */
export type DrawbluffPerson = DrawingPerson;

export interface DrawbluffRevealModel {
  readonly truth: {
    readonly text: string;
    readonly artist: DrawbluffPerson;
    readonly guessers: readonly DrawbluffPerson[];
    readonly directSeats: readonly number[];
  };
  readonly picked: readonly {
    readonly id: string;
    readonly text: string;
    readonly authors: readonly DrawbluffPerson[];
    readonly fooled: readonly DrawbluffPerson[];
  }[];
  readonly unpicked: readonly {
    readonly id: string;
    readonly text: string;
    readonly authors: readonly DrawbluffPerson[];
  }[];
}

/**
 * Derives the reveal from the reveal projection. There the truth is the one choice without an
 * author (`isTruth`), each fake has one or more authors, and every vote is public. Ties keep the engine's order; the names under
 * each choice go by seat. A projection that breaks any of this throws, naming the picture.
 */
export function buildDrawbluffRevealModel(
  match: Pick<
    DrawbluffMatchView,
    'pictureIndex' | 'currentPicture' | 'choices' | 'votes' | 'directSeats'
  >,
  person: (seat: number) => DrawbluffPerson,
): DrawbluffRevealModel {
  return groupRevealedAnswers(match, person);
}

/** The report supplies only completed pictures, whose null author identifies the truth. */
export function completedPictureAnswers(
  picture: DrawbluffMatchView['history'][number],
  pictureIndex: number,
  person: (seat: number) => DrawbluffPerson,
): DrawbluffRevealModel {
  return groupRevealedAnswers(
    {
      pictureIndex,
      currentPicture: picture,
      votes: picture.votes,
      directSeats: picture.directSeats,
      choices: picture.choices.map((choice) => ({
        ...choice,
        isTruth: choice.authorSeats.length === 0,
      })),
    },
    person,
  );
}

function groupRevealedAnswers(
  match: Pick<DrawbluffMatchView, 'pictureIndex' | 'currentPicture' | 'votes' | 'directSeats'> & {
    readonly choices: readonly Omit<DrawbluffMatchView['choices'][number], 'ownSeats'>[];
  },
  person: (seat: number) => DrawbluffPerson,
): DrawbluffRevealModel {
  const fail = (problem: string): never => {
    throw new Error(`[FAIL-FAST] drawbluff(reveal): picture ${match.pictureIndex} ${problem}`);
  };
  if (match.currentPicture === null) return fail('has no current picture');
  const artistSeat = match.currentPicture.artistSeat;
  const votersOf = new Map<string, number[]>(match.choices.map((choice) => [choice.id, []]));
  for (const vote of match.votes) {
    const voters = votersOf.get(vote.optionId);
    if (voters === undefined)
      return fail(`seat ${vote.seat} voted for missing choice ${vote.optionId}`);
    voters.push(vote.seat);
  }
  const peopleOn = (choiceId: string) => {
    const voters = votersOf.get(choiceId);
    if (voters === undefined) return fail(`choice ${choiceId} is not on the ballot`);
    return voters.sort((left, right) => left - right).map((seat) => person(seat));
  };

  let truth: DrawbluffRevealModel['truth'] | null = null;
  const picked: DrawbluffRevealModel['picked'][number][] = [];
  const unpicked: DrawbluffRevealModel['unpicked'][number][] = [];
  for (const choice of match.choices) {
    if (choice.isTruth === null) return fail(`choice ${choice.id} is not revealed`);
    if (choice.isTruth) {
      if (truth !== null) return fail('has more than one truth');
      truth = {
        text: choice.text,
        artist: person(artistSeat),
        directSeats: match.directSeats,
        guessers: [...match.directSeats.map(person), ...peopleOn(choice.id)],
      };
      continue;
    }
    if (!choice.authorSeats.length) return fail(`fake choice ${choice.id} has no author`);
    const authors = choice.authorSeats.map(person);
    const fooled = peopleOn(choice.id);
    if (fooled.length === 0) unpicked.push({ id: choice.id, text: choice.text, authors });
    else picked.push({ id: choice.id, text: choice.text, authors, fooled });
  }
  if (truth === null) return fail('has no truth');
  return { truth, picked: picked.sort((a, b) => b.fooled.length - a.fooled.length), unpicked };
}

/** The engine awards one gain per seat. Only the remainder after bluff and base points is a streak. */
export function drawbluffResult(
  { truth, picked, unpicked }: DrawbluffRevealModel,
  gains: DrawbluffMatchView['gains'],
): DrawingResult {
  const gain = (seat: number) => {
    const total = gains[seat];
    if (total === undefined) throw new Error(`[FAIL-FAST] Missing picture gain for seat ${seat}`);
    return total;
  };
  const fakes = picked.map((fake) => ({
    ...fake,
    points: fake.fooled.length * DRAWBLUFF_POINTS.bluff,
  }));
  return {
    kind: 'ballot',
    word: truth.text,
    artistPoints: gain(truth.artist.seat),
    base: DRAWBLUFF_POINTS.correct,
    perVote: DRAWBLUFF_POINTS.bluff,
    correct: truth.guessers.map((person) => {
      const bluff =
        fakes.find((fake) => fake.authors.some((author) => author.seat === person.seat))?.points ??
        0;
      const direct = truth.directSeats.includes(person.seat) ? DRAWBLUFF_POINTS.direct : 0;
      const bonus = gain(person.seat) - bluff - DRAWBLUFF_POINTS.correct - direct;
      if (bonus < 0 || bonus > DRAWBLUFF_POINTS.streakLimit)
        throw new Error(`[FAIL-FAST] Inconsistent picture gain for seat ${person.seat}`);
      return { ...person, bonus, direct };
    }),
    picked: fakes,
    unpicked,
  };
}
