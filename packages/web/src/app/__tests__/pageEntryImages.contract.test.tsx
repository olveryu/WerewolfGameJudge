/**
 * Pushed pages and their entry images. React holds a transition commit inside the page
 * `<ViewTransition>` until the eager images it inserts have loaded (up to 800ms), so a pushed page
 * may show an eager image only if the pages that lead there have warmed or shown it (its entry
 * images); every other image on it loads lazily. Every pushed route is listed here with the pages
 * that link to it: a new route fails until it declares its entry images, and a linking page fails
 * until it warms them (docs/DESIGN.md「Images on a first visit」).
 */
import { REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, type RouteObject, RouterProvider } from 'react-router';

import { recordPageTransitions } from '@/app/pageTransition';
import { queryClient } from '@/app/queryClient';
import { routes } from '@/app/routes';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import type { User } from '@/contexts/AuthContext';
import { gachaPageEntryImages } from '@/features/gacha/pack/useWarmGachaPage';
import { fetchMaintenance } from '@/features/maintenance/maintenance';
import { gamePickerEntryImages, gamePickerOptions } from '@/features/navigation/model/gamePicker';
import { appearancePageEntryImages } from '@/features/product/appearanceEntryImages';
import { settingsPageEntryImages } from '@/features/settings/settingsEntryImages';
import { GAME_MODE_OPTIONS } from '@/games/catalog';
import { shardExchangePageEntryImages } from '@/routes/shardExchange/shardExchangeEntryImages';
import { unlocksPageEntryImages } from '@/routes/unlocks/unlocksEntryImages';

const harness = vi.hoisted(() => ({
  user: null as User | null,
  warmed: [] as { readonly urls: readonly string[]; readonly reason: string }[],
}));

vi.mock('@/contexts/AuthContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/contexts/AuthContext')>()),
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuthContext: () => ({
    user: harness.user,
    loading: false,
    error: null,
    isAuthenticated: harness.user !== null,
    needsWechatLogin: false,
    refreshUser: vi.fn(),
    retryInit: vi.fn(),
  }),
}));
vi.mock('@/features/maintenance/maintenance', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/maintenance/maintenance')>()),
  fetchMaintenance: vi.fn(),
}));
vi.mock('@/utils/useWarmImages', () => ({
  useWarmImages: (urls: readonly string[], reason: string) => {
    harness.warmed.push({ urls, reason });
  },
}));
// No scene canvas in jsdom: the stage-drawn decorations draw nothing under reduced motion.
vi.mock('@/scene/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => true }));
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const AVATAR_ID = REWARD_POOL.find((reward) => reward.type === 'avatar')?.id;
if (AVATAR_ID === undefined) throw new Error('[FAIL-FAST] The reward pool has no avatar');
const MEMBER: User = {
  id: 'member',
  isAnonymous: false,
  displayName: '玩家',
  email: 'member@example.com',
  avatarUrl: makeBuiltinAvatarUrl(AVATAR_ID),
  customAvatarUrl: null,
  avatarFrame: null,
  seatFlair: null,
  nameStyle: null,
  equippedEffect: null,
  seatAnimation: null,
};
const GUEST: User = { ...MEMBER, id: 'guest', isAnonymous: true, email: null, avatarUrl: null };
const GACHA_STATUS = { normalPacks: 2, goldenPacks: 1, shards: 100, unlockedCount: 3 };
const UNLOCKED_ITEMS = [AVATAR_ID];
/** The game picker's mini-game tab. */
const PICKER_MINI_TAB = '小游戏';

/** A page visit: `null` is a visitor who has not signed in. */
interface Visit {
  readonly path: string;
  readonly user: User | null;
}

interface PageCase extends Visit {
  /** The eager images the page may show: warmed or shown by the pages that lead there. */
  readonly entryImages: () => readonly string[];
  /** The pages that push this one, as the same user, with the tab they show when they do. */
  readonly linkedFrom: readonly LinkingPage[];
}

interface LinkingPage {
  readonly path: string;
  /** The tab the user opens before following the link (a tab switch is not a page push). */
  readonly tab?: string;
}

/** Route path → the visits that cover it. */
const PUSHED_PAGES: Readonly<Record<string, readonly PageCase[]>> = {
  games: (['create', 'guide'] as const).map((purpose) => ({
    path: `/games?purpose=${purpose}`,
    user: MEMBER,
    entryImages: () => gamePickerEntryImages(purpose),
    linkedFrom: [{ path: '/' }],
  })),
  // The configuration and its stacked steps (board picker, rules) show no images.
  'game/:gameType/config/:mode/:roomCode?': GAME_MODE_OPTIONS.map(({ gameType }) => ({
    path: `/game/${gameType}/config/create`,
    user: MEMBER,
    entryImages: () => [],
    linkedFrom: [],
  })),
  // The guide's cover is the game's picker cover, shown (so loaded) by the picker that opens it.
  'game/:gameType/guide/:roomCode?': GAME_MODE_OPTIONS.map(({ gameType, artUrl, tier }) => ({
    path: `/game/${gameType}/guide`,
    user: MEMBER,
    entryImages: () => (artUrl === undefined ? [] : [artUrl]),
    linkedFrom: [
      { path: '/games?purpose=guide', ...(tier === 'mini' && { tab: PICKER_MINI_TAB }) },
    ],
  })),
  'settings/:roomCode?': [MEMBER, GUEST].map((user) => ({
    path: '/settings',
    user,
    entryImages: () => settingsPageEntryImages(user),
    linkedFrom: [{ path: '/' }],
  })),
  'settings/music/:roomCode?': [
    { path: '/settings/music', user: MEMBER, entryImages: () => [], linkedFrom: [] },
  ],
  'appearance/:roomCode?': [
    {
      path: '/appearance',
      user: MEMBER,
      entryImages: () => appearancePageEntryImages(MEMBER, UNLOCKED_ITEMS),
      linkedFrom: [{ path: '/settings' }, { path: '/gacha' }],
    },
    {
      path: '/appearance',
      user: GUEST,
      entryImages: () => appearancePageEntryImages(GUEST, UNLOCKED_ITEMS),
      linkedFrom: [{ path: '/settings' }],
    },
    // The sign-in options' portrait strip, on the settings page before anyone signs in.
    {
      path: '/appearance',
      user: null,
      entryImages: () => appearancePageEntryImages(null, undefined),
      linkedFrom: [{ path: '/settings' }],
    },
  ],
  'unlocks/:roomCode?': [
    {
      path: '/unlocks',
      user: MEMBER,
      entryImages: () => unlocksPageEntryImages(UNLOCKED_ITEMS),
      linkedFrom: [{ path: '/settings' }, { path: '/gacha' }],
    },
  ],
  'shard-exchange/:roomCode?': [
    {
      path: '/shard-exchange',
      user: MEMBER,
      entryImages: () => shardExchangePageEntryImages(UNLOCKED_ITEMS),
      linkedFrom: [{ path: '/gacha' }],
    },
  ],
  'gacha/:roomCode?': [
    {
      path: '/gacha',
      user: MEMBER,
      entryImages: () => gachaPageEntryImages(GACHA_STATUS),
      linkedFrom: [{ path: '/' }, { path: '/settings' }, { path: '/shard-exchange' }],
    },
  ],
};

/** Pushed routes with no entry-image contract, and why. */
const EXEMPT_PAGES: Readonly<Record<string, string>> = {
  '(index)': 'Home is the entry page: its images load with the app',
  '__bench/scene': 'development bench',
  '__bench/ui': 'development bench',
  '__bench/ui/room-menu': 'development bench',
  '__bench/ui/stage-hud/decrypto': 'development bench',
  '__bench/ui/stage-hud/spotmatch': 'development bench',
  '__bench/ui/ranking': 'development bench',
  '__bench/gacha-result': 'development bench',
};

function pushedRoutePaths(): string[] {
  const root = routes.find((route) => route.path === '/');
  if (root?.children === undefined) throw new Error('[FAIL-FAST] No player route tree');
  const transitionOf = (route: RouteObject): unknown =>
    (route.handle as { page?: { transition?: unknown } } | undefined)?.page?.transition;
  return root.children
    .filter((route) => transitionOf(route) !== 'none')
    .map((route) => route.path ?? '(index)');
}

function seedQueries(user: User | null): void {
  if (user === null) return;
  queryClient.setQueryData(['gachaStatus', user.id], GACHA_STATUS);
  queryClient.setQueryData(['userStats', user.id], {
    xp: 10,
    level: 2,
    gamesPlayed: 3,
    unlockedItems: UNLOCKED_ITEMS,
  });
}

let unmountPage: (() => void) | undefined;

type MemoryRouter = ReturnType<typeof createMemoryRouter>;

async function settle(): Promise<void> {
  // Lets the maintenance gate, the game modules and the product UI settle.
  for (let tick = 0; tick < 10; tick++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  }
}

async function visit(router: MemoryRouter, path: string): Promise<void> {
  await act(() => router.navigate(path));
  await settle();
}

async function renderPage({ path, user }: Visit): Promise<MemoryRouter> {
  harness.user = user;
  seedQueries(user);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const stopRecording = recordPageTransitions(router);
  const view = render(<RouterProvider router={router} />);
  await settle();
  unmountPage = () => {
    view.unmount();
    stopRecording();
  };
  return router;
}

function imageSources(): string[] {
  return [...document.querySelectorAll('img')].map((image) => {
    const src = image.getAttribute('src');
    if (src === null) throw new Error('[FAIL-FAST] An image without src');
    return src;
  });
}

function eagerImageSources(): string[] {
  return (
    [...document.querySelectorAll('img')]
      // jsdom does not reflect `loading` as a property.
      .filter((image) => image.getAttribute('loading') !== 'lazy')
      .map((image) => {
        const src = image.getAttribute('src');
        if (src === null) throw new Error('[FAIL-FAST] An image without src');
        return src;
      })
  );
}

beforeEach(() => {
  // jsdom has no scrolling; the router restores scroll on each page.
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.mocked(fetchMaintenance).mockResolvedValue({ enabled: false, message: '正常', endsAt: null });
  harness.warmed.length = 0;
});

afterEach(() => {
  unmountPage?.();
  unmountPage = undefined;
  queryClient.clear();
});

describe('page entry images', () => {
  it('lists every pushed route', () => {
    expect(pushedRoutePaths().sort()).toEqual(
      [...Object.keys(PUSHED_PAGES), ...Object.keys(EXEMPT_PAGES)].sort(),
    );
  });

  it.each(Object.entries(PUSHED_PAGES).flatMap(([, cases]) => cases))(
    '$path ($user.id) shows only its entry images eagerly',
    async ({ path, user, entryImages }) => {
      // Read as the linking page reads it, before the visit (the gacha stack takes its cover).
      const declared = new Set(entryImages());
      await renderPage({ path, user });
      expect(eagerImageSources().filter((src) => !declared.has(src))).toEqual([]);
    },
  );

  it('opens a guide only from a picker that shows its cover', () => {
    for (const { gameType, artUrl } of GAME_MODE_OPTIONS) {
      if (artUrl === undefined) continue;
      const shownIn = (['main', 'mini'] as const).some((tier) =>
        gamePickerOptions('guide', tier).some((option) => option.gameType === gameType),
      );
      expect({ gameType, shownIn }).toEqual({ gameType, shownIn: true });
    }
  });

  it('shows a real pack cover on the gacha page', async () => {
    const [cover] = gachaPageEntryImages(GACHA_STATUS);
    await renderPage({ path: '/gacha', user: MEMBER });
    expect(eagerImageSources()).toEqual([cover]);
  });

  it('shows on every visit to the gacha page the cover its linking page warmed', async () => {
    const router = await renderPage({ path: '/', user: MEMBER });
    const warmedCover = () =>
      harness.warmed.findLast(({ reason }) => reason === 'gacha page entry');
    for (const back of ['/', '/settings', '/shard-exchange', '/']) {
      const cover = warmedCover()?.urls;
      await visit(router, '/gacha');
      expect(eagerImageSources()).toEqual(cover);
      await visit(router, back);
    }
  });

  // Each linking page is rendered as it is shown before the push; what it warms or shows itself
  // is loaded when the user leaves it (a lazy image the user taps was on screen, so it loaded).
  it.each(
    Object.values(PUSHED_PAGES)
      .flat()
      .flatMap(({ path, user, entryImages, linkedFrom }) =>
        linkedFrom.map(({ path: from, tab }) => ({ from, tab, to: path, user, entryImages })),
      ),
  )('$from ($tab) warms the entry images of $to ($user.id)', async (link) => {
    const { from, tab, user, entryImages } = link;
    await renderPage({ path: from, user });
    if (tab !== undefined) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      await settle();
    }
    const loaded = new Set([...harness.warmed.flatMap(({ urls }) => urls), ...imageSources()]);
    expect(entryImages().filter((url) => !loaded.has(url))).toEqual([]);
  });

  it('names a linking page for every page with entry images', () => {
    const unlinked = Object.values(PUSHED_PAGES)
      .flat()
      .filter((visit) => visit.entryImages().length > 0 && visit.linkedFrom.length === 0)
      .map(({ path }) => path);
    expect(unlinked).toEqual([]);
  });
});
