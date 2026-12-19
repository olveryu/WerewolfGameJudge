import './pageTransition.css';

import { QueryClientProvider } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  ViewTransition,
} from 'react';
import {
  Outlet,
  ScrollRestoration,
  useLocation,
  useMatches,
  useNavigationType,
} from 'react-router';

import { pageFrame, pageUpdateFor, pinLeavingPage, usePageAnimates } from '@/app/pageTransition';
import { queryClient } from '@/app/queryClient';
import { getAppServices } from '@/app/services';
import { AlertHostSlot } from '@/components/AlertHostSlot';
import { AppToaster } from '@/components/AppToaster';
import { AuthProvider, useAuthContext } from '@/contexts/AuthContext';
import { ServiceProvider, useServices } from '@/contexts/ServiceContext';
import { AccountInboxHost } from '@/features/account/AccountInboxHost';
import { LoginDialogSlot } from '@/features/auth/LoginDialogSlot';
import { WechatLoginEntry } from '@/features/auth/WechatLoginEntry';
import { DailyRewardHost } from '@/features/gacha/DailyRewardHost';
import { MaintenanceGate } from '@/features/maintenance/MaintenanceGate';
import { claimMountedPageTitle } from '@/features/navigation/pageFocus';
import { HeldCommandNoticeHost } from '@/features/room/link/HeldCommandNoticeHost';
import type { RoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import { ClientGameAssistants, ClientGameModulesProvider } from '@/games/clientModules';

/**
 * Root route element: app-wide providers around the active page, the loaded games' overlays, plus
 * the global alert dialog and toast region. Services are created once per page load.
 */
export function AppRoot() {
  return (
    <QueryClientProvider client={queryClient}>
      <MaintenanceGate>
        <PlayerAppRoot />
      </MaintenanceGate>
    </QueryClientProvider>
  );
}

function PlayerAppRoot() {
  const services = getAppServices();
  useEffect(
    () => () => services.releaseRoomLinksOutside({ roomCode: null, userId: null }),
    [services],
  );
  return (
    <ServiceProvider services={services}>
      <AuthProvider>
        <ClientGameModulesProvider>
          <HeldCommandNoticeHost />
          <AccountInboxHost />
          <DailyRewardHost />
          <RoomLinkScope />
          {/* A push opens the new page at its top; back returns to where the page was left. */}
          <ScrollRestoration />
          <ClientGameAssistants />
        </ClientGameModulesProvider>
        <AlertHostSlot />
        <LoginDialogSlot />
        {/* Body-level like the dialogs, so its own z-index puts toasts above an open dialog. */}
        <AppToaster />
      </AuthProvider>
    </ServiceProvider>
  );
}

/**
 * Room links live for the room flow: the room page and its subpages share the `roomCode` route
 * param. A layout effect releases the rest before any page's passive effect enters a room, so a
 * new room never finds the previous room still holding the lease.
 */
export function RoomLinkScope() {
  const matches = useMatches();
  const roomCode = matches.at(-1)?.params.roomCode ?? null;
  const { authService, releaseRoomLinksOutside } = useServices();
  // The session user, not the profile: a profile refetch must not read as a user change.
  const userId = useSyncExternalStore(
    useCallback((onChange: () => void) => authService.subscribeAuth(onChange), [authService]),
    () => authService.getAuthSession()?.userId ?? null,
  );
  useLayoutEffect(() => {
    releaseRoomLinksOutside({ roomCode, userId });
  }, [releaseRoomLinksOutside, roomCode, userId]);
  // The page moves in and out of ViewTransition; only this scope survives a subpage visit.
  const [flow, setFlow] = useState<{
    roomCode: string | null;
    userId: string | null;
    roomId: string | null;
  }>({ roomCode, userId, roomId: null });
  if (flow.roomCode !== roomCode || flow.userId !== userId)
    setFlow({ roomCode, userId, roomId: null });
  const bind = useCallback(
    (roomId: string) => setFlow({ roomCode, userId, roomId }),
    [roomCode, userId],
  );
  return <AppContent flow={{ roomId: flow.roomId, bind }} />;
}

/**
 * The active page inside the one page frame a forward push snapshots (docs/DESIGN.md「动效」).
 * Inside the mini-program, an unclaimed WeChat login replaces the app with its entry page.
 */
function AppContent({ flow }: { flow: RoomFlow }) {
  const { needsWechatLogin } = useAuthContext();
  const location = useLocation();
  const navigationType = useNavigationType();
  const animates = usePageAnimates();
  useLayoutEffect(claimMountedPageTitle, [location.key]);
  if (needsWechatLogin) return <WechatLoginEntry />;
  // The one element a page push snapshots: at least a viewport tall and full width.
  const page = (
    <div className="app-page" ref={pageFrame}>
      <Outlet context={flow} />
    </div>
  );
  // The boundary stays mounted on every page: a newly mounted <ViewTransition> always starts a
  // view transition, whatever its `default`, so it must never mount on a room → page change. Only
  // the frame moves: a never-animating page (the room) renders it beside the boundary, so its
  // commits do not wait for images under it.
  return (
    <>
      {animates ? null : page}
      <ViewTransition
        name="page"
        default="none"
        update={pageUpdateFor(location.key, navigationType)}
        onUpdate={(instance) => pinLeavingPage(instance, location.key)}
      >
        {animates ? page : null}
      </ViewTransition>
    </>
  );
}
