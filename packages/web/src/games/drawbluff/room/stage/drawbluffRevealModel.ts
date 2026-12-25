/** The reveal of one picture, structured for `DrawbluffReveal`: the truth, picked fakes, unpicked fakes. */

import type { DrawbluffMatchView } from '@game-judge/game-engine/games/drawbluff/public';

import type { RoomRankingAvatar } from '@/features/room/model/rankingAvatar';

/** A player named on the reveal: avatar plus name. */
export interface DrawbluffPerson {
  readonly seat: number;
  readonly displayName: string;
  readonly avatar: RoomRankingAvatar;
}

export interface DrawbluffRevealModel {
  readonly truth: {
    readonly text: string;
    readonly artist: DrawbluffPerson;
    readonly guessers: readonly DrawbluffPerson[];
  };
  readonly picked: readonly {
    readonly id: string;
    readonly text: string;
    readonly author: DrawbluffPerson;
    readonly fooled: readonly DrawbluffPerson[];
  }[];
  readonly unpicked: readonly {
    readonly id: string;
    readonly text: string;
    readonly author: DrawbluffPerson;
  }[];
}

/**
 * Derives the reveal from the reveal projection. There the truth is the one choice without an
 * author (`isTruth`), each fake has exactly one author (the engine builds one choice per answer and
 * rejects duplicates), and every vote is public. Choices keep the engine's order; the names under
 * each choice go by seat. A projection that breaks any of this throws, naming the picture.
 */
export function buildDrawbluffRevealModel(
  match: Pick<DrawbluffMatchView, 'pictureIndex' | 'currentPicture' | 'choices' | 'votes'>,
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
      choices: picture.choices.map((choice) => ({
        ...choice,
        isTruth: choice.authorSeat === null,
      })),
    },
    person,
  );
}

function groupRevealedAnswers(
  match: Pick<DrawbluffMatchView, 'pictureIndex' | 'currentPicture' | 'votes'> & {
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
      truth = { text: choice.text, artist: person(artistSeat), guessers: peopleOn(choice.id) };
      continue;
    }
    if (choice.authorSeat === null) return fail(`fake choice ${choice.id} has no author`);
    const author = person(choice.authorSeat);
    const fooled = peopleOn(choice.id);
    if (fooled.length === 0) unpicked.push({ id: choice.id, text: choice.text, author });
    else picked.push({ id: choice.id, text: choice.text, author, fooled });
  }
  if (truth === null) return fail('has no truth');
  return { truth, picked, unpicked };
}
