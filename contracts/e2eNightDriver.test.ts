/// <reference lib="dom" />

import { STEP_SKIP_ACTION_KEY } from '@game-judge/game-engine/platform/steps';
import { errors, type Page } from '@playwright/test';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  clickSeatAndConfirm,
  tryClickNightButton,
  waitForRoleTurn,
  waitForStepAndSettle,
} from '../e2e/helpers/night-driver';
import { promptPrimaryButton, readPromptText, sweepPromptPrimary } from '../e2e/helpers/prompts';
import { TESTIDS } from '../packages/web/src/testids';

vi.mock('../e2e/helpers/waits', () => ({ ensureConnected: vi.fn() }));
// The driver's decisions go to the Playwright test's event record, which needs a running test.
vi.mock('../e2e/helpers/test-events', () => ({ recordTestEvent: vi.fn() }));

/**
 * A room page as the driver reads it: the header carries the phase, the step and the narration
 * lock; `isHeaderRendered` false is a room whose shell has not rendered yet.
 */
function roomPage() {
  const state = {
    step: 'guardProtect',
    phase: 'Ongoing',
    isNarrating: true,
    isHeaderRendered: true,
    title: '开始游戏？',
  };
  const click = vi.fn();
  const tick = vi.fn(async () => {
    vi.advanceTimersByTime(300);
  });
  const header = {
    getAttribute: (name: string) => {
      if (name === 'data-step') return state.step;
      if (name === 'data-phase') return state.phase;
      return state.isNarrating ? 'playing' : 'idle';
    },
  };
  const page = {
    url: () => 'http://example.test/room',
    waitForTimeout: tick,
    getByTestId: (testId: string) => ({
      getAttribute: async (name: string) => header.getAttribute(name),
      evaluateAll: async (
        read: (elements: readonly unknown[], argument: unknown) => unknown,
        argument: unknown,
      ) => read(testId === TESTIDS.roomHeader && state.isHeaderRendered ? [header] : [], argument),
      count: async () => {
        if (testId === TESTIDS.audioWaitingMessage) return Number(state.isNarrating);
        return 0;
      },
      allTextContents: async () =>
        testId === TESTIDS.alertTitle && state.title.length > 0 ? [state.title] : [],
      click,
    }),
  } as unknown as Page;
  return { page, state, tick, click };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('night driver readiness', () => {
  it('waits for the narration lock and ignores a prompt that is still open', async () => {
    vi.useFakeTimers();
    const { page, state, tick } = roomPage();
    tick.mockImplementation(async () => {
      vi.advanceTimersByTime(300);
      if (tick.mock.calls.length === 3) state.isNarrating = false;
    });

    await waitForRoleTurn(page, 'guardProtect', [page], 1500);

    expect(tick).toHaveBeenCalledTimes(3);
    expect(state.title).toBe('开始游戏？');
  });

  it('returns immediately when already unlocked, without waiting for another prompt', async () => {
    vi.useFakeTimers();
    const { page, state, tick } = roomPage();
    state.isNarrating = false;

    await waitForStepAndSettle(page, 'guardProtect', 1500);

    expect(tick).not.toHaveBeenCalled();
  });

  it('does not reuse readiness from a previous night on the same page', async () => {
    vi.useFakeTimers();
    const { page, state, tick } = roomPage();
    state.isNarrating = false;
    await waitForStepAndSettle(page, 'guardProtect', 1500);
    state.isNarrating = true;
    tick.mockImplementation(async () => {
      vi.advanceTimersByTime(300);
      state.isNarrating = false;
    });

    await waitForStepAndSettle(page, 'guardProtect', 1500);

    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('treats a room whose header is not rendered as locked', async () => {
    vi.useFakeTimers();
    const { page, state, tick } = roomPage();
    state.isNarrating = false;
    state.isHeaderRendered = false;
    tick.mockImplementation(async () => {
      vi.advanceTimersByTime(300);
      state.isHeaderRendered = true;
    });

    await waitForStepAndSettle(page, 'guardProtect', 1500);

    expect(tick).toHaveBeenCalledTimes(1);
  });

  it('fails with anchors instead of proceeding after an audio deadline', async () => {
    vi.useFakeTimers();
    const { page } = roomPage();

    await expect(waitForStepAndSettle(page, 'guardProtect', 600)).rejects.toThrow(
      /Audio lock did not lift for step guardProtect\nP0=Ongoing\/guardProtect audio=true/,
    );
  });

  it('does not tap into a later step after the audio wait moves on', async () => {
    vi.useFakeTimers();
    const { page, state, tick, click } = roomPage();
    tick.mockImplementation(async () => {
      vi.advanceTimersByTime(300);
      state.step = 'wolfKill';
    });

    await expect(waitForStepAndSettle(page, 'guardProtect', 600)).rejects.toThrow(
      /Step guardProtect moved/,
    );
    expect(click).not.toHaveBeenCalled();
  });

  it('rejects a seat action when no step is active', async () => {
    const { page, click } = roomPage();
    page.getByTestId = vi.fn(() => ({
      getAttribute: async () => null,
      evaluateAll: async (
        read: (elements: readonly unknown[], argument: unknown) => unknown,
        argument: unknown,
      ) => read([], argument),
      count: async () => 0,
      allTextContents: async () => [],
    })) as unknown as Page['getByTestId'];

    await expect(clickSeatAndConfirm(page, 1)).rejects.toThrow(
      /No active step before seat selection/,
    );
    expect(click).not.toHaveBeenCalled();
  });
});

describe('night driver prompt identity', () => {
  it('has no primary button while the alert body is unmounted', async () => {
    const page = {
      getByTestId: () => ({ count: async () => 0 }),
    } as unknown as Page;

    expect(await promptPrimaryButton(page)).toBeNull();
  });

  it.each([false, true])(
    'leaves replacements untouched when the captured click detaches=%s',
    async (detaches) => {
      const oldTitle = { isConnected: true };
      const replacementClick = vi.fn();
      const button = {
        click: vi.fn(async () => {
          oldTitle.isConnected = false;
          if (detaches) throw new Error('Element is not attached to the DOM');
        }),
        dispose: vi.fn(),
      };
      const title = {
        evaluate: async (callback: (node: typeof oldTitle) => unknown) => callback(oldTitle),
        dispose: vi.fn(),
      };
      const page = {
        getByTestId: (testId: string) => ({
          isVisible: async () => true,
          count: async () => Number(testId !== TESTIDS.alertButton(2)),
          elementHandles: async () => (testId === TESTIDS.alertTitle ? [title] : [button]),
          click: replacementClick,
        }),
      } as unknown as Page;

      await sweepPromptPrimary(page);

      expect(button.click).toHaveBeenCalledTimes(1);
      expect(replacementClick).not.toHaveBeenCalled();
      expect(title.dispose).toHaveBeenCalledTimes(1);
      expect(button.dispose).toHaveBeenCalledTimes(1);
    },
  );
});

describe('night driver zone confirmation', () => {
  it('presses the confirm key only after it has armed', async () => {
    class FakeElement {
      constructor(private readonly attributes: () => Record<string, string>) {}
      isConnected = true;
      getAttribute(name: string) {
        return this.attributes()[name] ?? null;
      }
    }
    vi.stubGlobal('Element', FakeElement);
    let armedReads = 0;
    const titleNode = new FakeElement(() => ({}));
    const keyNode = new FakeElement(() => {
      armedReads += 1;
      return { 'data-armed': armedReads > 1 ? 'true' : 'false' };
    });
    const handleOf = (node: FakeElement) => ({
      evaluate: async (callback: (element: FakeElement) => unknown) => callback(node),
      dispose: vi.fn(),
    });
    const key = {
      ...handleOf(keyNode),
      click: vi.fn(async () => {
        expect(keyNode.getAttribute('data-armed')).toBe('true');
        titleNode.isConnected = false;
      }),
    };
    const zoneTestIds: readonly string[] = [
      TESTIDS.roomActionZonePromptTitle,
      TESTIDS.roomActionZoneConfirm,
    ];
    const page = {
      getByTestId: (testId: string) => ({
        isVisible: async () => false,
        count: async () => Number(zoneTestIds.includes(testId)),
        elementHandles: async () =>
          testId === TESTIDS.roomActionZonePromptTitle ? [handleOf(titleNode)] : [key],
      }),
    } as unknown as Page;

    await expect(sweepPromptPrimary(page)).resolves.toBe(true);

    expect(key.click).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

interface FakeAlert {
  readonly title: string;
  readonly message: string | null;
}

/**
 * A page whose alert changes after every read, the way a replacement arrives between two reads
 * of a real page. `null` is the moment between two alerts, with no body mounted.
 */
function pageWithAlertSequence(sequence: readonly (FakeAlert | null)[]): Page {
  let reads = 0;
  const modalOf = (alert: FakeAlert) => ({
    querySelectorAll: () => [],
    querySelector: (selector: string) => {
      if (selector.includes(TESTIDS.alertTitle)) return { textContent: alert.title };
      return selector.includes(TESTIDS.alertMessage) && alert.message !== null
        ? { textContent: alert.message }
        : null;
    },
  });
  return {
    getByTestId: () => ({
      evaluateAll: async (
        read: (modals: readonly unknown[], testIds: unknown) => unknown,
        testIds: unknown,
      ) => {
        const alert = sequence[Math.min(reads, sequence.length - 1)];
        reads += 1;
        return read(alert == null ? [] : [modalOf(alert)], testIds);
      },
    }),
  } as unknown as Page;
}

describe('night driver prompt reading', () => {
  const confirmation: FakeAlert = { title: '查验2号？', message: null };
  const result: FakeAlert = { title: '查验结果', message: '2号是狼人' };

  it('reads a title and its message from the same alert when a replacement arrives', async () => {
    const page = pageWithAlertSequence([confirmation, result]);

    // Each call is one read of the page: the first lands on the confirmation, the second on
    // the result. Neither can return the result's title with the confirmation's empty message.
    expect(await readPromptText(page, '查验2号？')).toBe('查验2号？\n');
    expect(await readPromptText(page, '查验结果')).toBe('查验结果\n2号是狼人');
  });

  it('reads the alert when one stands over a question asked in the action zone', async () => {
    const rootOf = (testIds: Record<string, string>) => ({
      querySelectorAll: () => [],
      querySelector: (selector: string) => {
        const [, testId] = /"(.+)"/.exec(selector) ?? [];
        const text = testId === undefined ? undefined : testIds[testId];
        return text === undefined ? null : { textContent: text };
      },
    });
    const zone = rootOf({
      [TESTIDS.roomActionZonePromptTitle]: '让3号出局？',
      [TESTIDS.roomActionZonePromptMessage]: '此操作不可撤销。',
    });
    const alert = rootOf({ [TESTIDS.alertTitle]: '连接已断开', [TESTIDS.alertMessage]: '请重试' });
    const pageShowing = (roots: readonly unknown[]) =>
      ({
        getByTestId: () => ({
          evaluateAll: async (
            read: (roots: readonly unknown[], testIds: unknown) => unknown,
            testIds: unknown,
          ) => read(roots, testIds),
        }),
      }) as unknown as Page;

    expect(await readPromptText(pageShowing([zone]), '让3号出局？')).toBe(
      '让3号出局？\n此操作不可撤销。',
    );
    expect(await readPromptText(pageShowing([zone, alert]), '连接已断开')).toBe(
      '连接已断开\n请重试',
    );
  });

  it('waits past other alerts for the one that carries the expected title', async () => {
    const page = pageWithAlertSequence([confirmation, null, result]);

    expect(await readPromptText(page, '查验结果')).toBe('查验结果\n2号是狼人');
  });
});

describe('night driver sweep', () => {
  const skipKey = TESTIDS.stepInteractionButton(STEP_SKIP_ACTION_KEY);

  interface ZoneKey {
    isInZone: boolean;
    readonly isBlocked?: boolean;
    readonly press: () => Promise<void>;
  }

  /** A wolf's page during the wolf step, narration finished, with the skip key in its zone. */
  function sweptPage(key: ZoneKey): Page {
    const header = {
      getAttribute: (name: string) => {
        if (name === 'data-step') return 'wolfKill';
        return name === 'data-phase' ? 'Ongoing' : 'idle';
      },
    };
    const keyElement = { getAttribute: () => (key.isBlocked === true ? 'true' : null) };
    return {
      getByTestId: (testId: string) => ({
        getAttribute: async (name: string) => header.getAttribute(name),
        isVisible: async () => testId === skipKey && key.isInZone,
        evaluateAll: async (
          read: (elements: readonly unknown[], argument: unknown) => unknown,
          argument: unknown,
        ) => {
          if (testId === TESTIDS.roomHeader) return read([header], argument);
          return read(testId === skipKey && key.isInZone ? [keyElement] : [], argument);
        },
        click: key.press,
      }),
    } as unknown as Page;
  }

  // The step moves on while a sweep is looking at another player's page: the key it saw is gone
  // by the time it is pressed. That is a miss for this round, never a failure of the night.
  it('reports a miss when the key leaves the zone while it is being pressed', async () => {
    const key: ZoneKey = {
      isInZone: true,
      press: vi.fn(async () => {
        key.isInZone = false;
        throw new errors.TimeoutError('locator.click: Timeout 1000ms exceeded.');
      }),
    };

    await expect(tryClickNightButton(sweptPage(key), 'skip')).resolves.toBe(false);
    expect(key.press).toHaveBeenCalledTimes(1);
  });

  it('does not press a key the zone shows as blocked', async () => {
    const key: ZoneKey = { isInZone: true, isBlocked: true, press: vi.fn() };

    await expect(tryClickNightButton(sweptPage(key), 'skip')).resolves.toBe(false);
    expect(key.press).not.toHaveBeenCalled();
  });

  it('propagates a press failure that is not an actionability timeout', async () => {
    const key: ZoneKey = {
      isInZone: true,
      press: vi.fn(async () => {
        throw new Error('Target page has been closed');
      }),
    };

    await expect(tryClickNightButton(sweptPage(key), 'skip')).rejects.toThrow(
      'Target page has been closed',
    );
  });
});
