/**
 * Room shell status rows and small dialogs: the connection banner, the bot-seat takeover banner,
 * and the seat confirmation dialog. Pure presentation over shell models.
 */
import './RoomStatusBars.css';

import { memo } from 'react';

import { Button } from '@/components/Button';
import { DecisionDialog } from '@/components/DecisionDialog';
import { IndeterminateProgressBar } from '@/components/IndeterminateProgressBar';
import { InkIcon } from '@/components/InkIcon';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { useOverlayContent } from '@/components/useOverlayContent';
import { useNowMs } from '@/features/room/hooks/useNowMs';
import { getLinkCloseMessage } from '@/features/room/model/linkCloseMessages';
import type { RoomSeatConfirmationModel } from '@/features/room/model/RoomSeatConfirmation';
import { SEAT_ACTION_LABELS } from '@/features/room/model/RoomSeatTap';
import type { RoomControlledSeatModel } from '@/features/room/model/RoomShellModel';
import type { LinkStatus } from '@/platform/realtime/types';
import { TESTIDS } from '@/testids';

const COUNTDOWN_TICK_MS = 250;
/** The seat confirmation's one submit key (its group is the dialog's own). */
const SEAT_CONFIRM_KEY = 'confirm';

/** Seconds until `atMs`, never below 1 so the copy never reads 「0 秒后」. */
function secondsUntil(atMs: number, nowMs: number): number {
  return Math.max(1, Math.ceil((atMs - nowMs) / 1000));
}

function describeConnection(
  status: LinkStatus,
  pendingDurableCount: number,
  countdown: number | null,
): string {
  const hasPending = pendingDurableCount > 0;
  switch (status.kind) {
    case 'live':
      return '正在确认提交结果';
    case 'idle':
    case 'connecting':
    case 'syncing':
      return hasPending ? '行动已保存，连接后将自动确认' : '正在连接房间';
    case 'waiting':
      if (status.cause === 'offline') return '网络已断开，恢复后自动重连';
      if (status.cause === 'hidden') return '应用在后台，返回后自动重连';
      return countdown === null ? '连接断开，正在重连' : `连接断开，${countdown} 秒后重试`;
    case 'closed':
      return getLinkCloseMessage(status.reason);
  }
}

/**
 * Banner for every non-live link status: a sliding bar while connecting or syncing, a retry
 * countdown with 「立即重连」 while waiting, the terminal reason when closed, and 「正在确认提交结果」
 * while live with durable commands pending. Renders nothing when live with nothing pending.
 */
function ConnectionStatusBarComponent({
  status,
  pendingDurableCount,
  onRetryNow,
}: {
  readonly status: LinkStatus;
  /** Durable commands retained until the Worker returns a decision. */
  readonly pendingDurableCount: number;
  /** Reconnect immediately; only meaningful while `status.kind === 'waiting'`. */
  readonly onRetryNow: () => void;
}) {
  const retryAtMs = status.kind === 'waiting' ? status.nextRetryAtMs : null;
  const nowMs = useNowMs(COUNTDOWN_TICK_MS, retryAtMs !== null);
  const countdown = retryAtMs === null ? null : secondsUntil(retryAtMs, nowMs);
  const isLive = status.kind === 'live';
  if (isLive && pendingDurableCount === 0) return null;
  const text = describeConnection(status, pendingDurableCount, countdown);

  if (status.kind === 'waiting') {
    return (
      <div className="connection-bar" role="status" data-testid={TESTIDS.connectionStatusContainer}>
        <span className="connection-bar-text">
          <InkIcon name="alert" />
          {text}
        </span>
        <Button
          variant="secondary"
          size="sm"
          onClick={onRetryNow}
          data-testid={TESTIDS.connectionRetryNowButton}
        >
          立即重连
        </Button>
      </div>
    );
  }
  const isAnimating = status.kind === 'connecting' || status.kind === 'syncing' || isLive;
  return (
    <div
      className="connection-bar"
      data-pending={isAnimating}
      role="status"
      data-testid={isLive ? TESTIDS.connectionPendingContainer : TESTIDS.connectionStatusContainer}
    >
      <span className="connection-bar-text">
        <InkIcon name={isAnimating ? 'time' : 'alert'} />
        {text}
      </span>
      {isAnimating && (
        <div className="connection-bar-progress">
          <IndeterminateProgressBar />
        </div>
      )}
    </div>
  );
}

export const ConnectionStatusBar = memo(ConnectionStatusBarComponent);

/** Reports the host's active bot-seat takeover. */
export function ControlledSeatBanner({ model }: { readonly model: RoomControlledSeatModel }) {
  return (
    <div className="controlled-seat-banner" data-testid={TESTIDS.controlledSeatBanner}>
      <span className="controlled-seat-banner-text">
        <InkIcon name="bot" />
        {` 正在操控 ${model.seat + 1} 号位（${model.displayName}）`}
      </span>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={model.onRelease}
        data-testid={TESTIDS.controlledSeatReleaseButton}
        aria-label="退出机器人接管"
      >
        退出接管
      </Button>
    </div>
  );
}

function seatConfirmationCopy(model: RoomSeatConfirmationModel) {
  const { action } = model;
  const label = SEAT_ACTION_LABELS[action.kind];
  return {
    title: label,
    message:
      action.kind === 'take'
        ? `确定在${action.toSeat + 1}号位入座？`
        : `确定从${action.fromSeat + 1}号位换到${action.toSeat + 1}号位？`,
    confirmText: label,
    submittingText: `${label}中`,
  };
}

/** Confirmation for taking or moving to a seat; cannot be dismissed while submitting. */
export function RoomSeatConfirmModal({
  model: value,
}: {
  /** The pending seat action; null closes the dialog (the last one stays while it exits). */
  readonly model: RoomSeatConfirmationModel | null;
}) {
  const shown = useOverlayContent(value);
  // The seat request is the seat controller's own single-flight (useRoomSeatController); its key
  // group only draws 确定 busy and keeps a second press from starting a second request.
  const keys = useKeyGroup('入座确认');
  if (shown.content === null) return null;
  const model = shown.content;
  const copy = seatConfirmationCopy(model);
  return (
    <KeyGroupProvider group={keys}>
      <DecisionDialog
        logName="SeatConfirmDialog"
        open={shown.open}
        onExitComplete={shown.onExitComplete}
        onClose={model.onCancel}
        // Leaving mid-request would drop its outcome: no way out until it settles.
        heldBy="any"
        title={copy.title}
        titleTestId={TESTIDS.seatConfirmTitle}
        testId={TESTIDS.seatConfirmModal}
        actions={{
          kind: 'keys',
          keys: {
            kind: 'confirm',
            size: 'md',
            // 确定 is busy while the seat request runs; 取消 waits with the dialog (`heldBy`).
            dismiss: {
              label: '取消',
              onPress: model.onCancel,
              'data-testid': TESTIDS.seatConfirmCancel,
            },
            confirm: {
              label: keys.lookOf(SEAT_CONFIRM_KEY).busy ? copy.submittingText : copy.confirmText,
              submit: { key: SEAT_CONFIRM_KEY, label: copy.title, action: model.onConfirm },
              'data-testid': TESTIDS.seatConfirmOk,
            },
          },
        }}
      >
        <p className="seat-confirm-message" data-testid={TESTIDS.seatConfirmMessage}>
          {copy.message}
        </p>
      </DecisionDialog>
    </KeyGroupProvider>
  );
}
