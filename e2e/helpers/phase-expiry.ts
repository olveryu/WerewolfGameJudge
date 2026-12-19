/**
 * Phase-expiry discipline for the relay games: the server's scheduled settle is
 * the only expiry path. The public `<game>.phase.expire` command is deleted
 * (`storyrelay/commands/types.ts`: "there is no public expire command"); the internal
 * `<game>.phase.settleExpired` is dispatched by the server's `<game>.settle.due` effect as the
 * system actor; the public `<game>.phase.retrySettle` is the host's 「重新推进」 key, offered only
 * `SETTLE_RETRY_GRACE_MS` after a missed deadline (`useStageDeadline.ts`) and sent only when
 * pressed. No phone sends any expiry command on its own.
 *
 * The relay games' answering steps are untimed: their deadline is the shared settle countdown
 * (`SETTLE_COUNTDOWN_MS`) that the last seat marked done arms, and its expiry collects. Those
 * scenarios name the arming mark (`armDeadline`), so the offline crossing can take every other
 * client offline first and the countdown runs out with no client connected.
 *
 * The two scenarios below prove that from the COMMAND frames every page sent (the fixture
 * observes them from page creation): across a deadline, and with every client offline across
 * it, no page sends any `<game>.phase.*` command — never pressing the retry key, the tests leave
 * no legitimate sender. Only host and seated contexts are driven;
 * zero-client settlement is proven at Worker DO-test level, since E2E always has clients.
 */

import type { Browser, TestInfo } from '@playwright/test';

import {
  closeAll,
  createPlayerContexts,
  expect,
  type MultiPlayerFixture,
  test,
} from '../fixtures/app.fixture';
import {
  BROADCAST_SETTLE_MS,
  deadlineAdvanceMs,
  deadlineSettledMs,
  RELAY_STEP_ADVANCE_MS,
} from './budgets';
import { commandFramesOf, type ObservedCommand } from './command-frames';
import { setOffline } from './resilience';
import { recordTestEvent } from './test-events';
import { linkStatusBanner, waitForLinkLive } from './waits';

export type RelayGameType = 'pictionary' | 'drawguess' | 'storyrelay';

/** What differs per game; everything else in the two scenarios is one implementation. */
export interface PhaseExpiryScenario {
  readonly gameType: RelayGameType;
  readonly playerCount: number;
  /** The configured length of the deadline the scenarios cross. */
  readonly deadlineSeconds: number;
  /**
   * Whether the crossed step closes by collecting every client's final input (the relay
   * `settling` phase, `platform/room/relay/clock.ts`), rather than settling on the server alone
   * (DrawGuess's wordSelect timeout auto-assigns the word).
   */
  readonly collectsFinalInputs: boolean;
  /**
   * Create, fill and start the room, and return once every page shows the step whose deadline
   * is crossed. Without `armDeadline` that view trails the server's deadline start, so the
   * deadline expires at most `deadlineSeconds` after this returns.
   */
  readonly reachDeadlineStep: (fixture: MultiPlayerFixture) => Promise<void>;
  /**
   * For a deadline that an action arms (the relay settle countdown, armed by the last seat
   * marked done): the arming action, driven from `fixture.pages[armDeadline.pageIndex]` only.
   * The deadline expires at most `deadlineSeconds` after it returns. The offline crossing runs
   * it with every other client already offline, and takes that page offline right after.
   */
  readonly armDeadline?: {
    readonly pageIndex: number;
    readonly arm: (fixture: MultiPlayerFixture) => Promise<void>;
  };
  /** Assert every page shows the step after the deadline, within `budgetMs`. */
  readonly expectAdvanced: (fixture: MultiPlayerFixture, budgetMs: number) => Promise<void>;
  /** Game-specific work on the deadline step before every client goes offline. */
  readonly beforeOffline?: (fixture: MultiPlayerFixture) => Promise<void>;
  /** Game-specific assertions once the offline scenario has advanced. */
  readonly afterOfflineAdvance?: (fixture: MultiPlayerFixture) => Promise<void>;
}

interface PagePhaseCommands {
  readonly label: string;
  readonly phaseCommands: readonly ObservedCommand[];
}

/** Every `<game>.phase.*` COMMAND each page has sent since it was created. */
function phaseCommandsByPage(
  fixture: MultiPlayerFixture,
  gameType: RelayGameType,
): readonly PagePhaseCommands[] {
  const prefix = `${gameType}.phase.`;
  return fixture.pages.map((page) => {
    const observation = commandFramesOf(page);
    return {
      label: observation.label,
      phaseCommands: observation.commands().filter((frame) => frame.commandType.startsWith(prefix)),
    };
  });
}

/** Attach the per-page phase commands, then assert there are none. */
async function expectNoPhaseCommands(
  fixture: MultiPlayerFixture,
  scenario: PhaseExpiryScenario,
  testInfo: TestInfo,
  attachmentName: string,
): Promise<void> {
  const byPage = phaseCommandsByPage(fixture, scenario.gameType);
  await testInfo.attach(attachmentName, {
    body: JSON.stringify({ gameType: scenario.gameType, byPage }, null, 2),
    contentType: 'application/json',
  });
  for (const { label, phaseCommands } of byPage) {
    expect(
      phaseCommands.map(({ commandType, commandId, atMs }) => ({ commandType, commandId, atMs })),
      `${label} sent ${scenario.gameType}.phase.* commands; only the server settles a deadline`,
    ).toEqual([]);
  }
}

async function crossDeadlineIdle(
  browser: Browser,
  testInfo: TestInfo,
  scenario: PhaseExpiryScenario,
): Promise<void> {
  const fixture = await createPlayerContexts(browser, scenario.playerCount);
  try {
    await test.step('reach the step whose deadline is crossed', () =>
      scenario.reachDeadlineStep(fixture));
    if (scenario.armDeadline !== undefined) {
      const { arm } = scenario.armDeadline;
      await test.step('arm the deadline', () => arm(fixture));
    }
    await test.step('cross the deadline with every client idle', async () => {
      // Nobody acts: the crossing is decided by the server's deadline alone, and every client
      // stays online through the whole crossing.
      await scenario.expectAdvanced(fixture, deadlineAdvanceMs(scenario.deadlineSeconds));
    });
    await test.step('no client sent a phase command', () =>
      expectNoPhaseCommands(fixture, scenario, testInfo, `${scenario.gameType}-phase-commands`));
  } finally {
    await closeAll(fixture);
  }
}

async function crossDeadlineOffline(
  browser: Browser,
  testInfo: TestInfo,
  scenario: PhaseExpiryScenario,
): Promise<void> {
  const fixture = await createPlayerContexts(browser, scenario.playerCount);
  try {
    await test.step('reach the step whose deadline is crossed', () =>
      scenario.reachDeadlineStep(fixture));
    let anchoredAt = Date.now();
    if (scenario.beforeOffline !== undefined) {
      const beforeOffline = scenario.beforeOffline;
      await test.step('prepare the deadline step', () => beforeOffline(fixture));
    }
    const armDeadline = scenario.armDeadline;
    if (armDeadline !== undefined) {
      await test.step('arm the deadline with every other client offline', async () => {
        for (const [index, context] of fixture.contexts.entries())
          if (index !== armDeadline.pageIndex) await setOffline(context, true);
        await armDeadline.arm(fixture);
        anchoredAt = Date.now();
      });
    }
    await test.step('hold every client offline until the deadline has settled', async () => {
      for (const context of fixture.contexts) await setOffline(context, true);
      // Going offline drops the socket at once (`PlatformEnvironment.ts` offline listener →
      // `linkReducer.ts` "going offline drops an open socket at once") and the banner renders
      // for every non-live status (`RoomStatusBars.tsx`): no client can send from here on.
      for (const page of fixture.pages) await expect(linkStatusBanner(page)).toBeVisible();
      const holdMs = deadlineSettledMs(scenario.deadlineSeconds) - (Date.now() - anchoredAt);
      recordTestEvent('phase-expiry', `${scenario.gameType} offline hold ${holdMs}ms`);
      // The hold's length is the condition under test: the deadline passes on the server clock
      // while no client is connected.
      if (holdMs > 0) await fixture.pages[0].waitForTimeout(holdMs);
    });
    await test.step('reconnect and observe the server-driven advance', async () => {
      for (const context of fixture.contexts) await setOffline(context, false);
      for (const page of fixture.pages) await waitForLinkLive(page);
      // The crossing happened server-side while every client was offline; collecting the
      // clients' final inputs after reconnect is not acceleration.
      await scenario.expectAdvanced(
        fixture,
        scenario.collectsFinalInputs ? RELAY_STEP_ADVANCE_MS : BROADCAST_SETTLE_MS,
      );
    });
    if (scenario.afterOfflineAdvance !== undefined) {
      const afterOfflineAdvance = scenario.afterOfflineAdvance;
      await test.step('game-specific outcome of the offline crossing', () =>
        afterOfflineAdvance(fixture));
    }
    await test.step('no client sent a phase command', () =>
      expectNoPhaseCommands(
        fixture,
        scenario,
        testInfo,
        `${scenario.gameType}-offline-phase-commands`,
      ));
  } finally {
    await closeAll(fixture);
  }
}

/**
 * Register the two phase-expiry tests for one relay game: an idle crossing of the deadline, and
 * a crossing with every client offline. Call at the spec's top level or inside its describe.
 */
export function definePhaseExpiryTests(scenario: PhaseExpiryScenario): void {
  test('no client sends a phase command across a deadline', async ({ browser }, testInfo) => {
    await crossDeadlineIdle(browser, testInfo, scenario);
  });

  test('the phase advances past the deadline with every client offline and no client phase command', async ({
    browser,
  }, testInfo) => {
    await crossDeadlineOffline(browser, testInfo, scenario);
  });
}
