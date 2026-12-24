/**
 * Pushed pages and their entry images. React holds a transition commit inside the page
 * `<ViewTransition>` until the eager images it inserts have loaded (up to 800ms), so a pushed page
 * may show an eager image only if the pages that lead there have warmed or shown it (its entry
 * images); every other image on it loads lazily. Every pushed route is listed here with the pages
 * that link to it: a new route fails until it declares its entry images, and a linking page fails
 * until it warms them (docs/DESIGN.md「Images on a first visit」).
 */
import { REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, type RouteObject, RouterProvider } from 'react-router';

import { recordPageTransitions } from '@/app/pageTransition';
import { queryClient } from '@/app/queryClient';
import { routes } from '@/app/routes';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import type { User } from '@/contexts/AuthContext';
import { gachaPageEntryImages } from '@/features/gacha/pack/useWarmGachaPage';
import { fetchMaintenance } from '@/features/maintenance/maintenance';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import {
  GAME_PICKER_TIERS,
  gamePickerEntryImages,
  gamePickerOptions,
  gamePickerTierEntryImages,
} from '@/features/navigation/model/gamePicker';
import { appearancePageEntryImages } from '@/features/product/appearanceEntryImages';
import { settingsPageEntryImages } from '@/features/settings/settingsEntryImages';
import { GAME_MODE_OPTIONS } from '@/games/catalog';
import { statsPageEntryImages } from '@/routes/settings/StatsPage';
import { shardExchangePageEntryImages } from '@/routes/shardExchange/shardExchangeEntryImages';
import { unlocksPageEntryImages } from '@/routes/unlocks/unlocksEntryImages';
import { TESTIDS } from '@/testids';
import type { ResponsiveImage } from '@/utils/corsImage';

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
// A responsive image is recorded by its `src`, the candidate jsdom reports as an image's source.
vi.mock('@/utils/useWarmImages', () => ({
  useWarmImages: (sources: readonly (string | ResponsiveImage)[], reason: string) => {
    harness.warmed.push({ urls: sources.map(imageUrl), reason });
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
/** How long a page may take to load its modules and render its content in jsdom. */
const PAGE_READY_TIMEOUT_MS = 4000;
/** A test that renders one page and waits for it once. */
const PAGE_TEST_TIMEOUT_MS = 3 * PAGE_READY_TIMEOUT_MS;
/** Two gacha visits, each waiting for a warmed cover and then the shown one. */
const GACHA_VISITS_TEST_TIMEOUT_MS = 5 * PAGE_READY_TIMEOUT_MS;

function imageUrl(source: string | ResponsiveImage): string {
  return typeof source === 'string' ? source : source.src;
}

/** A page visit: `null` is a visitor who has not signed in. */
interface Visit {
  readonly path: string;
  readonly user: User | null;
}

interface PageCase extends Visit {
  /** The eager images the page may show: warmed or shown by the pages that lead there. */
  readonly entryImages: () => readonly string[];
  /** The pages that push this one, as the same user. */
  readonly linkedFrom: readonly LinkingPage[];
  /**
   * For a page without entry images: the test id of an element its loaded content shows. A page
   * with entry images is loaded once it shows them.
   */
  readonly readyTestId?: string;
}

interface LinkingPage {
  readonly path: string;
}

/** Route path → the visits that cover it. */
const PUSHED_PAGES: Readonly<Record<string, readonly PageCase[]>> = {
  games: (['create', 'guide'] as const).map((purpose) => ({
    path: `/games?purpose=${purpose}`,
    user: MEMBER,
    entryImages: () => gamePickerEntryImages(purpose).map(imageUrl),
    linkedFrom: [{ path: '/' }],
  })),
  'games/:tier': (['create', 'guide'] as const).flatMap((purpose) =>
    GAME_PICKER_TIERS.map((tier) => ({
      path: `/games/${tier}?purpose=${purpose}`,
      user: MEMBER,
      entryImages: () => gamePickerTierEntryImages(purpose, tier).map(imageUrl),
      linkedFrom: [{ path: `/games?purpose=${purpose}` }],
    })),
  ),
  // The configuration and its stacked steps (board picker, rules) need no warmed images.
  'game/:gameType/config/:mode/:roomCode?': GAME_MODE_OPTIONS.map(({ gameType }) => ({
    path: `/game/${gameType}/config/create`,
    user: MEMBER,
    entryImages: () => [],
    linkedFrom: [],
    // A new werewolf configuration opens on its board picker step.
    readyTestId: gameType === 'werewolf' ? TESTIDS.boardPickerScreenRoot : TESTIDS.configScreenRoot,
  })),
  // The guide's wordless banner is warmed by the guide picker shelf that opens it.
  'game/:gameType/guide/:roomCode?': GAME_MODE_OPTIONS.map(({ gameType, tier }) => ({
    path: `/game/${gameType}/guide`,
    user: MEMBER,
    entryImages: () => [gameGuideCover(gameType)],
    linkedFrom: [{ path: `/games/${tier}?purpose=guide` }],
  })),
  'settings/:roomCode?': [MEMBER, GUEST].map((user) => ({
    path: '/settings',
    user,
    entryImages: () => settingsPageEntryImages(user),
    linkedFrom: [{ path: '/' }],
  })),
  'settings/stats/:roomCode?': [
    {
      path: '/settings/stats',
      user: MEMBER,
      entryImages: statsPageEntryImages,
      linkedFrom: [{ path: '/settings' }],
      readyTestId: TESTIDS.settingsStatsGameSelect,
    },
  ],
  'settings/music/:roomCode?': [
    {
      path: '/settings/music',
      user: MEMBER,
      entryImages: () => [],
      linkedFrom: [],
      readyTestId: TESTIDS.musicBgmSwitch,
    },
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

async function renderPage({ path, user }: Visit): Promise<MemoryRouter> {
  harness.user = user;
  seedQueries(user);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const stopRecording = recordPageTransitions(router);
  const view = render(<RouterProvider router={router} />);
  unmountPage = () => {
    view.unmount();
    stopRecording();
  };
  return router;
}

/** Retries `assertion` until it passes, while the page loads its modules and renders. */
function untilPageReady(assertion: () => void): Promise<void> {
  return waitFor(assertion, { timeout: PAGE_READY_TIMEOUT_MS });
}

/** Waits until the page `visit` covers shows its loaded content. */
async function pageReady({ entryImages, readyTestId }: PageCase): Promise<void> {
  const declared = entryImages();
  if (declared.length > 0) {
    await untilPageReady(() => {
      const shown = new Set(eagerImageSources());
      expect(declared.filter((url) => !shown.has(url))).toEqual([]);
    });
    return;
  }
  if (readyTestId === undefined) {
    throw new Error('[FAIL-FAST] A page without entry images needs a readyTestId');
  }
  await screen.findByTestId(readyTestId, undefined, { timeout: PAGE_READY_TIMEOUT_MS });
}

/** The cover the shown page warmed for the gacha page, once it has warmed one. */
async function warmedGachaCover(since: number): Promise<readonly string[]> {
  let cover: readonly string[] | undefined;
  await untilPageReady(() => {
    cover = harness.warmed
      .slice(since)
      .findLast(({ reason, urls }) => reason === 'gacha page entry' && urls.length > 0)?.urls;
    expect(cover).toBeDefined();
  });
  if (cover === undefined) throw new Error('[FAIL-FAST] No gacha cover warmed');
  return cover;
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
    '$path ($user.id) shows exactly its entry images eagerly',
    async (page) => {
      // Read as the linking page reads it, before the visit (the gacha stack takes its cover).
      const declared = new Set(page.entryImages());
      await renderPage(page);
      await pageReady(page);
      expect(eagerImageSources().filter((src) => !declared.has(src))).toEqual([]);
    },
    PAGE_TEST_TIMEOUT_MS,
  );

  it('opens a guide only from a picker that warms its cover', () => {
    for (const { gameType } of GAME_MODE_OPTIONS) {
      const shownIn = (['main', 'mini'] as const).some((tier) =>
        gamePickerOptions('guide', tier).some((option) => option.gameType === gameType),
      );
      expect({ gameType, shownIn }).toEqual({ gameType, shownIn: true });
    }
  });

  it('warms only the selected guide when opening a box for creation', async () => {
    const router = await renderPage({ path: '/games/main?purpose=create', user: MEMBER });
    const box = await screen.findByTestId(TESTIDS.gameModePickerOption('avalon'));
    const warmed = () =>
      new Set(
        harness.warmed
          .filter(({ reason }) => reason === 'game guide covers')
          .flatMap(({ urls }) => urls),
      );
    expect(warmed().size).toBe(0);
    fireEvent.click(box);
    const guide = await screen.findByRole('link', { name: '玩法' });
    expect(warmed()).toEqual(new Set([gameGuideCover('avalon')]));
    fireEvent.click(guide);
    expect(await screen.findByRole('tab', { name: '玩法' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    await screen.findByTestId(TESTIDS.gameModePickerOption('avalon'));
    expect(router.state.location).toMatchObject({
      pathname: '/games/main',
      search: '?purpose=create',
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each(['/', '/settings', '/shard-exchange'])(
    'shows the cover warmed by %s on a second visit to the gacha page',
    async (back) => {
      const router = await renderPage({ path: '/', user: MEMBER });
      // The first visit from home, then a second one from `back`.
      let since = 0;
      for (const from of [null, back]) {
        if (from !== null) {
          since = harness.warmed.length;
          await act(() => router.navigate(from));
        }
        const cover = await warmedGachaCover(since);
        await act(() => router.navigate('/gacha'));
        await untilPageReady(() => expect(eagerImageSources()).toEqual(cover));
      }
    },
    GACHA_VISITS_TEST_TIMEOUT_MS,
  );

  // Each linking page is rendered as it is shown before the push; what it warms or shows itself
  // is loaded when the user leaves it (a lazy image the user taps was on screen, so it loaded).
  it.each(
    Object.values(PUSHED_PAGES)
      .flat()
      .flatMap(({ path, user, entryImages, linkedFrom }) =>
        linkedFrom.map(({ path: from }) => ({ from, to: path, user, entryImages })),
      ),
  )(
    '$from warms the entry images of $to ($user.id)',
    async (link) => {
      const { from, user, entryImages } = link;
      await renderPage({ path: from, user });
      await untilPageReady(() => {
        const loaded = new Set([...harness.warmed.flatMap(({ urls }) => urls), ...imageSources()]);
        expect(entryImages().filter((url) => !loaded.has(url))).toEqual([]);
      });
    },
    PAGE_TEST_TIMEOUT_MS,
  );

  it('names a linking page for every page with entry images', () => {
    const unlinked = Object.values(PUSHED_PAGES)
      .flat()
      .filter((visit) => visit.entryImages().length > 0 && visit.linkedFrom.length === 0)
      .map(({ path }) => path);
    expect(unlinked).toEqual([]);
  });
});
