/** Drawbluff Worker boundary tests: strict create-config and public-command schemas. */

import { describe, expect, it } from 'vitest';

import { drawbluffWorkerModule } from '../module';
import { drawbluffCreateConfigSchema, drawbluffPublicCommandSchema } from '../schemas';

const unlimited = {
  drawingLimitSeconds: null,
  writingLimitSeconds: null,
  votingLimitSeconds: null,
};

describe('Drawbluff create config schema', () => {
  it('accepts player counts inside the supported range', () => {
    for (const numberOfPlayers of [4, 6, 15]) {
      expect(
        drawbluffCreateConfigSchema.parse({
          numberOfPlayers,
          rounds: 1,
          ...unlimited,
          includesAdultWords: false,
        }),
      ).toEqual({
        numberOfPlayers,
        rounds: 1,
        ...unlimited,
        includesAdultWords: false,
      });
    }
  });

  it('requires an explicit unlimited or bounded stage duration on create and edit', () => {
    const config = { numberOfPlayers: 6, rounds: 1, includesAdultWords: false };
    expect(drawbluffCreateConfigSchema.safeParse(config).success).toBe(false);
    for (const key of Object.keys(unlimited)) {
      for (const seconds of [null, 29, 30, 61, 60.5, 180, 181]) {
        const settings = { ...config, ...unlimited, [key]: seconds };
        const valid = [null, 30, 61, 180].includes(seconds);
        expect(drawbluffCreateConfigSchema.safeParse(settings).success).toBe(valid);
        expect(
          drawbluffPublicCommandSchema.safeParse({
            type: 'drawbluff.config.update',
            config: settings,
          }).success,
        ).toBe(valid);
      }
    }
  });

  it('rejects out-of-range counts, missing fields and extra fields', () => {
    expect(drawbluffCreateConfigSchema.safeParse({ numberOfPlayers: 6, rounds: 1 }).success).toBe(
      false,
    );
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 3,
        ...unlimited,
        rounds: 1,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 16,
        ...unlimited,
        rounds: 1,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 7.5,
        ...unlimited,
        rounds: 1,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 6,
        rounds: 0,
        ...unlimited,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 6,
        rounds: 4,
        ...unlimited,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 6,
        rounds: 3,
        ...unlimited,
        includesAdultWords: false,
      }).success,
    ).toBe(true);
    expect(drawbluffCreateConfigSchema.safeParse({}).success).toBe(false);
    expect(
      drawbluffCreateConfigSchema.safeParse({
        numberOfPlayers: 6,
        rounds: 1,
        extra: true,
        ...unlimited,
        includesAdultWords: false,
      }).success,
    ).toBe(false);
  });

  it('creates the initial lobby state through the module', () => {
    const created = drawbluffWorkerModule.createInitialState(
      { numberOfPlayers: 6, rounds: 1, ...unlimited, includesAdultWords: false },
      { roomCode: '1234', hostUserId: 'host-1', nowMs: 1, commandId: 'create' },
    );
    if (created.kind !== 'created') throw new Error(created.reason);
    expect(created.state.phase).toEqual({ kind: 'lobby' });
    expect(created.state.config).toEqual({
      numberOfPlayers: 6,
      rounds: 1,
      ...unlimited,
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
        config: {
          numberOfPlayers: 6,
          rounds: 1,
          ...unlimited,
          includesAdultWords: false,
        },
      },
      { type: 'drawbluff.game.begin' },
      { type: 'drawbluff.game.restart', gameSequence: 1, wasEnded: false },
      { type: 'drawbluff.game.restart', gameSequence: 1, wasEnded: true },
      { type: 'drawbluff.drawing.reserve', gameSequence: 1, round: 1 },
      { type: 'drawbluff.answer.submit', gameSequence: 1, round: 1, pictureIndex: 0, text: '答案' },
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
      drawbluffPublicCommandSchema.safeParse({
        type: 'drawbluff.words.dealt',
        gameSequence: 1,
        round: 1,
        prompts: ['秘密'],
      }).success,
    ).toBe(false);
    expect(
      drawbluffPublicCommandSchema.safeParse({
        type: 'drawbluff.answer.submit',
        gameSequence: 1,
        round: 1,
        pictureIndex: 0,
        text: '',
      }).success,
    ).toBe(false);
  });
});
