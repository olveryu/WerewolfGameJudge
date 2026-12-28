/**
 * SocketChannel — one room WebSocket at a time, with strict inbound parsing.
 *
 * Owns socket creation (URL, token), teardown and frame decoding. Every socket carries the
 * reducer's generation so late events from a replaced socket are ignored. A frame that fails
 * the shared parser or a full-only stream whose broadcast revision does not advance closes with
 * 1002. Reconnection, timers and status live in `LinkRuntime`; this class has no policy.
 */
import { type GameType, parseGameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { RoomLocator } from '@game-judge/game-engine/platform/protocol/roomLocator';
import type {
  BaseGameState,
  GameStateCodec,
} from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { REALTIME_CLOSE_CODE } from '@game-judge/game-engine/platform/realtime/closeCodes';
import {
  KEEPALIVE_REQUEST,
  KEEPALIVE_RESPONSE,
} from '@game-judge/game-engine/platform/realtime/keepalive';
import {
  type ClientFrame,
  type DeltaFrame,
  parseIncrementalFrame,
  parseServerFrame,
  type RevisionReceipt,
  type ServerFrame,
} from '@game-judge/game-engine/platform/realtime/protocol';

export interface SocketChannelEvents<TState extends BaseGameState<string>> {
  onOpen(generation: number): void;
  onClose(generation: number, code: number, reason: string): void;
  onFrame(generation: number, frame: ServerFrame<TState>): void;
  onIncremental?(generation: number, frame: DeltaFrame | RevisionReceipt): void;
  onPong(generation: number): void;
  /** The channel already closed the socket with 1002; the runtime decides what that means. */
  onProtocolError(generation: number, error: Error): void;
}

/** Structural subset of the WebSocket API this channel uses; browser `WebSocket` satisfies it. */
export interface RealtimeSocket {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  onclose: ((event: { readonly code: number; readonly reason: string }) => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(code: number, reason: string): void;
}

/** `WebSocket.OPEN`; duplicated so the channel does not read a global constructor. */
const SOCKET_OPEN = 1;

/**
 * Outcome of a token lookup before an upgrade. `none` is terminal (no session → 4002);
 * `unavailable` is a transient failure to reach the auth endpoint and counts as one failed attempt.
 */
export type AccessTokenOutcome =
  | { readonly kind: 'token'; readonly token: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'unavailable' };

export interface SocketChannelOptions<TState extends BaseGameState<string>> {
  readonly baseUrl: string;
  readonly codec: GameStateCodec<TState>;
  readonly accessToken: () => Promise<AccessTokenOutcome>;
  readonly createSocket: (url: string) => RealtimeSocket;
  readonly events: SocketChannelEvents<TState>;
}

interface ActiveSocket {
  readonly roomId: string;
  readonly generation: number;
  readonly socket: RealtimeSocket;
  lastRevision: number;
}

export class SocketChannel<TState extends BaseGameState<string>> {
  readonly gameType: GameType;
  readonly #options: SocketChannelOptions<TState>;
  #active: ActiveSocket | null = null;
  /** Generation whose open() is still awaiting a token; superseded opens are dropped. */
  #opening: number | null = null;

  constructor(options: SocketChannelOptions<TState>) {
    if (!/^wss?:\/\//.test(options.baseUrl)) {
      throw new Error('SocketChannel baseUrl must use ws:// or wss://');
    }
    this.gameType = parseGameType(options.codec.gameType);
    this.#options = options;
  }

  /**
   * Open a socket for `generation`. A missing session closes 4002 and an unreachable auth
   * endpoint closes 1006, so the reducer sees the same close path as a failed upgrade.
   */
  async open(generation: number, room: RoomLocator): Promise<void> {
    this.closeActive(1000, 'superseded');
    this.#opening = generation;
    const outcome = await this.#options.accessToken();
    if (this.#opening !== generation) return;
    this.#opening = null;
    if (outcome.kind === 'none') {
      this.#options.events.onClose(generation, REALTIME_CLOSE_CODE.AUTH_REJECTED, 'no_token');
      return;
    }
    if (outcome.kind === 'unavailable') {
      this.#options.events.onClose(generation, 1006, 'token_unavailable');
      return;
    }

    const url =
      `${this.#options.baseUrl}/ws?roomCode=${encodeURIComponent(room.roomCode)}` +
      `&roomId=${encodeURIComponent(room.roomId)}&token=${encodeURIComponent(outcome.token)}`;
    const socket = this.#options.createSocket(url);
    const active: ActiveSocket = { roomId: room.roomId, generation, socket, lastRevision: 0 };
    this.#active = active;

    socket.onopen = () => {
      if (this.#active !== active) return;
      this.#options.events.onOpen(generation);
    };
    socket.onmessage = (event) => {
      if (this.#active !== active) return;
      this.#receive(active, event.data);
    };
    socket.onclose = (event) => {
      if (this.#active !== active) return;
      this.#active = null;
      this.#options.events.onClose(generation, event.code, event.reason);
    };
    socket.onerror = () => {
      // Browsers always follow onerror with onclose; the close code is the diagnostic.
    };
  }

  /** Send a client frame on the socket of `generation`; false when that socket is not open. */
  send(generation: number, frame: ClientFrame): boolean {
    return this.#sendText(generation, JSON.stringify(frame));
  }

  ping(generation: number): boolean {
    return this.#sendText(generation, KEEPALIVE_REQUEST);
  }

  /** Close the socket of `generation` if it is still the active one. */
  close(generation: number, code: number, reason: string): void {
    if (this.#opening === generation) this.#opening = null;
    if (this.#active?.generation !== generation) return;
    this.closeActive(code, reason);
  }

  closeActive(code: number, reason: string): void {
    const active = this.#active;
    if (active === null) return;
    this.#active = null;
    active.socket.onopen = null;
    active.socket.onmessage = null;
    active.socket.onclose = null;
    active.socket.onerror = null;
    active.socket.close(code, reason);
  }

  #sendText(generation: number, text: string): boolean {
    const active = this.#active;
    if (active === null || active.generation !== generation) return false;
    if (active.socket.readyState !== SOCKET_OPEN) return false;
    active.socket.send(text);
    return true;
  }

  #receive(active: ActiveSocket, data: unknown): void {
    if (data === KEEPALIVE_RESPONSE) {
      this.#options.events.onPong(active.generation);
      return;
    }
    let frame: ServerFrame<TState> | DeltaFrame | RevisionReceipt;
    const { events, codec } = this.#options;
    try {
      if (typeof data !== 'string') throw new Error('Realtime frame must be text');
      const raw: unknown = JSON.parse(data);
      const incremental = events.onIncremental
        ? parseIncrementalFrame(raw, active.roomId, codec.gameType)
        : null;
      frame = incremental ?? parseServerFrame(raw, codec);
      if (frame.type === 'STATE_UPDATE' && !('delta' in frame) && !events.onIncremental) {
        if (frame.snapshot.revision <= active.lastRevision) {
          throw new Error(
            `STATE_UPDATE revision ${frame.snapshot.revision} did not advance from ${active.lastRevision}`,
          );
        }
        active.lastRevision = frame.snapshot.revision;
      }
    } catch (error) {
      const failure = events.onIncremental
        ? new Error('Invalid room stream frame')
        : error instanceof Error
          ? error
          : new Error('Realtime frame handling threw a non-Error value', { cause: error });
      this.closeActive(REALTIME_CLOSE_CODE.PROTOCOL_ERROR, 'protocol_error');
      this.#options.events.onProtocolError(active.generation, failure);
      return;
    }
    if ('roomId' in frame) events.onIncremental!(active.generation, frame);
    else events.onFrame(active.generation, frame);
  }
}
