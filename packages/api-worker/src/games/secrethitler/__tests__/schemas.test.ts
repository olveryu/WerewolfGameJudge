/** Secrethitler Worker boundary tests: strict create-config and public-command schemas. */

import { describe, expect, it } from 'vitest';

import { secrethitlerWorkerModule } from '../module';
import { secrethitlerCreateConfigSchema, secrethitlerPublicCommandSchema } from '../schemas';
import { secrethitlerInternalCommandSchema } from '../schemas';

describe('Secrethitler create config schema', () => {
  it('accepts player counts inside the supported range', () => {
    for (const numberOfPlayers of [5, 6, 10]) {
      expect(secrethitlerCreateConfigSchema.parse({ numberOfPlayers, voteMode: 'secret' })).toEqual(
        {
          numberOfPlayers,
          voteMode: 'secret',
        },
      );
    }
  });

  it('rejects out-of-range counts, missing fields and extra fields', () => {
    expect(
      secrethitlerCreateConfigSchema.safeParse({ numberOfPlayers: 4, voteMode: 'public' }).success,
    ).toBe(false);
    expect(
      secrethitlerCreateConfigSchema.safeParse({ numberOfPlayers: 11, voteMode: 'public' }).success,
    ).toBe(false);
    expect(
      secrethitlerCreateConfigSchema.safeParse({ numberOfPlayers: 7.5, voteMode: 'public' })
        .success,
    ).toBe(false);
    expect(secrethitlerCreateConfigSchema.safeParse({ numberOfPlayers: 6 }).success).toBe(false);
    expect(
      secrethitlerCreateConfigSchema.safeParse({ numberOfPlayers: 6, voteMode: 'open' }).success,
    ).toBe(false);
    expect(secrethitlerCreateConfigSchema.safeParse({}).success).toBe(false);
    expect(
      secrethitlerCreateConfigSchema.safeParse({
        numberOfPlayers: 6,
        voteMode: 'public',
        extra: true,
      }).success,
    ).toBe(false);
  });

  it('creates the initial lobby state through the module', () => {
    const created = secrethitlerWorkerModule.createInitialState(
      { numberOfPlayers: 6, voteMode: 'public' },
      { roomCode: '1234', hostUserId: 'host-1', nowMs: 1, commandId: 'create' },
    );
    if (created.kind !== 'created') throw new Error(created.reason);
    expect(created.state.phase).toEqual({ kind: 'lobby' });
    expect(created.state.config).toEqual({ numberOfPlayers: 6, voteMode: 'public' });
  });
});

describe('Secrethitler public command schema', () => {
  it('requires the original ballot identity', () => {
    expect(
      secrethitlerPublicCommandSchema.safeParse({
        type: 'secrethitler.government.castVote',
        vote: 'ja',
      }).success,
    ).toBe(false);
  });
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
        type: 'secrethitler.config.update',
        config: { numberOfPlayers: 6, voteMode: 'secret' },
      },
      { type: 'secrethitler.roles.assign', gameSequence: 0 },
      { type: 'secrethitler.game.begin', gameSequence: 1 },
      { type: 'secrethitler.phase.retrySettle' },
      { type: 'secrethitler.game.restart', gameSequence: 1, wasEnded: false },
      { type: 'secrethitler.bots.markAllBotsViewed', gameSequence: 1 },
      { type: 'secrethitler.bots.markAllBotsGroupConfirmed' },
      { type: 'secrethitler.role.viewed', gameSequence: 1 },
      {
        type: 'secrethitler.step.submit',
        gameSequence: 1,
        submission: {
          stepId: 'fascistRecognition',
          serial: 0,
          actionKey: 'viewNightInfo',
        },
      },
      { actionId: '1:vote:0', type: 'secrethitler.government.preselect', chancellorSeatId: 3 },
      { actionId: '1:vote:0', type: 'secrethitler.government.nominate', chancellorSeatId: 3 },
      { actionId: '1:vote:0', type: 'secrethitler.government.castVote', vote: 'ja' },
      { actionId: '1:vote:0', type: 'secrethitler.policy.presidentDiscard', policy: 'liberal' },
      {
        actionId: '1:vote:0',
        type: 'secrethitler.policy.chancellorResolve',
        action: 'enact',
        policy: 'fascist',
      },
      { actionId: '1:vote:0', type: 'secrethitler.policy.chancellorResolve', action: 'veto' },
      { actionId: '1:vote:0', type: 'secrethitler.policy.vetoRespond', approve: false },
      { actionId: '1:vote:0', type: 'secrethitler.action.investigate', targetSeatId: 2 },
      { actionId: '1:vote:0', type: 'secrethitler.action.acknowledgeInvestigation' },
      { actionId: '1:vote:0', type: 'secrethitler.action.specialElection', targetSeatId: 2 },
      { actionId: '1:vote:0', type: 'secrethitler.action.execute', targetSeatId: 2 },
      { actionId: '1:vote:0', type: 'secrethitler.action.acknowledgePolicyPeek' },
    ];
    for (const command of accepted) {
      expect(secrethitlerPublicCommandSchema.safeParse(command).success).toBe(true);
    }
  });

  it('rejects unknown commands, extra fields and worker-internal commands', () => {
    for (const command of [
      { type: 'secrethitler.game.abort' },
      { type: 'secrethitler.game.returnToLobby' },
      { type: 'secrethitler.game.restart', gameSequence: -1, wasEnded: false },
      { type: 'secrethitler.game.restart', gameSequence: 1 },
      { type: 'secrethitler.game.restart', gameSequence: 1, wasEnded: 'false' },
      { type: 'secrethitler.game.restart', gameSequence: 1, wasEnded: false, extra: true },
      { actionId: '1:vote:0', type: 'secrethitler.policy.chancellorResolve', action: 'enact' },
      {
        actionId: '1:vote:0',
        type: 'secrethitler.policy.chancellorResolve',
        action: 'veto',
        policy: 'liberal',
      },
      { type: 'secrethitler.night.advance', step: 0 },
      { type: 'secrethitler.night.replay', step: 1 },
      { actionId: '1:vote:0', type: 'secrethitler.action.execute', targetSeatId: 10 },
      { actionId: '1:vote:0', type: 'secrethitler.action.acknowledgeInvestigation', extra: true },
      { actionId: '1:vote:0', type: 'secrethitler.government.castVote', vote: 'yes' },
    ])
      expect(secrethitlerPublicCommandSchema.safeParse(command).success).toBe(false);
    expect(secrethitlerPublicCommandSchema.safeParse({ type: 'secrethitler.nope' }).success).toBe(
      false,
    );
    for (const type of [
      'secrethitler.roles.assign',
      'secrethitler.game.begin',
      'secrethitler.bots.markAllBotsViewed',
    ]) {
      expect(secrethitlerPublicCommandSchema.safeParse({ type }).success).toBe(false);
      expect(secrethitlerPublicCommandSchema.safeParse({ type, gameSequence: 0.5 }).success).toBe(
        false,
      );
    }
    expect(
      secrethitlerPublicCommandSchema.safeParse({
        type: 'secrethitler.roles.assign',
        gameSequence: 0,
        extra: 1,
      }).success,
    ).toBe(false);
    expect(secrethitlerInternalCommandSchema.safeParse({ type: 'anything' }).success).toBe(false);
  });
});
