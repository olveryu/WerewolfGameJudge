import { parseGameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { RoomLocator } from '@game-judge/game-engine/platform/protocol/roomLocator';
import type {
  BaseGameState,
  GameStateCodec,
} from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import {
  createCommandFrame,
  createSyncFrame,
  parseServerFrame,
} from '@game-judge/game-engine/platform/realtime/protocol';
import { SELF } from 'cloudflare:test';
import { expect, vi } from 'vitest';

/** Capture the wire payload before parsing so a stripping codec cannot hide an extra field. */
export async function openRoomViewer<T extends BaseGameState<string>>(
  room: RoomLocator,
  token: string,
  codec: GameStateCodec<T>,
) {
  const gameType = parseGameType(codec.gameType);
  const query = new URLSearchParams({ roomCode: room.roomCode, roomId: room.roomId, token });
  const { webSocket: socket } = await SELF.fetch(`https://test.local/ws?${query}`, {
    headers: { Upgrade: 'websocket' },
  });
  if (socket === null) throw new Error('Missing viewer socket');
  const messages: string[] = [];
  socket.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string') throw new Error('Expected text frame');
    messages.push(data);
  });
  socket.accept();
  let serial = 0;
  async function nextWire(): Promise<unknown> {
    await vi.waitFor(() => expect(messages.length).toBeGreaterThan(0));
    return JSON.parse(messages.shift()!);
  }
  async function next() {
    const raw = await nextWire();
    const frame = parseServerFrame(raw, codec);
    expect(raw).toEqual(frame);
    return frame;
  }
  return {
    close: () => socket.close(),
    nextWire,
    async sync() {
      const requestId = `sync-${++serial}`;
      socket.send(JSON.stringify(createSyncFrame(gameType, requestId, null)));
      const frame = await next();
      if (frame.type !== 'SYNC_RESULT' || frame.outcome !== 'snapshot')
        throw new Error(`Expected sync, got ${frame.type}`);
      expect(frame.requestId).toBe(requestId);
      return frame.snapshot;
    },
    async update() {
      const frame = await next();
      if (frame.type !== 'STATE_UPDATE') throw new Error(`Expected broadcast, got ${frame.type}`);
      return frame.snapshot;
    },
    send(commandId: string, command: object) {
      socket.send(
        JSON.stringify(createCommandFrame(gameType, commandId, room.roomCode, command, null)),
      );
    },
    async receipt(commandId: string) {
      const frame = await next();
      if (frame.type !== 'COMMAND_RESULT' || frame.outcome !== 'decided')
        throw new Error(`Expected decision, got ${frame.type}`);
      expect(frame.commandId).toBe(commandId);
      return frame.result;
    },
  };
}
