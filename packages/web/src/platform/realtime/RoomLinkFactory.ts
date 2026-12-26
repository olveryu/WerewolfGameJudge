/** Production composition of RoomLink: one lease and one outbox store shared by every game. */
import { newRequestId } from '@game-judge/game-engine/platform/identifiers';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { secureRng } from '@game-judge/game-engine/platform/random';
import { REALTIME_CLOSE_CODE } from '@game-judge/game-engine/platform/realtime/closeCodes';
import * as Sentry from '@sentry/react';

import { API_BASE_URL } from '@/config/api';
import { platformEnvironment } from '@/platform/env/PlatformEnvironment';
import { apiClient } from '@/platform/http/client';
import { storage } from '@/platform/storage/localStorage';
import { realtimeLog } from '@/utils/logger';

import type { HeldCommand } from './heldCommands';
import { createOutboxStorage } from './outboxStorage';
import { createRoomLease, type RoomLease, RoomLinkImpl, type RoomStateDecoder } from './RoomLink';
import type { RealtimeSocket } from './SocketChannel';
import type { InboxWakeReason, RoomLink } from './types';

/** Project the browser WebSocket onto the channel port; handlers receive only what the port names. */
function openBrowserSocket(url: string): RealtimeSocket {
  const socket = new WebSocket(url);
  const port: RealtimeSocket = {
    get readyState() {
      return socket.readyState;
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send: (data) => socket.send(data),
    // Browsers cannot send reserved protocol close codes; the runtime still reports the error.
    close: (code, reason) =>
      socket.close(code === REALTIME_CLOSE_CODE.PROTOCOL_ERROR ? 1000 : code, reason),
  };
  socket.onopen = () => port.onopen?.();
  socket.onmessage = (event) => port.onmessage?.({ data: event.data });
  socket.onclose = (event) => port.onclose?.({ code: event.code, reason: event.reason });
  socket.onerror = () => port.onerror?.();
  return port;
}

export interface RoomLinkFactory {
  create<TState extends BaseGameState<string>, TCommand extends object>(
    codec: RoomStateDecoder<TState>,
  ): RoomLink<TState, TCommand>;
  /**
   * Closes every link bound to another room or user than `scope`. A room's link outlives its room
   * page while the user is on that room's subpages (settings, config, guide), whose routes carry
   * the same room code; it is released once the route leaves the room or the user changes.
   */
  releaseOutside(scope: RoomFlowScope): void;
}

/** The room the current route belongs to and the signed-in user; null when there is none. */
export interface RoomFlowScope {
  readonly roomCode: string | null;
  readonly userId: string | null;
}

interface ReleasableLink {
  readonly isOutside: (scope: RoomFlowScope) => boolean;
  readonly close: () => void;
}

export interface RoomLinkFactoryOptions {
  /** Called on every INBOX_HINT frame and whenever a link becomes live. */
  readonly onInboxWake: (reason: InboxWakeReason) => void;
  /** Called with the commands the active link holds until it is live, on every change. */
  readonly onHeldCommands: (commands: readonly HeldCommand[]) => void;
}

export function createRoomLinkFactory(options: RoomLinkFactoryOptions): RoomLinkFactory {
  const lease: RoomLease = createRoomLease();
  const outboxStorage = createOutboxStorage(storage, Date.now, (error) => {
    realtimeLog.error('room command outbox recovery issue', {}, error);
    Sentry.captureException(error);
  });
  const socketBaseUrl = API_BASE_URL.replace(/^http/, 'ws');
  const links: ReleasableLink[] = [];
  return {
    create: (codec) => {
      const link = new RoomLinkImpl({
        codec,
        api: apiClient,
        lease,
        socketBaseUrl,
        environment: platformEnvironment,
        outboxStorage,
        captureOutboxError: (error) => Sentry.captureException(error),
        newCommandId: newRequestId,
        createSocket: openBrowserSocket,
        now: Date.now,
        random: secureRng,
        setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
        clearTimeout: (handle) => clearTimeout(handle),
        onProtocolError: (error) => {
          realtimeLog.error('realtime protocol error', {}, error);
          Sentry.captureException(error);
        },
        onInboxWake: options.onInboxWake,
        onHeldCommands: options.onHeldCommands,
      });
      links.push({
        isOutside: ({ roomCode, userId }) => {
          const { identity } = link.getSnapshot();
          return (
            identity !== null && (identity.room.roomCode !== roomCode || identity.userId !== userId)
          );
        },
        close: () => link.close(),
      });
      return link;
    },
    releaseOutside: (scope) => {
      for (const link of links) {
        if (link.isOutside(scope)) link.close();
      }
    },
  };
}
