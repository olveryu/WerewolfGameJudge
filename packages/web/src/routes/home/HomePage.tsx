import './HomePage.css';
import '@/components/HeaderSurface.css';

import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { ACCOUNT_ENTRY_CLASS, AccountAvatar } from '@/components/avatar/AccountAvatar';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { Pressable } from '@/components/Pressable';
import { useOverlayContent } from '@/components/useOverlayContent';
import { ANNOUNCEMENTS } from '@/config/announcements';
import { APP_VERSION } from '@/config/version';
import { useAuthContext, type User } from '@/contexts/AuthContext';
import { requestLogin } from '@/features/auth/loginRequests';
import {
  hasSeenAnnouncement,
  markAnnouncementSeen,
} from '@/features/home/services/announcementReceiptStore';
import { gameConfigCreatePath, gameGuidePath } from '@/features/navigation/model/gamePaths';
import { pageTitleRef } from '@/features/navigation/pageFocus';
import { getRecentRooms } from '@/features/room/services/recentRooms';
import {
  GAME_ANNOUNCEMENT_TABS,
  GAME_CREATE_OPTIONS,
  GAME_HOME_CREATE_OPTIONS,
  GAME_MODE_OPTIONS,
} from '@/games/catalog';
import { TESTIDS } from '@/testids';
import { homeLog } from '@/utils/logger';
import { isMiniProgram, wxReLaunch } from '@/utils/miniProgram';
import IconBookOutline from '~icons/ion/book-outline';
import IconChevronForward from '~icons/ion/chevron-forward';
import IconCloudOfflineOutline from '~icons/ion/cloud-offline-outline';
import IconGiftOutline from '~icons/ion/gift-outline';
import IconLogInOutline from '~icons/ion/log-in-outline';
import IconMegaphoneOutline from '~icons/ion/megaphone-outline';
import IconTimeOutline from '~icons/ion/time-outline';

import { AnnouncementCardStatus } from './AnnouncementCardStatus';
import { AnnouncementCardText } from './AnnouncementCardText';
import { AnnouncementModal } from './AnnouncementModal';
import { InstallMenuItem } from './InstallMenuItem';
import { JoinRoomDialog } from './JoinRoomDialog';
import { PackBadge } from './PackBadge';
import { RecentRoomsSheet } from './RecentRoomsSheet';
/** Max icon chips on the create-room card; past this the tail folds into a +N chip. */
const HERO_ICON_LIMIT = 8;
const HERO_ICONS =
  GAME_CREATE_OPTIONS.length > HERO_ICON_LIMIT
    ? GAME_CREATE_OPTIONS.slice(0, HERO_ICON_LIMIT - 1)
    : GAME_CREATE_OPTIONS;
const HERO_OVERFLOW = GAME_CREATE_OPTIONS.length - HERO_ICONS.length;
const ADMIN_TAP_COUNT = 5;
const ADMIN_TAP_WINDOW_MS = 3000;
/** The home keys that wait for sign-in: one at a time (useKeyGroup). */
type HomeKey = 'create' | `create:${string}` | 'join' | 'recent';

function displayNameOf(user: User): string {
  if (user.isAnonymous) return '匿名用户';
  if (user.displayName) return user.displayName;
  if (user.email) return user.email.replace(/@.*$/, '');
  return '用户';
}

/**
 * Home: create or join a room, recent rooms, game guide, gacha entry,
 * announcements and feedback, PWA install, and account.
 */
export function HomePage() {
  const navigate = useNavigate();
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
  const requireAuth = async (action: () => void) => {
    if (user !== null) {
      action();
      return;
    }
    const outcome = await requestLogin({ title: '登录', subtitle: '选择登录方式继续' });
    if (outcome === 'signedUp') void navigate('/settings');
    else if (outcome === 'signedIn') action();
  };

  const keys = useKeyGroup('首页');
  /** A home key that runs `action` behind `requireAuth`: busy while the login dialog is open. */
  const authKey = (key: HomeKey, label: string, action: () => void): SubmitKey => ({
    key,
    label,
    action: () => requireAuth(action),
  });

  const createKey = authKey('create', '创建房间', () => {
    void navigate('/games?purpose=create');
  });
  const joinKey = authKey('join', '进入房间', () => openDialog('join'));
  const recentKey = authKey('recent', '最近房间', () => openDialog('recent'));

  const joinRoom = (roomCode: string) => {
    homeLog.info('Join room', { roomCode });
    setDialog(null);
    void navigate(`/room/${roomCode}`);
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
    void navigate('/games?purpose=guide');
  };

  const retryAuth = () => {
    if (isMiniProgram()) wxReLaunch();
    else window.location.reload();
  };

  return (
    <KeyGroupProvider group={keys}>
      <main
        data-testid={TESTIDS.homeScreenRoot}
        tabIndex={-1}
        ref={pageTitleRef}
        aria-labelledby="home-title"
      >
        <header className="home-top-bar page-header-surface">
          <h1 className="home-title" id="home-title">
            <Pressable onClick={tapTitle}>狼人面杀电子裁判助手</Pressable>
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

          <div className="home-tasks">
            <section className="home-column">
              <Pressable
                pressFeedback="face"
                fullWidth

                submit={createKey}
                disabled={authLoading}
                data-testid={TESTIDS.homeCreateRoomButton}
              >
                <span className="home-hero">
                  <span className="home-hero-main">
                    <span>
                      <span className="home-hero-title">创建房间</span>
                      <span className="home-hero-subtitle">
                        {`${GAME_CREATE_OPTIONS.length} 款游戏 · 点开挑一款`}
                      </span>
                    </span>
                    <IconChevronForward className="home-hero-arrow" aria-hidden />
                  </span>
                  <span className="home-hero-icons" aria-hidden>
                    {HERO_ICONS.map((option) => (
                      <span key={option.gameType} className="home-hero-icon">
                        {option.artUrl ? (
                          <img src={option.artUrl} alt="" decoding="async" />
                        ) : (
                          <option.Icon />
                        )}
                      </span>
                    ))}
                    {HERO_OVERFLOW > 0 && (
                      <span className="home-hero-icon">{`+${HERO_OVERFLOW}`}</span>
                    )}
                  </span>
                </span>
              </Pressable>

              {GAME_HOME_CREATE_OPTIONS.map((option) => {
                const optionKey = authKey(`create:${option.gameType}`, option.displayName, () => {
                  void navigate(gameConfigCreatePath(option.gameType));
                });
                return (
                  <Pressable
                    key={option.gameType}
                    pressFeedback="face"
                    fullWidth
                    submit={optionKey}
                    disabled={authLoading}
                    data-testid={TESTIDS.homeCreateOption(option.gameType)}
                  >
                    <span className="home-card">
                      <option.Icon className="home-card-icon" aria-hidden />
                      <span className="home-card-text">
                        <span className="home-card-title">{option.displayName}</span>
                        <span className="home-card-subtitle">{option.subtitle}</span>
                      </span>
                      <IconChevronForward aria-hidden />
                    </span>
                  </Pressable>
                );
              })}

              <div className="home-actions">
                <Pressable
                  pressFeedback="face"
                  fullWidth

                  submit={joinKey}
                  disabled={authLoading}
                  data-testid={TESTIDS.homeEnterRoomButton}
                >
                  <span className="home-action">
                    <IconLogInOutline className="home-action-icon" aria-hidden />
                    <span className="home-action-title">进入房间</span>
                    <span className="home-action-subtitle">输入房间号</span>
                  </span>
                </Pressable>
                <Pressable
                  pressFeedback="face"
                  fullWidth

                  submit={recentKey}
                  disabled={authLoading || recentRooms.length === 0}
                  data-testid={TESTIDS.homeReturnLastGameButton}
                >
                  <span className="home-action">
                    <IconTimeOutline className="home-action-icon" aria-hidden />
                    <span className="home-action-title">最近房间</span>
                    <span className="home-action-subtitle">
                      {recentRooms.length > 0 ? `${recentRooms.length} 个房间` : '无记录'}
                    </span>
                  </span>
                </Pressable>
              </div>
            </section>

            <section className="home-column">
              <Link to="/gacha" className="home-card" data-press>
                <IconGiftOutline className="home-card-icon" aria-hidden />
                <span className="home-card-text">
                  <span className="home-card-title">卡包</span>
                  <span className="home-card-subtitle">开卡包解锁头像、头像框、装饰</span>
                </span>
                <IconChevronForward aria-hidden />
              </Link>

              <Pressable
                pressFeedback="face"
                fullWidth

                data-accent="primary"
                onClick={openAnnouncement}
                data-testid={TESTIDS.homeAnnouncementButton}
              >
                <span className="home-card">
                  <IconMegaphoneOutline className="home-card-icon" aria-hidden />
                  <Suspense fallback={<AnnouncementCardText />}>
                    <AnnouncementCardStatus />
                  </Suspense>
                  <IconChevronForward aria-hidden />
                </span>
              </Pressable>
            </section>
          </div>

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
                onJoin={joinRoom}
              />
            )}
          </Suspense>
        )}
      </main>
    </KeyGroupProvider>
  );
}
