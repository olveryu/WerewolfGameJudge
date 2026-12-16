/**
 * Pushed pages and their entry images. React holds a transition commit inside the page
 * `<ViewTransition>` until the eager images it inserts have loaded (up to 800ms), so a pushed page
 * may show an eager image only if the pages that lead there have warmed it (its entry images);
 * every other image on it loads lazily. Every pushed route is listed here: a new one fails until it
 * declares its entry images (docs/DESIGN.md「Images on a first visit」).
 */
import { REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, type RouteObject, RouterProvider } from 'react-router';

import { recordPageTransitions } from '@/app/pageTransition';
import { queryClient } from '@/app/queryClient';
import { routes } from '@/app/routes';
import { avatarImageUrl, makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import type { User } from '@/contexts/AuthContext';
import { gachaPageEntryImages } from '@/features/gacha/pack/useWarmGachaPage';
import { fetchMaintenance } from '@/features/maintenance/maintenance';
import { gamePickerEntryImages, gamePickerOptions } from '@/features/navigation/model/gamePicker';
import { settingsPageEntryImages } from '@/features/settings/settingsEntryImages';
import { GAME_MODE_OPTIONS } from '@/games/catalog';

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

function ownAvatar(user: User): readonly string[] {
  const url = avatarImageUrl(user.id, user.avatarUrl);
  return url === null ? [] : [url];
}

interface PageCase {
  readonly path: string;
  readonly user: User;
  /** The eager images the page may show: warmed by the pages that lead there. */
  readonly entryImages: () => readonly string[];
}

/** Route path → the visits that cover it. */
const PUSHED_PAGES: Readonly<Record<string, readonly PageCase[]>> = {
  games: (['create', 'guide'] as const).map((purpose) => ({
    path: `/games?purpose=${purpose}`,
    user: MEMBER,
    entryImages: () => gamePickerEntryImages(purpose),
  })),
  // The configuration and its stacked steps (board picker, rules) show no images.
  'game/:gameType/config/:mode/:roomCode?': GAME_MODE_OPTIONS.map(({ gameType }) => ({
    path: `/game/${gameType}/config/create`,
    user: MEMBER,
    entryImages: () => [],
  })),
  // The guide's cover is the game's picker cover, shown (so loaded) by the picker that opens it.
  'game/:gameType/guide/:roomCode?': GAME_MODE_OPTIONS.map(({ gameType, artUrl }) => ({
    path: `/game/${gameType}/guide`,
    user: MEMBER,
    entryImages: () => (artUrl === undefined ? [] : [artUrl]),
  })),
  'settings/:roomCode?': [MEMBER, GUEST].map((user) => ({
    path: '/settings',
    user,
    entryImages: () => settingsPageEntryImages(user),
  })),
  'settings/music/:roomCode?': [{ path: '/settings/music', user: MEMBER, entryImages: () => [] }],
  // The collection pages open on the user's avatar, shown by the settings page that links there.
  'appearance/:roomCode?': [
    { path: '/appearance', user: MEMBER, entryImages: () => ownAvatar(MEMBER) },
  ],
  'unlocks/:roomCode?': [{ path: '/unlocks', user: MEMBER, entryImages: () => [] }],
  'shard-exchange/:roomCode?': [{ path: '/shard-exchange', user: MEMBER, entryImages: () => [] }],
  'gacha/:roomCode?': [
    { path: '/gacha', user: MEMBER, entryImages: () => gachaPageEntryImages(GACHA_STATUS) },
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

function seedQueries(user: User): void {
  queryClient.setQueryData(['gachaStatus', user.id], GACHA_STATUS);
  queryClient.setQueryData(['userStats', user.id], {
    xp: 10,
    level: 2,
    gamesPlayed: 3,
    unlockedItems: [AVATAR_ID],
  });
}

let unmountPage: (() => void) | undefined;

async function renderPage(path: string, user: User): Promise<void> {
  harness.user = user;
  seedQueries(user);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const stopRecording = recordPageTransitions(router);
  const view = render(<RouterProvider router={router} />);
  // Lets the maintenance gate, the game modules and the product UI settle.
  for (let tick = 0; tick < 10; tick++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  }
  unmountPage = () => {
    view.unmount();
    stopRecording();
  };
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
      await renderPage(path, user);
      const declared = new Set(entryImages());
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
    await renderPage('/gacha', MEMBER);
    expect(eagerImageSources()).toEqual([cover]);
  });

  it.each([
    ['/', ['game picker entry', 'gacha page entry', 'settings page entry']],
    ['/settings', ['gacha page entry']],
    ['/shard-exchange', ['gacha page entry']],
  ])('%s warms the entry images of the pages it pushes', async (path, reasons) => {
    await renderPage(path, MEMBER);
    const warmed = new Map(harness.warmed.map(({ reason, urls }) => [reason, urls]));
    const expected: Record<string, readonly string[]> = {
      'game picker entry': [
        ...new Set([...gamePickerEntryImages('create'), ...gamePickerEntryImages('guide')]),
      ],
      'gacha page entry': gachaPageEntryImages(GACHA_STATUS),
      'settings page entry': settingsPageEntryImages(MEMBER),
    };
    for (const reason of reasons) expect(warmed.get(reason)).toEqual(expected[reason]);
  });
});
