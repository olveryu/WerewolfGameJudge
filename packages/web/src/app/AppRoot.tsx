import { QueryClientProvider } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { Outlet, useMatches } from 'react-router';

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
import { HeldCommandNoticeHost } from '@/features/room/link/HeldCommandNoticeHost';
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
          <RoomLinkScope />
          <HeldCommandNoticeHost />
          <AccountInboxHost />
          <DailyRewardHost />
          <AppContent />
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
function RoomLinkScope() {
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
  return null;
}

/** Inside the mini-program, an unclaimed WeChat login replaces the app with its entry page. */
function AppContent() {
  const { needsWechatLogin } = useAuthContext();
  return needsWechatLogin ? <WechatLoginEntry /> : <Outlet />;
}
