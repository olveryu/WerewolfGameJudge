/** Forehead Worker boundary tests: strict create-config, public-command and effect schemas. */

import { DEFAULT_FOREHEAD_CONFIG } from '@game-judge/game-engine/games/forehead/public';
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
const turn = { gameSequence: 1, turnSequence: 3, seat: 2 };

describe('Forehead public command schema', () => {
  const accepted = [
    { type: 'room.seat.take', seat: 0, profile: { displayName: 'P0' } },
    { type: 'room.seat.leave' },
    { type: 'room.seat.fillBots' },
    { type: 'forehead.config.update', ...lobby, config: DEFAULT_FOREHEAD_CONFIG },
    { type: 'forehead.game.begin', ...lobby, themes: ['animals', 'jobs'] },
    { type: 'forehead.turn.guess', ...turn, cardId: 'A28' },
    { type: 'forehead.turn.pass', ...turn },
    { type: 'forehead.turn.skip', ...turn },
    { type: 'forehead.player.surrender', gameSequence: 1, expectedPhase: 'playing', seat: 2 },
    {
      type: 'forehead.player.remove',
      gameSequence: 1,
      expectedPhase: 'ended',
      seat: 2,
      expectedUserId: null,
    },
    { type: 'forehead.game.restart', gameSequence: 1, expectedPhase: 'playing' },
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

  it('rejects out-of-range seats, wrong phases, client-reported outcomes and unknown commands', () => {
    for (const command of [
      { type: 'forehead.turn.pass', ...turn, seat: 8 },
      { type: 'forehead.turn.pass', ...turn, turnSequence: 0 },
      // The room itself counts the question; no client can ask for one.
      { type: 'forehead.turn.ask', ...turn },
      { type: 'forehead.turn.guess', ...turn, cardId: '' },
      { type: 'forehead.turn.guess', ...turn, cardId: 'A28', isCorrect: true },
      { type: 'forehead.game.begin', ...lobby },
      { type: 'forehead.game.begin', ...lobby, themes: [] },
      { type: 'forehead.game.begin', ...lobby, themes: ['jobs', 'animals'] },
      { type: 'forehead.game.begin', ...lobby, themes: ['animals', 'animals'] },
      { type: 'forehead.game.begin', ...lobby, themes: ['movies'] },
      { type: 'forehead.game.begin', ...lobby, expectedPhase: 'ended', themes: ['animals'] },
      { type: 'forehead.player.surrender', gameSequence: 1, expectedPhase: 'ended', seat: 2 },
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
    expect(parse({ roundId: 'r', completedAt: 1, participantUserIds: ['u1'] })).toBe(false);
    expect(parse({ ...payload, stats: [] })).toBe(false);
    expect(parse({ ...payload, stats: [{ ...fact, userId: 'u2' }] })).toBe(false);
    expect(parse({ ...payload, stats: [{ ...fact, mistakes: -1 }] })).toBe(false);
    expect(parse({ ...payload, stats: [{ ...fact, solved: 0, wins: 0, asks: 3 }] })).toBe(false);
  });
});
