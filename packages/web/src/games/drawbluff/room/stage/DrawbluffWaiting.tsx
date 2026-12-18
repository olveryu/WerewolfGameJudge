/**
 * Drawbluff waiting screens rendered through the shared waiting card: dealing words, a failed
 * deal, spectating the choice, having chosen, spectating the drawing, and collecting the drawings
 * once the settle countdown closed drawing (with a retry when this device's upload failed, and
 * the bots whose drawing the host has to make again).
 */

import type { DrawbluffMatchView } from '@game-judge/game-engine/games/drawbluff/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import type { ReactNode } from 'react';

import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomWaitingCard } from '@/features/room/components/RoomWaitingCard';
import { TESTIDS } from '@/testids';
import IconAlertCircleOutline from '~icons/ion/alert-circle-outline';
import IconCheckmarkCircle from '~icons/ion/checkmark-circle';
import IconEyeOutline from '~icons/ion/eye-outline';
import IconHourglassOutline from '~icons/ion/hourglass-outline';

import { DRAWBLUFF_STAGE_MAX_WIDTH } from './drawbluffStageLayout';

type WaitingCard = {
  readonly tone: 'neutral' | 'success' | 'danger';
  readonly icon: ReactNode;
  readonly title: string;
  readonly detail?: string;
  readonly selfStatus?: string;
};

export type DrawbluffWaitingState =
  | { readonly kind: 'dealing' }
  | { readonly kind: 'dealFailed'; readonly reason: NonNullable<DrawbluffMatchView['wordError']> }
  | { readonly kind: 'spectatingChoice' }
  | { readonly kind: 'chosen'; readonly word: string }
  | { readonly kind: 'spectatingDrawing' }
  | { readonly kind: 'collecting' }
  | { readonly kind: 'collectFailed' }
  | { readonly kind: 'botDrawingsLost'; readonly seats: readonly number[] };

function card(state: DrawbluffWaitingState): WaitingCard {
  switch (state.kind) {
    case 'dealing':
      return { tone: 'neutral', icon: <IconHourglassOutline />, title: '正在准备题目' };
    case 'dealFailed':
      return state.reason === 'inventory'
        ? {
            tone: 'danger',
            icon: <IconAlertCircleOutline />,
            title: '题库不足',
            detail: '请联系管理员补充后重新开始。',
          }
        : {
            tone: 'danger',
            icon: <IconAlertCircleOutline />,
            title: '题目准备失败',
            detail: '请联系管理员后重新开始。',
          };
    case 'spectatingChoice':
      return {
        tone: 'neutral',
        icon: <IconEyeOutline />,
        title: '大家正在选题目',
        detail: '选完后同时开画',
      };
    case 'chosen':
      return {
        tone: 'success',
        icon: <IconCheckmarkCircle />,
        title: '题目选好了',
        detail: '等其他人选完就开画',
        selfStatus: state.word,
      };
    case 'collecting':
      return {
        tone: 'success',
        icon: <IconCheckmarkCircle />,
        title: '交画中',
        detail: '画作收齐后就开始猜画',
      };
    case 'collectFailed':
      return {
        tone: 'danger',
        icon: <IconAlertCircleOutline />,
        title: '画作上传失败',
        detail: '请检查网络后重新上传',
      };
    case 'botDrawingsLost':
      return {
        tone: 'danger',
        icon: <IconAlertCircleOutline />,
        title: '机器人的画没有保存下来',
        detail: `请接管${state.seats.map(formatSeat).join('、')}重新画`,
      };
    case 'spectatingDrawing':
      return {
        tone: 'neutral',
        icon: <IconEyeOutline />,
        title: '大家正在作画',
        detail: '画完后开始猜画',
      };
  }
}

export function DrawbluffWaiting({
  state,
  footer = null,
}: {
  readonly state: DrawbluffWaitingState;
  /** The waiting screen's one key, if any (the collection's retry). */
  readonly footer?: ReactNode;
}) {
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={null}
      maxWidth={DRAWBLUFF_STAGE_MAX_WIDTH}
      inset="wide"
      testId={TESTIDS.drawbluffWaitingFrame}
      footer={footer}
    >
      <RoomWaitingCard
        variant="card"
        {...card(state)}
        keepOnline={false}
        testId={TESTIDS.drawbluffWaitingCard}
      />
    </RoomTaskFrame>
  );
}
