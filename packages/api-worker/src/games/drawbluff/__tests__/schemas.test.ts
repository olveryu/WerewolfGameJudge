/** Drawbluff Worker boundary tests: strict create-config and public-command schemas. */

import { describe, expect, it } from 'vitest';

import { drawbluffWorkerModule } from '../module';
import { drawbluffCreateConfigSchema, drawbluffPublicCommandSchema } from '../schemas';

describe('Drawbluff create config schema', () => {
  it('accepts player counts inside the supported range', () => {
    for (const numberOfPlayers of [4, 6, 15]) {
      expect(
        drawbluffCreateConfigSchema.parse({
          numberOfPlayers,
          rounds: 1,
          includesAdultWords: false,
        }),
      ).toEqual({
        numberOfPlayers,
        rounds: 1,
        includesAdultWords: false,
      });
    }
  });

  it('rejects out-of-range counts, missing fields and extra fields', () => {
    expect(drawbluffCreateConfigSchema.safeParse({ numberOfPlayers: 6, rounds: 1 }).success).toBe(
      false,
    );
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 3,
        rounds: 1,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 16,
        rounds: 1,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 7.5,
        rounds: 1,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 6,
        rounds: 0,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 6,
        rounds: 4,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 6,
        rounds: 3,
        includesAdultWords: false,
      }).success,
    ).toBe(true);
    expect(drawbluffCreateConfigSchema.safeParse({}).success).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 6,
        rounds: 1,
        extra: true,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
  });

  it('creates the initial lobby state through the module', () => {
    const created = drawbluffWorkerModule.createInitialState(
      { numberOfPlayers: 6, rounds: 1, includesAdultWords: false },
      { roomCode: '1234', hostUserId: 'host-1', nowMs: 1, commandId: 'create' },
    );
    if (created.kind !== 'created') throw new Error(created.reason);
    expect(created.state.phase).toEqual({ kind: 'lobby' });
    expect(created.state.config).toEqual({
      numberOfPlayers: 6,
      rounds: 1,
      includesAdultWords: false,
    });
  });
});

describe('Drawbluff public command schema', () => {
  it('accepts the room commands and the game commands with exact payloads', () => {
    const accepted: unknown[] = [
      {
        type: 'room.seat.take',
        seat: 0,
        profile: { displayName: 'P0' },
      },
      { type: 'room.seat.leave' },
      { type: 'room.seat.fillBots' },
      {
        type: 'drawbluff.config.update',
        config: { numberOfPlayers: 6, rounds: 1, includesAdultWords: false },
      },
      { type: 'drawbluff.game.begin' },
      { type: 'drawbluff.game.restart', gameSequence: 1, wasEnded: false },
      { type: 'drawbluff.game.restart', gameSequence: 1, wasEnded: true },
      { type: 'drawbluff.drawing.reserve', gameSequence: 1, round: 1 },
      { type: 'drawbluff.drawing.ready.set', gameSequence: 1, round: 1, isReady: true },
      { type: 'drawbluff.drawing.ready.set', gameSequence: 1, round: 1, isReady: false },
      {
        type: 'drawbluff.answer.ready.set',
        gameSequence: 1,
        round: 1,
        pictureIndex: 0,
        isReady: true,
        text: '答案',
      },
      {
        type: 'drawbluff.answer.ready.set',
        gameSequence: 1,
        round: 1,
        pictureIndex: 0,
        isReady: false,
      },
      {
        type: 'drawbluff.vote.submit',
        gameSequence: 1,
        round: 1,
        pictureIndex: 0,
        optionId: 'choice-0',
      },
      {
        type: 'drawbluff.reaction.submit',
        gameSequence: 1,
        round: 1,
        pictureIndex: 0,
        reaction: 'flower',
      },
      { type: 'drawbluff.picture.advance', gameSequence: 1, round: 1, pictureIndex: 0 },
      { type: 'drawbluff.phase.retrySettle' },
    ];
    for (const command of accepted) {
      expect(drawbluffPublicCommandSchema.safeParse(command).success).toBe(true);
    }
  });

  it('rejects stale restart command forms and invalid restart payloads', () => {
    for (const command of [
      { type: 'drawbluff.game.abort' },
      { type: 'drawbluff.game.returnToLobby' },
      { type: 'drawbluff.game.restart' },
      { type: 'drawbluff.game.restart', gameSequence: 1 },
      { type: 'drawbluff.game.restart', gameSequence: -1, wasEnded: false },
      { type: 'drawbluff.game.restart', gameSequence: 1.5, wasEnded: false },
      { type: 'drawbluff.game.restart', gameSequence: 1, wasEnded: 'false' },
      { type: 'drawbluff.game.restart', gameSequence: 1, wasEnded: false, extra: true },
    ]) {
      expect(drawbluffPublicCommandSchema.safeParse(command).success).toBe(false);
    }
  });

  it('rejects unknown commands, extra fields and worker-internal commands', () => {
    expect(drawbluffPublicCommandSchema.safeParse({ type: 'drawbluff.nope' }).success).toBe(false);
    expect(
      drawbluffPublicCommandSchema.safeParse({ type: 'drawbluff.phase.settleExpired' }).success,
    ).toBe(false);
    expect(
      drawbluffPublicCommandSchema.safeParse({ type: 'drawbluff.phase.retrySettle', extra: true })
        .success,
    ).toBe(false);
    expect(
      drawbluffPublicCommandSchema.safeParse({
        type: 'drawbluff.words.dealt',
        gameSequence: 1,
        round: 1,
        prompts: ['秘密'],
      }).success,
    ).toBe(false);
    // An answer travels only with 完成编辑: never blank, never with 继续编辑, never left out.
    const answer = {
      type: 'drawbluff.answer.ready.set',
      gameSequence: 1,
      round: 1,
      pictureIndex: 0,
    };
    for (const command of [
      { ...answer, isReady: true, text: '' },
      { ...answer, isReady: true },
      { ...answer, isReady: false, text: '答案' },
      { type: 'drawbluff.answer.submit', gameSequence: 1, round: 1, pictureIndex: 0, text: '答案' },
      { type: 'drawbluff.drawing.ready.set', gameSequence: 1, round: 1 },
    ])
      expect(drawbluffPublicCommandSchema.safeParse(command).success).toBe(false);
  });
});
