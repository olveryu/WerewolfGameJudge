/** DrawGuess Worker effect execution: literal lock (AU-38) + exactly-once settlement. */

import {
  DEFAULT_DRAWGUESS_CONFIG,
  type DrawGuessEffect,
} from '@game-judge/game-engine/games/drawguess/public';
import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';

import { drawGuessEffectSchema } from '../effects';
import { drawGuessWorkerModule } from '../module';

const ROUND_ID = 'drawguess:round:1';

function completedEffect(participantUserIds: readonly string[]): DrawGuessEffect {
  return drawGuessEffectSchema.parse({
    type: 'drawguess.game.completed',
    payload: { roundId: ROUND_ID, completedAt: 1000, participantUserIds: [...participantUserIds] },
  });
}

function effectContext() {
  const created = drawGuessWorkerModule.createInitialState(DEFAULT_DRAWGUESS_CONFIG, {
    roomCode: '1234',
    hostUserId: 'drawguess-host',
    nowMs: 1,
    commandId: 'create',
  });
  if (created.kind !== 'created') throw new Error(created.reason);
  return {
    bindings: env,
    effectId: 'completion-effect',
    state: created.state,
    roomIdentity: { roomId: 'drawguess-room', roomCode: '1234', creationId: 'drawguess-creation' },
    createdRevision: 10,
    deliveryAttemptCount: 1,
    publishUserEvent: vi.fn<
      Parameters<typeof drawGuessWorkerModule.handleEffect>[1]['publishUserEvent']
    >(async () => undefined),
    dispatchInternal: vi.fn(() => {
      throw new Error('Rewards must not dispatch a game command');
    }),
  };
}

describe('DrawGuess effects', () => {
  it('locks the effect type literals and validates payloads strictly', () => {
    expect(
      drawGuessEffectSchema.safeParse({
        type: 'drawguess.words.deal',
        payload: { turnIndex: 0 },
      }).success,
    ).toBe(true);
    expect(
      drawGuessEffectSchema.safeParse({
        type: 'drawguess.game.completed',
        payload: {
          roundId: ROUND_ID,
          completedAt: 1000,
          participantUserIds: ['u1'],
          extra: 1,
        },
      }).success,
    ).toBe(false);
    expect(
      drawGuessEffectSchema.safeParse({ type: 'drawguess.game.completed', payload: {} }).success,
    ).toBe(false);
    expect(
      drawGuessEffectSchema.safeParse({ type: 'drawguess.words.deal', payload: {} }).success,
    ).toBe(false);
  });

  it('derives stable business keys and replays without a failure command', () => {
    const businessContext = { originCommandId: 'create', createdRevision: 10 };
    const completed = completedEffect(['drawguess-host']);
    expect(drawGuessWorkerModule.getEffectBusinessKey(completed, businessContext)).toBe(
      `drawguess:game-completed:10:${ROUND_ID}`,
    );
    const deal = drawGuessEffectSchema.parse({
      type: 'drawguess.words.deal',
      payload: { turnIndex: 2 },
    });
    expect(drawGuessWorkerModule.getEffectBusinessKey(deal, businessContext)).toBe(
      'drawguess:words-deal:10:2',
    );
    expect(drawGuessWorkerModule.canReplayFailedEffect(completed)).toBe(true);
    expect(
      drawGuessWorkerModule.getEffectFailureCommand(completed, effectContext().state),
    ).toBeNull();
  });

  it('validates the seen-word effect strictly and keys it by turn', () => {
    const businessContext = { originCommandId: 'choose', createdRevision: 12 };
    const payload = {
      gameSequence: 1,
      turnIndex: 3,
      word: '火锅',
      participantUserIds: ['drawguess-host'],
    };
    const recordSeen = drawGuessEffectSchema.parse({ type: 'drawguess.word.recordSeen', payload });
    expect(drawGuessWorkerModule.getEffectBusinessKey(recordSeen, businessContext)).toBe(
      'drawguess:word-seen:12:3',
    );
    expect(drawGuessWorkerModule.getEffectDeliveryAt?.(recordSeen, businessContext)).toBeNull();
    for (const invalid of [
      { ...payload, word: '' },
      { ...payload, extra: 1 },
      { gameSequence: 1, turnIndex: 3, word: '火锅' },
    ]) {
      expect(
        drawGuessEffectSchema.safeParse({ type: 'drawguess.word.recordSeen', payload: invalid })
          .success,
      ).toBe(false);
    }
  });

  it('records the played word for the participants without dispatching a command', async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM users WHERE id = 'drawguess-seen-player'"),
      env.DB.prepare("INSERT INTO users (id) VALUES ('drawguess-seen-player')"),
      env.DB.prepare(
        `INSERT INTO drawguess_words (id, word, pinyin_initials, category, difficulty, status, created_at)
         VALUES ('seen-word', '火锅', 'h g', 'testCategory', 'easy', 'active', datetime('now'))`,
      ),
    ]);
    const effect = drawGuessEffectSchema.parse({
      type: 'drawguess.word.recordSeen',
      payload: {
        gameSequence: 1,
        turnIndex: 0,
        word: '火锅',
        participantUserIds: ['drawguess-seen-player'],
      },
    });
    const context = effectContext();
    await drawGuessWorkerModule.handleEffect(effect, context);
    await drawGuessWorkerModule.handleEffect(effect, { ...context, deliveryAttemptCount: 2 });
    expect(
      await env.DB.prepare(
        `SELECT seen.seen = ',' || word.draw_ordinal || ',' AS is_recorded_once
         FROM word_seen AS seen, drawguess_words AS word
         WHERE seen.user_id = 'drawguess-seen-player' AND seen.pool = 'drawguess'
           AND word.id = 'seen-word'`,
      ).first(),
    ).toEqual({ is_recorded_once: 1 });
    expect(context.dispatchInternal).not.toHaveBeenCalled();
  });

  it('validates the settle effect strictly and parks it at its pinned deadline', () => {
    const businessContext = { originCommandId: 'create', createdRevision: 10 };
    const settle = drawGuessEffectSchema.parse({
      type: 'drawguess.settle.due',
      payload: { gameSequence: 1, phaseRevision: 2, turnIndex: 0, deadlineAt: 9000 },
    });
    expect(drawGuessWorkerModule.getEffectBusinessKey(settle, businessContext)).toBe(
      'drawguess:settle:1:9000:2:0',
    );
    expect(drawGuessWorkerModule.getEffectDeliveryAt?.(settle, businessContext)).toBe(9000);
    const deal = drawGuessEffectSchema.parse({
      type: 'drawguess.words.deal',
      payload: { turnIndex: 2 },
    });
    expect(drawGuessWorkerModule.getEffectDeliveryAt?.(deal, businessContext)).toBeNull();
    expect(
      drawGuessWorkerModule.getEffectDeliveryAt?.(
        completedEffect(['drawguess-host']),
        businessContext,
      ),
    ).toBeNull();
    expect(
      drawGuessEffectSchema.safeParse({
        type: 'drawguess.settle.due',
        payload: { gameSequence: 1, phaseRevision: 2, turnIndex: 0 },
      }).success,
    ).toBe(false);
    expect(
      drawGuessEffectSchema.safeParse({
        type: 'drawguess.settle.due',
        payload: {
          gameSequence: 1,
          phaseRevision: 2,
          turnIndex: 0,
          deadlineAt: 9000,
          extra: 1,
        },
      }).success,
    ).toBe(false);
  });

  it('settles growth rewards exactly once across redeliveries', async () => {
    await env.DB.prepare(
      `INSERT INTO users (id, display_name, is_anonymous, created_at, updated_at)
       VALUES ('drawguess-host', 'Host', 0, datetime('now'), datetime('now'))`,
    ).run();
    const effect = completedEffect(['drawguess-host']);
    const context = effectContext();
    await drawGuessWorkerModule.handleEffect(effect, context);
    expect(context.publishUserEvent).toHaveBeenCalledWith(
      'drawguess-host',
      expect.any(String),
      expect.objectContaining({
        type: 'SETTLE_RESULT',
        gameType: 'drawguess',
        xpEarned: 15,
        normalPacksEarned: 1,
      }),
    );
    const readStats = () =>
      env.DB.prepare(
        "SELECT xp, normal_packs, games_played FROM user_stats WHERE user_id = 'drawguess-host'",
      ).first();
    expect(await readStats()).toEqual({ xp: 15, normal_packs: 1, games_played: 1 });
    await drawGuessWorkerModule.handleEffect(effect, { ...context, deliveryAttemptCount: 2 });
    expect(await readStats()).toEqual({ xp: 15, normal_packs: 1, games_played: 1 });
    // The event is republished on redelivery with the same deterministic
    // eventId; the user-event inbox dedupes on (user_id, event_id), so the
    // user still receives it exactly once.
    const eventIds = context.publishUserEvent.mock.calls.map((call) => call[1]);
    expect(eventIds).toHaveLength(2);
    expect(eventIds[0]).toBe(eventIds[1]);
    expect(context.dispatchInternal).not.toHaveBeenCalled();
  });
});
