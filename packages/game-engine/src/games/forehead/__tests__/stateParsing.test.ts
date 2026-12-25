/** Acceptance B2: a malformed state or view is refused instead of repaired. */

import { describe, expect, it } from 'vitest';

import { projectForeheadStateForUser } from '../domain/visibility';
import { FOREHEAD_VIEW_CODEC } from '../state/codec';
import { parseForeheadState } from '../state/parseState';
import type { ForeheadMatch, ForeheadPlayer, ForeheadResult, ForeheadState } from '../state/types';
import type { ForeheadSeatPanel } from '../state/view';
import { createTable, endedResult, playingMatch, startTable, startTableAt, viewFor } from './table';

const clone = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/** A record without one of its fields, as an earlier shape or a cut-off write would leave it. */
const without = (value: object, key: string): object =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));

/**
 * What a refusal names: the broken rule of the game, or — for a shape no rule is even asked
 * about — the field that stands in the way.
 */
type Refusal = { readonly rule: string } | { readonly field: string };

const messageOf = (refusal: Refusal, subject: string) =>
  'rule' in refusal ? `Invalid ${subject} state: ${refusal.rule}` : `"${refusal.field}"`;

type Broken<T> = Readonly<Record<string, readonly [Refusal, (value: T) => object]>>;

function withMatch(state: ForeheadState, change: (match: ForeheadMatch) => object): unknown {
  return clone({ ...state, phase: { kind: 'playing', match: change(playingMatch(state)) } });
}

function withResult(state: ForeheadState, change: (result: ForeheadResult) => object): unknown {
  return clone({ ...state, phase: { kind: 'ended', result: change(endedResult(state)) } });
}

const patchPlayer =
  (seat: number, patch: (player: ForeheadPlayer) => object) =>
  (match: ForeheadMatch): object => ({
    ...match,
    players: match.players.map((player) =>
      player.seat === seat ? { ...player, ...patch(player) } : player,
    ),
  });

const patchRows =
  (patch: object, seat?: number) =>
  (result: ForeheadResult): object => ({
    ...result,
    rows: result.rows.map((row) =>
      seat === undefined || row.seat === seat ? { ...row, ...patch } : row,
    ),
  });

function expectMatchesRefused(state: ForeheadState, broken: Broken<ForeheadMatch>): void {
  expect(() => parseForeheadState(withMatch(state, (match) => match))).not.toThrow();
  for (const [name, [refusal, change]] of Object.entries(broken)) {
    expect(() => parseForeheadState(withMatch(state, change)), name).toThrow(
      messageOf(refusal, 'Forehead'),
    );
  }
}

describe('Forehead state parser', () => {
  it('restores each phase unchanged, at either step of a turn', () => {
    const lobby = createTable();
    expect(parseForeheadState(clone(lobby.state))).toEqual(lobby.state);
    const playing = startTableAt(1);
    playing.marks(2, playing.distractorsOf(2).slice(0, 3));
    expect(parseForeheadState(clone(playing.state))).toEqual(playing.state);
    playing.ask(true);
    expect(playing.match.step).toBe('guess');
    expect(parseForeheadState(clone(playing.state))).toEqual(playing.state);
    playing.miss();
    expect(parseForeheadState(clone(playing.state))).toEqual(playing.state);
    const ended = startTable({ config: { numberOfPlayers: 2 } });
    ended.turn({ asked: true, guess: 'right' });
    ended.turn({ asked: false, guess: 'right' });
    expect(parseForeheadState(clone(ended.state))).toEqual(ended.state);
  });

  it('refuses another game, a leftover field and a lobby that still holds a deal', () => {
    const table = startTable();
    const { state } = table;
    expect(() => parseForeheadState({ ...state, gameType: 'spotmatch' })).toThrow();
    expect(() => parseForeheadState({ ...state, legacyRound: 1 })).toThrow();
    const { match } = table;
    expect(() =>
      parseForeheadState({
        ...state,
        phase: { kind: 'lobby', endedWithoutSolver: false, match },
      }),
    ).toThrow();
    expect(() => parseForeheadState({ ...state, phase: { kind: 'playing' } })).toThrow();
  });

  it('refuses a choice of packs that is empty, repeated, unordered, unknown or in the old shape', () => {
    const { state } = createTable();
    const withPacks = (themes: unknown) =>
      clone({ ...state, config: { numberOfPlayers: 4, themes } });
    expect(() => parseForeheadState(withPacks(['animals', 'jobs']))).not.toThrow();
    for (const themes of [
      [],
      ['animals', 'animals'],
      ['jobs', 'animals'],
      ['animals', 'movies'],
      'animals',
      null,
    ]) {
      expect(() => parseForeheadState(withPacks(themes)), JSON.stringify(themes)).toThrow();
    }
    expect(() =>
      parseForeheadState({ ...state, config: { numberOfPlayers: 4, theme: 'animals' } }),
    ).toThrow();
  });

  it('refuses every broken deal and turn', () => {
    const table = startTableAt(0);
    table.turn({ asked: true, guess: 'wrong' });
    table.turn({ asked: true, guess: 'none' });
    // Seat 2 is acting; seat 3 has not had a turn and holds an untouched hand.
    const distractorOf = (player: ForeheadPlayer) =>
      player.candidateIds.find((cardId) => cardId !== player.answerId)!;
    expectMatchesRefused(table.state, {
      'own answer as wrong': [
        { rule: 'marked cards' },
        patchPlayer(0, (player) => ({ wrongIds: [player.answerId] })),
      ],
      'repeated wrong card': [
        { rule: 'marked cards' },
        patchPlayer(0, (player) => ({ wrongIds: [...player.wrongIds, ...player.wrongIds] })),
      ],
      'wrong card outside the hand': [
        { rule: 'marked cards' },
        patchPlayer(0, () => ({ wrongIds: ['J01'] })),
      ],
      'unknown card': [
        { rule: 'shared distractors' },
        patchPlayer(3, (player) => ({
          candidateIds: player.candidateIds.map((id) => (id === distractorOf(player) ? 'A99' : id)),
        })),
      ],
      'answer outside the hand': [
        { rule: 'candidate cards' },
        patchPlayer(3, (player) => ({
          candidateIds: player.candidateIds.map((id) =>
            id === player.answerId ? distractorOf(player) : id,
          ),
        })),
      ],
      'shared answer': [
        { rule: 'unique answers' },
        (match) =>
          patchPlayer(1, () => ({
            answerId: match.players[0]!.answerId,
            candidateIds: match.players[0]!.candidateIds,
          }))(match),
      ],
      'missing card': [
        { field: 'candidateIds' },
        patchPlayer(1, (player) => ({ candidateIds: player.candidateIds.slice(1) })),
      ],
      'another account on the seat': [
        { rule: 'participant keeps the seat' },
        patchPlayer(1, () => ({ userId: 'someone' })),
      ],
      'removed but still seated': [
        { rule: 'removed seat stays empty' },
        patchPlayer(1, () => ({ isRemoved: true })),
      ],
      'solved in a later lap': [{ rule: 'solved lap' }, patchPlayer(1, () => ({ solvedLap: 99 }))],
      'solved before its first turn': [
        { rule: 'solved lap' },
        patchPlayer(3, () => ({ solvedLap: 1 })),
      ],
      'more laps than turns': [{ rule: 'lap' }, (match) => ({ ...match, lap: 9 })],
      'negative questions': [{ field: 'askCount' }, patchPlayer(1, () => ({ askCount: -1 }))],
      'an acting seat that has already solved': [
        { rule: 'acting seat' },
        patchPlayer(2, () => ({ solvedLap: 1 })),
      ],
      'cursor outside the ring': [{ rule: 'cursor' }, (match) => ({ ...match, cursor: 4 })],
      'shuffled ring': [{ rule: 'turn ring' }, (match) => ({ ...match, order: [0, 2, 1, 3] })],
      'repeated ring seat': [{ rule: 'turn ring' }, (match) => ({ ...match, order: [0, 1, 1, 3] })],
      'lap zero': [{ field: 'lap' }, (match) => ({ ...match, lap: 0 })],
      'another pack': [{ rule: 'frozen themes' }, (match) => ({ ...match, themes: ['jobs'] })],
      'one pack more than the room chose': [
        { rule: 'frozen themes' },
        (match) => ({ ...match, themes: ['animals', 'jobs'] }),
      ],
      'no pack': [{ field: 'themes' }, (match) => ({ ...match, themes: [] })],
      'missing seat': [
        { rule: 'frozen seats' },
        (match) => ({ ...match, players: match.players.slice(0, 3) }),
      ],
    });
  });

  it('refuses the shapes of the earlier rules and a turn or a seat missing its new fields', () => {
    const { state } = startTable();
    expectMatchesRefused(state, {
      'a surrender flag': [
        { field: 'hasSurrendered' },
        patchPlayer(1, () => ({ hasSurrendered: false })),
      ],
      'a question flag on the turn': [
        { field: 'hasAsked' },
        (match) => ({ ...match, hasAsked: true }),
      ],
      'a turn without its step': [{ field: 'step' }, (match) => without(match, 'step')],
      'a step no turn has': [{ field: 'step' }, (match) => ({ ...match, step: 'done' })],
      'a seat without its crossed-out cards': [
        { field: 'excludedIds' },
        (match) => ({
          ...match,
          players: match.players.map((player) => without(player, 'excludedIds')),
        }),
      ],
      'crossed-out cards that are not card ids': [
        { field: 'excludedIds' },
        patchPlayer(1, () => ({ excludedIds: [7] })),
      ],
    });
  });

  it('refuses more questions than a seat had turns to ask them in', () => {
    const table = startTableAt(0);
    for (let turn = 0; turn < 5; turn += 1) table.turn({ asked: true, guess: 'none' });
    // Lap 2: seat 0 asked twice; seat 1 asked once and now faces its second question; seats 2 and
    // 3 asked in their one turn each.
    expect(table.match).toMatchObject({ lap: 2, step: 'ask' });
    expect(table.currentSeat).toBe(1);
    expect(table.match.players.map((player) => player.askCount)).toEqual([2, 1, 1, 1]);
    const { state } = table;
    expectMatchesRefused(state, {
      'a question in the turn whose question is not settled yet': [
        { rule: 'one question a turn' },
        patchPlayer(1, () => ({ askCount: 2 })),
      ],
      'two questions in the acting seat’s one turn': [
        { rule: 'one question a turn' },
        (match) => ({ ...patchPlayer(1, () => ({ askCount: 3 }))(match), step: 'guess' }),
      ],
      'a question in a lap that has not reached the seat': [
        { rule: 'one question a turn' },
        patchPlayer(2, () => ({ askCount: 2 })),
      ],
      'more questions than laps': [
        { rule: 'one question a turn' },
        patchPlayer(0, () => ({ askCount: 3 })),
      ],
      'a question after the lap the seat solved in': [
        { rule: 'questions of a solved seat' },
        patchPlayer(0, () => ({ solvedLap: 1, askCount: 2 })),
      ],
    });
    // Each of these is exactly as far as the rule goes.
    const allowed: Record<string, (match: ForeheadMatch) => object> = {
      'the acting seat’s question, once it is settled': (match) => ({
        ...patchPlayer(1, () => ({ askCount: 2 }))(match),
        step: 'guess',
      }),
      'a turn in which the seat asked nothing': patchPlayer(0, () => ({ askCount: 0 })),
      'a question in every lap up to the one it solved in': patchPlayer(0, () => ({
        solvedLap: 2,
        askCount: 2,
      })),
      'a solve without a question': patchPlayer(0, () => ({ solvedLap: 1, askCount: 0 })),
    };
    for (const [name, change] of Object.entries(allowed)) {
      expect(() => parseForeheadState(withMatch(state, change)), name).not.toThrow();
    }
  });

  it('refuses crossed-out cards that repeat, are locked already or lie outside the seat’s panel', () => {
    // The host plays and controls the test seat 2, whose panel is the shielded one.
    const table = startTableAt(1, { config: { numberOfPlayers: 3 }, humans: 2 });
    table.turn({ asked: false, guess: 'wrong' });
    const [host, human, bot] = table.match.players;
    const [crossed] = table.distractorsOf(1).filter((cardId) => !human!.wrongIds.includes(cardId));
    table.marks(1, [crossed!]);
    const { state } = table;
    expectMatchesRefused(state, {
      'a card crossed out twice': [
        { rule: 'marked cards' },
        patchPlayer(1, () => ({ excludedIds: [crossed, crossed] })),
      ],
      'a card both crossed out and guessed wrong': [
        { rule: 'marked cards' },
        patchPlayer(1, (player) => ({ excludedIds: [crossed, ...player.wrongIds] })),
      ],
      'another seat’s card': [
        { rule: 'marked cards' },
        patchPlayer(1, () => ({ excludedIds: [host!.answerId] })),
      ],
      'a card of a pack that is not in play': [
        { rule: 'marked cards' },
        patchPlayer(1, () => ({ excludedIds: ['J01'] })),
      ],
      'a card outside the shielded panel of a test seat': [
        { rule: 'marked cards' },
        patchPlayer(2, () => ({ excludedIds: [human!.answerId] })),
      ],
      'the test seat’s card in the hand of the host who controls it': [
        { rule: 'marked cards' },
        patchPlayer(0, () => ({ excludedIds: [bot!.answerId] })),
      ],
      'the own card of a seat that has solved': [
        { rule: 'solved card is not crossed out' },
        patchPlayer(1, (player) => ({ solvedLap: 1, excludedIds: [player.answerId] })),
      ],
    });
    const allowed: Record<string, (match: ForeheadMatch) => object> = {
      // Before it solves, a seat's own card is one more card it may cross out.
      'the own card of a seat still guessing': patchPlayer(1, (player) => ({
        excludedIds: [player.answerId],
      })),
      'the host’s card in the shielded panel of the test seat': patchPlayer(2, () => ({
        excludedIds: [host!.answerId, bot!.answerId],
      })),
    };
    for (const [name, change] of Object.entries(allowed)) {
      expect(() => parseForeheadState(withMatch(state, change)), name).not.toThrow();
    }
  });

  it('rejects a turn ring that replaces a frozen seat after both players have acted', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.turn({ asked: false, guess: 'none' });
    const { state } = table;
    expect(() =>
      parseForeheadState(withMatch(state, (match) => ({ ...match, order: [1, 0] }))),
    ).not.toThrow();
    expect(() =>
      parseForeheadState(withMatch(state, (match) => ({ ...match, order: [2, 0] }))),
    ).toThrow('turn ring');
  });

  it('refuses a result without a solver, with a wrong rank, an unfinished seat or an old field', () => {
    const table = startTableAt(0, { config: { numberOfPlayers: 2 } });
    table.turn({ asked: true, guess: 'wrong' });
    table.turn({ asked: true, guess: 'right' });
    table.turn({ asked: true, guess: 'right' });
    const { state } = table;
    expect(endedResult(state).rows.map((row) => [row.askCount, row.solvedLap, row.rank])).toEqual([
      [2, 2, 2],
      [1, 1, 1],
    ]);
    expect(() => parseForeheadState(withResult(state, (result) => result))).not.toThrow();
    const broken: Broken<ForeheadResult> = {
      'rank zero': [{ field: 'rank' }, patchRows({ rank: 0 })],
      'everyone first': [{ rule: 'result ranks' }, patchRows({ rank: 1 })],
      'nobody ranked': [{ rule: 'result ranks' }, patchRows({ rank: null })],
      'nobody solved': [
        { rule: 'result has a solver' },
        patchRows({ solvedLap: null, rank: null }),
      ],
      'a seat still guessing': [
        { rule: 'result ranks' },
        patchRows({ solvedLap: null, rank: null }, 0),
      ],
      'one card for two seats': [{ rule: 'result cards' }, patchRows({ cardId: 'A01' })],
      'more questions than laps to the solve': [
        { rule: 'questions of a solved seat' },
        patchRows({ askCount: 3 }, 0),
      ],
      'a surrender flag of the earlier rules': [
        { field: 'hasSurrendered' },
        patchRows({ hasSurrendered: false }),
      ],
      // The review keeps no record of what a seat crossed out.
      'crossed-out cards': [{ field: 'excludedIds' }, patchRows({ excludedIds: [] })],
      'another pack': [{ rule: 'result themes' }, (result) => ({ ...result, themes: ['jobs'] })],
    };
    for (const [name, [refusal, change]] of Object.entries(broken)) {
      expect(() => parseForeheadState(withResult(state, change)), name).toThrow(
        messageOf(refusal, 'Forehead'),
      );
    }
    expect(() => parseForeheadState({ ...state, xpSettled: false })).toThrow(
      'ended settles exactly once',
    );
  });
});

describe('Forehead view parser', () => {
  function playingView(state: ForeheadState, userId: string) {
    const view = projectForeheadStateForUser(state, userId);
    if (view.phase.kind !== 'playing') throw new Error(`Not playing: ${view.phase.kind}`);
    const { phase } = view;
    const panel = (): ForeheadSeatPanel => {
      if (phase.self.kind === 'spectator' || phase.self.kind === 'removed') {
        throw new Error(`No panel: ${phase.self.kind}`);
      }
      return phase.self;
    };
    return {
      phase,
      panel,
      /** The view with one part of its playing phase replaced. */
      with: (part: object) => clone({ ...view, phase: { ...phase, ...part } }),
    };
  }

  function expectViewsRefused(broken: Readonly<Record<string, readonly [Refusal, unknown]>>) {
    for (const [name, [refusal, view]] of Object.entries(broken)) {
      expect(() => FOREHEAD_VIEW_CODEC.parse(view), name).toThrow(
        messageOf(refusal, 'Forehead view'),
      );
    }
  }

  it('restores the view of every kind of viewer unchanged', () => {
    const table = startTable({ humans: 3 });
    table.idleTo(1);
    table.marks(1, table.distractorsOf(1).slice(0, 2));
    table.marks(3, table.distractorsOf(3).slice(0, 2));
    table.turn({ asked: true, guess: 'right' });
    table.remove(2);
    // `viewFor` compares the decoded view with the wire, byte for byte.
    const phases = ['host', 'u1', 'u2', 'outsider'].map((userId) => {
      const { phase } = viewFor(table.state, userId);
      if (phase.kind !== 'playing') throw new Error(`Not playing: ${phase.kind}`);
      return phase;
    });
    expect(phases.map((phase) => phase.self.kind)).toEqual([
      'active',
      'solved',
      'removed',
      'spectator',
    ]);
    expect(phases.map((phase) => phase.controlled.map((panel) => panel.kind))).toEqual([
      ['active'],
      [],
      [],
      [],
    ]);
    table.restart();
    expect(viewFor(table.state, 'u1').phase.kind).toBe('lobby');
  });

  it('refuses an authoritative state, a malformed board and a panel that contradicts the board', () => {
    const table = startTableAt(1);
    table.ask(true);
    const wrong = table.miss();
    const [crossed] = table.distractorsOf(1).filter((cardId) => cardId !== wrong);
    table.marks(1, [crossed!]);
    const view = playingView(table.state, 'u1');
    const self = view.panel();
    const { board } = view.phase;
    expect(() => FOREHEAD_VIEW_CODEC.parse(view.with({}))).not.toThrow();
    expect(() => FOREHEAD_VIEW_CODEC.parse(clone(table.state))).toThrow();
    const withSeat1 = (patch: (seat: object) => object) =>
      view.with({
        board: {
          ...board,
          seats: board.seats.map((seat) => (seat.seat === 1 ? patch(seat) : seat)),
        },
      });
    expectViewsRefused({
      'an answer on a guessing panel': [
        { field: 'answerId' },
        view.with({ self: { ...self, answerId: self.candidateIds[0] } }),
      ],
      'a card short': [
        { field: 'candidateIds' },
        view.with({ self: { ...self, candidateIds: self.candidateIds.slice(1) } }),
      ],
      'a panel without its crossed-out cards': [
        { field: 'excludedIds' },
        view.with({ self: without(self, 'excludedIds') }),
      ],
      'the surrendered panel of the earlier rules': [
        { field: 'kind' },
        view.with({ self: { kind: 'surrendered', seat: 1, others: self.others } }),
      ],
      'a board without the step of the turn': [
        { field: 'step' },
        view.with({ board: without(board, 'step') }),
      ],
      'a step no turn has': [{ field: 'step' }, view.with({ board: { ...board, step: 'done' } })],
      'a seat without its count of cards put aside': [
        { field: 'ruledOutCount' },
        withSeat1((seat) => without(seat, 'ruledOutCount')),
      ],
      'a negative count of cards put aside': [
        { field: 'ruledOutCount' },
        withSeat1((seat) => ({ ...seat, ruledOutCount: -1 })),
      ],
      'the surrendered status of the earlier rules': [
        { field: 'status' },
        withSeat1((seat) => ({ ...seat, status: 'surrendered' })),
      ],
      // Which cards a seat put aside is never public.
      'crossed-out cards on the board': [
        { field: 'excludedIds' },
        withSeat1((seat) => ({ ...seat, excludedIds: [crossed] })),
      ],
      'an unknown wrong card': [
        { rule: 'panel marked cards' },
        view.with({ self: { ...self, wrongIds: ['A99'] } }),
      ],
      'someone else’s card as wrong': [
        { rule: 'panel marked cards' },
        view.with({ self: { ...self, wrongIds: [self.others[0]!.cardId] } }),
      ],
      'an unknown crossed-out card': [
        { rule: 'panel marked cards' },
        view.with({ self: { ...self, excludedIds: ['A99'] } }),
      ],
      'a card both wrong and crossed out': [
        { rule: 'panel marked cards' },
        view.with({ self: { ...self, excludedIds: [wrong] } }),
      ],
      'a card crossed out twice': [
        { rule: 'panel marked cards' },
        view.with({ self: { ...self, wrongIds: [], excludedIds: [crossed, crossed] } }),
      ],
      'fewer marked cards than the board counts': [
        { rule: 'panel marked count' },
        view.with({ self: { ...self, excludedIds: [] } }),
      ],
      'more marked cards than the board counts': [
        { rule: 'panel marked count' },
        withSeat1((seat) => ({ ...seat, ruledOutCount: 1 })),
      ],
      'the viewer among the others': [
        { rule: 'panel others' },
        view.with({ self: { ...self, others: [{ seat: 1, cardId: self.others[0]!.cardId }] } }),
      ],
      'a seat outside the game among the others': [
        { rule: 'panel others' },
        view.with({ self: { ...self, others: [{ seat: 7, cardId: self.others[0]!.cardId }] } }),
      ],
      'someone else’s card among the viewer’s own': [
        { rule: 'panel cards' },
        view.with({ self: { ...self, others: [{ seat: 0, cardId: self.candidateIds[0]! }] } }),
      ],
    });
  });

  it('refuses a solved panel that still marks its own card, and holds a controlled panel to the same rules', () => {
    const table = startTableAt(1, { humans: 3 });
    const [crossed] = table.distractorsOf(1);
    table.marks(1, [crossed!]);
    table.marks(3, table.distractorsOf(3).slice(0, 2));
    table.turn({ asked: false, guess: 'right' });
    const solver = playingView(table.state, 'u1');
    const solved = solver.panel();
    if (solved.kind !== 'solved') throw new Error(`Not solved: ${solved.kind}`);
    const host = playingView(table.state, 'host');
    const [controlled] = host.phase.controlled;
    expect(controlled).toMatchObject({ kind: 'active', seat: 3 });
    expectViewsRefused({
      'a solved panel without its card': [
        { field: 'cardId' },
        solver.with({ self: without(solved, 'cardId') }),
      ],
      'the own card crossed out': [
        { rule: 'panel own card' },
        solver.with({ self: { ...solved, excludedIds: [solved.cardId] } }),
      ],
      'the own card as a wrong guess': [
        { rule: 'panel own card' },
        solver.with({ self: { ...solved, wrongIds: [solved.cardId], excludedIds: [] } }),
      ],
      'a controlled panel without its crossed-out cards': [
        { field: 'excludedIds' },
        host.with({ controlled: [without(controlled!, 'excludedIds')] }),
      ],
      'a controlled panel that contradicts the board': [
        { rule: 'panel marked count' },
        host.with({ controlled: [{ ...controlled, excludedIds: [] }] }),
      ],
      'a surrendered controlled panel': [
        { field: 'kind' },
        host.with({ controlled: [{ kind: 'surrendered', seat: 3, others: [] }] }),
      ],
    });
  });
});
