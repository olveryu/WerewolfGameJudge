/** A delivered settlement raises its reward as an arrival notice, in the tone of what it carries. */
import { render } from '@testing-library/react';

import { toast } from '@/components/AppToaster';
import type { AccountInboxDeps } from '@/platform/inbox/AccountInbox';

import { AccountInboxHost } from '../AccountInboxHost';

const mocks = vi.hoisted(() => ({ deps: [] as AccountInboxDeps[] }));

vi.mock('@/components/AppToaster', () => ({ toast: { arrival: vi.fn() } }));
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({ authService: {}, inboxWakes: {} }),
}));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({
    cancelQueries: () => Promise.resolve(),
    invalidateQueries: () => Promise.resolve(),
  }),
}));
vi.mock('@/platform/inbox/AccountInbox', () => ({
  AccountInbox: class {
    constructor(deps: AccountInboxDeps) {
      mocks.deps.push(deps);
    }
    start(): void {}
    stop(): void {}
  },
}));

const SESSION = { userId: 'u1', initialUser: null };

function settlement(eventId: string, previousLevel: number, newLevel: number, xpEarned: number) {
  return {
    eventId,
    message: {
      type: 'SETTLE_RESULT',
      eventId,
      gameType: 'werewolf',
      settlementId: `s-${eventId}`,
      endedRevision: 3,
      xpEarned,
      newXp: 120,
      newLevel,
      previousLevel,
      normalPacksEarned: 1,
      goldenPacksEarned: 0,
    },
  };
}

beforeEach(() => {
  mocks.deps.length = 0;
  vi.clearAllMocks();
});

it('raises a level-up as a success arrival and a plain reward as an info arrival', async () => {
  render(<AccountInboxHost />);
  const deps = mocks.deps[0];
  if (deps === undefined) throw new Error('the host started no inbox');
  await deps.deliver(
    SESSION,
    [settlement('e1', 2, 3, 40), settlement('e2', 3, 3, 0)],
    new AbortController().signal,
  );
  expect(vi.mocked(toast.arrival).mock.calls).toEqual([
    ['success', '升级 Lv.3！', { description: '+40 经验 · +1 普通卡包', duration: 10_000 }],
    ['info', 'MVP 奖励到账', { description: '+0 经验 · +1 普通卡包', duration: 10_000 }],
  ]);
});

it('raises nothing for a batch delivered after its session ended', async () => {
  render(<AccountInboxHost />);
  const deps = mocks.deps[0];
  if (deps === undefined) throw new Error('the host started no inbox');
  const controller = new AbortController();
  controller.abort();
  await deps.deliver(SESSION, [settlement('e1', 2, 2, 40)], controller.signal);
  expect(toast.arrival).not.toHaveBeenCalled();
});
