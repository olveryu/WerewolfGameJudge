/** Forehead Worker boundary tests: strict create-config, public-command and effect schemas. */

import {
  DEFAULT_FOREHEAD_CONFIG,
  getForeheadDeck,
} from '@game-judge/game-engine/games/forehead/public';
import { describe, expect, it } from 'vitest';

import { foreheadEffectSchema } from '../effects';
import { foreheadWorkerModule } from '../module';
import { foreheadCreateConfigSchema, foreheadPublicCommandSchema } from '../schemas';

describe('Forehead create config schema', () => {
  it('accepts two to eight seats and one or several of the three packs', () => {
    for (const config of [
      DEFAULT_FOREHEAD_CONFIG,
      { numberOfPlayers: 2, themes: ['objects'] },
      { numberOfPlayers: 5, themes: ['animals', 'jobs'] },
      { numberOfPlayers: 8, themes: ['animals', 'objects', 'jobs'] },
    ]) {
      expect(foreheadCreateConfigSchema.parse(config)).toEqual(config);
    }
  });

  it('rejects other sizes, unknown packs, missing fields and extra fields', () => {
    for (const config of [
      { ...DEFAULT_FOREHEAD_CONFIG, numberOfPlayers: 1 },
      { ...DEFAULT_FOREHEAD_CONFIG, numberOfPlayers: 9 },
      { ...DEFAULT_FOREHEAD_CONFIG, numberOfPlayers: 3.5 },
      { ...DEFAULT_FOREHEAD_CONFIG, themes: ['movies'] },
      { ...DEFAULT_FOREHEAD_CONFIG, themes: [] },
      { ...DEFAULT_FOREHEAD_CONFIG, themes: ['animals', 'animals'] },
      { ...DEFAULT_FOREHEAD_CONFIG, themes: ['jobs', 'animals'] },
      { ...DEFAULT_FOREHEAD_CONFIG, themes: 'animals' },
      { numberOfPlayers: 4, theme: 'animals' },
      { numberOfPlayers: 4 },
      {},
      { ...DEFAULT_FOREHEAD_CONFIG, laps: 5 },
    ]) {
      expect(foreheadCreateConfigSchema.safeParse(config).success).toBe(false);
    }
  });

  it('creates the initial lobby state through the module', () => {
    const created = foreheadWorkerModule.createInitialState(DEFAULT_FOREHEAD_CONFIG, {
      roomCode: '1234',
      hostUserId: 'host-1',
      nowMs: 1,
      commandId: 'create',
    });
    if (created.kind !== 'created') throw new Error(created.reason);
    expect(created.state.phase).toEqual({ kind: 'lobby', endedWithoutSolver: false });
    expect(created.state.config).toEqual(DEFAULT_FOREHEAD_CONFIG);
  });
});

const lobby = { gameSequence: 0, expectedPhase: 'lobby' };
const running = { gameSequence: 1, expectedPhase: 'playing' };
const turn = { gameSequence: 1, turnSequence: 3, seat: 2 };
const marks = { type: 'forehead.marks.set', ...running, seat: 2 };
const cardIds = (count: number) =>
  getForeheadDeck('animals')
    .slice(0, count)
    .map((card) => card.id);

describe('Forehead public command schema', () => {
  const accepted = [
    { type: 'room.seat.take', seat: 0, profile: { displayName: 'P0' } },
    { type: 'room.seat.leave' },
    { type: 'room.seat.fillBots' },
    { type: 'forehead.config.update', ...lobby, config: DEFAULT_FOREHEAD_CONFIG },
    { type: 'forehead.game.begin', ...lobby, expectedThemes: ['animals'] },
    { type: 'forehead.turn.ask', ...turn, asked: true },
    { type: 'forehead.turn.ask', ...turn, asked: false },
    { type: 'forehead.turn.guess', ...turn, cardId: 'A28' },
    { type: 'forehead.turn.pass', ...turn },
    { type: 'forehead.turn.skip', ...turn },
    { ...marks, excludedIds: [] },
    // A shielded test seat chooses among 25 cards and may cross every one of them out.
    { ...marks, excludedIds: cardIds(25) },
    { type: 'forehead.player.remove', ...running, seat: 2, expectedUserId: 'u2' },
    { type: 'forehead.player.remove', ...running, seat: 2, expectedUserId: null },
    { type: 'forehead.game.restart', gameSequence: 1, expectedPhase: 'playing' },
    { type: 'forehead.game.restart', gameSequence: 1, expectedPhase: 'ended' },
  ];

  it('accepts every command with its exact payload', () => {
    for (const command of accepted) {
      expect(foreheadPublicCommandSchema.parse(command)).toEqual(command);
    }
  });

  it('rejects an extra field or a missing scope on every game command', () => {
    for (const command of accepted.filter(({ type }) => type.startsWith('forehead.'))) {
      expect(foreheadPublicCommandSchema.safeParse({ ...command, userId: 'x' }).success).toBe(
        false,
      );
      expect(
        foreheadPublicCommandSchema.safeParse({ ...command, gameSequence: undefined }).success,
      ).toBe(false);
    }
  });

  it('rejects stale restart command forms and invalid restart payloads', () => {
    for (const command of [
      { type: 'game.restart' },
      { type: 'forehead.game.restart' },
      { type: 'forehead.game.restart', wasEnded: true },
      { type: 'forehead.game.restart', gameSequence: 1 },
      { type: 'forehead.game.restart', expectedPhase: 'ended' },
      { type: 'forehead.game.restart', gameSequence: -1, expectedPhase: 'ended' },
      { type: 'forehead.game.restart', gameSequence: 1, expectedPhase: 'lobby' },
      { type: 'forehead.game.restart', gameSequence: 1, expectedPhase: 'ended', userId: 'x' },
    ]) {
      expect(foreheadPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });

  it('rejects surrender, packs sent with the start and a removal after the game', () => {
    for (const command of [
      { type: 'forehead.player.surrender', ...running, seat: 2 },
      // The game deals from the room's packs; the lobby changes them with a config update.
      { type: 'forehead.game.begin', ...lobby, themes: ['animals'], expectedThemes: ['animals'] },
      // Once a game has ended, a seat is cleared in the lobby with the room's kick.
      {
        type: 'forehead.player.remove',
        gameSequence: 1,
        expectedPhase: 'ended',
        seat: 2,
        expectedUserId: null,
      },
    ]) {
      expect(foreheadPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });

  it('requires a valid expected pack choice when starting a game', () => {
    const begin = { type: 'forehead.game.begin', ...lobby };
    for (const command of [
      begin,
      { ...begin, expectedThemes: [] },
      { ...begin, expectedThemes: ['animals', 'animals'] },
      { ...begin, expectedThemes: ['jobs', 'animals'] },
      { ...begin, expectedThemes: ['unknown'] },
    ]) {
      expect(foreheadPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });

  it('rejects a lobby pack choice that is empty, repeated, out of order or unknown', () => {
    for (const themes of [[], ['animals', 'animals'], ['jobs', 'animals'], ['movies']]) {
      const command = {
        type: 'forehead.config.update',
        ...lobby,
        config: { ...DEFAULT_FOREHEAD_CONFIG, themes },
      };
      expect(foreheadPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });

  it('rejects marks of more than 25 cards, of anything but card ids, outside a running game or tied to a turn', () => {
    for (const command of [
      { ...marks, excludedIds: cardIds(26) },
      { ...marks, excludedIds: [28] },
      { ...marks, excludedIds: ['A28', null] },
      { ...marks, excludedIds: [''] },
      { ...marks, excludedIds: ['A28A28A28'] },
      { ...marks, excludedIds: 'A28' },
      marks,
      { ...marks, excludedIds: [], seat: 8 },
      { ...marks, excludedIds: [], gameSequence: 0 },
      { ...marks, excludedIds: [], expectedPhase: 'ended' },
      // Marks belong to a seat for the whole game, never to one turn or one guess.
      { ...marks, excludedIds: [], turnSequence: 3 },
      { ...marks, excludedIds: [], wrongIds: [] },
    ]) {
      expect(foreheadPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });

  it('rejects out-of-range seats, wrong phases, client-reported outcomes and unknown commands', () => {
    for (const command of [
      { type: 'forehead.turn.pass', ...turn, seat: 8 },
      { type: 'forehead.turn.pass', ...turn, turnSequence: 0 },
      // The question of a turn is settled with an answer: asked or not.
      { type: 'forehead.turn.ask', ...turn },
      { type: 'forehead.turn.ask', ...turn, asked: 1 },
      { type: 'forehead.turn.guess', ...turn, cardId: '' },
      { type: 'forehead.turn.guess', ...turn, cardId: 'A28', isCorrect: true },
      {
        type: 'forehead.game.begin',
        gameSequence: 1,
        expectedPhase: 'ended',
        expectedThemes: ['animals'],
      },
      { type: 'forehead.game.ended' },
      { type: 'forehead.nope' },
    ]) {
      expect(foreheadPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });
});

describe('Forehead effect schema', () => {
  const fact = {
    userId: 'u1',
    gamesPlayed: 1,
    solved: 1,
    wins: 1,
    asks: 1,
    mistakes: 0,
  };
  const payload = {
    roundId: 'forehead:game:1',
    completedAt: 1,
    participantUserIds: ['u1'],
    completionVersion: 2,
    stats: [fact],
  };

  it('accepts the complete v2 fact only', () => {
    const parse = (value: object) =>
      foreheadEffectSchema.safeParse({ type: 'forehead.game.completed', payload: value }).success;
    expect(parse(payload)).toBe(true);
    // A card guessed without a question costs nothing and still counts.
    expect(parse({ ...payload, stats: [{ ...fact, asks: 0 }] })).toBe(true);
    expect(parse({ roundId: 'r', completedAt: 1, participantUserIds: ['u1'] })).toBe(false);
    expect(parse({ ...payload, stats: [] })).toBe(false);
    expect(parse({ ...payload, stats: [{ ...fact, userId: 'u2' }] })).toBe(false);
    expect(parse({ ...payload, stats: [{ ...fact, mistakes: -1 }] })).toBe(false);
    expect(parse({ ...payload, stats: [{ ...fact, solved: 0, wins: 0, asks: 3 }] })).toBe(false);
  });
});
