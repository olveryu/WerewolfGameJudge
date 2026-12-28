import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router';

import { routes } from '@/app/routes';
import { AlertHostSlot } from '@/components/AlertHostSlot';
import { AppToaster } from '@/components/AppToaster';
import { LoadingScreen } from '@/components/LoadingScreen';
import { APP_VERSION } from '@/config/version';
import { AuthProvider } from '@/contexts/AuthContext';
import { ServiceProvider } from '@/contexts/ServiceContext';
import { PlayerStats } from '@/features/account/PlayerStats';
import { userStatsOptions } from '@/features/account/queries/accountQueryOptions';
import { LoginDialogSlot } from '@/features/auth/LoginDialogSlot';
import { requestLogin } from '@/features/auth/loginRequests';
import { gachaStatusOptions } from '@/features/gacha/queries/gachaQueryOptions';
import { markAnnouncementSeen } from '@/features/home/services/announcementReceiptStore';
import { MaintenancePage } from '@/features/maintenance/MaintenancePage';
import { ConnectionStatusBar } from '@/features/room/components/RoomStatusBars';
import { ClientGameModulesProvider } from '@/games/clientModules';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import { werewolfPublicStatsOptions } from '@/games/werewolf/services/werewolfStats';
import type { RoomLinkFactory } from '@/platform/realtime/RoomLinkFactory';
import { JoinRoomDialog } from '@/routes/home/JoinRoomDialog';
import { showNoticeToast } from '@/utils/alertPresets';

import { SilentAudio } from './enginePreview';
import { createPreviewServices } from './offlineServices';
import { uiScenes } from './uiScenes';

const userId = 'preview';
const idle = {
  phase: 'idle',
  epoch: 0,
  status: { kind: 'idle' },
  identity: null,
  room: null,
  lastCommand: null,
  pendingDurableCount: 0,
} as const;
const unavailable = async (): Promise<never> => {
  throw new Error('离线页面不能连接房间，请从工作台选择房间场景。');
};
const idleLinks: RoomLinkFactory = {
  create: () => ({
    getSnapshot: () => idle,
    subscribe: () => () => undefined,
    connect: unavailable,
    dispatch: unavailable,
    retryNow: () => undefined,
    close: () => undefined,
  }),
  releaseOutside: () => undefined,
};

function accountQueries(empty: boolean) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
      },
    },
  });
  client.setQueryData(['unreadFeedbackCount', userId], 0);
  client.setQueryData(['feedbackHistory', userId], []);
  client.setQueryData(userStatsOptions(userId).queryKey, {
    xp: 120,
    level: 2,
    gamesPlayed: 20,
    unlockedItems: [],
  });
  client.setQueryData(gachaStatusOptions(userId).queryKey, {
    normalPacks: 3,
    goldenPacks: 1,
    shards: 60,
    unlockedCount: 0,
  });
  client.setQueryData(werewolfPublicStatsOptions(userId).queryKey, {
    gameType: 'werewolf',
    campStats: { total: 20, counts: { wolf: 6, god: 5, villager: 7, third: 2 } },
    nextVisibilityAt: null,
  });
  const history = ['matchHistory', userId, 'werewolf', userId];
  const match = {
    matchId: 'preview-round',
    completedAt: Date.UTC(2026, 11, 15, 12),
    practice: false,
  };
  const players = ['seer', 'wolf', 'villager', 'witch', 'wolf', 'villager'].map((role, seat) => ({
    seat,
    role,
    team: role === 'wolf' ? 'wolf' : role === 'villager' ? 'villager' : 'god',
    score: null,
    outcome: null,
    details: null,
    displayName: `玩家${seat + 1}`,
    avatarUrl: null,
    isSelf: seat === 0,
    isTarget: seat === 0,
  }));
  const items = empty ? [] : [{ ...match, ...players[0], playerCount: players.length }];
  client.setQueryData(history, { pages: [{ items, nextCursor: null }], pageParams: [null] });
  client.setQueryData([...history, match.matchId], { ...match, roomCode: '1234', players });
  return client;
}

function PageState({ phase }: { phase: string }) {
  const location = useLocation();
  const [open, setOpen] = useState(true);
  const scene = uiScenes.find((item) => item.id === phase);
  const active = open && location.key === 'default';
  useEffect(() => {
    if (!active || (phase !== 'login' && phase !== 'signup')) return;
    const controller = new AbortController();
    void requestLogin(
      phase === 'signup'
        ? { title: '登录', startWith: 'emailSignUp', intent: 'register' }
        : { title: '登录', intent: 'bind' },
      controller.signal,
    );
    return () => controller.abort();
  }, [active, phase]);
  const close = () => setOpen(false);
  if (!active) return <Outlet />;
  switch (phase) {
    case 'loading':
      return <LoadingScreen />;
    case 'failure':
      return (
        <LoadingScreen
          error="房间加载失败"
          onBack={close}
          retryKey={{ disabled: false, onClick: close }}
        />
      );
    case 'maintenance':
      return (
        <MaintenancePage
          preview
          configuration={{
            enabled: true,
            message: '系统维护中，请稍后再来。',
            endsAt: '2026-12-26T08:00:00Z',
          }}
        />
      );
    case 'history':
    case 'empty':
      return (
        <main className="stats-content panel-page-content">
          <PlayerStats userId={userId} initialGame="werewolf" initialTab="history" />
        </main>
      );
  }
  return (
    <>
      {phase === 'offline' && (
        <ConnectionStatusBar
          status={{ kind: 'waiting', cause: 'offline', attempt: 1, nextRetryAtMs: null }}
          pendingDurableCount={0}
          onRetryNow={close}
        />
      )}
      <Outlet />
      {phase === 'join' && (
        <JoinRoomDialog
          open
          onClose={close}
          onJoin={() => {
            close();
            showNoticeToast('离线预览', '请从工作台选择房间场景。');
          }}
        />
      )}
      {scene?.role && (
        <RoleCardSimple
          visible
          roleId={scene.role}
          showRealIdentity
          variant={null}
          board={null}
          onClose={close}
        />
      )}
    </>
  );
}

function PlayerRoot({ phase }: { phase: string }) {
  const [{ services, client }] = useState(() => {
    const audio = new SilentAudio();
    const services = createPreviewServices(
      userId,
      !['login', 'signup', 'guest', 'readonly'].includes(phase),
    );
    services.loadAudioService = async () => audio;
    services.loadRoomLinks = async () => idleLinks;
    return { services, client: accountQueries(phase === 'empty') };
  });
  return (
    <QueryClientProvider client={client}>
      <ServiceProvider services={services}>
        <AuthProvider>
          <ClientGameModulesProvider>
            <PageState phase={phase} />
          </ClientGameModulesProvider>
          <LoginDialogSlot />
          <AlertHostSlot />
          <AppToaster />
        </AuthProvider>
      </ServiceProvider>
    </QueryClientProvider>
  );
}

/** A fresh memory history and service boundary for each product preview document. */
export default function ProductScreen({ phase }: { phase: string }) {
  const [router] = useState(() => {
    const scene = uiScenes.find((item) => item.id === phase);
    if (!scene) throw new Error(`未知界面 ${phase}`);
    if (phase !== 'announcement') markAnnouncementSeen(APP_VERSION);
    return createMemoryRouter(
      routes.map((route) =>
        route.path === '/' ? { ...route, element: <PlayerRoot phase={phase} /> } : route,
      ),
      { initialEntries: [scene.path] },
    );
  });
  useEffect(() => () => router.dispose(), [router]);
  return (
    <div className="preview-content">
      <RouterProvider router={router} />
    </div>
  );
}
