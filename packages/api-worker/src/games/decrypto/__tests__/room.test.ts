import {
  DECRYPTO_STATE_CODEC,
  type DecryptoPublicCommand,
  DEFAULT_DECRYPTO_CONFIG,
  projectDecryptoStateForUser,
} from '@game-judge/game-engine/games/decrypto/public';
import { env, runInDurableObject } from 'cloudflare:test';
import { afterEach, expect, it } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import { openRoomViewer } from '../../../../test/roomViewer';
import { createAnonymousSession } from '../../../../test/uploadTestSupport';
import type { GameRoomRuntime } from '../../../platform/room/GameRoomRuntime';

afterEach(deleteCurrentRoomAlarms);

it('shares the deal on broadcast, decision and resync, then filters it for each encryptor', async () => {
  const players: Awaited<ReturnType<typeof createAnonymousSession>>[] = [];
  for (let seat = 0; seat < 4; seat++) players.push(await createAnonymousSession());
  const host = players[0].user.id;
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
  const room = { roomCode: '3489', roomId: stub.id.toString(), creationId: 'decrypto-private' };
  await env.DB.prepare(
    `WITH RECURSIVE pool(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM pool WHERE i<12)
    INSERT INTO decrypto_words(id,word,category,status,created_at)
    SELECT 'private-'||i,'词语'||i,(SELECT id FROM word_categories WHERE game='decrypto' ORDER BY sort_order LIMIT 1),'active',datetime('now') FROM pool`,
  ).run();
  await initializeTestRoom(stub, {
    ...room,
    gameType: 'decrypto',
    hostUserId: host,
    config: { ...DEFAULT_DECRYPTO_CONFIG, numberOfPlayers: 4 },
  });
  let serial = 0;
  const input = (command: DecryptoPublicCommand, actorUserId = host) => ({
    ...room,
    commandId: `setup-${++serial}`,
    actorUserId,
    command,
    controlledSeat: null,
  });
  for (const [seat, player] of players.entries()) {
    const result = await stub.dispatchUserCommand(
      input({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, player.user.id),
    );
    expect(result).toMatchObject({ result: { kind: 'committed' } });
  }
  await stub.dispatchUserCommand(input({ type: 'decrypto.game.begin' }));
  await runInDurableObject(stub, async (instance: GameRoomRuntime, ctx) => {
    await ctx.blockConcurrencyWhile(async () => {
      await instance.dispatchUserCommand(input({ type: 'decrypto.teams.confirm' }));
      await instance.alarm();
    });
  });
  const authority = await stub.getSnapshot(room);
  const state = DECRYPTO_STATE_CODEC.parse(authority?.state);
  if (state.phase.kind !== 'playing') throw new Error(`Expected playing, got ${state.phase.kind}`);
  const game = state.phase.game;
  if (!game.encryptors) throw new Error('Missing encryptors');
  const { blue, purple } = game.encryptors;
  if (blue === null || purple === null || game.keywords === null)
    throw new Error('Missing private deal');
  const sender = await openRoomViewer(room, players[blue].access_token, DECRYPTO_STATE_CODEC);
  const opponent = await openRoomViewer(room, players[purple].access_token, DECRYPTO_STATE_CODEC);
  try {
    expect(await sender.sync()).toEqual(authority);
    expect(await opponent.sync()).toEqual(authority);
    sender.send('clues', {
      type: 'decrypto.clues.submit',
      gameSequence: state.gameSequence,
      round: game.round,
      clues: ['线索甲', '线索乙', '线索丙'],
    });
    const update = await sender.update();
    const other = await opponent.update();
    const receipt = await sender.receipt('clues');
    if (receipt.kind !== 'committed') throw new Error(receipt.reason);
    expect(receipt.snapshot).toEqual(update);
    expect(await sender.sync()).toEqual(update);
    expect(await opponent.sync()).toEqual(other);
    expect(other).toEqual(update);
    const current = await stub.getSnapshot(room);
    expect(update).toEqual(current);
    const full = update.state;
    if (full.phase.kind !== 'playing') throw new Error('Missing authority');
    expect(full.phase.game.keywords).toEqual(game.keywords);
    for (const [seat, own, hidden] of [
      [blue, 'blue', 'purple'],
      [purple, 'purple', 'blue'],
    ] as const) {
      const view = projectDecryptoStateForUser(full, players[seat].user.id);
      if (view.phase.kind !== 'playing') throw new Error('Missing playing view');
      const visible = view.phase.game;
      expect(visible.keywords?.[own]).toEqual(game.keywords[own]);
      expect(visible.codes[own]).toEqual(game.codes[own]);
      expect(visible.codes[hidden]).toEqual([1, 1, 1]);
      for (const word of game.keywords[hidden])
        expect(JSON.stringify(view)).not.toContain(JSON.stringify(word));
    }
  } finally {
    sender.close();
    opponent.close();
  }
});
