import './HomePage.css';
import '@/components/CardFace.css';
import '@/components/HeaderSurface.css';

import { Suspense, useEffect, useReducer, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { AppIcon } from '@/components/AppIcon';
import { toast } from '@/components/AppToaster';
import { ACCOUNT_ENTRY_CLASS, AccountAvatar } from '@/components/avatar/AccountAvatar';
import { Button } from '@/components/Button';
import { GameCover } from '@/components/GameCover';
import { IconButton } from '@/components/IconButton';
import { IconTile } from '@/components/IconTile';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { Pressable } from '@/components/Pressable';
import { Spinner } from '@/components/Spinner';
import { useOverlayContent } from '@/components/useOverlayContent';
import { ANNOUNCEMENTS } from '@/config/announcements';
import { APP_VERSION } from '@/config/version';
import { useAuthContext, type User } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServiceContext';
import { requestLogin } from '@/features/auth/loginRequests';
import { useWarmGachaPage } from '@/features/gacha/pack/useWarmGachaPage';
import { getHomeHeroArt, HOME_HERO_SIZE } from '@/features/home/model/homeHero';
import {
  hasSeenAnnouncement,
  markAnnouncementSeen,
} from '@/features/home/services/announcementReceiptStore';
import { homeHeroOfThisLoad, rememberHomeHero } from '@/features/home/services/homeHeroStore';
import {
  gameConfigCreatePath,
  gameGuidePath,
  gamePickerPath,
  type GamePickerPurpose,
} from '@/features/navigation/model/gamePaths';
import { pageTitleRef } from '@/features/navigation/pageFocus';
import { useWarmGamePicker } from '@/features/navigation/useWarmGamePicker';
import { enterKnownRoom } from '@/features/room/navigation/roomFlowNavigation';
import {
  checkRecentRoom,
  getRecentRooms,
  type RecentRoomIdentity,
  RecentRoomIntegrityError,
} from '@/features/room/services/recentRooms';
import { useWarmSettingsPage } from '@/features/settings/settingsEntryImages';
import {
  GAME_ANNOUNCEMENT_TABS,
  GAME_CREATE_OPTIONS,
  GAME_HOME_CREATE_OPTIONS,
  GAME_MODE_OPTIONS,
  gameModePresentation,
} from '@/games/catalog';
import { TESTIDS } from '@/testids';
import { handleError } from '@/utils/errorPipeline';
import { homeLog } from '@/utils/logger';
import { isMiniProgram, wxReLaunch } from '@/utils/miniProgram';
import IconBookOutline from '~icons/ion/book-outline';
import IconChevronForward from '~icons/ion/chevron-forward';
import IconCloudOfflineOutline from '~icons/ion/cloud-offline-outline';
import IconGiftOutline from '~icons/ion/gift-outline';
import IconLogInOutline from '~icons/ion/log-in-outline';
import IconTimeOutline from '~icons/ion/time-outline';

import { AnnouncementCardStatus } from './AnnouncementCardStatus';
import { AnnouncementCardText } from './AnnouncementCardText';
import { AnnouncementModal } from './AnnouncementModal';
import { InstallMenuItem } from './InstallMenuItem';
import { JoinRoomDialog } from './JoinRoomDialog';
import { PackBadge } from './PackBadge';
import { RecentRoomsSheet } from './RecentRoomsSheet';

const ADMIN_TAP_COUNT = 5;
const ADMIN_TAP_WINDOW_MS = 3000;
/** The older rooms whose covers fan out on the 「全部 N」 key. */
const RECENT_FAN_LIMIT = 2;
/** Home opens the game picker to create a room and to read a game's guide. */
const HOME_PICKER_PURPOSES: readonly GamePickerPurpose[] = ['create', 'guide'];
/**
 * The picture's rendered width under `object-fit: cover`: the card's width, or the art's height ×
 * 3:2 where a tall screen gives the card more height than width / 1.5. The width is the column less
 * its padding and the card border; the height is the viewport less the tiers around the art, 545px
 * at every phone width (the top bar, the title band, the join and recent rows, the tiles, the footer).
 */
const HOME_HERO_SIZES = 'max(min(100vw, 960px) - 42px, (100dvh - 545px) * 1.5)';
/** The home keys that wait for sign-in: one at a time (useKeyGroup). */
type HomeKey = 'create' | `create:${string}` | 'join' | 'recent' | 'recent:all';

function displayNameOf(user: User): string {
  if (user.isAnonymous) return '匿名用户';
  if (user.displayName) return user.displayName;
  if (user.email) return user.email.replace(/@.*$/, '');
  return '用户';
}

/** A recent room's game cover. */
function RecentRoomCover({ room, className }: { room: RecentRoomIdentity; className: string }) {
  const mode = gameModePresentation(room.gameType);
  return (
    <GameCover
      media={{ src: mode.artUrl, Icon: mode.Icon, fill: mode.coverFill }}
      className={className}
    />
  );
}

/**
 * Home: create or join a room, return to the last room, party tools, card packs, announcements
 * and feedback, game guide, PWA install, and account.
 */
export function HomePage() {
  const navigate = useNavigate();
  const { roomDirectory } = useServices();
  const { user, loading: authLoading, error: authError } = useAuthContext();
  const [dialog, setDialog] = useState<'join' | 'recent' | null>(null);
  // The join dialog mounts on first open, then stays for its exit motion.
  const [dialogsMounted, setDialogsMounted] = useState(false);
  const openDialog = (kind: 'join' | 'recent') => {
    setDialogsMounted(true);
    setDialog(kind);
  };
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const announcement = useOverlayContent(announcementOpen || null);
  const adminTaps = useRef({ count: 0, lastTapMs: 0 });
  // Re-reads the stored history after a check removed a closed room from it.
  const [, rereadRecentRooms] = useReducer((reads: number) => reads + 1, 0);
  // A stored room now running another game: corrupt local data, raised to the route boundary.
  const [integrityError, setIntegrityError] = useState<RecentRoomIntegrityError | null>(null);
  if (integrityError !== null) throw integrityError;
  const recentRooms = user === null ? [] : getRecentRooms(user.id);

  const openAnnouncement = () => setAnnouncementOpen(true);

  const closeAnnouncement = () => {
    setAnnouncementOpen(false);
    markAnnouncementSeen(APP_VERSION);
  };

  // Auto-opens this version's announcement once, when auth first settles.
  const [announcementChecked, setAnnouncementChecked] = useState(false);
  if (!authLoading && !announcementChecked) {
    setAnnouncementChecked(true);
    if (!hasSeenAnnouncement(APP_VERSION) && APP_VERSION in ANNOUNCEMENTS) {
      setAnnouncementOpen(true);
    }
  }

  // A version without an announcement is recorded as seen once auth settles.
  useEffect(() => {
    if (authLoading || APP_VERSION in ANNOUNCEMENTS) return;
    markAnnouncementSeen(APP_VERSION);
  }, [authLoading]);

  /** Runs `action` once signed in; a fresh email sign-up goes to settings to pick a profile. */
  const requireAuth = async (action: () => void | Promise<void>) => {
    if (user !== null) {
      await action();
      return;
    }
    const outcome = await requestLogin({ title: '登录', subtitle: '选择登录方式继续' });
    if (outcome === 'signedUp') void navigate('/settings');
    else if (outcome === 'signedIn') await action();
  };

  // This opening's create-card picture, final from the first frame; coming back to Home keeps it.
  const hero = getHomeHeroArt(homeHeroOfThisLoad(Math.random));
  // Recorded once Home has been shown, so the next opening shows another one.
  useEffect(() => rememberHomeHero(hero.id), [hero.id]);
  // The pages Home pushes most open on images of their own: warmed here so the push does not
  // wait on them (docs/DESIGN.md「Images on a first visit」).
  useWarmGamePicker(HOME_PICKER_PURPOSES);
  useWarmGachaPage();
  useWarmSettingsPage(user);

  const keys = useKeyGroup('首页');
  /** A home key that runs `action` behind `requireAuth`: busy while the login dialog is open. */
  const authKey = (key: HomeKey, label: string, action: () => void | Promise<void>): SubmitKey => ({
    key,
    label,
    action: () => requireAuth(action),
  });

  const createKey = authKey('create', '创建房间', () => {
    void navigate(gamePickerPath('create'));
  });
  const joinKey = authKey('join', '进入房间', () => openDialog('join'));

  const joinRoom = (roomCode: string) => {
    homeLog.info('Join room', { roomCode });
    setDialog(null);
    void navigate(`/room/${roomCode}`);
  };

  const joinRecentRoom = (room: RecentRoomIdentity) => {
    homeLog.info('Join recent room', { roomCode: room.roomCode });
    setDialog(null);
    enterKnownRoom(navigate, room);
  };

  /**
   * Checks the last room before entering it. A closed room, or a code now naming another room,
   * has left the history (checkRecentRoom): the remaining rooms open in the list, or the card
   * falls back to empty. A failed lookup keeps the room.
   */
  const returnToRoom = async (ownerUserId: string, room: RecentRoomIdentity) => {
    try {
      const status = await checkRecentRoom(roomDirectory, ownerUserId, room);
      if (status.status === 'online') {
        joinRecentRoom(room);
        return;
      }
      homeLog.info('Recent room closed', { roomCode: room.roomCode });
      rereadRecentRooms();
      if (getRecentRooms(ownerUserId).length > 0) openDialog('recent');
      else toast.info('房间已关闭');
    } catch (error) {
      if (error instanceof RecentRoomIntegrityError) {
        homeLog.error('Recent room changed game', { roomCode: room.roomCode }, error);
        setIntegrityError(error);
        return;
      }
      handleError(error, { label: '回到最近房间', logger: homeLog });
    }
  };

  const tapTitle = () => {
    const now = Date.now();
    const taps = adminTaps.current;
    taps.count = now - taps.lastTapMs > ADMIN_TAP_WINDOW_MS ? 1 : taps.count + 1;
    taps.lastTapMs = now;
    if (taps.count >= ADMIN_TAP_COUNT) {
      taps.count = 0;
      void navigate('/admin');
    }
  };

  const openGuide = () => {
    const [soleOption] = GAME_MODE_OPTIONS;
    if (GAME_MODE_OPTIONS.length === 1 && soleOption) {
      void navigate(gameGuidePath(soleOption.gameType, null));
      return;
    }
    void navigate(gamePickerPath('guide'));
  };

  const retryAuth = () => {
    if (isMiniProgram()) wxReLaunch();
    else window.location.reload();
  };

  const [lastRoom, ...olderRooms] = recentRooms;
  let recentRow;
  if (authLoading) {
    // Waiting for sign-in: a skeleton holds the card's place (docs/DESIGN.md「首页」), busy, inert and
    // hidden from assistive tech together; the real card or the empty slot replaces it whole.
    recentRow = (
      <div
        className="card-face home-recent home-recent-skeleton"
        aria-busy="true"
        inert
        aria-hidden="true"
        data-empty
        data-testid={TESTIDS.homeRecentSkeleton}
      >
        <span className="home-recent-cover home-skeleton-block" />
        <span className="home-recent-text home-skeleton-lines">
          <span className="home-skeleton-bar" data-line="title" />
          <span className="home-skeleton-bar" data-line="game" />
        </span>
      </div>
    );
  } else if (user === null || lastRoom === undefined) {
    recentRow = (
      <div className="card-face home-recent" data-empty data-testid={TESTIDS.homeRecentEmpty}>
        <span className="home-recent-cover home-recent-empty-medal">
          <IconTimeOutline aria-hidden />
        </span>
        <span className="home-recent-text">
          <span className="home-recent-title">最近房间</span>
          <span className="home-recent-game">无记录</span>
        </span>
      </div>
    );
  } else {
    const ownerUserId = user.id;
    const returnKey = authKey('recent', `回到 ${lastRoom.roomCode}`, () =>
      returnToRoom(ownerUserId, lastRoom),
    );
    const allKey = authKey('recent:all', `全部 ${recentRooms.length} 个最近房间`, () =>
      openDialog('recent'),
    );
    recentRow = (
      <>
        <Pressable
          pressFeedback="face"
          focusRing="inset"
          fullWidth
          submit={returnKey}
          data-testid={TESTIDS.homeReturnLastGameButton}
        >
          <span className="card-face home-recent">
            <RecentRoomCover room={lastRoom} className="home-recent-cover" />
            <span className="home-recent-text">
              <span className="home-recent-title">
                回到 <span className="home-recent-code">{lastRoom.roomCode}</span>
              </span>
              <span className="home-recent-game">
                {gameModePresentation(lastRoom.gameType).displayName}
              </span>
            </span>
            <span className="home-recent-chevron" aria-hidden>
              {keys.lookOf('recent').busy ? <Spinner inKey /> : <IconChevronForward />}
            </span>
          </span>
        </Pressable>
        {olderRooms.length > 0 && (
          <Pressable
            pressFeedback="face"
            focusRing="inset"
            submit={allKey}
            aria-label={`全部 ${recentRooms.length} 个最近房间`}
            data-testid={TESTIDS.homeRecentAllButton}
          >
            <span className="card-face home-recent-all">
              <span className="home-recent-fan">
                {olderRooms.slice(0, RECENT_FAN_LIMIT).map((room) => (
                  <RecentRoomCover
                    key={room.roomId}
                    room={room}
                    className="home-recent-fan-cover"
                  />
                ))}
              </span>
              <span className="home-recent-all-label">{`全部 ${recentRooms.length}`}</span>
            </span>
          </Pressable>
        )}
      </>
    );
  }

  return (
    <KeyGroupProvider group={keys}>
      <main
        className="home-main"
        data-testid={TESTIDS.homeScreenRoot}
        tabIndex={-1}
        ref={pageTitleRef}
        aria-labelledby="home-title"
      >
        <header className="home-top-bar page-header-surface">
          <h1 className="home-title" id="home-title">
            <Pressable onClick={tapTitle}>
              <span className="home-brand">
                <AppIcon className="home-brand-mark" />
                <span>狼人面杀电子裁判助手</span>
              </span>
            </Pressable>
          </h1>
          <div className="home-top-actions">
            <IconButton
              label="游戏图鉴"
              icon={<IconBookOutline aria-hidden />}
              data-testid={TESTIDS.homeGuideButton}
              onClick={openGuide}
            />
            <Link
              to="/settings"
              className={ACCOUNT_ENTRY_CLASS}
              aria-label="设置"
              data-testid={TESTIDS.homeSettingsButton}
            >
              <AccountAvatar user={user} />
              {user && (
                <Suspense fallback={null}>
                  <PackBadge />
                </Suspense>
              )}
            </Link>
          </div>
        </header>

        {user && (
          <p className="visually-hidden" data-testid={TESTIDS.homeUserName}>
            {displayNameOf(user)}
          </p>
        )}

        <div className="home-body">
          {!authLoading && !user && authError && (
            <div className="home-auth-error" role="alert">
              <IconCloudOfflineOutline aria-hidden />
              <span className="home-auth-error-text">
                <strong>网络异常</strong>
                <span>登录失败，请检查网络后重试</span>
              </span>
              <Button variant="danger" onClick={retryAuth}>
                重试
              </Button>
            </div>
          )}

          <div className="home-hero-slot">
            <Pressable
              pressFeedback="face"
              fill
              submit={createKey}
              disabled={authLoading}
              data-testid={TESTIDS.homeCreateRoomButton}
            >
              <span className="home-hero">
                <span className="home-hero-art">
                  <img
                    crossOrigin="anonymous"
                    src={hero.src}
                    srcSet={hero.srcSet}
                    sizes={HOME_HERO_SIZES}
                    width={HOME_HERO_SIZE.width}
                    height={HOME_HERO_SIZE.height}
                    fetchPriority="high"
                    alt=""
                    data-hero={hero.id}
                    data-testid={TESTIDS.homeHeroImage}
                    onError={() => homeLog.error('Home hero failed to load', { hero: hero.id })}
                  />
                </span>
                <span className="home-hero-band">
                  <span>
                    <span className="home-hero-title">创建房间</span>
                    <span className="home-hero-subtitle">
                      {`${GAME_CREATE_OPTIONS.length} 款游戏 · 点开挑一款`}
                    </span>
                  </span>
                  <span className="home-hero-arrow" aria-hidden>
                    <IconChevronForward />
                  </span>
                </span>
              </span>
            </Pressable>
          </div>

          <Pressable
            pressFeedback="face"
            focusRing="inset"
            fullWidth
            submit={joinKey}
            disabled={authLoading}
            data-testid={TESTIDS.homeEnterRoomButton}
          >
            <span className="home-join">
              <IconLogInOutline className="home-join-icon" aria-hidden />
              <span className="home-join-title">进入房间</span>
              <span className="home-join-code" aria-hidden>
                <span />
                <span />
                <span />
                <span />
              </span>
            </span>
          </Pressable>

          <div className="home-recent-row">{recentRow}</div>

          <ul className="home-tiles">
            {GAME_HOME_CREATE_OPTIONS.map((option) => (
              <li key={option.gameType}>
                <IconTile
                  submit={authKey(`create:${option.gameType}`, option.displayName, () => {
                    void navigate(gameConfigCreatePath(option.gameType));
                  })}
                  disabled={authLoading}
                  data-testid={TESTIDS.homeCreateOption(option.gameType)}
                  shape="tall"
                  icon={<option.Icon aria-hidden />}
                  label={option.displayName}
                />
              </li>
            ))}
            <li>
              <IconTile
                to="/gacha"
                data-testid={TESTIDS.homeGachaButton}
                shape="tall"
                icon={<IconGiftOutline aria-hidden />}
                mark={
                  user && (
                    <Suspense fallback={null}>
                      <PackBadge />
                    </Suspense>
                  )
                }
                label="卡包"
              />
            </li>
            <li>
              <Suspense fallback={<AnnouncementCardText onOpen={openAnnouncement} />}>
                <AnnouncementCardStatus onOpen={openAnnouncement} />
              </Suspense>
            </li>
          </ul>

          <footer className="home-footer">
            <span>{`${APP_VERSION} · 作者：严振宇`}</span>
            <Suspense fallback={null}>
              <InstallMenuItem />
            </Suspense>
          </footer>
        </div>

        {announcement.content !== null && (
          <Suspense fallback={null}>
            <AnnouncementModal
              open={announcement.open}
              onExitComplete={announcement.onExitComplete}
              gameTabs={GAME_ANNOUNCEMENT_TABS}
              onClose={closeAnnouncement}
            />
          </Suspense>
        )}

        {dialogsMounted && (
          <Suspense fallback={null}>
            <JoinRoomDialog
              open={dialog === 'join'}
              onClose={() => setDialog(null)}
              onJoin={joinRoom}
            />
            {user && (
              <RecentRoomsSheet
                open={dialog === 'recent'}
                ownerUserId={user.id}
                rooms={recentRooms}
                onClose={() => setDialog(null)}
                onJoin={joinRecentRoom}
              />
            )}
          </Suspense>
        )}
      </main>
    </KeyGroupProvider>
  );
}
