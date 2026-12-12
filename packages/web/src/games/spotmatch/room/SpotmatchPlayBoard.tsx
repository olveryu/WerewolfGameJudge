import {
  SPOTMATCH_SUCCESS_PAUSE_MS,
  type SpotmatchCard,
} from '@game-judge/game-engine/games/spotmatch/public';
import { type ReactNode, useMemo } from 'react';

import { useKeyPressAttributes } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import type { RoomStageHudRenderer } from '@/features/room/components/RoomStageHud';
import { RoomStagePanel } from '@/features/room/components/RoomStagePanel';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';
import { TESTIDS } from '@/testids';

import { SPOTMATCH_SYMBOLS, spotmatchSymbolLayout } from '../model/symbols';
import { useSpotmatchCardFlight } from './hooks/useSpotmatchCardFlight';

interface SpotmatchBoardFeedback {
  readonly kind: 'idle' | 'success' | 'wrong' | 'notice';
  readonly title: string;
  readonly detail: string;
  readonly until: number;
}

interface SpotmatchPlayBoardProps {
  readonly hud?: RoomStageHudRenderer;
  readonly central: SpotmatchCard;
  readonly top: SpotmatchCard | null;
  readonly playedCard: SpotmatchCard | null;
  readonly isOwnSuccess: boolean;
  readonly feedback: SpotmatchBoardFeedback;
  /** A symbol's key, bound to the claim command it submits (commandSubmitKey). */
  readonly symbolKey: (symbolId: number) => SubmitKey;
  readonly disabled: boolean;
  readonly wrongSymbol: number | null;
  readonly matchedSymbol: number | null;
}

/** Presentational board: animation follows the server pause, never delays the next legal claim. */
export function SpotmatchPlayBoard(props: SpotmatchPlayBoardProps) {
  const { central, top, playedCard, isOwnSuccess, feedback } = props;
  const reducedMotion = usePrefersReducedMotion();
  const until = feedback.kind === 'success' ? feedback.until : 0;
  const tone =
    feedback.kind === 'success' ? 'success' : feedback.kind === 'wrong' ? 'danger' : 'neutral';
  const { stage, centralPosition, ownPosition, flight, progress, stamp } = useSpotmatchCardFlight(
    until,
    isOwnSuccess,
    reducedMotion,
  );
  const feedbackContent = (
    <div className="spotmatch-feedback" key={`${feedback.kind}:${feedback.until}`}>
      <svg
        className="spotmatch-feedback-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <path
          d={
            feedback.kind === 'success'
              ? 'm6 12 4 4 8-8'
              : feedback.kind === 'wrong'
                ? 'm8 8 8 8m0-8-8 8'
                : 'M8 12h8m-4-4v8'
          }
        />
      </svg>
      <div className="spotmatch-feedback-copy" role="status" aria-live="polite" aria-atomic="true">
        <strong>{feedback.title}</strong>
        <span className={props.hud ? 'visually-hidden' : undefined}>{feedback.detail}</span>
      </div>
      {feedback.kind === 'success' && (
        <span className="spotmatch-pause-label" aria-hidden="true">
          {SPOTMATCH_SUCCESS_PAUSE_MS / 1000} 秒
        </span>
      )}
      {feedback.kind === 'success' && (
        <span className="spotmatch-pause-progress" ref={progress} aria-hidden="true" />
      )}
    </div>
  );
  return (
    <div
      ref={stage}
      className="spotmatch-stage"
      role="group"
      aria-label="一眼成对牌桌"
      data-feedback={feedback.kind}
    >
      <div className="spotmatch-feedback-panel" data-inline={props.hud !== undefined || undefined}>
        {props.hud ? (
          props.hud(feedbackContent, tone)
        ) : (
          <RoomStagePanel tone={tone}>{feedbackContent}</RoomStagePanel>
        )}
      </div>
      <h2 className="spotmatch-card-heading">桌面公共牌</h2>
      <div className="spotmatch-card-position" ref={centralPosition}>
        <SymbolCard
          card={central}
          kind="central"
          symbolKey={top === null ? null : props.symbolKey}
          disabled={props.disabled}
          wrongSymbol={props.wrongSymbol}
          matchedSymbol={props.matchedSymbol}
        />
        {playedCard !== null && (
          <span className="spotmatch-play-stamp" ref={stamp} aria-hidden="true">
            出牌成功
          </span>
        )}
      </div>
      <h2 className="spotmatch-card-heading">你的手牌</h2>
      <div className="spotmatch-card-position" ref={ownPosition}>
        {top === null ? (
          isOwnSuccess ? (
            <div className="spotmatch-card spotmatch-empty-card">手牌已出完</div>
          ) : (
            <p>你没有本局手牌</p>
          )
        ) : (
          <SymbolCard
            card={top}
            kind="own"
            symbolKey={props.symbolKey}
            disabled={props.disabled}
            wrongSymbol={props.wrongSymbol}
            matchedSymbol={null}
          />
        )}
      </div>
      {playedCard !== null && !reducedMotion && (
        <div className="spotmatch-played-card" ref={flight} aria-hidden="true">
          <SymbolCard
            card={playedCard}
            kind="effect"
            symbolKey={null}
            disabled
            wrongSymbol={null}
            matchedSymbol={props.matchedSymbol}
          />
        </div>
      )}
    </div>
  );
}

function SymbolCard({
  card,
  symbolKey,
  disabled,
  kind,
  wrongSymbol,
  matchedSymbol,
}: {
  readonly card: SpotmatchCard;
  readonly symbolKey: ((symbolId: number) => SubmitKey) | null;
  readonly disabled: boolean;
  readonly kind: 'central' | 'own' | 'effect';
  readonly wrongSymbol: number | null;
  readonly matchedSymbol: number | null;
}) {
  const layouts = useMemo(() => spotmatchSymbolLayout(card.layoutSeed), [card.layoutSeed]);
  return (
    <div
      className="spotmatch-card"
      role="group"
      aria-label={kind === 'central' ? '桌面公共牌' : kind === 'own' ? '你的手牌' : undefined}
      data-testid={
        kind === 'central'
          ? TESTIDS.spotmatchCentralCard
          : kind === 'own'
            ? TESTIDS.spotmatchOwnCard
            : undefined
      }
      data-instance-id={card.instanceId}
    >
      {card.symbols
        .map((symbolId, index) => ({
          symbolId,
          layout: layouts[index],
        }))
        .map(({ symbolId, layout }) => {
          if (layout === undefined) throw new Error('Missing Spotmatch symbol layout');
          return { symbolId, layout };
        })
        .sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x)
        .map(({ symbolId, layout }) => {
          const symbol = SPOTMATCH_SYMBOLS[symbolId];
          if (symbol === undefined) throw new Error('Unknown Spotmatch symbol');
          const art = (
            <img
              src={symbol.url}
              alt={symbolKey === null ? symbol.name : ''}
              style={{ width: `${layout.scale}%`, transform: `rotate(${layout.rotation}deg)` }}
              draggable={false}
            />
          );
          const style = {
            left: `${layout.x}%`,
            top: `${layout.y}%`,
          };
          const wrong = wrongSymbol === symbolId;
          const matched = matchedSymbol === symbolId;
          if (symbolKey === null) {
            return (
              <span
                key={symbolId}
                className={`spotmatch-symbol${wrong ? ' spotmatch-symbol--wrong' : ''}${matched ? ' spotmatch-symbol--matched' : ''}`}
                style={style}
                data-symbol-id={symbolId}
              >
                {art}
              </span>
            );
          }
          return (
            <SpotmatchSymbolKey
              key={symbolId}
              submit={symbolKey(symbolId)}
              symbolId={symbolId}
              name={symbol.name}
              wrong={wrong}
              matched={matched}
              position={style}
              disabled={disabled}
            >
              {art}
            </SpotmatchSymbolKey>
          );
        })}
    </div>
  );
}

/** A symbol on a card the viewer can claim: a submit key over the symbol's art. */
function SpotmatchSymbolKey({
  submit,
  symbolId,
  name,
  wrong,
  matched,
  position,
  disabled,
  children,
}: {
  readonly submit: SubmitKey;
  readonly symbolId: number;
  readonly name: string;
  readonly wrong: boolean;
  readonly matched: boolean;
  /** Where the symbol sits on its card, in percent of the card (the layout's left/top). */
  readonly position: { readonly left: string; readonly top: string };
  readonly disabled: boolean;
  readonly children: ReactNode;
}) {
  const press = useKeyPressAttributes({
    submit,
    look: undefined,
    onClick: undefined,
    viaForm: false,
    disabled,
    ariaBusy: undefined,
    ariaDisabled: undefined,
  });
  return (
    <button
      type="button"
      className={`spotmatch-symbol${wrong ? ' spotmatch-symbol--wrong' : ''}${matched ? ' spotmatch-symbol--matched' : ''}`}
      data-press
      style={position}
      data-testid={TESTIDS.spotmatchSymbol(symbolId)}
      aria-label={name}
      data-symbol-id={symbolId}
      disabled={press.disabled}
      aria-busy={press.ariaBusy}
      aria-disabled={press.ariaDisabled}
      onClick={press.onClick}
    >
      {children}
    </button>
  );
}
