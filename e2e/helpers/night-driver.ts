import { STEP_SKIP_ACTION_KEY } from '@game-judge/game-engine/platform/steps';
import { errors, expect, type Locator, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import type { CommandFrameObservation } from './command-frames';
import type { CapturedRole } from './multi-player';
import {
  isPromptOpen,
  pressCurrentPromptPrimary,
  pressPromptButton,
  readPromptText,
} from './prompts';
import { ensureConnected } from './waits';

/**
 * Night Driver — role-aware night flow helpers.
 *
 * Shared utilities for E2E tests that need to drive specific role actions
 * during the night phase, verify reveal dialogs, and check death outcomes.
 * Provides role lookup, seat click, advance buttons, poll loops, and wolf vote
 * driving. Does not modify game state directly or import services/models.
 */

// ---------------------------------------------------------------------------
// Action logger — prints every E2E action with timestamp for debugging
// ---------------------------------------------------------------------------

function pageId(page: Page, allPages?: Page[]): string {
  if (allPages) {
    const idx = allPages.indexOf(page);
    if (idx !== -1) return `P${idx}`;
  }
  // Fallback: use last 4 chars of page URL hash
  const url = page.url();
  return `P(${url.slice(-20)})`;
}

/** Log an E2E action. Uses console.log (E2E tooling, not app code). */
// eslint-disable-next-line no-console
const log = (msg: string) => console.log(`[night-driver ${Date.now()}] ${msg}`);

// ---------------------------------------------------------------------------
// Time budgets — every wait is a wall-clock deadline, every click capped
// ---------------------------------------------------------------------------

/**
 * Per-click cap. A click that cannot complete (element covered, page
 * mid-transition) must fail within seconds and let the caller move on;
 * an uncapped click once blocked a night spec for four minutes while
 * the game was healthy (the click's actionability check never passed
 * and nothing ever timed it out).
 */
const CLICK_TIMEOUT_MS = 5_000;
/** Confirm dialogs can trail a slow broadcast; the window is generous. */
const CONFIRM_TIMEOUT_MS = 10_000;
/** Poll cadence for the deadline loops below. */
const POLL_INTERVAL_MS = 300;
/** Heartbeat cadence: long waits report every page's anchors. */
const HEARTBEAT_INTERVAL_MS = 15_000;
/** Default budget for step waits (measured: full night cases run 1.7–1.8 min). */
const DEFAULT_STEP_WAIT_MS = 120_000;
/** Default budget for the wolf-step wait inside the vote drivers. */
const WOLF_STEP_WAIT_MS = 30_000;
const SWEEP_CLICK_TIMEOUT_MS = 1_000;

/** A required night action failed, with the observed room state and original cause. */
class NightDriverError extends Error {
  constructor(message: string, context: string, cause?: unknown) {
    super(`${message}\n${context}`, { cause });
    this.name = 'NightDriverError';
  }
}

async function roomDiagnostics(pages: Page[]): Promise<string> {
  return (
    await Promise.all(
      pages.map(async (page, index) => {
        const [phase, step, audio, alertTitle, zoneTitle] = await Promise.all([
          readRoomPhase(page),
          readRoomStep(page),
          page.getByTestId(TESTIDS.audioWaitingMessage).count(),
          page.getByTestId(TESTIDS.alertTitle).allTextContents(),
          page.getByTestId(TESTIDS.roomActionZonePromptTitle).allTextContents(),
        ]);
        return `P${index}=${phase ?? '?'}/${step ?? '-'} audio=${audio > 0} alert=${JSON.stringify(alertTitle)} zone=${JSON.stringify(zoneTitle)}`;
      }),
    )
  ).join('\n');
}

async function failNightAction(message: string, pages: Page[], cause?: unknown): Promise<never> {
  const reason = cause instanceof Error ? `: ${cause.message}` : '';
  throw new NightDriverError(`${message}${reason}`, await roomDiagnostics(pages), cause);
}

// ---------------------------------------------------------------------------
// Role lookup
// ---------------------------------------------------------------------------

/** Find the page index for a given role displayName. Returns -1 if not found. */
export function findRolePageIndex(roleMap: Map<number, CapturedRole>, roleName: string): number {
  for (const [idx, info] of roleMap) {
    if (info.displayName === roleName) return idx;
  }
  return -1;
}

/** Find ALL page indices for a given role displayName. */
export function findAllRolePageIndices(
  roleMap: Map<number, CapturedRole>,
  roleName: string,
): number[] {
  const indices: number[] = [];
  for (const [idx, info] of roleMap) {
    if (info.displayName === roleName) indices.push(idx);
  }
  return indices;
}

// ---------------------------------------------------------------------------
// UI reading
// ---------------------------------------------------------------------------

/**
 * Read the shell phase anchor: the game's current phase, verbatim from
 * the shell header's `data-phase` attribute (see RoomShellModel.phase).
 */
export async function readRoomPhase(page: Page): Promise<string | null> {
  return page
    .getByTestId(TESTIDS.roomHeader)
    .getAttribute('data-phase', { timeout: 200 })
    .catch(() => null);
}

/**
 * Read the shell step anchor: the game's current step inside its phase,
 * verbatim from the shell header's `data-step` attribute (see
 * RoomShellModel.step). Null when the game has no step in its current
 * phase (the attribute is absent then).
 */
export async function readRoomStep(page: Page): Promise<string | null> {
  return page
    .getByTestId(TESTIDS.roomHeader)
    .getAttribute('data-step', { timeout: 200 })
    .catch(() => null);
}

/** One heartbeat line: every page's (phase, step) anchors. */
async function logHeartbeat(pages: Page[], waitingFor: string): Promise<void> {
  const parts: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    const phase = await readRoomPhase(pages[i]!);
    const step = await readRoomStep(pages[i]!);
    parts.push(`P${i}=${phase ?? '?'}/${step ?? '-'}`);
  }
  log(`heartbeat waitingFor=${waitingFor} ${parts.join(' ')}`);
}

/**
 * Cap a scan click at one second. Actionability timeouts defer the sweep;
 * other failures propagate instead of being silently treated as a missed click.
 */
async function clickCapped(locator: Locator, label: string): Promise<boolean> {
  try {
    await locator.click({ timeout: SWEEP_CLICK_TIMEOUT_MS });
    return true;
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    log(`sweep deferred — "${label}": ${error.message}`);
    return false;
  }
}

/** Phases in which a werewolf night is over: day has broken or the game ended. */
const NIGHT_END_PHASES: ReadonlySet<string> = new Set(['Day', 'Ended']);

/**
 * A night has ended when the room's authoritative phase has left the
 * night. This reads the phase anchor — never display copy — so copy
 * redesigns cannot silently break night-end detection (they did once:
 * the host's Ended guide sentence carried the keyword the old text scan
 * depended on, and removing the sentence stalled every night spec while
 * the games themselves completed normally).
 */
export async function isNightEnded(page: Page): Promise<boolean> {
  const phase = await readRoomPhase(page);
  return phase !== null && NIGHT_END_PHASES.has(phase);
}

/**
 * A shared step action, addressed by the engine's action key.
 */
export function nightButton(page: Page, key: string): Locator {
  return page.getByTestId(TESTIDS.stepInteractionButton(key));
}

/**
 * Read an attribute of whatever the locator matches at this instant. Unlike `getAttribute`,
 * this never waits for an element to appear: a sweep reads keys that may have left the action
 * zone since its last check, and waiting for one would stall the night it is trying to advance.
 *
 * @returns one entry per matching element; empty when nothing matches
 */
async function readAttributeNow(
  locator: Locator,
  name: string,
): Promise<readonly (string | null)[]> {
  return locator.evaluateAll(
    (elements, attribute) => elements.map((element) => element.getAttribute(attribute)),
    name,
  );
}

async function actionKeyFor(page: Page, key: string): Promise<string> {
  if (key === 'skip') return STEP_SKIP_ACTION_KEY;
  if (key === 'wolfEmpty') return 'wolfKillAbstain';
  if (key === 'wolfCancel') return 'wolfKillWithdraw';
  if (key === 'save') return 'antidote';
  if (key === 'viewHunterStatus') return 'wolfRobotHunterStatus';
  if (
    key !== 'confirm' &&
    key !== 'groupConfirmAck' &&
    key !== 'startSeatSelection' &&
    key !== 'chooseCard'
  ) {
    return key;
  }
  const step = await readRoomStep(page);
  if (step === null) throw new Error(`No active step for night action ${key}`);
  return key === 'startSeatSelection' && step === 'witchAction' ? 'poison' : step;
}

/**
 * Wait for the confirmation an action opened, press its confirm key, and wait until that
 * confirmation has closed or been replaced. The confirmation stays open while its command is in
 * flight; returning earlier lets the caller's next read land on it instead of on what follows.
 */
export async function confirmNightAction(page: Page): Promise<void> {
  await expect
    .poll(() => isPromptOpen(page), {
      timeout: CONFIRM_TIMEOUT_MS,
      message: 'The action should ask for confirmation',
    })
    .toBe(true);
  if (!(await pressCurrentPromptPrimary(page, CONFIRM_TIMEOUT_MS))) {
    throw new Error('The confirmation was gone before its confirm key was pressed');
  }
}

// ---------------------------------------------------------------------------
// Seat interaction
// ---------------------------------------------------------------------------

/**
 * Pick the target seat(s) and confirm. A step's only seat action is live on the seats; when a
 * step has several, the action's key arms it first. A full pick asks for confirmation at once;
 * a pick below the maximum is ended with the zone's own confirm key.
 */
export async function clickSeatAndConfirm(page: Page, seatIdx: number): Promise<void> {
  await selectAndSubmitSeats(page, [seatIdx]);
}

async function selectAndSubmitSeats(
  page: Page,
  seats: readonly number[],
  expectation?: {
    readonly actionLabel: string;
    readonly confirmationTitle: string;
    readonly requiresManualConfirmation?: boolean;
  },
): Promise<void> {
  const stepBefore = await readRoomStep(page);
  try {
    if (stepBefore === null) throw new Error('No active step before seat selection');
    await waitForStepAndSettle(page, stepBefore);
    await dismissPrompt(page);
    const zone = page.getByTestId(TESTIDS.roomActionZone);
    await expect(zone).toBeVisible({ timeout: CONFIRM_TIMEOUT_MS });
    const armingKey = nightButton(page, await actionKeyFor(page, 'startSeatSelection'));
    if (await armingKey.isVisible()) await armingKey.click({ timeout: CLICK_TIMEOUT_MS });
    for (const seat of seats) {
      const tile = page.getByTestId(TESTIDS.seatTilePressable(seat));
      await expect(tile).toHaveAttribute('data-inert', 'false');
      await tile.click({ timeout: CLICK_TIMEOUT_MS });
      await expect(tile).toHaveAttribute('aria-pressed', 'true');
    }
    if (expectation?.requiresManualConfirmation === true) {
      await expect(zone).toHaveAttribute('data-zone-state', 'selecting');
      const endSelection = zone.getByTestId(TESTIDS.roomActionZoneConfirm);
      await expect(endSelection).toHaveText(expectation.actionLabel);
      await endSelection.click({ timeout: CLICK_TIMEOUT_MS });
    }
    const confirmation = await readPromptText(
      page,
      CONFIRM_TIMEOUT_MS,
      expectation?.confirmationTitle,
    );
    await expect(page.getByTestId(TESTIDS.roomHeader)).toHaveAttribute('data-step', stepBefore);
    for (const seat of seats) expect(confirmation).toContain(`${seat + 1}号`);
    await confirmNightAction(page);
    log(`seat selection submitted — step=${stepBefore} seats=${seats.join(',')}`);
  } catch (error) {
    return failNightAction(`Seat selection [${seats}] failed in ${stepBefore}`, [page], error);
  }
}

/** Select multiple targets and verify the labelled action before submitting. */
export async function driveMultiSelect(
  page: Page,
  targetSeats: readonly number[],
  actionLabel: string,
  confirmationTitle: string,
  requiresManualConfirmation = false,
): Promise<void> {
  await selectAndSubmitSeats(page, targetSeats, {
    actionLabel,
    confirmationTitle,
    requiresManualConfirmation,
  });
}

/** Select the first enabled card inside the bottom-card sheet and confirm it there. */
export async function chooseFirstEnabledBottomCard(page: Page): Promise<string> {
  const modal = page.getByTestId(TESTIDS.stepCardPicker);
  await modal.waitFor({ state: 'visible', timeout: 5000 });

  for (let cardIndex = 0; ; cardIndex++) {
    const option = modal.getByTestId(TESTIDS.stepCardOption(cardIndex));
    if ((await option.count()) === 0) break;
    if ((await option.getAttribute('aria-disabled')) === 'true') continue;

    const selectedText = await option.textContent();
    if (selectedText === null || selectedText.trim().length === 0) {
      throw new Error(`Bottom-card option ${cardIndex} has no accessible text`);
    }
    const selectedName = selectedText.trim();
    await option.click({ timeout: CLICK_TIMEOUT_MS });
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    await modal.getByTestId(TESTIDS.stepCardConfirm).click({ timeout: CLICK_TIMEOUT_MS });
    // The sheet stays open while the pick is in flight and closes once it is accepted.
    await expect(modal).toBeHidden({ timeout: CONFIRM_TIMEOUT_MS });
    return selectedName;
  }

  throw new Error('Bottom-card modal has no enabled option');
}

// ---------------------------------------------------------------------------
// Advance buttons
// ---------------------------------------------------------------------------

/**
 * Night buttons a sweep may press to move a step along: open a status
 * dialog, view the hunter status, or skip the step.
 */
const VIEW_STEP_IDS: ReadonlySet<string> = new Set([
  'avengerConfirm',
  'hunterConfirm',
  'darkWolfKingConfirm',
  'hiddenWolfReveal',
  'cupidLoversReveal',
  'piperHypnotizedReveal',
  'awakenedGargoyleConvertReveal',
  'seedWolfInfectReveal',
  'wolfGirlConfessReveal',
]);

/**
 * Try to advance one page by one click: the open prompt's primary button
 * first, then the first visible advance night button.
 * Returns true if a button was clicked.
 */
export async function tryClickAdvanceButton(page: Page, label?: string): Promise<boolean> {
  const tag = label ?? '';
  if (await isPromptOpen(page)) {
    if (await tryDismissPrompt(page)) {
      log(`tryClickAdvanceButton${tag} — prompt primary clicked`);
      return true;
    }
    return false;
  }

  const step = await readRoomStep(page);
  if (
    step !== null &&
    VIEW_STEP_IDS.has(step) &&
    (await tryClickNightButton(page, 'confirm', tag))
  ) {
    return true;
  }
  if (step === 'wolfRobotLearn' && (await tryClickNightButton(page, 'viewHunterStatus', tag))) {
    return true;
  }
  return tryClickNightButton(page, 'skip', tag);
}

/** Try to press an available night action after checking the active step. */
export async function tryClickNightButton(page: Page, key: string, label = ''): Promise<boolean> {
  const step = await readRoomStep(page);
  if (step === null || !(await isStepUnlocked(page, step))) return false;
  const actionKey = await actionKeyFor(page, key);
  const bottomButton = nightButton(page, actionKey);
  // A sweep runs on pages whose step can move on at any moment. Every read below returns at
  // once: a key that has left the action zone since the last read makes this round a miss, to
  // be retried on the next one, instead of a wait for it to come back.
  if (!(await bottomButton.isVisible())) return false;
  const [disabledMark] = await readAttributeNow(bottomButton, 'aria-disabled');
  if (
    disabledMark === 'true' ||
    !(await isStepUnlocked(page, step)) ||
    !(await clickCapped(bottomButton, `night button ${key}`))
  ) {
    return false;
  }
  log(`tryClickNightButton${label} — night button ${key} clicked`);
  return true;
}

// ---------------------------------------------------------------------------
// Poll / wait helpers
// ---------------------------------------------------------------------------

/**
 * Generic poll loop: advance night on all pages until condition is met
 * or the deadline passes. Uses simple skip-all strategy (clicks advance
 * buttons, no seat selection). Returns whether the condition was met.
 */
async function pollUntil(
  pages: Page[],
  condition: () => Promise<boolean>,
  timeoutMs = DEFAULT_STEP_WAIT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  let lastHeartbeat = 0;
  for (;;) {
    if (await condition()) return true;
    if (Date.now() >= deadline) return false;
    if (Date.now() - lastHeartbeat >= HEARTBEAT_INTERVAL_MS) {
      lastHeartbeat = Date.now();
      await logHeartbeat(pages, 'pollUntil');
    }
    await ensureConnected(pages);
    for (const page of pages) {
      const pIdx = pages.indexOf(page);
      await tryClickAdvanceButton(page, ` poll-P${pIdx}`);
    }
    // Poll cadence for retry loop
    await pages[0]!.waitForTimeout(POLL_INTERVAL_MS);
  }
}

/**
 * Wait until a page's room reaches the given night step, polling the
 * step anchor. Returns false when the deadline passes.
 */
export async function waitForRoomStep(
  page: Page,
  stepId: string,
  timeoutMs = WOLF_STEP_WAIT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if ((await readRoomStep(page)) === stepId) return true;
    if (Date.now() >= deadline) return false;
    await page.waitForTimeout(POLL_INTERVAL_MS);
  }
}

/**
 * Whether the page's room is in `stepId` with its narration finished. The header carries the
 * phase, the step and the narration lock of one snapshot; they are read in one page evaluation,
 * so a step change between reads can never pair one step's lock with another step's id. A room
 * whose header is not rendered is not unlocked.
 */
async function isStepUnlocked(page: Page, stepId: string): Promise<boolean> {
  const [anchors] = await page.getByTestId(TESTIDS.roomHeader).evaluateAll((headers) =>
    headers.map((header) => ({
      phase: header.getAttribute('data-phase'),
      step: header.getAttribute('data-step'),
      narration: header.getAttribute('data-narration'),
    })),
  );
  return (
    anchors !== undefined &&
    anchors.narration === 'idle' &&
    anchors.phase === 'Ongoing' &&
    anchors.step === stepId
  );
}

/** Observe the audio lock, never an unrelated dialog's entrance or exit. */
async function waitForStepUnlock(page: Page, stepId: string, deadlineMs: number): Promise<boolean> {
  for (;;) {
    if ((await readRoomStep(page)) !== stepId) return false;
    if (await isStepUnlocked(page, stepId)) return true;
    if (Date.now() >= deadlineMs) {
      return failNightAction(`Audio lock did not lift for step ${stepId}`, [page]);
    }
    await page.waitForTimeout(POLL_INTERVAL_MS);
  }
}

/**
 * Wait for the requested step and its audio lock to lift.
 */
export async function waitForStepAndSettle(
  page: Page,
  stepId: string,
  timeoutMs = WOLF_STEP_WAIT_MS,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  if (!(await waitForRoomStep(page, stepId, timeoutMs))) {
    return failNightAction(`Step ${stepId} not reached within ${timeoutMs}ms`, [page]);
  }
  if (!(await waitForStepUnlock(page, stepId, deadline))) {
    return failNightAction(`Step ${stepId} moved before the audio lock lifted`, [page]);
  }
}

/** Budget for the host's audio ack (the night-end clip alone runs ~7.6s). */
const AUDIO_ACK_WAIT_MS = 30_000;

/**
 * Wait until the host page's audio ack for the currently playing
 * announcement batch has been committed by the server.
 *
 * Why this exists: `werewolf.game.restart` (the return-to-lobby
 * handler once ended, the abort handler mid-game) is rejected by the
 * engine while audio plays
 * (forbidden_while_audio_playing), and the client submits it once
 * with no retry — a click inside the announcement window strands the
 * room behind a failure alert. The step-scoped audio wait
 * cannot observe the night-end announcement:
 * Ended has no step anchor and fires no prompt, and the bottom
 * panel's audio-waiting placeholder exists only in Ongoing. The ack
 * is the anchor instead: the host submits werewolf.audio.ack only
 * after the batch has played in full, and its committed COMMAND_RESULT
 * means the server has cleared isAudioPlaying.
 *
 * The observation is attached before the host page enters the room
 * (setupNPlayerGame returns it on the setup result): the room socket is
 * created on room entry, and a listener installed later misses it.
 * The wait is for the NEXT ack after this call, like waitForResponse —
 * an ack from an earlier batch does not satisfy it.
 *
 * Call only when the announcement batch is the one outstanding —
 * i.e. after the phase flip that queued it (a night cannot advance
 * past an un-acked step, so no earlier batch can still be playing).
 *
 * @throws {Error} When no ack is committed within the budget, or the
 *   ack command was not committed.
 */
export async function waitForHostAudioAck(
  observation: CommandFrameObservation,
  timeoutMs = AUDIO_ACK_WAIT_MS,
): Promise<void> {
  const frame = await observation.waitForCommand('werewolf.audio.ack', timeoutMs);
  const result = await observation.waitForResult(frame.commandId, timeoutMs);
  if (result.outcome !== 'decided') {
    throw new Error(`Audio ack was not decided by the server (outcome: ${result.outcome})`);
  }
  const decision: unknown = result.result;
  if (
    typeof decision !== 'object' ||
    decision === null ||
    !('kind' in decision) ||
    decision.kind !== 'committed'
  ) {
    throw new Error('Audio ack was not committed by the server');
  }
}

/**
 * Wait for a specific step of the night by reading the role page's step
 * anchor (data-step — the engine's current step, verbatim). Detection
 * binds only the anchor, never display copy: copy may be redesigned
 * freely without stalling night drivers.
 *
 * While waiting, advances other pages' skip buttons so intermediate
 * steps can complete.
 *
 * @param rolePage - The page belonging to the role we're waiting for
 * @param stepId - The night step id to wait for (engine step vocabulary)
 * @param allPages - All pages (used to advance other roles' skip buttons)
 * @param timeoutMs - Wall-clock budget
 * @throws {NightDriverError} If the night ends first or the budget expires.
 */
export async function waitForRoleTurn(
  rolePage: Page,
  stepId: string,
  allPages: Page[],
  timeoutMs = DEFAULT_STEP_WAIT_MS,
): Promise<void> {
  log(`waitForRoleTurn step=${stepId} rolePage=${pageId(rolePage, allPages)}`);
  const deadline = Date.now() + timeoutMs;
  let lastHeartbeat = 0;
  for (;;) {
    if ((await readRoomStep(rolePage)) === stepId) {
      if (await waitForStepUnlock(rolePage, stepId, deadline)) {
        log(`waitForRoleTurn — step ${stepId} reached, audio unlocked`);
        return;
      }
      log(`waitForRoleTurn — step ${stepId} moved on during audio`);
    }

    if (await isNightEnded(allPages[0]!)) {
      return failNightAction(`Night ended before step ${stepId} became actionable`, allPages);
    }
    if (Date.now() >= deadline) {
      return failNightAction(`Timed out after ${timeoutMs}ms waiting for step ${stepId}`, allPages);
    }
    if (Date.now() - lastHeartbeat >= HEARTBEAT_INTERVAL_MS) {
      lastHeartbeat = Date.now();
      await logHeartbeat(allPages, stepId);
    }

    // Ensure all pages are connected before advancing
    await ensureConnected(allPages);

    // Advance other pages — skip the target role's own page so its own
    // pending step is never skipped past. For other pages, include skip
    // buttons to advance past intermediate roles (e.g. seer before
    // gargoyle).
    for (const p of allPages) {
      if (p === rolePage) continue;
      const pIdx = allPages.indexOf(p);
      await tryClickAdvanceButton(p, ` P${pIdx}`);
    }
    // Poll cadence for retry loop
    await allPages[0]!.waitForTimeout(POLL_INTERVAL_MS);
  }
}

/** Wait for night to end across all pages. */
export async function waitForNightEnd(
  pages: Page[],
  timeoutMs = DEFAULT_STEP_WAIT_MS,
): Promise<void> {
  log('waitForNightEnd — start');
  const ended = await pollUntil(
    pages,
    async () => {
      for (const p of pages) {
        if (await isNightEnded(p)) return true;
      }
      return false;
    },
    timeoutMs,
  );
  if (!ended) return failNightAction(`Night did not end within ${timeoutMs}ms`, pages);
  // Every client renders the same broadcast, but the host page's anchor
  // can land a beat after the first page that flipped; give it a brief
  // settle window before reporting.
  for (let i = 0; i < 10; i++) {
    if (await isNightEnded(pages[0]!)) {
      return;
    }
    await pages[0]!.waitForTimeout(POLL_INTERVAL_MS);
  }
  return failNightAction('Host did not observe the end-of-night snapshot', pages);
}

/**
 * After night ends, press 昨夜信息 in the host's action zone, confirm the question with 查看,
 * assert the 昨夜信息 title, and return the death message. When the night left other
 * announcements, the zone lists the death key beside them instead of the single 昨夜信息 key.
 * The prompt stays open.
 *
 * The key is disabled while the night-end narration plays (audio
 * playback lock), so wait for the lock to lift before clicking: the
 * key itself is the gate, which holds whether the audio ack
 * already landed or is still in flight.
 */
export async function viewLastNightInfo(hostPage: Page): Promise<string> {
  await dismissPrompt(hostPage);
  const single = hostPage.getByTestId(TESTIDS.lastNightInfoButton);
  const deaths = hostPage.getByTestId(TESTIDS.lastNightDeathsButton);
  await expect(single.or(deaths)).toBeEnabled({ timeout: AUDIO_ACK_WAIT_MS });
  const grouped = await deaths.isVisible();
  await (grouped ? deaths : single).click();
  await pressPromptButton(hostPage, {
    title: grouped ? '查看昨夜死讯？' : '查看昨夜信息？',
    buttonIndex: 1,
    buttonLabel: '查看',
    timeout: CONFIRM_TIMEOUT_MS,
  });
  const info = await readPromptText(hostPage, CONFIRM_TIMEOUT_MS, '昨夜信息');
  return info.slice(info.indexOf('\n') + 1);
}

// ---------------------------------------------------------------------------
// Wolf voting
// ---------------------------------------------------------------------------

/**
 * Drive all wolves to vote on a specific target seat.
 * Waits for the wolfKill step anchor before each vote (the step is
 * shared by all wolves, so every wolf votes inside the same step).
 *
 * @throws {Error} When the wolf step is not reached or a vote
 *   confirmation is unavailable.
 */
export async function driveWolfVote(
  pages: Page[],
  wolfIndices: number[],
  targetSeat: number,
): Promise<void> {
  log(`driveWolfVote wolfIndices=[${wolfIndices}] targetSeat=${targetSeat}`);
  for (const wIdx of wolfIndices) {
    const wPage = pages[wIdx]!;
    log(`driveWolfVote — P${wIdx} waiting for step wolfKill`);
    await waitForStepAndSettle(wPage, 'wolfKill');
    log(`driveWolfVote — P${wIdx} wolfKill reached, clicking seat`);
    await clickSeatAndConfirm(wPage, targetSeat);
    log(`driveWolfVote — P${wIdx} vote done`);
  }
}

/**
 * Drive all wolves to vote skip attack (empty kill).
 * Clicks the "放弃袭击" key in the action zone for each wolf.
 */
export async function driveWolfEmptyVote(pages: Page[], wolfIndices: number[]): Promise<void> {
  log(`driveWolfEmptyVote wolfIndices=[${wolfIndices}]`);
  for (const wIdx of wolfIndices) {
    const wPage = pages[wIdx]!;
    log(`driveWolfEmptyVote — P${wIdx} waiting for step wolfKill`);
    await waitForStepAndSettle(wPage, 'wolfKill');
    await dismissPrompt(wPage);

    await clickNightButton(wPage, 'wolfEmpty', '放弃袭击');
    await confirmNightAction(wPage);
    log(`driveWolfEmptyVote — P${wIdx} confirmed 放弃袭击`);
  }
}

/**
 * Drive all wolves to confirm the kill-disabled empty vote.
 *
 * When the wolf kill is disabled (poisoner override on Night 1, or a
 * nightmare block), the attack key carries the reason and the wolves
 * can still confirm "放弃袭击". Callers must run
 * waitForRoleTurn for 'wolfKill' first, as with the other wolf-vote
 * drivers: this helper assumes the step is active on every page.
 */
export async function driveWolfDisabledEmptyVote(
  pages: Page[],
  wolfIndices: number[],
): Promise<void> {
  log(`driveWolfDisabledEmptyVote wolfIndices=[${wolfIndices}]`);
  for (const wIdx of wolfIndices) {
    const wPage = pages[wIdx]!;
    await clickNightButton(wPage, 'wolfEmpty', '放弃袭击');
    await confirmNightAction(wPage);
    log(`driveWolfDisabledEmptyVote — P${wIdx} confirmed 放弃袭击`);
  }
}

// ---------------------------------------------------------------------------
// Reveal dialog
// ---------------------------------------------------------------------------

/**
 * Dismiss the captured prompt and wait for its body to close or be replaced.
 * Required actions fail with room diagnostics; a replacement is never clicked.
 */
export async function dismissPrompt(page: Page): Promise<void> {
  try {
    if (await pressCurrentPromptPrimary(page, CLICK_TIMEOUT_MS)) {
      log('dismissPrompt — captured primary clicked');
    }
  } catch (error) {
    return failNightAction('Could not dismiss the current prompt', [page], error);
  }
}

/** A scan may defer a blocked click, but never a non-actionability error. */
async function tryDismissPrompt(page: Page): Promise<boolean> {
  try {
    return await pressCurrentPromptPrimary(page, SWEEP_CLICK_TIMEOUT_MS, false);
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    log(`prompt sweep deferred — ${await roomDiagnostics([page])}`);
    return false;
  }
}

/**
 * Wait until a groupConfirm reveal step is active, detected by its
 * status button becoming visible on any page; its accessible name must
 * be `statusButtonText` (e.g. '查看情侣信息', '查看表白信息').
 *
 * While polling, only dismiss blocking prompts. Never click
 * the zone's action keys: a click (e.g. '不用技能') would submit
 * a game action on a page whose current step the waiter has not
 * verified. This is the single implementation for groupConfirm
 * reveal waits; the cupid, piper, and wolf-girl specs all use it.
 */
export async function waitForGroupConfirmStep(
  pages: Page[],
  stepId: string,
  statusButtonText: string,
  maxIterations = 60,
): Promise<void> {
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    for (const page of pages) {
      if (!(await isStepUnlocked(page, stepId))) continue;
      const statusButton = nightButton(page, stepId);
      if (await statusButton.isVisible()) {
        await dismissPrompt(page);
        await expect(statusButton).toHaveAccessibleName(statusButtonText);
        return;
      }
    }
    for (const page of pages) {
      await tryDismissPrompt(page);
    }
    await pages[0]!.waitForTimeout(POLL_INTERVAL_MS);
  }
  return failNightAction(`Group confirmation "${statusButtonText}" did not appear`, pages);
}

/**
 * Drive one player through a groupConfirm reveal acknowledgement:
 * dismiss the step prompt, open the status button, read the personal
 * message, acknowledge it. Returns the personal message text.
 *
 * The ack button text is the reveal step's own confirmButtonText
 * (e.g. '知道了' for the cupid reveal, piper and
 * wolf-girl reveals). The ack click is unconditional: a missing ack
 * button must fail the test, not pass silently. This is the single
 * implementation for groupConfirm reveal acks; the cupid, piper,
 * and wolf-girl specs all use it.
 */
export async function driveGroupConfirmAck(
  page: Page,
  statusButtonText: string,
  ackButtonText: string,
): Promise<string> {
  await clickNightButton(page, 'groupConfirmAck', statusButtonText);
  await pressPromptButton(page, {
    title: `${statusButtonText}？`,
    buttonIndex: 1,
    buttonLabel: '查看',
  });
  const message = await readPromptText(page, 5000);
  // The acknowledgement is a command: wait until its notice has closed before returning.
  await pressPromptButton(page, {
    title: message.slice(0, message.indexOf('\n')),
    buttonIndex: 0,
    buttonLabel: ackButtonText,
  });
  return message;
}

// ---------------------------------------------------------------------------
// Action zone keys
// ---------------------------------------------------------------------------

/**
 * Dismiss whatever prompt is open, then press a step action's key in the action zone after
 * asserting its label.
 */
export async function clickNightButton(
  page: Page,
  key: string,
  label: string,
  options?: { readonly revealPrivateStatus?: boolean },
): Promise<void> {
  const actionKey = await actionKeyFor(page, key);
  const button = nightButton(page, actionKey);
  await dismissPrompt(page);
  await expect(button).toHaveAccessibleName(label, { timeout: 10_000 });
  await expect(button).toBeEnabled({ timeout: 10_000 });
  await button.click({ timeout: CLICK_TIMEOUT_MS });
  if (options?.revealPrivateStatus === true) {
    await pressPromptButton(page, { title: `${label}？`, buttonIndex: 1, buttonLabel: '查看' });
  }
  log(`clickNightButton — ${key} "${label}" clicked`);
}

/**
 * Assert a blocked step action without attempting to submit it. The key stays in the zone with
 * its reason as its description; the reason is shown as a notice only when the key is pressed.
 */
export async function expectUnavailableNightAction(
  page: Page,
  actionKey: string,
  reason: string,
): Promise<void> {
  const action = nightButton(page, actionKey);
  await expect(action).toHaveAttribute('aria-disabled', 'true');
  await expect(action).toHaveAccessibleDescription(reason);
}

// ---------------------------------------------------------------------------
// Magician swap (two-target selection)
// ---------------------------------------------------------------------------

/**
 * Draft and submit the magician's two-seat swap.
 */
export async function driveMagicianSwap(page: Page, seat1: number, seat2: number): Promise<void> {
  await selectAndSubmitSeats(page, [seat1, seat2], {
    actionLabel: '确认交换',
    confirmationTitle: `交换${seat1 + 1}号和${seat2 + 1}号？`,
  });
}
