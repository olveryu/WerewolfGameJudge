/**
 * Network / lifecycle fault injection for resilience specs.
 *
 * Every helper here produces a real condition the RoomLink reducer reacts to:
 * - `setOffline` cuts the browser network (socket dies, `online` flips).
 * - `setPageHidden` drives `document.visibilityState` + `visibilitychange`, the
 *   same signals PlatformEnvironment listens to on web.
 * - `dropRoomSockets` asks the E2E Worker to close every room socket with a
 *   code, as a deploy or edge restart would.
 *
 * `resumeNarrationIfRequired` answers the host's 「已返回房间」 gate those faults leave behind.
 */
import { type BrowserContext, expect, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { awaitNarrationReleased, commandFramesOf } from './command-frames';
import { recordTestEvent } from './test-events';
import { waitForLinkLive } from './waits';

/** wrangler dev --local, see playwright.config.ts webServer[API]. */
const LOCAL_CF_API_URL = 'http://127.0.0.1:8787';

export async function setOffline(context: BrowserContext, offline: boolean): Promise<void> {
  await context.setOffline(offline);
}

/**
 * Emulate backgrounding/foregrounding the tab. Overrides `document.visibilityState`
 * (read-only in browsers) and dispatches `visibilitychange`; `pageshow`/`focus` are
 * not involved, matching a tab switch rather than a navigation.
 */
export async function setPageHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((isHidden) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (isHidden ? 'hidden' : 'visible'),
    });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => isHidden });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

/** Close every socket of a room on the server with a given close code. */
export async function dropRoomSockets(
  page: Page,
  roomCode: string,
  options: { code: number; reason: string },
): Promise<number> {
  const url = new URL(`/e2e/rooms/${encodeURIComponent(roomCode)}/close-sockets`, LOCAL_CF_API_URL);
  url.searchParams.set('code', String(options.code));
  url.searchParams.set('reason', options.reason);
  const response = await page.request.post(url.toString());
  if (!response.ok()) {
    throw new Error(`dropRoomSockets ${roomCode} failed: HTTP ${response.status()}`);
  }
  const body: unknown = await response.json();
  if (typeof body !== 'object' || body === null || !('closed' in body)) {
    throw new Error('dropRoomSockets: unexpected response body');
  }
  const closed = body.closed;
  if (typeof closed !== 'number') throw new Error('dropRoomSockets: closed must be a number');
  return closed;
}

/** Header anchors the resume gate's condition is read from (`RoomShell.tsx` room header). */
export interface ResumeGateAnchors {
  /** `data-phase`: werewolf's in-game night reads `Ongoing` (GameStatus), Avalon's and Secret Hitler's read `night` (phase kind). */
  readonly phase: string | null;
  /** `data-narration`: `playing` while the snapshot's `isAudioPlaying` is set. */
  readonly narration: string | null;
}

/** The `data-phase` value of each BGM game's night, where its music lifecycle is `auto`. */
const NIGHT_PHASE_ANCHOR: Readonly<Record<string, string>> = {
  werewolf: 'Ongoing',
  avalon: 'night',
  secrethitler: 'night',
};

/**
 * Whether the room shows the 「已返回房间」 gate (`RoomAudioResumeDialog`) to a page that has just
 * entered or re-entered the room. The product decides it once per link epoch, from the snapshot
 * the new orchestrator core starts on (`useRoomAudioOrchestration.ts` effect creating the core):
 * - only for the host (`readResumeRequired`, `isHost && …`);
 * - the game's BGM lifecycle (`resolve<Game>BgmLifecycle`, passed as `resolveBgmLifecycle`) is
 *   `auto` during the night: werewolf `Ongoing`, Avalon and Secret Hitler `night`. A host entering
 *   then always gets the gate (`core.requireEntryGesture()`), and it stays until pressed even when
 *   no narration plays (`RoomAudioOrchestrator` keeps it while `#awaitingEntryGesture`);
 * - any game: the snapshot is mid-narration (`core.setNeedsResume(isHost && isAudioPlaying)`) —
 *   only the host acks, so narration stays `playing` until the host returns.
 */
export function isResumeGateRequired(
  gameType: string,
  isHost: boolean,
  anchors: ResumeGateAnchors,
): boolean {
  if (!isHost) return false;
  if (anchors.narration === 'playing') return true;
  return anchors.phase === NIGHT_PHASE_ANCHOR[gameType];
}

/**
 * Answer the host's 「已返回房间」 gate right after the page entered or re-entered the room.
 *
 * Call it only then: the gate is decided once when the new link's orchestrator core starts
 * (`useRoomAudioOrchestration.ts`); narration that starts later plays on its own without a gate,
 * so calling this mid-game would read a condition the product never evaluated.
 *
 * Waits for the link to be live (the snapshot has arrived), reads the condition from the header
 * ({@link isResumeGateRequired}); when it does not hold, asserts the gate is absent. When it
 * holds, asserts the gate, marks the frames (no idle assertion: narration may be playing), then
 * reads `data-narration` and presses 继续游戏 in one page task, so the value read is the snapshot
 * `resumeInterrupted` reads before its first await (`useRoomAudioResume.ts` → `continueGame` →
 * `RoomAudioOrchestrator.resumeInterrupted`):
 * - `playing` → the batch replays and the host acks it: waits for the narration release;
 * - `idle` → the gate only clears, nothing plays and no ack is sent: asserts it closed.
 */
export async function resumeNarrationIfRequired(
  page: Page,
  opts: { readonly gameType: string; readonly isHost: boolean },
): Promise<void> {
  await waitForLinkLive(page);
  const header = page.getByTestId(TESTIDS.roomHeader);
  // One read, so phase and narration come from the same render.
  const anchors: ResumeGateAnchors = await header.evaluate((element) => ({
    phase: element.getAttribute('data-phase'),
    narration: element.getAttribute('data-narration'),
  }));
  const gate = page.getByTestId(TESTIDS.alertModal);
  const required = isResumeGateRequired(opts.gameType, opts.isHost, anchors);
  recordTestEvent(
    'resume-gate',
    `${opts.gameType} host=${opts.isHost} phase=${anchors.phase} narration=${anchors.narration} required=${required}`,
  );
  if (!required) {
    await expect(gate, 'no resume gate for this entry').toBeHidden();
    return;
  }

  await expect(page.getByTestId(TESTIDS.alertTitle)).toHaveText('已返回房间');
  await expect(gate.getByTestId(TESTIDS.alertMessage)).toHaveText('继续游戏后将恢复音频。');
  const continueKey = gate.getByTestId(TESTIDS.alertButton(0));
  await expect(continueKey).toHaveText('继续游戏');
  const since = commandFramesOf(page).mark();
  const handle = await continueKey.elementHandle();
  if (handle === null) throw new Error('[FAIL-FAST] the 继续游戏 key detached before the press');
  const narrationAtPress = await handle.evaluate((key, headerTestId) => {
    const roomHeader = document.querySelector(`[data-testid="${headerTestId}"]`);
    if (roomHeader === null) throw new Error('The room header is not rendered');
    if (!(key instanceof HTMLElement)) throw new Error('The 继续游戏 key is not an element');
    const narration = roomHeader.getAttribute('data-narration');
    key.click();
    return narration;
  }, TESTIDS.roomHeader);
  recordTestEvent('resume-gate', `pressed 继续游戏 with narration=${narrationAtPress}`);

  if (narrationAtPress === 'playing') {
    await awaitNarrationReleased(page, since);
    return;
  }
  if (narrationAtPress !== 'idle') {
    throw new Error(`[FAIL-FAST] unexpected data-narration at the press: ${narrationAtPress}`);
  }
  await expect(gate, 'the resume gate closes without narration').toBeHidden();
}
