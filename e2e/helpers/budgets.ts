/**
 * Every wait budget of the e2e suite. A number that bounds a wait lives here, with its reason;
 * lint rejects numeric wait literals anywhere else under `e2e/`. Values the product already
 * defines are imported from the product, never copied.
 *
 * Kinds of wait (see `e2e/helpers/README.md`):
 * - the page's own command: `awaitCommit` waits for its receipt (the client and durable
 *   budgets below), then a UI assertion uses the default expect timeout (`UI_SETTLE_MS`);
 * - a change broadcast by the server (another page's command, a timed advance, the host's
 *   audio ack): a sync point first, then `BROADCAST_SETTLE_MS` plus any domain constant;
 * - local UI only: the default expect timeout;
 * - real durations (first load, HTTP, render, reconnect, long-press, night upper bound): the
 *   named constants at the end, each with its reason.
 */
import {
  DECRYPTO_REVEAL_INTERVAL_MS,
  decryptoRevealSequence,
} from '@game-judge/game-engine/games/decrypto/public';
import { DEFAULT_PICTIONARY_CONFIG } from '@game-judge/game-engine/games/pictionary/public';
import { SPOTMATCH_SUCCESS_PAUSE_MS } from '@game-judge/game-engine/games/spotmatch/public';
import { SETTLE_COUNTDOWN_MS } from '@game-judge/game-engine/platform/room/settleCountdown';

import {
  DEFAULT_API_TIMEOUT_MS,
  parseApiTimeoutMs,
} from '../../packages/web/src/config/apiTimeout';
import { FETCH_RETRY_BASE_MS, FETCH_RETRY_COUNT } from '../../packages/web/src/config/networkRetry';
import { UPLOAD_RETRY_LADDER_MS } from '../../packages/web/src/games/pictionary/room/uploadRetryLadder';
import {
  FAST_RESUME_MAX_HIDDEN_MS,
  MIN_UPTIME_MS,
} from '../../packages/web/src/platform/realtime/linkReducer';
import { REPLAY_LADDER_MS } from '../../packages/web/src/platform/realtime/replayLadder';
import { IDENTITY_REVEAL_TIMELINE } from '../../packages/web/src/theme/motion';

export { SETTLE_COUNTDOWN_MS };
export { SPOTMATCH_SUCCESS_PAUSE_MS };
export { REPLAY_LADDER_MS };

/**
 * Local UI settles after a state change: enter/exit motion (the suite runs with
 * `reducedMotion: 'reduce'`) plus a React commit. Equals Playwright's default expect timeout and
 * is set explicitly as `expect.timeout` in `playwright.config.ts`.
 */
export const UI_SETTLE_MS = 5_000;

/**
 * The client gives up on one send after this long (`commandTransport.ts`). Reads the same
 * environment variable as the client build; CI sets it for neither, so both use the default.
 */
export const CLIENT_COMMAND_TIMEOUT_MS =
  parseApiTimeoutMs(process.env.VITE_API_TIMEOUT_MS) ?? DEFAULT_API_TIMEOUT_MS;

/**
 * The outbox's wait before the replay that follows a non-final end, when `step` ladder steps were
 * taken before it: the ladder step at that count, the last step repeating (`CommandOutbox`
 * `#conclude`). A send cut short by its socket's close takes no step.
 */
export function replayStepMs(step: number): number {
  return REPLAY_LADDER_MS[Math.min(step, REPLAY_LADDER_MS.length - 1)]!;
}

/**
 * Wall-clock budget for a durable command (replayed under the same commandId), counted from a
 * send that `step` ladder steps preceded: the receipt deadline of the third send from there when
 * every send times out (0, T+L[step], 2T+L[step]+L[step+1]). Fast non-final replies (unavailable /
 * throttled) fit more sends into the same window.
 */
export function durableCommitMs(step: number): number {
  return 3 * CLIENT_COMMAND_TIMEOUT_MS + replayStepMs(step) + replayStepMs(step + 1);
}

/**
 * After one page's command commits, every other page receives the same revision and renders it.
 * No product counterpart; the starting value is the former seat-broadcast budget. The per-test
 * timing attachment records the observed spread.
 */
export const BROADCAST_SETTLE_MS = 10_000;

/**
 * A host page sends `<game>.audio.ack` only after its whole narration batch has played (the
 * night-end clip alone runs about 7.6 s). The product has no upper bound for a batch; the value
 * is carried over from the former audio-ack wait, and the timing attachment records each batch.
 */
export const AUDIO_ACK_EMIT_MS = 30_000;

/** Reconnect after the network returns: socket backoff plus the SYNC round trip. */
export const RECONNECT_TIMEOUT_MS = 30_000;

/** Polling cadence for `expect.poll` and sweep loops; never a wait condition by itself. */
export const POLL_INTERVAL_MS = 300;

// ─── Real durations ─────────────────────────────────────────────────────────

/**
 * Default action timeout of contexts the fixtures create with `browser.newContext()`, which do
 * not inherit the config `use` block: without it an action waits forever.
 */
export const CONTEXT_ACTION_TIMEOUT_MS = 10_000;

/** Default navigation timeout of the same contexts: a cold page load of the production build. */
export const CONTEXT_NAVIGATION_TIMEOUT_MS = 30_000;

/**
 * First load of the app shell after navigation: bundle download and parse plus the anonymous
 * session bootstrap over HTTP.
 */
export const FIRST_LOAD_TIMEOUT_MS = 15_000;

/** Cap of one sweep click: a key that is not pressable yet defers the sweep to its next round. */
export const SWEEP_CLICK_TIMEOUT_MS = 1_000;

/** Cadence of the night drivers' heartbeat entries in the event record. */
export const HEARTBEAT_INTERVAL_MS = 15_000;

/** Upper bound of a night step wait (measured: full night cases run 1.7–1.8 min). */
export const NIGHT_STEP_WAIT_MS = 120_000;

/** Upper bound for the wolf step (and a group confirmation step) to become actionable. */
export const WOLF_STEP_WAIT_MS = 30_000;

/**
 * A relay step (pictionary / storyrelay) is untimed: once every seat is marked done the shared
 * settle countdown runs (`SETTLE_COUNTDOWN_MS`), then the step collects — each owner's client
 * submits its ready draft on its own (text, or drawing reserve, upload and commit) and the last
 * submission lands the step. The collection part is carried over from the former relay-step wait.
 */
export const RELAY_STEP_ADVANCE_MS = SETTLE_COUNTDOWN_MS + 30_000;

/**
 * FibKing word preparation after a deal (`fibking.roles.assign`): the server picks the word and
 * its definition before the round opens for viewing. Carried over from the former deal wait.
 */
export const FIB_PREPARATION_MS = 15_000;

/**
 * A server-timed advance: the settle countdown (vote close, result display) runs out on the
 * server, then the advance reaches the page like any broadcast.
 */
export const TIMED_ADVANCE_MS = SETTLE_COUNTDOWN_MS + BROADCAST_SETTLE_MS;

/**
 * A client-side navigation into a lazily loaded route: its chunk is fetched over HTTP on first
 * use. Carried over from the former screen-ready waits (10–15 s; the larger kept).
 */
export const ROUTE_CHUNK_LOAD_MS = 15_000;

/**
 * Hold of a real long-press on a role chip. The product's threshold is a private constant of
 * the component (`RoleChip.tsx` LONG_PRESS_MS = 500, not importable into Node: the module imports
 * assets); the hold stays above it so the long-press fires. It is the press itself, not a wait.
 */
export const ROLE_CHIP_LONG_PRESS_HOLD_MS = 600;

/**
 * One navigation attempt or server health probe against the app server: 60 s covers the Vite
 * dev server's first compile locally; the CI static serve answers at once when up.
 */
export const SERVER_PROBE_TIMEOUT_MS = 60_000;

/** Navigation attempts before the server is reported unreachable. */
export const NAVIGATION_MAX_ATTEMPTS = 5;

/** Backoff between navigation attempts: doubles from the base, capped (2 s, 4 s, 8 s, 16 s). */
export const NAVIGATION_RETRY_BASE_MS = 2_000;
export const NAVIGATION_RETRY_MAX_MS = 16_000;

/**
 * Ark UI arms a dialog's outside-press listener a task after the dialog renders; one outside
 * press is followed by this long a look for the dialog to unmount before pressing again.
 */
export const OUTSIDE_PRESS_RETRY_MS = 1_000;

/** A review pre-captures its pages (html-to-image in the browser) before its share controls enable. */
export const REVIEW_CAPTURE_TIMEOUT_MS = 30_000;

/** A captured review PNG is uploaded to `/share` (HTTP) before the mini-program preview opens. */
export const REVIEW_UPLOAD_TIMEOUT_MS = 20_000;

/**
 * Generic night runner: a night with no click and no step change for this long is stuck; a whole
 * night is bounded by NIGHT_TIMEOUT_MS (measured: full nights run 1.7–1.8 min).
 */
export const NIGHT_NO_PROGRESS_LIMIT_MS = 45_000;
export const NIGHT_TIMEOUT_MS = 150_000;

/**
 * How late one scheduled server step (a Durable Object alarm) may fire past its due time on a
 * loaded runner. Not measured; about the margin the former flat 20 s Decrypto reveal wait left.
 */
export const SCHEDULED_STEP_LATENCY_MS = 1_000;

/**
 * A Decrypto round's reveal: the server shows its entries one by one, each a scheduled
 * `decrypto.reveal.due` DECRYPTO_REVEAL_INTERVAL_MS after the previous one (`roundCommands.ts`),
 * so every entry adds the interval and one alarm's latency; then the result reaches every page.
 */
export function decryptoRevealBudgetMs(round: number): number {
  const entries = decryptoRevealSequence(round).length;
  return (DECRYPTO_REVEAL_INTERVAL_MS + SCHEDULED_STEP_LATENCY_MS) * entries + BROADCAST_SETTLE_MS;
}

/**
 * After a Spotmatch claim commits, the client keeps showing the old central card until the
 * success pause (`success.until`) ends (`SpotmatchRoomScreen.tsx`). The claiming page waits on
 * its own receipt; every other page on the claimer's receipt, plus the broadcast.
 */
export const SPOTMATCH_NEXT_CARD_OWN_MS = SPOTMATCH_SUCCESS_PAUSE_MS + UI_SETTLE_MS;
export const SPOTMATCH_NEXT_CARD_OTHER_MS = SPOTMATCH_SUCCESS_PAUSE_MS + BROADCAST_SETTLE_MS;

/**
 * 知道了 unlocks after the full-motion identity reveal: the entrance cannot be skipped and enables
 * its confirm at `IDENTITY_REVEAL_TIMELINE.confirmEnabled`; UI_SETTLE_MS covers the line-art decode
 * before it starts and the React commit after.
 */
export const FULL_MOTION_REVEAL_UNLOCK_TIMEOUT_MS =
  IDENTITY_REVEAL_TIMELINE.confirmEnabled + UI_SETTLE_MS;

/**
 * The visual gate's avatar probe: the page's avatars render, settle and decode their art. Carried
 * over from the probe's former local value.
 */
export const AVATAR_SETTLE_TIMEOUT_MS = 10_000;

/**
 * Server alarm and settle after a stage deadline, measured from the deadline step's view (the
 * view trails the server's deadline start by a second or two). Carried over from the relay specs'
 * offline holds (22 s for a 15 s deadline, 52 s for a 45 s one); not measured.
 */
export const DEADLINE_SETTLE_LATENCY_MS = 7_000;

/** A timed stage's length. Configs write an untimed stage as null; it has no length to wait for. */
export function timedStageMs(stageSeconds: number | null): number {
  if (stageSeconds === null) throw new Error('[FAIL-FAST] An untimed stage has no length');
  return stageSeconds * 1_000;
}

/** A stage deadline has passed and settled on the server, measured from the step's view. */
export function deadlineSettledMs(deadlineSeconds: number | null): number {
  return timedStageMs(deadlineSeconds) + DEADLINE_SETTLE_LATENCY_MS;
}

/** A stage deadline has settled and the advance has reached every page. */
export function deadlineAdvanceMs(deadlineSeconds: number | null): number {
  return deadlineSettledMs(deadlineSeconds) + BROADCAST_SETTLE_MS;
}

/** The shared settle countdown as a stage deadline, for the deadline budgets above. */
export const SETTLE_COUNTDOWN_SECONDS = SETTLE_COUNTDOWN_MS / 1_000;

/**
 * Every seat is done: the settle countdown runs out on the server and its collection (the relay
 * `settling` phase, Drawbluff's `collecting` stage) reaches every page.
 */
export const READY_COUNTDOWN_COLLECTION_MS = deadlineAdvanceMs(SETTLE_COUNTDOWN_SECONDS);

/**
 * An untimed task step held with nobody (or not everybody) done, long enough that an armed
 * countdown would have settled: the hold's length is the condition under test.
 */
export const UNTIMED_STEP_HOLD_MS = deadlineSettledMs(SETTLE_COUNTDOWN_SECONDS);

/**
 * A drawing upload exhausts its fetch retries (`networkRetry.ts`): one reconnect window, the
 * longest upload retry step (`UPLOAD_RETRY_LADDER_MS`), the fetch backoff, and two scheduled steps
 * (the settle request and the retry timer).
 */
export const UPLOAD_RETRIES_EXHAUSTED_MS =
  RECONNECT_TIMEOUT_MS +
  Math.max(...UPLOAD_RETRY_LADDER_MS) +
  FETCH_RETRY_BASE_MS * (2 ** FETCH_RETRY_COUNT - 1) +
  2 * SCHEDULED_STEP_LATENCY_MS;

/**
 * The last seat marked done, then the countdown's collection starts and a failing drawing upload
 * exhausts its retries.
 */
export const COLLECTION_UPLOAD_RETRIES_EXHAUSTED_MS =
  READY_COUNTDOWN_COLLECTION_MS + UPLOAD_RETRIES_EXHAUSTED_MS;

/**
 * Pictionary's album end does not auto-advance: it is held past one gallery item (the hold itself
 * is the test condition), with a cap for the poll that observes it.
 */
export const PICTIONARY_ALBUM_END_HOLD_MS =
  timedStageMs(DEFAULT_PICTIONARY_CONFIG.galleryItemDurationSeconds) + 1_000;
export const PICTIONARY_ALBUM_END_HOLD_CAP_MS = PICTIONARY_ALBUM_END_HOLD_MS + 3_000;

/**
 * DrawGuess deals the drawer's three choices after `drawguess.game.begin` commits. Carried over
 * from the former word-select wait.
 */
export const DRAWGUESS_WORD_DEAL_MS = 30_000;

/**
 * resilience-reconnect: how long a page stays offline (the hold is the test condition). Longer
 * than the first backoff step (1 s, `linkReducer.ts`) so a reconnect attempt fails while offline.
 */
export const RECONNECT_OFFLINE_HOLD_MS = 5_000;

/**
 * resilience-reconnect flapping: each online or offline stretch, under the link's stable-uptime
 * floor (`MIN_UPTIME_MS`) so the backoff never resets between flaps.
 */
export const RECONNECT_FLAP_HALF_CYCLE_MS = MIN_UPTIME_MS / 5;

/**
 * resilience-reconnect: hidden long enough to skip fast resume (`FAST_RESUME_MAX_HIDDEN_MS`) and
 * force a fresh socket.
 */
export const BACKGROUND_PAST_FAST_RESUME_MS = FAST_RESUME_MAX_HIDDEN_MS + 10_000;

/**
 * The home screen's recent-room join key enables after an HTTP room lookup, bounded by the client
 * API timeout (`apiTimeout.ts`), then renders.
 */
export const ROOM_DIRECTORY_LOOKUP_MS = CLIENT_COMMAND_TIMEOUT_MS + UI_SETTLE_MS;

/**
 * Background music really playing: the m4a fetched, decoded and advancing on a CI runner. Carried
 * over from the former Avalon spec's BGM polls; not measured.
 */
export const BGM_PLAYBACK_START_MS = 30_000;
