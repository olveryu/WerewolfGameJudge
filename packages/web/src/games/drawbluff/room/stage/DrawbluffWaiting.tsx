/**
 * Drawbluff waiting screens rendered through the shared waiting card: dealing words, a failed
 * deal, spectating the choice, having chosen, having handed in the drawing, and spectating the
 * drawing.
 */

import type { DrawbluffMatchView } from '@game-judge/game-engine/games/drawbluff/public';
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
  | { readonly kind: 'drawn' }
  | { readonly kind: 'spectatingDrawing' };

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
    case 'drawn':
      return {
        tone: 'success',
        icon: <IconCheckmarkCircle />,
        title: '画好了',
        detail: '等其他人画完，就开始猜画',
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

export function DrawbluffWaiting({ state }: { readonly state: DrawbluffWaitingState }) {
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={null}
      maxWidth={DRAWBLUFF_STAGE_MAX_WIDTH}
      inset="wide"
      testId={TESTIDS.drawbluffWaitingFrame}
      footer={null}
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
