import { useQueries } from '@tanstack/react-query';

import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { Spinner } from '@/components/Spinner';
import { useServices } from '@/contexts/ServiceContext';
import {
  checkRecentRoom,
  type RecentRoomIdentity,
  RecentRoomIntegrityError,
} from '@/features/room/services/recentRooms';
import { TESTIDS } from '@/testids';
import IconAlertCircle from '~icons/ion/alert-circle';
import IconChevronForward from '~icons/ion/chevron-forward';
import IconCloudOfflineOutline from '~icons/ion/cloud-offline-outline';
import IconGameController from '~icons/ion/game-controller';
import IconHomeOutline from '~icons/ion/home-outline';

function formatRoomCode(code: string): string {
  return code.split('').join(' ');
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
      queryKey: ['recentRoom', identity.roomId],
      queryFn: () => checkRecentRoom(roomDirectory, ownerUserId, identity),
      staleTime: 0,
      gcTime: 0,
      throwOnError: (error: Error) => error instanceof RecentRoomIntegrityError,
    })),
  });

  const entries = rooms.map((identity, index) => ({ identity, result: results[index] }));
  const visible = entries.filter(({ result }) => result?.data?.status !== 'offline');
  const allSettled = results.every((result) => !result.isPending);
  const anyOnline = results.some((result) => result.data?.status === 'online');
  const allFailed =
    allSettled && visible.length > 0 && visible.every(({ result }) => result?.isError);

  return (
    <ul className="recent-rooms">
      {visible.map(({ identity, result }) => {
        const online = result?.data?.status === 'online' ? result.data : null;
        const state = online ? 'online' : result?.isError ? 'error' : 'checking';
        return (
          <li key={identity.roomId}>
            <Pressable
              fullWidth

              disabled={online === null}
              data-testid={TESTIDS.recentRoomJoin(identity.roomCode)}
              onClick={() => onJoin(identity)}
            >
              <span className="recent-room" data-state={state}>
                <span className="recent-room-icon" aria-hidden>
                  {state === 'online' && <IconGameController />}
                  {state === 'error' && <IconAlertCircle />}
                  {state === 'checking' && <Spinner size="sm" inKey />}
                </span>
                <span className="recent-room-body">
                  <span className="recent-room-code">{formatRoomCode(identity.roomCode)}</span>
                  <span className="recent-room-status">
                    {state === 'online' ? '房间在线' : state === 'error' ? '网络异常' : '检查中...'}
                  </span>
                </span>
                {online && (
                  <span className="recent-room-time">
                    {formatRelativeTime(online.createdAt)}
                    <IconChevronForward aria-hidden />
                  </span>
                )}
              </span>
            </Pressable>
          </li>
        );
      })}
      {allSettled && !anyOnline && !allFailed && (
        <li className="recent-rooms-empty">
          <IconHomeOutline aria-hidden />
          <span>暂无可用房间</span>
          <span className="recent-rooms-empty-hint">之前的房间已关闭</span>
        </li>
      )}
      {allFailed && (
        <li className="recent-rooms-empty">
          <IconCloudOfflineOutline aria-hidden />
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
