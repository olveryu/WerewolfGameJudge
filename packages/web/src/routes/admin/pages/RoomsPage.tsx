import './RoomsPage.css';

/** Compact room directory; participants are requested only after an explicit expansion. */
import { ROOM_CODE_PATTERN } from '@game-judge/game-engine/platform/protocol/roomCode';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { Button } from '@/components/Button';
import { GameCover } from '@/components/GameCover';
import { IconButton } from '@/components/IconButton';
import { TextField } from '@/components/TextField';
import { useOverlayContent } from '@/components/useOverlayContent';
import type { AdminRoom } from '@/features/admin/model/adminContracts';
import { adminQueryOptions } from '@/features/admin/queries/adminQueryOptions';
import {
  fetchRoomPlayers,
  fetchRooms,
  type RoomDiagnosisTarget,
} from '@/features/admin/services/adminApi';
import { enterKnownRoom } from '@/features/room/navigation/roomFlowNavigation';
import { gameModePresentation } from '@/games/catalog';
import { TESTIDS } from '@/testids';
import { ACKNOWLEDGE_KEYS, showAlert } from '@/utils/alert';
import IconOpenOutline from '~icons/ion/open-outline';
import IconPulseOutline from '~icons/ion/pulse-outline';

import {
  AsyncBoundary,
  CursorPager,
  DataTable,
  DateLabel,
  PageHeading,
  Panel,
  type TableColumn,
} from '../components/Primitives';
import { RoomTimelinePanel } from './RoomTimeline';

const STATUS = {
  active: '活跃',
  creating: '创建中',
  deleting: '删除中',
  failed: '恢复失败',
} as const;

/** Room status priority applies only within the returned page. */
export function RoomsPage() {
  const navigate = useNavigate();
  const [parameters, setParameters] = useSearchParams();
  const page = Number(parameters.get('page') ?? '1');
  const expanded = parameters.get('room');
  const validPage = Number.isSafeInteger(page) && page >= 1;
  const query = useQuery({
    ...adminQueryOptions('rooms', page, (signal) => fetchRooms({ page }, signal)),
    enabled: validPage,
    placeholderData: keepPreviousData,
  });
  function change(key: string, value: string) {
    const next = new URLSearchParams(parameters);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'page') next.delete('room');
    setParameters(next, { replace: true });
  }
  const [diagnosed, setDiagnosed] = useState<{
    readonly target: RoomDiagnosisTarget;
    readonly room: AdminRoom | null;
  } | null>(null);
  const diagnosis = useOverlayContent(diagnosed);
  function lookUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get('lookupCode');
    if (typeof code !== 'string') throw new Error('[FAIL-FAST] The lookup form has no room code');
    setDiagnosed({ target: { roomCode: code, roomId: null }, room: null });
  }
  function toggleRoom(room: AdminRoom) {
    change('room', expanded === room.code ? '' : room.code);
  }
  const columns: TableColumn<AdminRoom>[] = [
    {
      key: 'code',
      label: '房间',
      render: (room) => (
        <RoomCodeButton room={room} expanded={expanded === room.code} onToggle={toggleRoom} />
      ),
    },
    {
      key: 'game',
      // A narrow table merges count and host into this cell (admin.css「admin-room-table」).
      label: (
        <>
          游戏<span className="admin-room-narrow">与房主</span>
        </>
      ),
      render: (room) => <RoomSummary room={room} />,
    },
    { key: 'count', label: '人数', numeric: true, render: (room) => room.participantCount },
    { key: 'host', label: '房主', render: (room) => <RoomHost room={room} /> },
    {
      key: 'started',
      label: '开局次数',
      numeric: true,
      secondary: true,
      render: (room) => room.gamesStarted,
    },
    {
      key: 'last',
      label: '最近开局',
      secondary: true,
      render: (room) => <DateLabel value={room.lastStartedAt} />,
    },
    {
      key: 'created',
      label: '创建时间',
      secondary: true,
      render: (room) => <DateLabel value={room.createdAt} />,
    },
    {
      key: 'enter',
      label: '操作',
      render: (room) => (
        <span className="admin-room-actions">
          <IconButton
            variant="plain"
            size="sm"
            label={`诊断房间 ${room.code}`}
            title="诊断"
            data-testid={TESTIDS.adminRoomDiagnose(room.code)}
            icon={<IconPulseOutline aria-hidden />}
            onClick={() =>
              setDiagnosed({
                target: { roomCode: room.code, roomId: room.id, since: room.createdAt },
                room,
              })
            }
          />
          <IconButton
            variant="plain"
            size="sm"
            label={`进入房间 ${room.code}`}
            title="进入房间"
            icon={<IconOpenOutline aria-hidden />}
            onClick={() => enterKnownRoom(navigate, { roomCode: room.code, roomId: room.id })}
          />
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeading
        title="房间"
        description="查看运行状态与开局记录，点击房间查看参与者及其累计局数。"
        query={query}
      />
      <div className="admin-content">
        {!validPage ? (
          <p role="alert" className="admin-error">
            无效页码
          </p>
        ) : (
          <Panel flush>
            <AsyncBoundary query={query}>
              {(data) => (
                <>
                  <DataTable
                    emptyText="暂无记录"
                    caption="房间目录"
                    tableClassName="admin-room-table"
                    columns={columns}
                    rows={data.rooms.toSorted(
                      (a, b) => Number(b.status === 'failed') - Number(a.status === 'failed'),
                    )}
                    rowKey={(room) => room.id}
                    rowLabel={(room) => `房间 ${room.code}，展开参与者`}
                    onRowClick={toggleRoom}
                    expandedRow={(room) =>
                      room.code === expanded ? (
                        <div
                          id={`admin-room-detail-${room.code}`}
                          className="admin-room-detail"
                          data-testid={TESTIDS.adminRoomDetail(room.code)}
                        >
                          <Panel title={`#${room.code} · 参与者`}>
                            {room.status === 'failed' && (
                              <p className="ink-aside admin-error">
                                已重试 {room.reconciliationAttemptCount} 次 ·{' '}
                                {room.lastError ?? '无错误详情'}
                              </p>
                            )}
                            <RoomPlayers roomCode={room.code} />
                          </Panel>
                        </div>
                      ) : null
                    }
                  />
                  <search className="admin-room-lookup">
                    <form aria-label="按房号查诊断" onSubmit={lookUp}>
                      <label htmlFor="admin-room-lookup">已删除的房间（近 7 天）</label>
                      <span className="admin-room-lookup-field">
                        <TextField
                          id="admin-room-lookup"
                          name="lookupCode"
                          type="text"
                          inputMode="numeric"
                          required
                          pattern={ROOM_CODE_PATTERN.source}
                          autoComplete="off"
                          placeholder="房号"
                          data-testid={TESTIDS.adminRoomLookupCode}
                        />
                        <Button
                          type="submit"
                          variant="secondary"
                          size="sm"
                          aria-label="按房号查诊断"
                          data-testid={TESTIDS.adminRoomLookupSubmit}
                        >
                          查诊断
                        </Button>
                      </span>
                    </form>
                  </search>
                  <CursorPager
                    page={page}
                    hasNext={page * data.limit < data.total}
                    paging={query.isPlaceholderData}
                    hint={`共 ${data.total} 个房间 · 恢复失败仅在当前页内置顶`}
                    onPrevious={() => change('page', String(page - 1))}
                    onNext={() => change('page', String(page + 1))}
                  />
                </>
              )}
            </AsyncBoundary>
          </Panel>
        )}
      </div>
      {diagnosis.content !== null && (
        <RoomTimelinePanel
          target={diagnosis.content.target}
          room={diagnosis.content.room}
          open={diagnosis.open}
          onExitComplete={diagnosis.onExitComplete}
          onClose={() => setDiagnosed(null)}
        />
      )}
    </>
  );
}

function RoomSummary({ room }: { readonly room: AdminRoom }) {
  const mode = gameModePresentation(room.gameType);
  return (
    <span className="admin-room-summary">
      <GameCover
        media={{ src: mode.artUrl, Icon: mode.Icon, fill: mode.coverFill }}
        className="admin-room-cover"
      />
      <span className="admin-room-game">
        {mode.displayName}
        <span className="admin-room-narrow"> · {room.participantCount} 人</span>
      </span>
      <span className="admin-room-narrow">
        <RoomHost room={room} />
      </span>
    </span>
  );
}

/** The host's name, truncated to its cell; pressing it shows the whole name. */
function RoomHost({ room }: { readonly room: AdminRoom }) {
  const identity = room.hostName ?? room.hostUserId;
  return (
    <Button
      variant="text"
      size="sm"
      aria-label={`房主：${identity}，查看完整名字`}
      title={identity}
      onClick={() => showAlert('房主', identity, ACKNOWLEDGE_KEYS)}
    >
      <span className="admin-room-host">{identity}</span>
    </Button>
  );
}

function RoomCodeButton({
  room,
  expanded,
  onToggle,
}: {
  room: AdminRoom;
  expanded: boolean;
  onToggle: (room: AdminRoom) => void;
}) {
  return (
    <Button
      variant="text"
      size="sm"
      aria-label={`#${room.code}`}
      aria-describedby={`admin-room-status-${room.id}`}
      title={STATUS[room.status]}
      aria-expanded={expanded}
      aria-controls={expanded ? `admin-room-detail-${room.code}` : undefined}
      data-testid={TESTIDS.adminRoomToggle(room.code)}
      onClick={() => onToggle(room)}
    >
      <span className="admin-room-label">
        <span className="admin-mono admin-room-code">#{room.code}</span>
        <span
          id={`admin-room-status-${room.id}`}
          className="admin-room-status"
          data-status={room.status}
        >
          <span className="admin-room-status-dot" aria-hidden="true" />
          {STATUS[room.status]}
        </span>
      </span>
    </Button>
  );
}

function RoomPlayers({ roomCode }: { roomCode: string }) {
  const query = useQuery(
    adminQueryOptions('room-players', roomCode, (signal) => fetchRoomPlayers(roomCode, signal)),
  );
  return (
    <AsyncBoundary query={query}>
      {(data) => (
        <DataTable
          emptyText="暂无记录"
          caption={`${roomCode} 的参与者`}
          rows={data.players}
          rowKey={(player) => player.userId}
          columns={[
            { key: 'name', label: '用户', render: (player) => player.displayName ?? '匿名用户' },
            { key: 'level', label: '等级', numeric: true, render: (player) => player.level },
            { key: 'xp', label: 'XP', numeric: true, render: (player) => player.xp },
            { key: 'games', label: '局数', numeric: true, render: (player) => player.gamesPlayed },
            {
              key: 'place',
              label: '地区 · 节点',
              secondary: true,
              render: (player) => `${player.lastCountry ?? '未知'} · ${player.lastColo ?? '未知'}`,
            },
            {
              key: 'joined',
              label: '加入时间',
              render: (player) => <DateLabel value={player.joinedAt} />,
            },
          ]}
        />
      )}
    </AsyncBoundary>
  );
}
