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

const PROMPT_TITLE_TIMEOUT_MS = 3000;
/** How long a pressed prompt may stay open while its button's command is in flight. */
const PROMPT_CLOSE_TIMEOUT_MS = 10_000;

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
 * Press the primary button of the prompt that is open now, and wait until that prompt has closed
 * or been replaced.
 *
 * @returns false when no prompt was open, or it was gone before its button could be pressed
 */
export async function pressCurrentPromptPrimary(
  page: Page,
  timeout = 5000,
  waitForClose = true,
): Promise<boolean> {
  return pressCapturedPromptButton(page, () => promptPrimaryButton(page), timeout, waitForClose);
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
  timeout: number,
  waitForClose: boolean,
): Promise<ElementHandle | null> {
  const titles = page.getByTestId(TITLE_TEST_ID[surface]);
  const [title] = await titles.elementHandles();
  if (title !== undefined) return title;
  if (surface === 'zone' || !waitForClose) return null;
  const modal = page.getByTestId(TESTIDS.alertModal);
  await expect
    .poll(async () => !(await modal.isVisible()) || (await titles.count()) > 0, {
      timeout,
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
 * @returns false when no prompt was open, or it was gone before its button could be pressed
 */
async function pressCapturedPromptButton(
  page: Page,
  chooseButton: (surface: PromptSurface) => Promise<Locator | null>,
  timeout: number,
  waitForClose: boolean,
): Promise<boolean> {
  const surface = await openPromptSurface(page);
  if (surface === null) return false;
  const title = await capturePromptTitle(page, surface, timeout, waitForClose);
  if (title === null) return false;
  const isTitleConnected = () => title.evaluate((element) => element.isConnected);
  try {
    const chosen = await chooseButton(surface);
    if (chosen === null) throw new Error('The open prompt has a title but not the button to press');
    const [button] = await chosen.elementHandles();
    if (button === undefined) throw new Error('The prompt button disappeared before capture');
    try {
      // Capture the button node: a live locator could click a newer prompt after replacement.
      if (!(await isTitleConnected())) return false;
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
              { timeout, message: 'The confirm key never became ready to press' },
            )
            .toBe(true);
          if (!(await isTitleConnected())) return false;
        }
        await button.click({ timeout });
      } catch (error) {
        const detached =
          error instanceof Error && error.message.includes('Element is not attached to the DOM');
        if ((detached || error instanceof errors.TimeoutError) && !(await isTitleConnected())) {
          return false;
        }
        throw error;
      }
      if (!waitForClose) return true;
      await expect
        .poll(isTitleConnected, {
          timeout,
          message: 'The prompt stayed open after its button was pressed',
        })
        .toBe(false);
      if (surface === 'alert') {
        const modal = page.getByTestId(TESTIDS.alertModal);
        await expect
          .poll(
            async () =>
              !(await modal.isVisible()) ||
              (await page.getByTestId(TESTIDS.alertTitle).count()) > 0,
            { timeout, message: 'The pressed alert neither finished closing nor was replaced' },
          )
          .toBe(true);
      }
      return true;
    } finally {
      await button.dispose();
    }
  } finally {
    await title.dispose();
  }
}

interface PromptSnapshot {
  readonly title: string;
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
        return [
          {
            isAlert: alertTitle !== null,
            title: title.textContent ?? '',
            message: message?.textContent ?? '',
          },
        ];
      });
      const alerts = open.filter((prompt) => prompt.isAlert);
      if (alerts.length > 1) throw new Error(`${alerts.length} alerts are open at once`);
      // An open alert stands over the zone: it is the prompt the player sees.
      const shown = alerts[0] ?? open[0];
      return shown === undefined ? null : { title: shown.title, message: shown.message };
    },
    {
      alertTitle: TESTIDS.alertTitle,
      alertMessage: TESTIDS.alertMessage,
      zoneTitle: TESTIDS.roomActionZonePromptTitle,
      zoneMessage: TESTIDS.roomActionZonePromptMessage,
    },
  );
}

/**
 * Wait for a prompt and read its title and message, joined by a newline. With `expectedTitle`,
 * waits for the prompt that carries that title; without it, reads whichever prompt is open, so
 * the caller must already know the previous prompt is gone.
 */
export async function readPromptText(
  page: Page,
  timeout = 10_000,
  expectedTitle?: string,
): Promise<string> {
  const seen: { prompt: PromptSnapshot | null } = { prompt: null };
  await expect(async () => {
    seen.prompt = await readPromptSnapshot(page);
    expect(seen.prompt, 'A prompt should be open').not.toBeNull();
    if (expectedTitle !== undefined) {
      expect(seen.prompt?.title, 'The open prompt should carry the expected title').toBe(
        expectedTitle,
      );
    }
  }).toPass({ timeout });
  if (seen.prompt === null) throw new Error('[FAIL-FAST] The prompt wait passed without a prompt');
  return `${seen.prompt.title}\n${seen.prompt.message}`;
}

/** Wait for the prompt titled `title`. */
async function waitForPromptTitle(page: Page, title: string, timeout: number): Promise<void> {
  await expect
    .poll(async () => (await readPromptSnapshot(page))?.title ?? null, {
      timeout,
      message: `The prompt "${title}" should be open`,
    })
    .toBe(title);
}

/**
 * Assert the open prompt's title and, when given, the label of the button at `buttonIndex`,
 * press that button, and wait until the prompt has closed or been replaced.
 */
export async function pressPromptButton(
  page: Page,
  opts: {
    readonly title: string;
    readonly buttonIndex: number;
    /** Omit for a confirm key whose wording is the action's own (确认查验, 重新开始). */
    readonly buttonLabel?: string;
    readonly timeout?: number;
  },
): Promise<void> {
  await waitForPromptTitle(page, opts.title, opts.timeout ?? PROMPT_TITLE_TIMEOUT_MS);
  const isPressed = await pressCapturedPromptButton(
    page,
    async (surface) => {
      const button = await promptButton(page, surface, opts.buttonIndex);
      if (opts.buttonLabel !== undefined) await expect(button).toHaveText(opts.buttonLabel);
      return button;
    },
    PROMPT_CLOSE_TIMEOUT_MS,
    true,
  );
  if (!isPressed) {
    throw new Error(`The prompt "${opts.title}" was gone before its button was pressed`);
  }
}

/** Confirm the two-button prompt with the given title by pressing its non-cancel button. */
export async function confirmPrompt(page: Page, title: string, timeout?: number): Promise<void> {
  await pressPromptButton(page, { title, buttonIndex: 1, timeout });
}
