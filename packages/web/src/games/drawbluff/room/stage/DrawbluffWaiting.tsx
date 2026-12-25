/**
 * Drawbluff waiting screens rendered through the shared waiting card: dealing words, a failed
 * deal, spectating the choice, having chosen, having handed in the drawing, and spectating the
 * drawing.
 */

import type { DrawbluffMatchView } from '@game-judge/game-engine/games/drawbluff/public';
import type { ReactNode } from 'react';

import landscape from '@/assets/game-art/drawbluff.webp';
import book from '@/assets/journal/book.webp';
import paint from '@/assets/journal/paint.webp';
import quill from '@/assets/journal/quill.webp';
import { ActionArt } from '@/components/ActionArt';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomWaitingCard } from '@/features/room/components/RoomWaitingCard';
import { TESTIDS } from '@/testids';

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
      return { tone: 'neutral', icon: <ActionArt name="sand" />, title: '正在准备题目' };
    case 'dealFailed':
      return state.reason === 'inventory'
        ? {
            tone: 'danger',
            icon: <InkIcon name="alert" />,
            title: '题库不足',
            detail: '请联系管理员补充后重新开始。',
          }
        : {
            tone: 'danger',
            icon: <InkIcon name="alert" />,
            title: '题目准备失败',
            detail: '请联系管理员后重新开始。',
          };
    case 'spectatingChoice':
      return {
        tone: 'neutral',
        icon: <ActionArt name="eye" />,
        title: '大家正在选题目',
        detail: '选完后同时开画',
      };
    case 'chosen':
      return {
        tone: 'success',
        icon: <ActionArt name="paint" />,
        title: '题目选好了',
        detail: '等其他人选完就开画',
        selfStatus: state.word,
      };
    case 'drawn':
      return {
        tone: 'success',
        icon: <ActionArt name="paint" />,
        title: '画好了',
        detail: '等其他人画完，就开始猜画',
      };
    case 'spectatingDrawing':
      return {
        tone: 'neutral',
        icon: <ActionArt name="eye" />,
        title: '大家正在作画',
        detail: '画完后开始猜画',
      };
  }
}

function WaitingArtwork({ state }: { readonly state: DrawbluffWaitingState }) {
  const drawing = state.kind === 'drawn' || state.kind === 'spectatingDrawing';
  const failed = state.kind === 'dealFailed';
  return (
    <div className="drawbluff-still" aria-hidden data-failed={failed}>
      <InkWash src={landscape} className="drawbluff-landscape" />
      <div className="drawbluff-fan">
        {drawing ? (
          <InkWash src={paint} className="drawbluff-paints" />
        ) : (
          ['一', '二', '三'].map((label) => <span key={label}>{label}</span>)
        )}
      </div>
      <InkWash src={failed || state.kind === 'dealing' ? book : quill} className="drawbluff-prop" />
    </div>
  );
}

export function DrawbluffWaiting({
  state,
  footer = null,
}: {
  readonly state: DrawbluffWaitingState;
  readonly footer?: ReactNode;
}) {
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={null}
      inset="wide"
      testId={TESTIDS.drawbluffWaitingFrame}
      footer={footer}
    >
      <RoomWaitingCard
        variant="card"
        artwork={<WaitingArtwork state={state} />}
        {...card(state)}
        keepOnline={false}
        testId={TESTIDS.drawbluffWaitingCard}
      />
    </RoomTaskFrame>
  );
}
