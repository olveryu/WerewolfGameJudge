/** Acceptance B2: a malformed state or view is refused instead of repaired. */

import { describe, expect, it } from 'vitest';

import { projectForeheadStateForUser } from '../domain/visibility';
import { FOREHEAD_VIEW_CODEC } from '../state/codec';
import { parseForeheadState } from '../state/parseState';
import type { ForeheadMatch, ForeheadResult, ForeheadState } from '../state/types';
import { createTable, startTable } from './table';

const clone = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

function withMatch(state: ForeheadState, change: (match: ForeheadMatch) => ForeheadMatch): unknown {
  if (state.phase.kind !== 'playing') throw new Error('Not playing');
  return clone({ ...state, phase: { kind: 'playing', match: change(state.phase.match) } });
}

function withResult(
  state: ForeheadState,
  change: (result: ForeheadResult) => ForeheadResult,
): unknown {
  if (state.phase.kind !== 'ended') throw new Error('Not ended');
  return clone({ ...state, phase: { kind: 'ended', result: change(state.phase.result) } });
}

const patchPlayer =
  (seat: number, patch: (player: ForeheadMatch['players'][number]) => object) =>
  (match: ForeheadMatch): ForeheadMatch => ({
    ...match,
    players: match.players.map((player) =>
      player.seat === seat ? { ...player, ...patch(player) } : player,
    ),
  });

describe('Forehead state parser', () => {
  it('restores each phase unchanged', () => {
    const lobby = createTable();
    expect(parseForeheadState(clone(lobby.state))).toEqual(lobby.state);
    const playing = startTable();
    playing.miss();
    expect(parseForeheadState(clone(playing.state))).toEqual(playing.state);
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
    const table = startTable();
    table.passTo(1);
    table.miss();
    const { state } = table;
    const broken: Record<string, (match: ForeheadMatch) => ForeheadMatch> = {
      'own answer as wrong': patchPlayer(1, (player) => ({ wrongIds: [player.answerId] })),
      'repeated wrong card': patchPlayer(1, (player) => ({
        wrongIds: [...player.wrongIds, ...player.wrongIds],
      })),
      'wrong card outside the hand': patchPlayer(1, () => ({ wrongIds: ['J01'] })),
      'unknown card': patchPlayer(1, (player) => ({
        candidateIds: player.candidateIds.map((id, index) => (index === 0 ? 'A99' : id)),
      })),
      'answer outside the hand': patchPlayer(1, (player) => ({
        candidateIds: player.candidateIds.map((id) =>
          id === player.answerId ? player.candidateIds.find((other) => other !== id)! : id,
        ),
      })),
      'shared answer': (match) =>
        patchPlayer(1, () => ({
          answerId: match.players[0]!.answerId,
          candidateIds: match.players[0]!.candidateIds,
        }))(match),
      'missing card': patchPlayer(1, (player) => ({
        candidateIds: player.candidateIds.slice(1),
      })),
      'another account on the seat': patchPlayer(1, () => ({ userId: 'someone' })),
      'removed but still seated': patchPlayer(1, () => ({ isRemoved: true })),
      'solved after surrender': patchPlayer(1, () => ({ hasSurrendered: true, solvedLap: 1 })),
      'solved in a later lap': patchPlayer(1, () => ({ solvedLap: 99 })),
      'negative questions': patchPlayer(1, () => ({ askCount: -1 })),
      'inactive acting seat': (match) =>
        patchPlayer(match.order[match.cursor]!, () => ({ hasSurrendered: true }))(match),
      'an acting seat that was never charged for its turn': (match) =>
        patchPlayer(match.order[match.cursor]!, (player) => ({ askCount: player.askCount - 1 }))(
          match,
        ),
      'a waiting seat charged for a turn it has not had': (match) =>
        patchPlayer(match.order[(match.cursor + 1) % 4]!, (player) => ({
          askCount: player.askCount + 1,
        }))(match),
      'a seat out of the game with more turns than laps': (match) =>
        patchPlayer(match.order[(match.cursor + 1) % 4]!, (player) => ({
          askCount: player.askCount + 1,
          hasSurrendered: true,
        }))(match),
      'a question flag of the old rules': (match) => ({ ...match, hasAsked: true }),
      'cursor outside the ring': (match) => ({ ...match, cursor: 4 }),
      'shuffled ring': (match) => ({ ...match, order: [0, 2, 1, 3] }),
      'repeated ring seat': (match) => ({ ...match, order: [0, 1, 1, 3] }),
      'lap zero': (match) => ({ ...match, lap: 0 }),
      'another pack': (match) => ({ ...match, themes: ['jobs'] }),
      'one pack more than the room chose': (match) => ({ ...match, themes: ['animals', 'jobs'] }),
      'no pack': (match) => ({ ...match, themes: [] }),
      'missing seat': (match) => ({ ...match, players: match.players.slice(0, 3) }),
    };
    expect(() => parseForeheadState(withMatch(state, (match) => match))).not.toThrow();
    for (const [name, change] of Object.entries(broken)) {
      expect(() => parseForeheadState(withMatch(state, change)), name).toThrow();
    }
  });

  it('rejects a turn ring that replaces a frozen seat after both players have acted', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.pass();
    const { state } = table;
    expect(() =>
      parseForeheadState(withMatch(state, (match) => ({ ...match, order: [1, 0] }))),
    ).not.toThrow();
    expect(() =>
      parseForeheadState(withMatch(state, (match) => ({ ...match, order: [2, 0] }))),
    ).toThrow('turn ring');
  });

  it('refuses a result without a solver, with a wrong rank or an unfinished seat', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.miss();
    table.solve();
    table.solve();
    const { state } = table;
    expect(() => parseForeheadState(withResult(state, (result) => result))).not.toThrow();
    const patchRows =
      (patch: object) =>
      (result: ForeheadResult): ForeheadResult => ({
        ...result,
        rows: result.rows.map((row) => ({ ...row, ...patch })),
      });
    for (const patch of [
      { rank: 0 },
      { rank: 1 },
      { rank: null },
      { solvedLap: null, rank: null, hasSurrendered: true },
      { solvedLap: null, rank: null },
      { cardId: 'A01' },
      { askCount: 9 },
    ]) {
      expect(() => parseForeheadState(withResult(state, patchRows(patch)))).toThrow();
    }
    expect(() =>
      parseForeheadState(withResult(state, (result) => ({ ...result, themes: ['jobs'] }))),
    ).toThrow();
    expect(() => parseForeheadState({ ...state, xpSettled: false })).toThrow();
  });
});

describe('Forehead view parser', () => {
  it('refuses an authoritative state, extra fields and a panel that contradicts the board', () => {
    const table = startTable();
    table.passTo(1);
    table.miss();
    const view = projectForeheadStateForUser(table.state, 'u1');
    expect(FOREHEAD_VIEW_CODEC.parse(clone(view))).toEqual(clone(view));
    expect(() => FOREHEAD_VIEW_CODEC.parse(clone(table.state))).toThrow();
    if (view.phase.kind !== 'playing' || view.phase.self.kind !== 'active') {
      throw new Error('Not a guessing view');
    }
    const { phase } = view;
    const { self } = phase;
    if (self.kind !== 'active') throw new Error('Not a guessing view');
    for (const broken of [
      { ...self, answerId: self.candidateIds[0] },
      { ...self, wrongIds: ['A99'] },
      { ...self, wrongIds: [self.others[0]!.cardId] },
      { ...self, others: [{ seat: 1, cardId: self.others[0]!.cardId }] },
      { ...self, others: [{ seat: 7, cardId: self.others[0]!.cardId }] },
      { ...self, others: [{ seat: 0, cardId: self.candidateIds[0]! }] },
      { ...self, candidateIds: self.candidateIds.slice(1) },
    ]) {
      expect(() =>
        FOREHEAD_VIEW_CODEC.parse(clone({ ...view, phase: { ...phase, self: broken } })),
      ).toThrow();
    }
  });
});
