/**
 * Acceptance C3, D1, G1 and G2 on a real room Durable Object: what is read here is the
 * serialized HTTP receipt, sync frame, broadcast and replay each account receives.
 */

import {
  DEFAULT_FOREHEAD_CONFIG,
  FOREHEAD_STATE_CODEC,
  FOREHEAD_VIEW_CODEC,
  type ForeheadCommand,
  type ForeheadConfig,
  type ForeheadSeatPanel,
  type ForeheadState,
  type ForeheadView,
} from '@game-judge/game-engine/games/forehead/public';
import {
  createCommandFrame,
  createSyncFrame,
  parseServerFrame,
} from '@game-judge/game-engine/platform/realtime/protocol';
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import type { GameRoomRuntime } from '../../../platform/room/GameRoomRuntime';
import type { DispatchRoomResult } from '../../../platform/room/types';

const USERS = ['f-host', 'f-1', 'f-2', 'f-watch'] as const;
const CARD = /"[AIJ]\d\d"/;

beforeEach(async () => {
  await env.DB.batch(
    USERS.map((id) => env.DB.prepare('INSERT OR IGNORE INTO users (id) VALUES (?1)').bind(id)),
  );
});
afterEach(deleteCurrentRoomAlarms);

let nextRoomCode = 6722;

async function createRoom(config: Partial<ForeheadConfig>, seated: readonly string[]) {
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
  const identity = {
    roomId: stub.id.toString(),
    roomCode: String(nextRoomCode++),
    creationId: `forehead-${stub.id.toString().slice(0, 12)}`,
  };
  await initializeTestRoom(stub, {
    ...identity,
    gameType: 'forehead',
    hostUserId: 'f-host',
    config: { ...DEFAULT_FOREHEAD_CONFIG, ...config },
  });
  let serial = 0;
  const input = (
    command: ForeheadCommand,
    actorUserId = 'f-host',
    controlledSeat: number | null = null,
  ) => ({
    ...identity,
    commandId: `forehead:${serial++}`,
    actorUserId,
    controlledSeat,
    command,
  });
  /** The complete HTTP receipt of one command. */
  const send = (...args: Parameters<typeof input>) => stub.dispatchUserCommand(input(...args));
  const authority = async (): Promise<ForeheadState> => {
    const snapshot = await stub.getSnapshot(identity);
    if (snapshot === null) throw new Error('No room state');
    return FOREHEAD_STATE_CODEC.parse(snapshot.state);
  };
  const match = async () => {
    const { phase } = await authority();
    if (phase.kind !== 'playing') throw new Error(`Not playing: ${phase.kind}`);
    return phase.match;
  };
  const scope = async () => {
    const current = await match();
    return {
      gameSequence: (await authority()).gameSequence,
      turnSequence: current.turnSequence,
      seat: current.order[current.cursor],
    };
  };
  for (const [seat, userId] of seated.entries()) {
    await send({ type: 'room.seat.take', seat, profile: { displayName: userId } }, userId);
  }
  if (seated.length < (config.numberOfPlayers ?? 4)) await send({ type: 'room.seat.fillBots' });
  const begin = await send({
    type: 'forehead.game.begin',
    gameSequence: 0,
    expectedPhase: 'lobby',
  });
  return { stub, identity, input, send, authority, match, scope, begin };
}

function committedView(result: DispatchRoomResult) {
  if (result.kind !== 'decided' || result.result.kind !== 'committed') {
    throw new Error(`Not committed: ${JSON.stringify(result)}`);
  }
  return FOREHEAD_VIEW_CODEC.parse(result.result.snapshot.state);
}

function playing(view: ForeheadView) {
  if (view.phase.kind !== 'playing') throw new Error(`Not playing: ${view.phase.kind}`);
  return view.phase;
}

const candidates = (panel: ForeheadSeatPanel | { readonly kind: string }) => {
  if (panel.kind !== 'active' || !('candidateIds' in panel)) throw new Error(panel.kind);
  return panel.candidateIds;
};

/** How each of several commands that arrived together was decided. */
const decisions = (results: readonly DispatchRoomResult[]) =>
  results.map((result) => (result.kind === 'decided' ? result.result.kind : result.kind)).sort();

/** Opens one socket per account on the room and reads every frame each of them is sent. */
async function withSockets(
  room: Awaited<ReturnType<typeof createRoom>>,
  users: readonly string[],
  run: (link: {
    readonly instance: GameRoomRuntime;
    readonly sync: (userId: string) => Promise<ForeheadView>;
    readonly last: (userId: string) => Promise<unknown>;
    /** The view of the broadcast the account was sent last. */
    readonly broadcast: (userId: string) => Promise<ForeheadView>;
    readonly raw: (userId: string, text: string) => Promise<void>;
    /** The account's connection breaks, as the runtime reports it. */
    readonly drop: (userId: string) => Promise<void>;
  }) => Promise<void>,
) {
  await runInDurableObject(room.stub, async (instance: GameRoomRuntime, storage) => {
    const links = new Map(
      users.map((userId) => {
        const pair = new WebSocketPair();
        storage.acceptWebSocket(pair[1], [`user:${userId}`]);
        pair[1].serializeAttachment({ userId, connectedAtMs: Date.now() });
        const messages: unknown[] = [];
        pair[0].addEventListener('message', (event) => {
          if (typeof event.data === 'string') messages.push(JSON.parse(event.data));
        });
        pair[0].accept();
        return [userId, { pair, messages }];
      }),
    );
    const link = (userId: string) => {
      const found = links.get(userId);
      if (found === undefined) throw new Error(`No socket for ${userId}`);
      return found;
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const last = async (userId: string) => {
      await settle();
      return link(userId).messages.at(-1);
    };
    const raw = async (userId: string, text: string) => {
      await instance.webSocketMessage(link(userId).pair[1], text);
      await settle();
    };
    try {
      await run({
        instance,
        last,
        raw,
        broadcast: async (userId) => {
          const frame = parseServerFrame(await last(userId), FOREHEAD_VIEW_CODEC);
          if (frame.type !== 'STATE_UPDATE') throw new Error(`No broadcast for ${userId}`);
          return frame.snapshot.state;
        },
        drop: async (userId) => {
          await instance.webSocketClose(link(userId).pair[1], 1006, 'connection_lost', false);
          await settle();
        },
        sync: async (userId) => {
          await raw(userId, JSON.stringify(createSyncFrame(`sync-${userId}`, null)));
          const frame = parseServerFrame(await last(userId), FOREHEAD_VIEW_CODEC);
          if (frame.type !== 'SYNC_RESULT' || frame.outcome !== 'snapshot') {
            throw new Error('No sync snapshot');
          }
          return frame.snapshot.state;
        },
      });
    } finally {
      for (const { pair } of links.values()) pair[0].close();
    }
  });
}

it('sends each account its own view on the receipt, the first sync, broadcasts and replays', async () => {
  const room = await createRoom({ numberOfPlayers: 3 }, ['f-host', 'f-1', 'f-2']);
  const { players } = await room.match();
  const scope = await room.scope();
  // The host pressed start and still receives a player's view, not the deal.
  const start = playing(committedView(room.begin));
  expect(start.controlled).toEqual([]);
  expect(candidates(start.self)).toEqual(players[0].candidateIds);
  expect(JSON.stringify(room.begin)).not.toContain('answerId');

  await withSockets(room, USERS, async ({ instance, sync, last, broadcast, raw }) => {
    for (const [seat, userId] of ['f-host', 'f-1', 'f-2'].entries()) {
      const view = playing(await sync(userId));
      expect(candidates(view.self)).toEqual(players[seat].candidateIds);
      expect(JSON.stringify(await last(userId))).not.toContain('answerId');
    }
    const watching = await sync('f-watch');
    expect(playing(watching).self).toEqual({ kind: 'spectator' });
    expect(JSON.stringify(await last('f-watch'))).not.toMatch(CARD);

    // The turn opens at its question: having asked costs 1 at once and leaves the guess to settle.
    const guesser = players[scope.seat];
    await instance.dispatchUserCommand(
      room.input({ type: 'forehead.turn.ask', ...scope, asked: true }, guesser.userId!),
    );
    for (const userId of USERS) {
      const { board } = playing(await broadcast(userId));
      expect(board).toMatchObject({ turnSequence: scope.turnSequence, step: 'guess' });
      expect(board.seats[scope.seat].penalty).toBe(1);
    }
    // One miss: the guesser reads the card, everyone else only the new totals, 1 more for the card.
    const wrong = guesser.candidateIds.find((id) => id !== guesser.answerId)!;
    const command = room.input(
      { type: 'forehead.turn.guess', ...scope, cardId: wrong },
      guesser.userId!,
    );
    const receipt = playing(committedView(await instance.dispatchUserCommand(command)));
    expect(receipt.self).toMatchObject({ kind: 'active', wrongIds: [wrong] });
    for (const userId of USERS) {
      const view = playing(await broadcast(userId));
      expect(view.board.seats[scope.seat]).toMatchObject({ penalty: 2, ruledOutCount: 1 });
      if (userId === guesser.userId) expect(view.self).toMatchObject({ wrongIds: [wrong] });
      else if (userId === 'f-watch') expect(JSON.stringify(view)).not.toMatch(CARD);
      else expect(view.self).toMatchObject({ kind: 'active', wrongIds: [] });
    }
    // The same command again replays its receipt and changes nothing.
    await raw(
      guesser.userId!,
      JSON.stringify(
        createCommandFrame(command.commandId, command.roomCode, command.command, null),
      ),
    );
    const replay = parseServerFrame(await last(guesser.userId!), FOREHEAD_VIEW_CODEC);
    expect(replay).toMatchObject({
      type: 'COMMAND_RESULT',
      outcome: 'decided',
      result: { kind: 'committed' },
    });
  });
  expect((await room.match()).players.flatMap((player) => player.wrongIds)).toHaveLength(1);
});

it('settles each step of a turn once for two devices pressing at once and rejects the late command', async () => {
  const room = await createRoom({ numberOfPlayers: 2, themes: ['animals', 'jobs'] }, [
    'f-host',
    'f-1',
  ]);
  const scope = await room.scope();
  const userId = scope.seat === 0 ? 'f-host' : 'f-1';
  const asks = async () => (await room.match()).players.map((player) => player.askCount);
  // The start names no packs: the room's own are dealt, and the deal charges nobody.
  expect(await room.match()).toMatchObject({ themes: ['animals', 'jobs'], step: 'ask' });
  expect(await asks()).toEqual([0, 0]);
  const ask = { type: 'forehead.turn.ask', ...scope, asked: true } as const;
  const pass = { type: 'forehead.turn.pass', ...scope } as const;
  // The card can only be left once the question is settled.
  expect(await room.send(pass, userId)).toMatchObject({
    result: { kind: 'rejected', reason: 'forehead_turn_stale' },
  });
  const charged = [0, 1].map((seat) => (seat === scope.seat ? 1 : 0));
  expect(decisions(await Promise.all([room.send(ask, userId), room.send(ask, userId)]))).toEqual([
    'committed',
    'rejected',
  ]);
  expect(await asks()).toEqual(charged);
  expect(decisions(await Promise.all([room.send(pass, userId), room.send(pass, userId)]))).toEqual([
    'committed',
    'rejected',
  ]);
  // The other seat's turn opened at its question, which costs nothing until it is answered.
  expect(await room.match()).toMatchObject({ turnSequence: scope.turnSequence + 1, step: 'ask' });
  expect(await asks()).toEqual(charged);
  const lateSkip = await room.send({ type: 'forehead.turn.skip', ...scope });
  expect(lateSkip).toMatchObject({
    result: { kind: 'rejected', reason: 'forehead_skip_target_changed' },
  });
  const late = await room.send(pass, userId);
  expect(late).toMatchObject({ result: { kind: 'rejected', reason: 'forehead_turn_stale' } });
  expect(JSON.stringify(late)).not.toMatch(CARD);
});

it('tells the table how many cards a seat crossed out and only that seat which ones', async ({
  onTestFinished,
}) => {
  const room = await createRoom({ numberOfPlayers: 3 }, ['f-host', 'f-1', 'f-2']);
  const marked = (await room.match()).players[1].candidateIds.slice(0, 3);
  await withSockets(room, USERS, async ({ instance, sync, broadcast }) => {
    const seen: (readonly [string, ForeheadView])[] = [];
    for (const userId of USERS) seen.push([userId, await sync(userId)]);
    const info = vi.spyOn(console, 'info');
    onTestFinished(() => info.mockRestore());
    const receipt = await instance.dispatchUserCommand(
      room.input(
        {
          type: 'forehead.marks.set',
          gameSequence: 1,
          expectedPhase: 'playing',
          seat: 1,
          excludedIds: marked,
        },
        'f-1',
      ),
    );
    expect(playing(committedView(receipt)).self).toMatchObject({ excludedIds: marked });
    for (const [userId, before] of seen) {
      const phase = playing(before);
      // The count on the board is all that changes for anyone but the seat itself.
      expect(await broadcast(userId)).toEqual({
        ...before,
        phase: {
          ...phase,
          board: {
            ...phase.board,
            seats: phase.board.seats.map((entry) =>
              entry.seat === 1 ? { ...entry, ruledOutCount: 3 } : entry,
            ),
          },
          self: userId === 'f-1' ? { ...phase.self, excludedIds: marked } : phase.self,
        },
      });
    }
    // Crossing out happens all the time and moves no phase: it stays out of the command log.
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/room command decided|room state delivery/);
  });
});

it('takes a removed player’s cards away on the broadcast, the reconnect and an old receipt', async () => {
  const room = await createRoom({ numberOfPlayers: 3 }, ['f-host', 'f-1', 'f-2']);
  await withSockets(room, ['f-1', 'f-2'], async ({ instance, sync, last, raw }) => {
    const [crossed] = candidates(playing(await sync('f-1')).self);
    // f-1 crosses a card out first, so a receipt with their panel exists.
    const marks = room.input(
      {
        type: 'forehead.marks.set',
        gameSequence: 1,
        expectedPhase: 'playing',
        seat: 1,
        excludedIds: [crossed],
      },
      'f-1',
    );
    expect(playing(committedView(await instance.dispatchUserCommand(marks))).self).toMatchObject({
      kind: 'active',
      excludedIds: [crossed],
    });
    await instance.dispatchUserCommand(
      room.input({
        type: 'forehead.player.remove',
        gameSequence: 1,
        expectedPhase: 'playing',
        seat: 1,
        expectedUserId: 'f-1',
      }),
    );
    const assertRevoked = async () => {
      const text = JSON.stringify(await last('f-1'));
      expect(text).not.toMatch(CARD);
      expect(text).toContain('"self":{"kind":"removed"}');
    };
    await assertRevoked();
    await sync('f-1');
    await assertRevoked();
    // Replaying the old receipt must not bring the old panel back.
    await raw(
      'f-1',
      JSON.stringify(createCommandFrame(marks.commandId, marks.roomCode, marks.command, null)),
    );
    expect(JSON.stringify(await last('f-1'))).not.toMatch(CARD);
    // The table still sees the identity it saw before.
    expect(playing(await sync('f-2')).self).toMatchObject({
      others: expect.arrayContaining([expect.objectContaining({ seat: 1 })]) as unknown,
    });
  });
  const denied = await room.send(
    { type: 'forehead.turn.pass', ...(await room.scope()), seat: 1 },
    'f-1',
  );
  expect(denied).toMatchObject({ result: { kind: 'rejected', reason: 'not_seated' } });
});

it('shields the playing host’s own card in every test seat they control', async () => {
  const room = await createRoom({ numberOfPlayers: 4 }, ['f-host', 'f-1']);
  const { players } = await room.match();
  await withSockets(room, ['f-host', 'f-1'], async ({ instance, sync, broadcast }) => {
    const host = playing(await sync('f-host'));
    const own = candidates(host.self);
    expect(own).toHaveLength(24);
    expect(host.controlled.map((panel) => panel.seat)).toEqual([2, 3]);
    for (const panel of host.controlled) {
      const shown = candidates(panel);
      expect(shown).toHaveLength(25);
      expect(own.filter((id) => !shown.includes(id))).toEqual([]);
      expect(panel.others.map((other) => other.seat)).not.toContain(0);
      expect(shown.filter((id) => !own.includes(id))).toEqual([players[panel.seat].answerId]);
    }
    expect(playing(await sync('f-1')).controlled).toEqual([]);
    // The host crosses out for a test seat from the same shielded panel: all 25 cards can go, so
    // no refusal tells which of them is the host's own.
    const all = candidates(host.controlled[0]);
    const receipt = await instance.dispatchUserCommand(
      room.input(
        {
          type: 'forehead.marks.set',
          gameSequence: 1,
          expectedPhase: 'playing',
          seat: 2,
          excludedIds: all,
        },
        'f-host',
        2,
      ),
    );
    expect(playing(committedView(receipt)).controlled[0]).toMatchObject({
      seat: 2,
      excludedIds: all,
    });
    expect(playing(await broadcast('f-1')).board.seats[2].ruledOutCount).toBe(25);
  });
  // Only the host may act for a test seat, and never for a human one.
  const scope = await room.scope();
  for (const [userId, seat, reason] of [
    ['f-1', 2, 'not_host'],
    ['f-host', 1, 'controlled_seat_not_bot'],
  ] as const) {
    expect(
      await room.send({ type: 'forehead.turn.ask', ...scope, asked: true }, userId, seat),
    ).toMatchObject({ result: { kind: 'rejected', reason } });
  }
});

it('keeps the turn, the seat and the cards of an acting player whose connection breaks', async () => {
  const room = await createRoom({ numberOfPlayers: 2 }, ['f-host', 'f-1']);
  const userId = (await room.scope()).seat === 0 ? 'f-host' : 'f-1';
  const before = await room.authority();
  let panel: unknown;
  await withSockets(room, [userId], async ({ sync, drop }) => {
    panel = playing(await sync(userId)).self;
    expect(panel).toMatchObject({ kind: 'active', wrongIds: [] });
    await drop(userId);
  });
  expect(await room.authority()).toEqual(before);
  await withSockets(room, [userId], async ({ sync }) => {
    expect(playing(await sync(userId)).self).toEqual(panel);
  });
  expect(await room.authority()).toEqual(before);
});
