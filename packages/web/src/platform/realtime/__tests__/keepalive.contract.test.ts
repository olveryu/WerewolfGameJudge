/**
 * Keepalive contract: the client's link state machine and the server's half-open rule, composed.
 *
 * Each side owns half of the contract in `@game-judge/game-engine/platform/realtime/keepalive`:
 * the client sends a keepalive on its own clock, the server may close a socket whose last
 * keepalive is stale. Neither half can be judged alone, so this drives the real reducer along a
 * timeline and applies the server's rule to it second by second.
 */
import {
  isKeepaliveStale,
  KEEPALIVE_STALE_AFTER_MS,
} from '@game-judge/game-engine/platform/realtime/keepalive';

import {
  createInitialContext,
  type LinkContext,
  type LinkEvent,
  reduceLink,
  type TimerKind,
} from '@/platform/realtime/linkReducer';

const SECOND_MS = 1_000;
/** How long the server takes to answer a ping or a sync. */
const SERVER_REPLY_DELAY_MS = 50;
const SIMULATED_MS = 5 * KEEPALIVE_STALE_AFTER_MS;

interface Scenario {
  /** The room broadcasts a state update this often; never when null. */
  readonly broadcastEveryMs: number | null;
  /** The page alternates between visible and hidden for these durations; always visible when null. */
  readonly visibility: { readonly visibleMs: number; readonly hiddenMs: number } | null;
}

/**
 * Run one socket for {@link SIMULATED_MS}, executing the reducer's effects as the runtime does
 * and answering its pings and syncs as the server does.
 *
 * @returns for every second, whether the server would close the socket as half-open
 */
function runSocket({ broadcastEveryMs, visibility }: Scenario): boolean[] {
  let nowMs = 0;
  let requestCounter = 0;
  let context: LinkContext = createInitialContext({ online: true, visible: true, nowMs });
  const timers = new Map<TimerKind, number>();
  const serverReplies: { readonly atMs: number; readonly event: LinkEvent }[] = [];
  let lastKeepaliveAtMs: number | null = null;

  const dispatch = (event: LinkEvent): void => {
    const transition = reduceLink(context, event, {
      nowMs,
      random: () => 0.5,
      newRequestId: () => `req-${++requestCounter}`,
    });
    context = transition.context;
    const replyAtMs = nowMs + SERVER_REPLY_DELAY_MS;
    for (const effect of transition.effects) {
      if (effect.type === 'ARM_TIMER') timers.set(effect.kind, effect.atMs);
      else if (effect.type === 'DISARM_TIMER') timers.delete(effect.kind);
      else if (effect.type === 'SEND_PING') {
        lastKeepaliveAtMs = nowMs;
        serverReplies.push({ atMs: replyAtMs, event: { type: 'PONG', generation: 1 } });
      } else if (effect.type === 'SEND_SYNC') {
        const { requestId } = effect;
        serverReplies.push({
          atMs: replyAtMs,
          event: { type: 'SYNC_RESULT', generation: 1, requestId },
        });
      }
    }
  };

  dispatch({ type: 'CONNECT' });
  dispatch({ type: 'SOCKET_OPEN', generation: 1 });
  const connectedAtMs = nowMs;

  const staleBySecond: boolean[] = [];
  for (nowMs = 1; nowMs <= SIMULATED_MS; nowMs += 1) {
    if (visibility !== null) {
      const phaseMs = nowMs % (visibility.visibleMs + visibility.hiddenMs);
      if (phaseMs === visibility.visibleMs) dispatch({ type: 'ENV', online: true, visible: false });
      if (phaseMs === 0) dispatch({ type: 'ENV', online: true, visible: true });
    }
    while (serverReplies[0]?.atMs === nowMs) {
      const reply = serverReplies.shift();
      if (reply !== undefined) dispatch(reply.event);
    }
    if (broadcastEveryMs !== null && nowMs % broadcastEveryMs === 0) {
      dispatch({ type: 'STATE_UPDATE', generation: 1 });
    }
    for (const [kind, atMs] of [...timers]) {
      if (atMs !== nowMs) continue;
      timers.delete(kind);
      dispatch({ type: 'TIMER', kind });
    }
    // The scenario is one socket's life: a reconnect would hide a stale close behind a new socket.
    if (context.socketGeneration !== 1 || context.status.kind === 'waiting') {
      throw new Error(`the socket was dropped at ${nowMs}ms`);
    }
    if (nowMs % SECOND_MS === 0) {
      staleBySecond.push(isKeepaliveStale({ connectedAtMs, lastKeepaliveAtMs, nowMs }));
    }
  }
  return staleBySecond;
}

describe('keepalive contract', () => {
  // The busy rooms are the case that broke: every broadcast used to postpone the client's ping,
  // so a room broadcasting at least once per interval had all its sockets closed after a minute.
  // The page that keeps leaving is the second one: the first ping used to wait a full interval
  // after each return, which a player glancing at the page between chats never stays for.
  it.each<Scenario & { readonly name: string }>([
    { name: 'a room broadcasting every second', broadcastEveryMs: SECOND_MS, visibility: null },
    {
      name: 'a room broadcasting every 20 seconds',
      broadcastEveryMs: 20 * SECOND_MS,
      visibility: null,
    },
    { name: 'a silent room', broadcastEveryMs: null, visibility: null },
    {
      name: 'a page that is glanced at for 5 seconds between 15-second absences',
      broadcastEveryMs: SECOND_MS,
      visibility: { visibleMs: 5 * SECOND_MS, hiddenMs: 15 * SECOND_MS },
    },
    {
      name: 'a page that leaves just before each ping and returns just before a reconnect',
      broadcastEveryMs: SECOND_MS,
      visibility: { visibleMs: 24 * SECOND_MS, hiddenMs: 19 * SECOND_MS },
    },
  ])('a socket in use is never stale: $name', (scenario) => {
    const staleBySecond = runSocket(scenario);
    expect(staleBySecond).toHaveLength(SIMULATED_MS / SECOND_MS);
    expect(staleBySecond).not.toContain(true);
  });
});
