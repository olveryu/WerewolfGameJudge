/** Bundled into a disposable workerd DO by room-capacity.mjs. No D1 or network delivery. */
import { RoomGateway as BaselineGateway } from 'baseline-gateway';
import { CommandPipeline as Baseline } from 'baseline-pipeline';

import { getWorkerGameModule } from '../../packages/api-worker/src/games/catalog.ts';
import { CommandPipeline } from '../../packages/api-worker/src/platform/commands/CommandPipeline.ts';
import { EffectOutbox } from '../../packages/api-worker/src/platform/commands/EffectOutbox.ts';
import { RoomStateStore } from '../../packages/api-worker/src/platform/commands/RoomStateStore.ts';
import { RoomGateway } from '../../packages/api-worker/src/platform/realtime/RoomGateway.ts';

/** Use real DO alarms and socket attachments, controlling only clock, pings and wake delivery. */
export async function idle(ctx, layout, count) {
  const Gateway = layout === 'old' ? BaselineGateway : RoomGateway;
  const start = Date.now() + 3_600_000;
  let now = start;
  let alarms = 0;
  const raw = ctx.storage;
  const storage = {
    getAlarm: raw.getAlarm.bind(raw),
    setAlarm(at) {
      alarms++;
      return raw.setAlarm(at);
    },
  };
  const gateway = new Gateway(
    {
      storage,
      acceptWebSocket: ctx.acceptWebSocket.bind(ctx),
      setWebSocketAutoResponse: ctx.setWebSocketAutoResponse.bind(ctx),
      getWebSockets: ctx.getWebSockets.bind(ctx),
      getWebSocketAutoResponseTimestamp(socket) {
        const index = Number(socket.deserializeAttachment().userId);
        const age = (now - start + Math.floor((25000 * index) / count)) % 25000;
        return new Date(Math.max(start, now - age));
      },
    },
    {},
    {},
  );
  const clients = [];
  for (let i = 0; i < count; i++) {
    const pair = new globalThis.WebSocketPair();
    await gateway.accept(pair[1], String(i), now);
    pair[0].accept();
    clients.push(pair[0]);
  }
  while (now < start + 1_800_000) {
    const next = await raw.getAlarm();
    if (next === null || next <= now) throw Error('Sweep did not advance');
    now = next;
    await raw.deleteAlarm();
    gateway.sweep(now);
    if (now < start + 1_800_000) await storage.setAlarm(gateway.nextSweepAt(now));
  }
  if (ctx.getWebSockets().filter((socket) => socket.readyState === WebSocket.OPEN).length !== count)
    throw Error('Healthy peer closed');
  for (const client of clients) client.close();
  return { layout, count, alarms, elapsedMs: now - start };
}

/** Exercise actual transactions and lease writes; acknowledge each effect without external I/O. */
export async function play(raw, layout, count, gameType) {
  const cursors = [];
  let alarms = 0;
  const storage = {
    transaction: raw.transaction.bind(raw),
    transactionSync: raw.transactionSync.bind(raw),
    getAlarm: raw.getAlarm.bind(raw),
    setAlarm(at) {
      alarms++;
      return raw.setAlarm(at);
    },
    sql: {
      exec(...args) {
        const cursor = raw.sql.exec(...args);
        cursors.push(cursor);
        return cursor;
      },
    },
  };
  const roomState = new RoomStateStore(storage, getWorkerGameModule);
  const outbox = new EffectOutbox(storage);
  const Pipeline = layout === 'old' ? Baseline : CommandPipeline;
  const pipeline = new Pipeline({
    storage,
    roomState,
    outbox,
    resolveGameModule: getWorkerGameModule,
  });
  const roomCode = '1234';
  const config =
    gameType === 'werewolf'
      ? {
          templateRoles: [
            'wolf',
            'wolf',
            'wolf',
            'wolf',
            'seer',
            'witch',
            'guard',
            'hunter',
            'villager',
            'villager',
            'villager',
            'villager',
          ],
        }
      : { numberOfPlayers: count, cardsPerPlayer: 8 };
  let now = Date.now() + 3_600_000;
  const initial = roomState.initialize(
    { roomCode, creationId: 'sample', hostUserId: 'p0', gameType, config },
    now,
  );
  if (!initial.success) throw Error(initial.reason);
  cursors.length = 0;
  let snapshot = initial.snapshot;
  let commands = 0;
  let effects = 0;
  async function send(seat, command) {
    now = Math.max(now + 1000, snapshot.state.round?.success?.until ?? 0);
    const request = {
      roomCode,
      commandId: `sample:${++commands}`,
      actor: { kind: 'user', userId: `p${seat}` },
      controlledSeat: null,
      command,
    };
    const decision = await raw.transaction(() =>
      pipeline.dispatchInTransaction(roomState.read(), request, now),
    );
    if (decision.result.kind !== 'committed' || decision.result.outcome.kind !== 'success')
      throw Error(`${command.type}: ${decision.result.reason ?? decision.result.outcome.kind}`);
    snapshot = decision.result.snapshot;
    if ((await raw.getAlarm()) !== null) {
      await raw.deleteAlarm();
      for (;;) {
        const claim = await outbox.claimNextDue(now);
        if (claim.kind === 'empty') break;
        if (claim.kind !== 'claimed') throw Error('Unexpected claim');
        outbox.markSucceeded(claim.effect.id, now);
        effects++;
      }
      await raw.deleteAlarm();
    }
  }
  for (let seat = 0; seat < count; seat++)
    await send(seat, { type: 'room.seat.take', seat, profile: { displayName: `Player ${seat}` } });
  if (gameType === 'werewolf') {
    await send(0, { type: 'werewolf.roles.assign', gameSequence: 0 });
    const { gameSequence } = snapshot.state;
    for (let seat = 0; seat < count; seat++)
      await send(seat, { type: 'werewolf.role.viewed', gameSequence });
    await send(0, { type: 'werewolf.game.begin', gameSequence });
  } else {
    await send(0, { type: 'spotmatch.game.begin' });
    for (let i = 0; i < 7 * count + 1; i++) {
      const seat = i % count;
      const { round } = snapshot.state;
      const { top } = round.players[seat];
      await send(seat, {
        type: 'spotmatch.card.claim',
        roundId: round.roundId,
        centralInstanceId: round.central.instanceId,
        topInstanceId: top.instanceId,
        symbolId: top.symbols.find((symbol) => round.central.symbols.includes(symbol)),
      });
    }
    if (snapshot.state.phase.kind !== 'ended') throw Error('Expected completed round');
  }
  const read = cursors.reduce((sum, cursor) => sum + cursor.rowsRead, 0);
  const written = cursors.reduce((sum, cursor) => sum + cursor.rowsWritten, 0);
  return { commands, effects, revision: snapshot.revision, alarms, read, written };
}
