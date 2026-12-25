import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { env } from 'cloudflare:workers';
import { expect, vi } from 'vitest';
import { z } from 'zod';

import { getWorkerGameModule } from '../src/games/catalog';
import type { RuntimeWorkerEffectContext } from '../src/platform/gameModules/runtimeGameModule';

/** Exercise the registered handler, including the predicate passed into the room transaction. */
export async function checkSettleArming(
  state: BaseGameState<GameType>,
  rawEffect: unknown,
  mutations: Readonly<Record<string, string | number>>,
  decisionId?: string,
) {
  const module = getWorkerGameModule(state.gameType);
  const effect = z
    .strictObject({
      type: z.literal(`${state.gameType}.settle.due`),
      payload: z.record(z.string(), z.union([z.string(), z.number()])),
    })
    .parse(rawEffect);
  const { payload } = effect;
  expect(Object.keys(mutations).sort()).toEqual(Object.keys(payload).sort());
  const nowMs = payload.deadlineAt;
  if (typeof nowMs !== 'number') throw new Error('Missing deadline');
  const host = {
    actor: { kind: 'user', userId: state.hostUserId },
    controlledSeat: null,
    nowMs,
    commandId: 'retry',
    randomSeed: 'timer',
  } as const;
  const rename = module.decidePublic(
    state,
    { type: 'room.profile.update', profile: { displayName: 'Renamed' } },
    { ...host, nowMs: nowMs - 1, commandId: 'rename' },
  );
  if (rename.kind !== 'commit' || !rename.hasStateEvents)
    throw new Error('Expected a committed rename');
  expect(rename.state).not.toEqual(state);
  const retry = {
    type: `${state.gameType}.phase.retrySettle`,
    ...(decisionId === undefined ? {} : { decisionId }),
    ...(state.gameType === 'pictionary' ? { roundId: payload.roundId } : {}),
    ...(state.gameType === 'pictionary' || state.gameType === 'storyrelay'
      ? { phaseRevision: payload.phaseRevision }
      : {}),
  };
  const manual = module.decidePublic(rename.state, retry, host);
  if (manual.kind !== 'commit' || !manual.hasStateEvents) throw new Error('Expected host recovery');
  const dispatchInternal = vi.fn<RuntimeWorkerEffectContext['dispatchInternal']>(
    async (commandId, command, isCurrent) => {
      if (!isCurrent) throw new Error('Missing transaction guard');
      expect(isCurrent(rename.state)).toBe(true);
      expect(isCurrent(manual.state)).toBe(false);
      const natural = module.decideInternal(rename.state, command, {
        ...host,
        commandId,
        actor: { kind: 'system', effectId: 'timer' },
      });
      if (natural.kind !== 'commit' || !natural.hasStateEvents)
        throw new Error('Expected scheduled settlement');
      expect(isCurrent(natural.state)).toBe(false);
      expect(module.decidePublic(natural.state, retry, host).kind).toBe('reject');
      return null;
    },
  );
  const context: RuntimeWorkerEffectContext = {
    bindings: env,
    state,
    dispatchInternal,
    effectId: 'timer',
    createdRevision: 1,
    deliveryAttemptCount: 1,
    roomIdentity: { roomCode: state.roomCode, roomId: 'room', creationId: 'creation' },
    publishUserEvent: vi.fn(),
  };
  for (const [field, value] of Object.entries(mutations)) {
    expect(value).not.toBe(payload[field]);
    await module.handleEffect({ ...effect, payload: { ...payload, [field]: value } }, context);
    expect(dispatchInternal, field).not.toHaveBeenCalled();
  }
  await module.handleEffect(effect, context);
  expect(dispatchInternal).toHaveBeenCalledTimes(1);
}
