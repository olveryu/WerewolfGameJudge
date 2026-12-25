import {
  DEFAULT_SPOTMATCH_CONFIG,
  projectSpotmatchStateForUser,
  SPOTMATCH_REASONS,
  SPOTMATCH_STATE_CODEC,
  type SpotmatchCommand,
} from '@game-judge/game-engine/games/spotmatch/public';
import { env } from 'cloudflare:test';
import { afterEach, expect, it } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import { openRoomViewer } from '../../../../test/roomViewer';
import { createAnonymousSession } from '../../../../test/uploadTestSupport';

afterEach(deleteCurrentRoomAlarms);

it('shares both hands, accepts claims only for the acting seat and replays the original receipt', async () => {
  const host = await createAnonymousSession();
  const player = await createAnonymousSession();
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
  const identity = {
    roomId: stub.id.toString(),
    roomCode: '6721',
    creationId: 'spotmatch-shared',
  };
  await initializeTestRoom(stub, {
    ...identity,
    gameType: 'spotmatch',
    hostUserId: host.user.id,
    config: { ...DEFAULT_SPOTMATCH_CONFIG, numberOfPlayers: 2 },
  });
  let serial = 0;
  const input = (command: SpotmatchCommand, actorUserId = host.user.id) => ({
    ...identity,
    commandId: `room:${serial++}`,
    actorUserId,
    controlledSeat: null,
    command,
  });
  await stub.dispatchUserCommand(
    input({ type: 'room.seat.take', seat: 0, profile: { displayName: 'H' } }),
  );
  await stub.dispatchUserCommand(
    input({ type: 'room.seat.take', seat: 1, profile: { displayName: 'P' } }, player.user.id),
  );
  const start = await stub.dispatchUserCommand(input({ type: 'spotmatch.game.begin' }));
  if (start.kind !== 'decided' || start.result.kind !== 'committed')
    throw new Error('Start failed');
  expect(start.result.snapshot).toEqual(await stub.getSnapshot(identity));
  const { round } = SPOTMATCH_STATE_CODEC.parse(start.result.snapshot.state);
  if (!round || !round.players[0].top || !round.players[1].top) throw new Error('Missing hands');
  const hostCard = round.players[0].top;
  const playerCard = round.players[1].top;
  const wrong = input({
    type: 'spotmatch.card.claim',
    roundId: round.roundId,
    centralInstanceId: round.central.instanceId,
    topInstanceId: hostCard.instanceId,
    symbolId: hostCard.symbols.find((symbol) => !round.central.symbols.includes(symbol))!,
  });
  const first = await stub.dispatchUserCommand(wrong);
  if (first.kind !== 'decided' || first.result.kind !== 'committed')
    throw new Error('Wrong did not commit');
  expect(first.result.outcome.kind).toBe('domainRejected');
  const hostSocket = await openRoomViewer(identity, host.access_token, SPOTMATCH_STATE_CODEC);
  const playerSocket = await openRoomViewer(identity, player.access_token, SPOTMATCH_STATE_CODEC);
  try {
    const synced = await playerSocket.sync();
    expect(synced).toEqual(first.result.snapshot);
    expect(await hostSocket.sync()).toEqual(synced);
    expect(synced.state.round!.players[0].mistakes).toBe(1);
    expect(synced.state.round!.players[0].lastMistake).not.toBeNull();
    const playerView = projectSpotmatchStateForUser(synced.state, player.user.id);
    expect(playerView.round!.players[0]).toMatchObject({ top: null, lastMistake: null });
    expect(playerView.round!.players[1].top).toEqual(playerCard);
    const claim = {
      type: 'spotmatch.card.claim',
      roundId: round.roundId,
      centralInstanceId: round.central.instanceId,
      topInstanceId: playerCard.instanceId,
      symbolId: playerCard.symbols.find((symbol) => round.central.symbols.includes(symbol))!,
    } as const;
    hostSocket.send('other-hand', claim);
    expect(await hostSocket.receipt('other-hand')).toMatchObject({
      kind: 'rejected',
      reason: SPOTMATCH_REASONS.stale,
    });
    playerSocket.send('claim', claim);
    const update = await playerSocket.update();
    expect(await hostSocket.update()).toEqual(update);
    expect(update).toEqual(await stub.getSnapshot(identity));
    expect(update.state.round!.central).toEqual(playerCard);
    expect(update.state.round!.players[0].top).toEqual(hostCard);
    const hostView = projectSpotmatchStateForUser(update.state, host.user.id);
    expect(hostView.round!.players[0].top).toEqual(hostCard);
    expect(hostView.round!.players[1].top).toBeNull();
    const receipt = await playerSocket.receipt('claim');
    if (receipt.kind !== 'committed') throw new Error(receipt.reason);
    expect(receipt.snapshot).toEqual(update);
    playerSocket.send('claim', claim);
    expect(await playerSocket.receipt('claim')).toEqual(receipt);
    expect(await stub.dispatchUserCommand(wrong)).toEqual({ ...first, isReplay: true });
    expect(await hostSocket.sync()).toEqual(update);
    expect(await playerSocket.sync()).toEqual(update);
  } finally {
    hostSocket.close();
    playerSocket.close();
  }
});
