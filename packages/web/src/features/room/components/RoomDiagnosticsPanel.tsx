import { useEffect, useSyncExternalStore } from 'react';

import { PanelDialog } from '@/components/PanelDialog';
import { SectionHeading } from '@/components/SectionHeading';
import { useOverlayContent } from '@/components/useOverlayContent';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import { debugLogStore } from '@/utils/debugLogStore';

function Timeline({ roomCode }: { readonly roomCode: string }) {
  const { logs } = useSyncExternalStore(debugLogStore.subscribe, debugLogStore.getSnapshot);
  const entries = logs.filter((entry) => entry.diagnostic?.roomCode === roomCode);
  const roomId = entries.findLast((entry) => entry.diagnostic?.roomId !== undefined)?.diagnostic
    ?.roomId;
  const recent = entries
    .filter((entry) => entry.diagnostic?.roomId === roomId)
    .slice(-50)
    .reverse();
  if (recent.length === 0) return <p>本机暂无该房间的诊断记录</p>;
  return (
    <ol className="room-diagnostic-events">
      {recent.map(({ id, timestamp, diagnostic }) => (
        <li key={id}>
          <time dateTime={timestamp.toISOString()}>{timestamp.toLocaleTimeString()}</time>{' '}
          <strong>{diagnostic?.event}</strong>
          <div>
            {Object.entries(diagnostic ?? {})
              .filter(
                ([name, value]) =>
                  value !== undefined &&
                  !['event', 'roomCode', 'roomId', 'gameType'].includes(name),
              )
              .map(([name, value]) => `${name}: ${String(value)}`)
              .join(' · ')}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function RoomDiagnosticsPanel({ model }: { readonly model: RoomShellModel }) {
  const visible = useSyncExternalStore(debugLogStore.subscribe, debugLogStore.isVisible);
  const shown = useOverlayContent(visible ? model.roomCode : null);
  useEffect(() => () => debugLogStore.setVisible(false), []);
  if (shown.content === null) return null;
  const { status, pendingDurableCount } = model.connection;
  return (
    <PanelDialog
      height="expandable"
      unsavedChanges={null}
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      title="房间诊断"
      subtitle={`${model.gameType} · ${model.roomCode} · ${model.phase}`}
      onClose={() => debugLogStore.setVisible(false)}
      footer={null}
    >
      <p>
        连接：{status.kind}
        {status.kind === 'waiting' ? ` (${status.cause})` : ''} · 待确认：{pendingDurableCount} ·
        语音：{model.isAudioPlaying ? '播放中' : '空闲'}
      </p>
      <SectionHeading tier="group">本机最近事件</SectionHeading>
      <Timeline roomCode={shown.content} />
    </PanelDialog>
  );
}
