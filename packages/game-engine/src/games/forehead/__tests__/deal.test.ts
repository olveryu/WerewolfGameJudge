/** Acceptance B1 and B2: the deal over every choice of packs, table size and many controlled seeds. */

import { describe, expect, it } from 'vitest';

import { createSeededRng } from '../../../platform/random';
import {
  FOREHEAD_THEMES,
  type ForeheadCard,
  type ForeheadTheme,
  getForeheadCard,
  getForeheadDeck,
  isDistinctForeheadDeck,
  mixForeheadDecks,
} from '../domain/cards';
import { dealForeheadMatch } from '../domain/deal';
import { FOREHEAD_REASONS } from '../domain/decision';
import { startForeheadGame } from '../engine';
import {
  FOREHEAD_CANDIDATE_COUNT,
  FOREHEAD_CONFIG_SCHEMA,
  FOREHEAD_DISTRACTOR_COUNT,
  FOREHEAD_MAX_PLAYERS,
  FOREHEAD_MIN_PLAYERS,
} from '../state/types';
import { createTable, startTable } from './table';

const occupants = (count: number) =>
  Array.from({ length: count }, (_, seat) => ({ seat, kind: 'bot' as const }));

/** Every way to choose one or several packs. */
const PACK_CHOICES: readonly (readonly ForeheadTheme[])[] = [
  ['animals'],
  ['objects'],
  ['jobs'],
  ['animals', 'objects'],
  ['animals', 'jobs'],
  ['objects', 'jobs'],
  ['animals', 'objects', 'jobs'],
];

const deal = (deck: readonly ForeheadCard[], count: number, seed = 'seed') =>
  dealForeheadMatch({
    themes: ['animals'],
    deck,
    occupants: occupants(count),
    rng: createSeededRng(seed),
    startedAt: 1,
  });

describe('Forehead card library', () => {
  it('ships 36 distinct cards per theme with globally unique ids', () => {
    for (const theme of FOREHEAD_THEMES) {
      const deck = getForeheadDeck(theme);
      expect(deck).toHaveLength(36);
      expect(isDistinctForeheadDeck(deck)).toBe(true);
    }
    // Mixing packs must never put the same word on the table twice.
    const everything = mixForeheadDecks(FOREHEAD_THEMES);
    expect(everything).toHaveLength(108);
    expect(isDistinctForeheadDeck(everything)).toBe(true);
    expect(getForeheadCard('A28').name).toBe('熊猫');
    expect(() => getForeheadCard('Z99')).toThrow(/Unknown Forehead card/);
  });

  it('offers every pack as a choice that states its real size', () => {
    const field = FOREHEAD_CONFIG_SCHEMA.fields.themes;
    if (field.kind !== 'choiceSet') throw new Error(`Unexpected field: ${field.kind}`);
    expect(field.options.map(({ value, hint }) => [value, hint])).toEqual(
      FOREHEAD_THEMES.map((theme) => [theme, `${getForeheadDeck(theme).length} 张`]),
    );
  });

  it('treats repeated ids, names, spacing variants and synonyms as repeats', () => {
    const card = { id: 'x1', name: '相机', aliases: ['照相机'] };
    expect(isDistinctForeheadDeck([card, { id: 'x2', name: '话筒' }])).toBe(true);
    for (const repeat of [
      { id: 'x1', name: '话筒' },
      { id: 'x2', name: '相机' },
      { id: 'x2', name: ' 相 机 ' },
      { id: 'x2', name: '照相机' },
      { id: 'x2', name: '话筒', aliases: ['相机'] },
      { id: 'x2', name: ' ' },
    ]) {
      expect(isDistinctForeheadDeck([card, repeat])).toBe(false);
    }
  });
});

describe('Forehead deal', () => {
  it('gives any table 24 cards a seat, distinct answers and exactly 23 shared cards', () => {
    for (const themes of PACK_CHOICES) {
      const deck = mixForeheadDecks(themes);
      const inPlay = new Set(deck.map((card) => card.id));
      for (let count = FOREHEAD_MIN_PLAYERS; count <= FOREHEAD_MAX_PLAYERS; count += 1) {
        for (let round = 0; round < 25; round += 1) {
          const match = dealForeheadMatch({
            themes,
            deck,
            occupants: occupants(count),
            rng: createSeededRng(`${themes.join('+')}:${count}:${round}`),
            startedAt: 1,
          })!;
          const answers = match.players.map((player) => player.answerId);
          expect(match.themes).toEqual(themes);
          expect(new Set(answers).size).toBe(count);
          const pool = new Set(match.players.flatMap((player) => player.candidateIds));
          expect(pool.size).toBe(count + FOREHEAD_DISTRACTOR_COUNT);
          expect([...pool].every((id) => inPlay.has(id))).toBe(true);
          const facts = match.players.map((player) => {
            const hand = new Set(player.candidateIds);
            const others = match.players.filter((other) => other.seat !== player.seat);
            return {
              cards: player.candidateIds.length,
              distinct: hand.size,
              hasOwnAnswer: hand.has(player.answerId),
              foreignAnswers: others.filter((other) => hand.has(other.answerId)).length,
              shared: others.map((other) => other.candidateIds.filter((id) => hand.has(id)).length),
            };
          });
          expect(facts).toEqual(
            match.players.map(() => ({
              cards: FOREHEAD_CANDIDATE_COUNT,
              distinct: FOREHEAD_CANDIDATE_COUNT,
              hasOwnAnswer: true,
              foreignAnswers: 0,
              shared: Array.from({ length: count - 1 }, () => FOREHEAD_DISTRACTOR_COUNT),
            })),
          );
          // The ring is the seats in ascending order, rotated to the drawn first seat.
          expect([...match.order].sort((a, b) => a - b)).toEqual(answers.map((_, seat) => seat));
          expect(match.order.map((_, index) => match.order[(index + 1) % count])).toEqual(
            match.order.map((seat) => (seat + 1) % count),
          );
        }
      }
    }
  });

  it('draws every card of the mixed packs as often as any other', () => {
    const themes = ['animals', 'objects', 'jobs'] as const;
    const deck = mixForeheadDecks(themes);
    const drawn = new Map<string, number>();
    const answersOf = new Map<string, number>();
    const rounds = 1200;
    for (let round = 0; round < rounds; round += 1) {
      const match = deal(deck, 4, `mix:${round}`)!;
      for (const id of new Set(match.players.flatMap((player) => player.candidateIds))) {
        drawn.set(id, (drawn.get(id) ?? 0) + 1);
      }
      for (const { answerId } of match.players) {
        const pack = answerId.slice(0, 1);
        answersOf.set(pack, (answersOf.get(pack) ?? 0) + 1);
      }
    }
    // 27 of 108 cards a deal: each card in a quarter of them, each pack behind a third of the seats.
    expect(drawn.size).toBe(108);
    for (const count of drawn.values()) expect(Math.abs(count / rounds - 0.25)).toBeLessThan(0.06);
    expect([...answersOf.keys()].sort()).toEqual(['A', 'I', 'J']);
    for (const count of answersOf.values()) {
      expect(Math.abs(count / (rounds * 4) - 1 / 3)).toBeLessThan(0.03);
    }
  });

  it('opens the first turn at its question, with nothing asked, guessed or crossed out yet', () => {
    for (let round = 0; round < 20; round += 1) {
      const match = deal(getForeheadDeck('animals'), 5, `first:${round}`)!;
      expect(match).toMatchObject({ cursor: 0, lap: 1, turnSequence: 1, step: 'ask' });
      expect(
        match.players.map(({ askCount, solvedLap, isRemoved, wrongIds, excludedIds }) => ({
          askCount,
          solvedLap,
          isRemoved,
          wrongIds,
          excludedIds,
        })),
      ).toEqual(
        match.players.map(() => ({
          askCount: 0,
          solvedLap: null,
          isRemoved: false,
          wrongIds: [],
          excludedIds: [],
        })),
      );
    }
  });

  it('spreads the first seat and the answer position over every value', () => {
    const firstSeats = new Set<number>();
    const positions = new Set<number>();
    for (let round = 0; round < 400; round += 1) {
      const match = deal(getForeheadDeck('animals'), 4, `spread:${round}`)!;
      firstSeats.add(match.order[0]!);
      positions.add(match.players[2]!.candidateIds.indexOf(match.players[2]!.answerId));
    }
    expect(firstSeats.size).toBe(4);
    expect(positions.size).toBe(FOREHEAD_CANDIDATE_COUNT);
  });

  it('repeats for the same random sequence and orders two hands independently', () => {
    const deck = getForeheadDeck('objects');
    expect(deal(deck, 3, 'same')).toEqual(deal(deck, 3, 'same'));
    const [first, second] = deal(deck, 3, 'same')!.players;
    const shared = first!.candidateIds.filter((id) => second!.candidateIds.includes(id));
    expect(second!.candidateIds.filter((id) => shared.includes(id))).not.toEqual(shared);
  });

  it('refuses a pack that is empty, too small or repeats a card, without a half dealt game', () => {
    const deck = getForeheadDeck('animals');
    expect(deal([], 2)).toBeNull();
    expect(deal(deck.slice(0, 2 + FOREHEAD_DISTRACTOR_COUNT - 1), 2)).toBeNull();
    expect(deal(deck.slice(0, 2 + FOREHEAD_DISTRACTOR_COUNT), 2)).not.toBeNull();
    expect(deal([...deck, deck[0]!], 2)).toBeNull();

    const table = createTable({ config: { numberOfPlayers: 2 } });
    const before = table.state;
    expect(
      startForeheadGame(
        before,
        { gameSequence: 0, expectedThemes: before.config.themes },
        table.session.context('host'),
        deck.slice(0, 24),
      ),
    ).toEqual({ kind: 'reject', reason: FOREHEAD_REASONS.deck });
    expect(table.state).toBe(before);
  });

  it('draws a game from the secure source, never from the seed of its command', () => {
    const table = createTable();
    const context = table.session.context('host');
    const begin = { gameSequence: 0, expectedThemes: table.state.config.themes };
    const first = startForeheadGame(table.state, begin, context);
    expect(first.kind).toBe('commit');
    // The same context again: a deal that followed the seed would repeat.
    expect(startForeheadGame(table.state, begin, context)).not.toEqual(first);
  });

  it('deals from the room’s packs and only once per game', () => {
    const packsOf = (themes: readonly ForeheadTheme[]) => {
      const { match } = startTable({ config: { numberOfPlayers: 8, themes } });
      const ids = match.players.flatMap((player) => player.candidateIds);
      return [...new Set(ids.map((id) => id.slice(0, 1)))].sort();
    };
    expect(packsOf(['jobs'])).toEqual(['J']);
    expect(packsOf(['animals', 'jobs'])).toEqual(['A', 'J']);
    expect(packsOf(['animals', 'objects', 'jobs'])).toEqual(['A', 'I', 'J']);

    const table = startTable({ config: { numberOfPlayers: 2, themes: ['objects', 'jobs'] } });
    const hands = table.match.players.map(({ answerId, candidateIds }) => [answerId, candidateIds]);
    // Neither a wrong guess nor a crossed-out card moves, swaps or replaces a card.
    table.turn({ asked: true, guess: 'wrong' });
    table.marks(0, table.distractorsOf(0).slice(0, 5));
    table.turn({ asked: false, guess: 'none' });
    table.turn({ asked: false, guess: 'wrong' });
    table.marks(0, []);
    expect(
      table.match.players.map(({ answerId, candidateIds }) => [answerId, candidateIds]),
    ).toEqual(hands);
  });
});
