import { useQueries } from '@tanstack/react-query';

import { GameCover } from '@/components/GameCover';
import { InkIcon } from '@/components/InkIcon';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { Spinner } from '@/components/Spinner';
import { useServices } from '@/contexts/ServiceContext';
import {
  checkRecentRoom,
  type RecentRoomIdentity,
  RecentRoomIntegrityError,
} from '@/features/room/services/recentRooms';
import { gameModePresentation } from '@/games/catalog';
import type { GameModePresentation } from '@/games/model/GameHome';
import { TESTIDS } from '@/testids';

/** The same square game illustration on the home shortcut and in the room list. */
export function RecentRoomCover({ mode }: { readonly mode: GameModePresentation }) {
  return (
    <GameCover
      media={{ src: mode.artUrl, Icon: mode.Icon, fill: mode.coverFill }}
      className="home-recent-cover"
    />
  );
}

/** "今天 14:32" / "昨天 20:15" / "05/07 09:30". */
function formatRelativeTime(date: Date): string {
  const hhmm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return `今天 ${hhmm}`;
  if (date.toDateString() === yesterday.toDateString()) return `昨天 ${hhmm}`;
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')} ${hhmm}`;
}

function RecentRoomList({
  ownerUserId,
  rooms,
  onJoin,
}: {
  ownerUserId: string;
  rooms: readonly RecentRoomIdentity[];
  onJoin: (room: RecentRoomIdentity) => void;
}) {
  const { roomDirectory } = useServices();
  const results = useQueries({
    queries: rooms.map((identity) => ({
      queryKey: ['recentRoom', ownerUserId, identity.roomId, identity.roomCode, identity.gameType],
      queryFn: () => checkRecentRoom(roomDirectory, ownerUserId, identity),
      staleTime: 0,
      gcTime: 0,
      throwOnError: (error: Error) => error instanceof RecentRoomIntegrityError,
    })),
  });

  const entries = rooms.map((identity, index) => {
    const result = results[index];
    // A failed refetch retains the last data, not permission to rejoin.
    const online = result?.isSuccess && result.data.status === 'online' ? result.data : null;
    return { identity, result, online };
  });
  const visible = entries.filter(({ result }) => result?.data?.status !== 'offline');
  const allSettled = results.every((result) => !result.isPending);
  const anyOnline = visible.some(({ online }) => online !== null);
  const allFailed =
    allSettled && visible.length > 0 && visible.every(({ result }) => result?.isError);

  return (
    <ul className="recent-rooms">
      {visible.map(({ identity, result, online }) => {
        const mode = gameModePresentation(identity.gameType);
        const state = online ? 'online' : result?.isError ? 'error' : 'checking';
        return (
          <li key={identity.roomId}>
            <Pressable
              fullWidth
              pressFeedback="face"
              disabled={online === null}
              data-testid={TESTIDS.recentRoomJoin(identity.roomCode)}
              onClick={() => onJoin(identity)}
            >
              <span className="card-face recent-room" data-state={state}>
                <span className="recent-room-identity">
                  <RecentRoomCover mode={mode} />
                  <span className="recent-room-body">
                    <span className="recent-room-game">{mode.displayName}</span>
                    <span className="recent-room-code">{identity.roomCode}</span>
                  </span>
                </span>
                {online ? (
                  <span className="recent-room-time">
                    <time dateTime={online.createdAt.toISOString()}>
                      {formatRelativeTime(online.createdAt)}
                    </time>
                    <InkIcon name="next" />
                  </span>
                ) : (
                  <span className="recent-room-status">
                    {state === 'error' ? <InkIcon name="alert" /> : <Spinner size="sm" inKey />}
                    {state === 'error' ? '网络异常' : '检查中...'}
                  </span>
                )}
              </span>
            </Pressable>
          </li>
        );
      })}
      {allSettled && !anyOnline && !allFailed && (
        <li className="recent-rooms-empty">
          <InkIcon name="gate" className="ink-empty-mark" />
          <span>暂无可用房间</span>
          <span className="recent-rooms-empty-hint">之前的房间已关闭</span>
        </li>
      )}
      {allFailed && (
        <li className="recent-rooms-empty">
          <InkIcon name="offline" />
          <span>网络异常，请稍后重试</span>
        </li>
      )}
    </ul>
  );
}

interface RecentRoomsSheetProps {
  open: boolean;
  ownerUserId: string;
  rooms: readonly RecentRoomIdentity[];
  onClose: () => void;
  onJoin: (room: RecentRoomIdentity) => void;
}

/** Recent rooms, newest first, each checked live; only online rooms can be entered. */
export function RecentRoomsSheet({
  open,
  ownerUserId,
  rooms,
  onClose,
  onJoin,
}: RecentRoomsSheetProps) {
  return (
    <PickerSheet
      open={open}
      title="最近房间"
      onClose={onClose}
      header={{ description: '按最近进入顺序排列，点击即可进入', closeLabel: '关闭最近房间' }}
      testId={TESTIDS.recentRoomsModal}
    >
      <RecentRoomList ownerUserId={ownerUserId} rooms={rooms} onJoin={onJoin} />
    </PickerSheet>
  );
}
