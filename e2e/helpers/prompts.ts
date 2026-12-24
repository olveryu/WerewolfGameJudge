/**
 * The questions and notices the app puts to a player, located by test id only. A prompt appears
 * on one of two surfaces: the alert dialog (AlertHost), or the room's action zone, which asks a
 * confirmation or shows a private notice in place. Callers name the prompt by its title and the
 * button by its position; where it is drawn is the product's decision, not the caller's.
 *
 * Button order: one button renders alone; two render as [取消, 确定]; an alert with three or
 * more renders them in a column with cancel moved last. An open alert stands over the zone, so
 * it is the prompt whenever both are present.
 */

import { type ElementHandle, errors, expect, type Locator, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { SWEEP_CLICK_TIMEOUT_MS, UI_SETTLE_MS } from './budgets';
import { awaitCommit, type CommandMatcher, type CommitReceipt } from './command-frames';

/**
 * How a prompt button is pressed:
 * - `command`: the button submits that room command; the press waits for its committed receipt
 *   (`awaitCommit`), then for the prompt to close or be replaced. `null` declares that the button
 *   sends nothing (a local view or a cancel), so only the UI is awaited.
 * - `sweep`: a scan press by a driver loop that does not know which prompt is up; it declares no
 *   command, caps the click at `SWEEP_CLICK_TIMEOUT_MS` and does not wait for the prompt to close.
 */
type PressMode = { readonly command: CommandMatcher | null } | { readonly sweep: true };

type PromptSurface = 'alert' | 'zone';

const TITLE_TEST_ID = {
  alert: TESTIDS.alertTitle,
  zone: TESTIDS.roomActionZonePromptTitle,
} as const;

/** Whether a prompt is open now, on either surface. Never waits. */
export async function isPromptOpen(page: Page): Promise<boolean> {
  return (await openPromptSurface(page)) !== null;
}

/** Assert no prompt is open: the action just taken asked nothing and announced nothing. */
export async function expectNoPrompt(page: Page): Promise<void> {
  expect(await isPromptOpen(page), 'No prompt should be open').toBe(false);
}

/** The surface holding the prompt that is open now; an alert stands over the zone. */
async function openPromptSurface(page: Page): Promise<PromptSurface | null> {
  if (await page.getByTestId(TESTIDS.alertModal).isVisible()) return 'alert';
  const zoneTitles = await page.getByTestId(TESTIDS.roomActionZonePromptTitle).count();
  return zoneTitles > 0 ? 'zone' : null;
}

/** The button at `index` of the prompt on `surface`; matches nothing when it has no such button. */
async function promptButton(page: Page, surface: PromptSurface, index: number): Promise<Locator> {
  if (surface === 'alert') return page.getByTestId(TESTIDS.alertButton(index));
  // A notice has one key (知道了); a confirmation has [取消, the confirm key].
  const acknowledge = page.getByTestId(TESTIDS.roomActionZoneAcknowledge);
  if ((await acknowledge.count()) > 0) {
    return index === 0 ? acknowledge : page.getByTestId(TESTIDS.roomActionZoneConfirm);
  }
  return page.getByTestId(
    index === 0 ? TESTIDS.roomActionZoneCancel : TESTIDS.roomActionZoneConfirm,
  );
}

/**
 * The open prompt's primary button: the only button of a one-button prompt, or the second
 * (non-cancel) button of a two-button prompt.
 *
 * @throws {Error} When an alert has three or more buttons, which have no single primary.
 */
export async function promptPrimaryButton(page: Page): Promise<Locator | null> {
  if ((await page.getByTestId(TESTIDS.alertButton(2)).count()) > 0) {
    throw new Error('The open alert has three or more buttons and no single primary button');
  }
  const second = page.getByTestId(TESTIDS.alertButton(1));
  if ((await second.count()) > 0) return second;
  const first = page.getByTestId(TESTIDS.alertButton(0));
  if ((await first.count()) > 0) return first;
  if ((await page.getByTestId(TESTIDS.roomActionZonePromptTitle).count()) === 0) return null;
  const confirm = page.getByTestId(TESTIDS.roomActionZoneConfirm);
  if ((await confirm.count()) > 0) return confirm;
  const acknowledge = page.getByTestId(TESTIDS.roomActionZoneAcknowledge);
  return (await acknowledge.count()) > 0 ? acknowledge : null;
}

/**
 * Sweep press: press the primary button of whatever prompt is open now, without waiting for it
 * to close. Driver loops call this when they cannot know which prompt is up; their own deadline
 * and the header anchors are the sync point.
 *
 * @returns false when no prompt was open, it was gone before its button could be pressed, or
 *   the button did not take the press within the sweep cap (the next sweep tries again)
 */
export async function sweepPromptPrimary(page: Page): Promise<boolean> {
  return (await pressCapturedPromptButton(page, () => promptPrimaryButton(page), { sweep: true }))
    .isPressed;
}

/**
 * The title node of the prompt on `surface`, captured so a replacement can be told apart. An
 * alert that is closing has no body for a moment; this waits for it to finish or show a new one.
 *
 * @returns null when the prompt is gone
 */
async function capturePromptTitle(
  page: Page,
  surface: PromptSurface,
  isSweep: boolean,
): Promise<ElementHandle | null> {
  const titles = page.getByTestId(TITLE_TEST_ID[surface]);
  const [title] = await titles.elementHandles();
  if (title !== undefined) return title;
  if (surface === 'zone' || isSweep) return null;
  const modal = page.getByTestId(TESTIDS.alertModal);
  await expect
    .poll(async () => !(await modal.isVisible()) || (await titles.count()) > 0, {
      message: 'The alert that was closing neither finished nor showed a new body',
    })
    .toBe(true);
  if (!(await modal.isVisible())) return null;
  const [settled] = await titles.elementHandles();
  if (settled === undefined) throw new Error('The alert body did not settle after its exit');
  return settled;
}

/**
 * Press one button of the prompt that is open now, and wait until that prompt has closed or been
 * replaced. A prompt stays open while its button's command is in flight, so a caller that only
 * clicked would still be looking at it, and its next read could land on the pressed prompt
 * instead of on what follows. The prompt is identified by its captured title node; a
 * replacement is never pressed and is left for its caller.
 *
 * @param chooseButton picks the button to press from the open prompt, or null when it has none
 * @returns isPressed false when no prompt was open, or it was gone before its button could be
 *   pressed; receipt when the press declared a command
 */
async function pressCapturedPromptButton(
  page: Page,
  chooseButton: (surface: PromptSurface) => Promise<Locator | null>,
  mode: PressMode,
): Promise<PressOutcome> {
  const isSweep = 'sweep' in mode;
  const notPressed: PressOutcome = { isPressed: false, receipt: null };
  const surface = await openPromptSurface(page);
  if (surface === null) return notPressed;
  const title = await capturePromptTitle(page, surface, isSweep);
  if (title === null) return notPressed;
  const isTitleConnected = () => title.evaluate((element) => element.isConnected);
  try {
    const chosen = await chooseButton(surface);
    if (chosen === null) throw new Error('The open prompt has a title but not the button to press');
    const [button] = await chosen.elementHandles();
    if (button === undefined) throw new Error('The prompt button disappeared before capture');
    try {
      // Capture the button node: a live locator could click a newer prompt after replacement.
      if (!(await isTitleConnected())) return notPressed;
      let receipt: CommitReceipt | null = null;
      try {
        if (surface === 'zone') {
          // The zone's confirm key ignores presses for a moment after it appears, against a
          // double tap landing on it; a press before that would be dropped without a trace.
          await expect
            .poll(
              async () =>
                !(await isTitleConnected()) ||
                (await button.evaluate(
                  (element) =>
                    !(element instanceof Element) || element.getAttribute('data-armed') !== 'false',
                )),
              {
                ...(isSweep ? { timeout: SWEEP_CLICK_TIMEOUT_MS } : {}),
                message: 'The confirm key never became ready to press',
              },
            )
            .toBe(true);
          if (!(await isTitleConnected())) return notPressed;
        }
        if (isSweep) {
          await button.click({ timeout: SWEEP_CLICK_TIMEOUT_MS });
        } else if (mode.command === null) {
          await button.click();
        } else {
          receipt = await awaitCommit(page, mode.command, button);
        }
      } catch (error) {
        // Only a sweep tolerates a press that did not land: the prompt it saw was replaced or
        // the key was not yet pressable, and the next sweep looks again.
        const detached =
          error instanceof Error && error.message.includes('Element is not attached to the DOM');
        if (
          isSweep &&
          (detached || error instanceof errors.TimeoutError) &&
          !(await isTitleConnected())
        ) {
          return notPressed;
        }
        throw error;
      }
      if (isSweep) return { isPressed: true, receipt: null };
      const closeMessage = (what: string) => receipt?.uiMessage(what) ?? what;
      await expect
        .poll(isTitleConnected, {
          message: closeMessage('The prompt stayed open after its button was pressed'),
        })
        .toBe(false);
      if (surface === 'alert') {
        const modal = page.getByTestId(TESTIDS.alertModal);
        await expect
          .poll(
            async () =>
              !(await modal.isVisible()) ||
              (await page.getByTestId(TESTIDS.alertTitle).count()) > 0,
            {
              message: closeMessage('The pressed alert neither finished closing nor was replaced'),
            },
          )
          .toBe(true);
      }
      return { isPressed: true, receipt };
    } finally {
      await button.dispose();
    }
  } finally {
    await title.dispose();
  }
}

interface PressOutcome {
  readonly isPressed: boolean;
  readonly receipt: CommitReceipt | null;
}

interface PromptSnapshot {
  readonly title: string;
  readonly seatLabels: readonly (string | null)[];
  /** Empty when the prompt has no message. */
  readonly message: string;
}

/** Matches the root of either prompt surface, so one page evaluation reads both. */
const PROMPT_ROOT_TEST_ID = new RegExp(`^(${TESTIDS.alertModal}|${TESTIDS.roomActionZone})$`);

/**
 * The open prompt's title and message from one page evaluation, or null while no prompt body is
 * mounted. Separate reads can straddle a replacement and pair one prompt's title with another
 * prompt's message.
 */
async function readPromptSnapshot(page: Page): Promise<PromptSnapshot | null> {
  return page.getByTestId(PROMPT_ROOT_TEST_ID).evaluateAll(
    (roots, testIds) => {
      const select = (root: Element, testId: string) =>
        root.querySelector(`[data-testid="${testId}"]`);
      const open = roots.flatMap((root) => {
        const alertTitle = select(root, testIds.alertTitle);
        const title = alertTitle ?? select(root, testIds.zoneTitle);
        if (title === null) return [];
        const message = select(root, testIds.alertMessage) ?? select(root, testIds.zoneMessage);
        const facts = select(root, testIds.facts);
        const seatLabels = Array.from(
          root.querySelectorAll(`[data-testid="${testIds.recognitionSeat}"]`),
          (seat) => seat.getAttribute('aria-label'),
        );
        return [
          {
            isAlert: alertTitle !== null,
            title: title.textContent ?? '',
            message: [message?.textContent, facts?.textContent].filter(Boolean).join('\n'),
            seatLabels,
          },
        ];
      });
      const alerts = open.filter((prompt) => prompt.isAlert);
      if (alerts.length > 1) throw new Error(`${alerts.length} alerts are open at once`);
      // An open alert stands over the zone: it is the prompt the player sees.
      const shown = alerts[0] ?? open[0];
      return shown ?? null;
    },
    {
      alertTitle: TESTIDS.alertTitle,
      alertMessage: TESTIDS.alertMessage,
      zoneTitle: TESTIDS.roomActionZonePromptTitle,
      zoneMessage: TESTIDS.roomActionZonePromptMessage,
      facts: TESTIDS.promptFacts,
      recognitionSeat: TESTIDS.recognitionSeat,
    },
  );
}

/**
 * Wait for the prompt titled `expectedTitle`. The caller has reached its own committed receipt or
 * the sync point of a change broadcast by the server, so the wait is the UI settle budget.
 */
async function waitForPrompt(page: Page, expectedTitle: string): Promise<PromptSnapshot> {
  const seen: { prompt: PromptSnapshot | null } = { prompt: null };
  await expect(async () => {
    seen.prompt = await readPromptSnapshot(page);
    expect(seen.prompt, 'A prompt should be open').not.toBeNull();
    expect(seen.prompt?.title, 'The open prompt should carry the expected title').toBe(
      expectedTitle,
    );
  }).toPass({ timeout: UI_SETTLE_MS });
  if (seen.prompt === null) throw new Error('[FAIL-FAST] The prompt wait passed without a prompt');
  return seen.prompt;
}

/** Read the heading and complete message from one snapshot, including any consequences. */
export async function readPromptText(page: Page, expectedTitle: string): Promise<string> {
  const { title, message } = await waitForPrompt(page, expectedTitle);
  return `${title}\n${message}`;
}

/** Check the actual seat markers; nicknames can themselves contain seat numbers. */
export async function expectRecognitionSeats(
  page: Page,
  expectedTitle: string,
  expectedSeats: readonly number[],
): Promise<void> {
  const { seatLabels } = await waitForPrompt(page, expectedTitle);
  expect([...seatLabels].sort()).toEqual(expectedSeats.map((seat) => `${seat + 1}号`).sort());
}

/**
 * Wait for a prompt opened by the caller's own local press and return its title. The caller
 * must have proven that no prompt was open before that press (`expectNoPrompt`), so the prompt
 * read here can only be the one the press opened.
 */
export async function readOpenedPromptTitle(page: Page): Promise<string> {
  let title: string | null = null;
  await expect
    .poll(
      async () => {
        title = (await readPromptSnapshot(page))?.title ?? null;
        return title;
      },
      { message: 'The press should have opened a prompt' },
    )
    .not.toBeNull();
  if (title === null) throw new Error('[FAIL-FAST] The prompt poll passed without a title');
  return title;
}

/** Wait for the prompt titled `title`; the caller has already reached its trigger. */
async function waitForPromptTitle(page: Page, title: string): Promise<void> {
  await expect
    .poll(async () => (await readPromptSnapshot(page))?.title ?? null, {
      message: `The prompt "${title}" should be open`,
    })
    .toBe(title);
}

interface PromptButtonOptions {
  readonly title: string;
  readonly buttonIndex: number;
  /** Omit for a confirm key whose wording is the action's own (确认查验, 重新开始). */
  readonly buttonLabel?: string;
}

/**
 * Assert the open prompt's title and, when given, the label of the button at `buttonIndex`,
 * press that button (awaiting the declared command's committed receipt), and wait until the
 * prompt has closed or been replaced.
 *
 * @returns the receipt of the declared command; null when the button sends none
 */
export async function pressPromptButton(
  page: Page,
  opts: PromptButtonOptions & { readonly command: CommandMatcher },
): Promise<CommitReceipt>;
export async function pressPromptButton(
  page: Page,
  opts: PromptButtonOptions & { readonly command: null },
): Promise<null>;
export async function pressPromptButton(
  page: Page,
  opts: PromptButtonOptions & { readonly command: CommandMatcher | null },
): Promise<CommitReceipt | null>;
export async function pressPromptButton(
  page: Page,
  opts: PromptButtonOptions & { readonly command: CommandMatcher | null },
): Promise<CommitReceipt | null> {
  await waitForPromptTitle(page, opts.title);
  const outcome = await pressCapturedPromptButton(
    page,
    async (surface) => {
      const button = await promptButton(page, surface, opts.buttonIndex);
      if (opts.buttonLabel !== undefined) await expect(button).toHaveText(opts.buttonLabel);
      return button;
    },
    { command: opts.command },
  );
  return pressedReceipt(outcome, opts.title, opts.command);
}

/**
 * The receipt of a pressed prompt button: present exactly when a command was declared, which the
 * overloads above promise to their callers.
 */
function pressedReceipt(
  outcome: PressOutcome,
  title: string,
  command: CommandMatcher | null,
): CommitReceipt | null {
  if (!outcome.isPressed) {
    throw new Error(`The prompt "${title}" was gone before its button was pressed`);
  }
  if (command !== null && outcome.receipt === null) {
    throw new Error(`[FAIL-FAST] The prompt "${title}" declared a command but has no receipt`);
  }
  return outcome.receipt;
}

/**
 * Confirm the two-button prompt with the given title by pressing its non-cancel button.
 *
 * @returns the receipt of the declared command; null when the button sends none
 */
export async function confirmPrompt(
  page: Page,
  title: string,
  command: CommandMatcher,
): Promise<CommitReceipt>;
export async function confirmPrompt(page: Page, title: string, command: null): Promise<null>;
export async function confirmPrompt(
  page: Page,
  title: string,
  command: CommandMatcher | null,
): Promise<CommitReceipt | null>;
export async function confirmPrompt(
  page: Page,
  title: string,
  command: CommandMatcher | null,
): Promise<CommitReceipt | null> {
  return pressPromptButton(page, { title, buttonIndex: 1, command });
}

/**
 * Press the primary button of the prompt titled `title`; the prompt must be open (or appear
 * within the UI settle budget after the caller's sync point).
 *
 * @throws {Error} When the prompt is not open
 */
export async function pressPromptPrimary(
  page: Page,
  opts: { readonly title: string; readonly command: CommandMatcher },
): Promise<CommitReceipt>;
export async function pressPromptPrimary(
  page: Page,
  opts: { readonly title: string; readonly command: null },
): Promise<null>;
export async function pressPromptPrimary(
  page: Page,
  opts: { readonly title: string; readonly command: CommandMatcher | null },
): Promise<CommitReceipt | null>;
export async function pressPromptPrimary(
  page: Page,
  opts: { readonly title: string; readonly command: CommandMatcher | null },
): Promise<CommitReceipt | null> {
  await waitForPromptTitle(page, opts.title);
  const outcome = await pressCapturedPromptButton(page, () => promptPrimaryButton(page), {
    command: opts.command,
  });
  return pressedReceipt(outcome, opts.title, opts.command);
}
