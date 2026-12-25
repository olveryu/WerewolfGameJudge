/**
 * Canonical room URL (`/room/:roomCode`): session first, then room metadata, then the room's game
 * client. `/room/get` is authenticated (room codes must not be enumerable), so the page sits behind
 * `RequireUser`; each visit observes its own metadata lookup.
 */
import { newRequestId } from '@game-judge/game-engine/platform/identifiers';
import { isRoomCode } from '@game-judge/game-engine/platform/protocol/roomCode';
import { useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate, useOutletContext, useParams, useRouteError } from 'react-router';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { LoadingScreen } from '@/components/LoadingScreen';
import { PanelDialog } from '@/components/PanelDialog';
import { useOverlayContent } from '@/components/useOverlayContent';
import { useServices } from '@/contexts/ServiceContext';
import { RequireUser } from '@/features/auth/RequireUser';
import { type RoomRecord, UnsupportedRoomGameTypeError } from '@/features/room/model/RoomDirectory';
import { createRoomEntryReason, type RoomEntryReason } from '@/features/room/model/RoomUiModule';
import {
  exitRoomFlow,
  type RoomFlow,
  type RoomLocationState,
} from '@/features/room/navigation/roomFlowNavigation';
import { useClientGameModule } from '@/games/clientModules';
import { MusicSettingsContent } from '@/routes/settings/MusicSettingsPage';
import { SettingsContent } from '@/routes/settings/SettingsPage';
import { handleError } from '@/utils/errorPipeline';
import { log } from '@/utils/logger';

const resolverLog = log.extend('RoomResolver');

function isRoomLocationState(value: unknown): value is RoomLocationState {
  return (
    typeof value === 'object' &&
    value !== null &&
    'roomId' in value &&
    typeof value.roomId === 'string'
  );
}

function GameRoom({
  room,
  entryReason,
}: {
  readonly room: RoomRecord;
  readonly entryReason: RoomEntryReason;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const module = useClientGameModule(room.gameType);
  const [isMusicSettingsOpen, setIsMusicSettingsOpen] = useState(false);
  const [isRoomSettingsOpen, setIsRoomSettingsOpen] = useState(false);
  const [isUserSettingsOpen, setIsUserSettingsOpen] = useState(false);
  // The settings form lives in the dialog's caller-side hooks, so it stays mounted through the exit.
  const roomSettings = useOverlayContent(isRoomSettingsOpen || null);
  const hasCreationState =
    isRoomLocationState(location.state) && location.state.entryReason === 'created';
  useEffect(() => {
    // History state survives a reload: consume it so only this entry counts as the creation.
    if (hasCreationState)
      void navigate(location.pathname, { replace: true, state: { roomId: room.roomId } });
  }, [hasCreationState, location.pathname, navigate, room.roomId]);
  const RoomScreen = module.roomScreen;
  const RoomConfigDialog = module.roomConfigDialog;
  return (
    <>
      <RoomScreen
        room={room}
        entryReason={entryReason}
        onOpenMusicSettings={() => setIsMusicSettingsOpen(true)}
        onOpenRoomSettings={() => setIsRoomSettingsOpen(true)}
        onOpenUserSettings={() => setIsUserSettingsOpen(true)}
      />
      {roomSettings.content !== null && (
        <RoomConfigDialog
          roomCode={room.roomCode}
          open={roomSettings.open}
          onClose={() => setIsRoomSettingsOpen(false)}
          onExitComplete={roomSettings.onExitComplete}
        />
      )}
      <PanelDialog
        open={isMusicSettingsOpen}
        title="音乐设置"
        pageTitle
        onClose={() => setIsMusicSettingsOpen(false)}
        footer={null}
        isContentFlush
        height="fit"
        unsavedChanges={null}
      >
        <MusicSettingsContent />
      </PanelDialog>
      <PanelDialog
        open={isUserSettingsOpen}
        title="用户设置"
        pageTitle
        onClose={() => setIsUserSettingsOpen(false)}
        footer={null}
        isContentFlush
        height="full"
        unsavedChanges={null}
      >
        <SettingsContent inPanel />
      </PanelDialog>
    </>
  );
}

function RoomMetadataResolver({ roomCode, userId }: { roomCode: string; userId: string }) {
  const navigate = useNavigate();
  const { roomDirectory, releaseRoomLinksOutside } = useServices();
  const state: unknown = useLocation().state;
  const requestedId = isRoomLocationState(state) ? state.roomId : null;
  const { roomId, bind } = useOutletContext<RoomFlow>();
  // gcTime cannot retire an in-flight refetch before a new visit subscribes.
  const [visitId] = useState(newRequestId);
  // A failed directory refetch unmounts GameRoom even before the first successful SYNC.
  const [creation] = useState(() =>
    isRoomLocationState(state) && state.entryReason === 'created'
      ? { roomId: state.roomId, entryReason: createRoomEntryReason() }
      : null,
  );
  const query = useQuery({
    queryKey: ['roomMetadata', userId, roomCode, requestedId, visitId],
    queryFn: async () => {
      try {
        return await roomDirectory.getRoom(roomCode);
      } catch (error) {
        handleError(error, { label: '加载房间元数据', logger: resolverLog, feedback: false });
        throw error;
      }
    },
    staleTime: 0,
    gcTime: 0,
  });
  const goHome = () => exitRoomFlow(navigate);
  const keys = useKeyGroup('房间加载');
  const resolvedId = query.data?.roomId;
  const gone =
    query.isSuccess &&
    (query.data === null ||
      (requestedId !== null && requestedId !== resolvedId) ||
      (roomId !== null && roomId !== resolvedId));
  useLayoutEffect(() => {
    if (gone) {
      resolverLog.info('Room instance unavailable', {
        roomCode,
        expectedId: requestedId ?? roomId,
        resolvedId,
      });
      releaseRoomLinksOutside({ roomCode: null, userId });
    } else if (roomId === null && resolvedId !== undefined) bind(resolvedId);
  }, [bind, gone, releaseRoomLinksOutside, requestedId, resolvedId, roomCode, roomId, userId]);

  if (query.isPending) return <LoadingScreen message="正在查找房间" />;
  if (query.isError) {
    const message =
      query.error instanceof UnsupportedRoomGameTypeError
        ? '暂不支持该游戏类型'
        : '房间加载失败，请重试';
    return (
      <KeyGroupProvider group={keys}>
        <LoadingScreen
          error={message}
          retryKey={{
            submit: { key: 'retry', label: '重试加载房间', action: () => query.refetch() },
          }}
          onBack={goHome}
        />
      </KeyGroupProvider>
    );
  }
  if (gone || query.data === null) return <LoadingScreen error="房间不存在" onBack={goHome} />;
  return (
    <Suspense fallback={<LoadingScreen message="正在进入房间" />}>
      <GameRoom
        key={query.data.roomId}
        room={query.data}
        entryReason={
          creation?.roomId === query.data.roomId && query.data.hostUserId === userId
            ? creation.entryReason
            : null
        }
      />
    </Suspense>
  );
}

export function RoomPage() {
  const navigate = useNavigate();
  const { roomCode } = useParams();
  if (roomCode === undefined || !isRoomCode(roomCode)) {
    return <LoadingScreen error="房间号格式错误" onBack={() => exitRoomFlow(navigate)} />;
  }
  return (
    <RequireUser loadingMessage="正在查找房间" loginSubtitle="选择登录方式以加入房间">
      {(user) => (
        <RoomMetadataResolver key={`${user.id}:${roomCode}`} roomCode={roomCode} userId={user.id} />
      )}
    </RequireUser>
  );
}

/**
 * Route error element for every render error under the room route, such as a failed game module
 * initialization or a failed product UI composition (`loadClientProductUi`). Those loads are cached
 * for the page's lifetime (`cacheLoad`), so leaving and entering again fails the same way; a
 * document reload starts a new attempt, and it recovers any other render error here as well.
 */
export function RoomPageError() {
  const error = useRouteError();
  const navigate = useNavigate();
  const location = useLocation();
  const { roomCode } = useParams();
  useEffect(() => {
    handleError(error, { label: '进入房间', logger: resolverLog, feedback: false });
  }, [error]);
  const reload = () => {
    resolverLog.info(
      'reloading the page after the room failed to load',
      { roomCode, path: location.pathname },
      error,
    );
    window.location.reload();
  };
  return (
    <LoadingScreen error="房间加载失败" onReload={reload} onBack={() => exitRoomFlow(navigate)} />
  );
}
