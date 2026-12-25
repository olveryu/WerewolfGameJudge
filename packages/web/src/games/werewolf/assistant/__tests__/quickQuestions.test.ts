/**
 * quickQuestions.test - Unit tests for generateQuickQuestions
 *
 * Verifies the pure function that generates 6 contextual quick questions from the viewer's own
 * view model, with role questions for the role the viewer is shown.
 */

import {
  type GameState,
  getWerewolfViewModel,
  type Player,
} from '@game-judge/game-engine/games/werewolf/public';

import { buildWerewolfTestState } from '@/test-utils/werewolfState';

import { generateQuickQuestions, getWerewolfRoleQuestions } from '../quickQuestions';

/** The projection requires an occupant for every seat with game data. */
function makeState(overrides: Partial<GameState> = {}): GameState {
  const players = overrides.players ?? {};
  const roster: GameState['roster'] = Object.fromEntries(
    Object.keys(players).map((key) => {
      const seat = Number(key);
      return [seat, { seat, userId: `user-${seat}`, profile: { displayName: '玩家' } }];
    }),
  );
  return buildWerewolfTestState({ templateRoles: [], ...overrides, players, roster });
}

function makePlayer(seat: number, role: Player['role']): Player {
  return { seat, role };
}

function questionsAt(state: GameState, seat: number | null): string[] {
  const questions = generateQuickQuestions(getWerewolfViewModel(state, { seat, isHost: false }));
  expect(new Set(questions.map(({ id }) => id)).size).toBe(questions.length);
  return questions.map(({ text }) => text);
}

describe('generateQuickQuestions', () => {
  it('returns exactly 6 general questions for a viewer without a seat or board', () => {
    const qs = questionsAt(makeState(), null);
    expect(qs).toHaveLength(6);
    qs.forEach((q) => expect(q.length).toBeGreaterThan(0));
  });

  it('includes "本局角色技能介绍？" when templateRoles present', () => {
    const state = makeState({ templateRoles: ['wolf', 'seer', 'villager'] });
    const qs = questionsAt(state, null);
    expect(qs).toContain('本局角色技能介绍？');
    expect(qs).toHaveLength(6);
  });

  it('includes two questions about the viewer’s own role', () => {
    const state = makeState({
      templateRoles: ['wolf', 'seer'],
      players: { 1: makePlayer(1, 'wolf') },
    });
    const wolfQuestions = getWerewolfRoleQuestions('wolf');

    // Run multiple times to account for randomness
    for (let i = 0; i < 20; i++) {
      const qs = questionsAt(state, 1);
      expect(qs).toHaveLength(6);
      expect(qs).toContain('本局角色技能介绍？');
      expect(qs.filter((q) => wolfQuestions.includes(q))).toHaveLength(2);
    }
  });

  it('returns 6 unique questions (no duplicates)', () => {
    const state = makeState({
      templateRoles: ['wolf', 'seer'],
      players: { 2: makePlayer(2, 'seer') },
    });

    const qs = questionsAt(state, 2);
    expect(qs).toHaveLength(6);
    expect(new Set(qs).size).toBe(6);
  });

  it.each(['drunkSeer', 'mirrorSeer'] as const)(
    'a %s viewer gets seer questions and none naming the real role',
    (roleId) => {
      const state = makeState({
        templateRoles: ['wolf', roleId, 'villager'],
        players: { 0: makePlayer(0, roleId) },
      });
      const seerQuestions = getWerewolfRoleQuestions('seer');
      for (let i = 0; i < 20; i++) {
        const qs = questionsAt(state, 0);
        expect(qs.filter((q) => seerQuestions.includes(q))).toHaveLength(2);
        expect(qs.join('')).not.toMatch(/酒鬼|灯影/);
      }
    },
  );

  it('handles empty templateRoles with player role', () => {
    const state = makeState({ players: { 0: makePlayer(0, 'witch') } });

    const qs = questionsAt(state, 0);
    expect(qs).toHaveLength(6);
    expect(qs).not.toContain('本局角色技能介绍？');
  });
});
