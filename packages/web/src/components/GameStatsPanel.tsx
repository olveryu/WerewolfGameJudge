import './GameStatsPanel.css';

import { type ReactNode, useEffect } from 'react';

import cup from '@/assets/journal/cup.svg';
import egg from '@/assets/journal/egg.webp';
import flower from '@/assets/journal/floret.webp';
import tomato from '@/assets/journal/tomato.webp';

import { InkIcon, type InkIconName } from './InkIcon';
import { InkWash } from './InkWash';
import { PlacedHeading, SectionHeading } from './SectionHeading';
import { Spinner } from './Spinner';

export interface GameStatsPanelProps {
  readonly gamesPlayed: number | undefined;
  readonly onGamesPlayedChange?: (gamesPlayed: number | null) => void;
  readonly isLoading: boolean;
  readonly isError: boolean;
  readonly isSyncing?: boolean;
  readonly loadingLabel: string;
  readonly errorLabel: string;
  readonly emptyTitle: string;
  readonly emptyDescription: string;
  readonly children: ReactNode;
}

/** Use an illustration only for the game's headline result, not every metric. */
export function GameStatsRow({
  label,
  value,
  illustration,
}: {
  readonly label: string;
  readonly value: string;
  readonly illustration?: ReactNode;
}) {
  return (
    <div className="game-stats-row" data-headline={illustration !== undefined || undefined}>
      {illustration !== undefined && <div className="game-stats-art">{illustration}</div>}
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

/** The caller owns the win rate's denominator and rounding. */
export function GameStatsWinRate({
  value,
  illustration = <InkWash src={cup} />,
}: {
  readonly value: string;
  readonly illustration?: ReactNode;
}) {
  return <GameStatsRow label="胜率" value={value} illustration={illustration} />;
}

/** A titled section of a stats panel: `heading` is its visible title and its structure. */
export function GameStatsSection({
  heading,
  children,
}: {
  readonly heading: string;
  readonly children: ReactNode;
}) {
  return (
    <section className="game-stats-section">
      <SectionHeading tier="subgroup">{heading}</SectionHeading>
      {children}
    </section>
  );
}

export function GameStatsGroup({
  children,
  icon,
}: {
  readonly children: ReactNode;
  readonly icon?: InkIconName;
}) {
  return (
    <div className="game-stats-group ink-card">
      {icon && <InkIcon name={icon} className="game-stats-mark" />}
      {children}
    </div>
  );
}

export function GameStatsNote({ children }: { readonly children: ReactNode }) {
  return <p className="game-stats-note ink-aside">{children}</p>;
}

const reactionArt = { flower, egg, tomato };

/** The same painted gift accompanies its count in statistics and in the final ranking. */
export function GameStatsReactionIcon({ kind }: { readonly kind: keyof typeof reactionArt }) {
  return <InkWash src={reactionArt[kind]} className="game-stats-gift" />;
}

export function GameStatsReactionTotals({
  flowers,
  eggs,
  tomatoes,
}: {
  readonly flowers: number;
  readonly eggs: number;
  readonly tomatoes: number;
}) {
  const entries = [
    { kind: 'flower', label: '鲜花', count: flowers },
    { kind: 'egg', label: '鸡蛋', count: eggs },
    { kind: 'tomato', label: '番茄', count: tomatoes },
  ] as const;
  return (
    <GameStatsSection heading="累计收到">
      <div className="game-stats-reactions">
        {entries.map(({ kind, label, count }) => (
          <div className="game-stats-reaction" data-reaction={kind} key={kind}>
            <GameStatsReactionIcon kind={kind} />
            <span>{label}</span>
            <strong>{count}</strong>
          </div>
        ))}
      </div>
    </GameStatsSection>
  );
}

export function GameStatsBar({
  label,
  value,
  numerator,
  denominator,
  winRateLabel,
  tone = 'default',
}: {
  readonly label: string;
  readonly value: string;
  readonly numerator: number;
  readonly denominator: number;
  /** Named faction win rates are shown as whole percentages rather than distribution shares. */
  readonly winRateLabel?: string;
  readonly tone?: 'default' | 'good' | 'evil' | 'special';
}) {
  const precision = winRateLabel === undefined ? 10 : 1;
  const percent =
    denominator > 0 ? Math.round((numerator / denominator) * (100 * precision)) / precision : 0;
  const percentLabel =
    denominator > 0 ? `${Number.isInteger(percent) ? percent : percent.toFixed(1)}%` : '—';

  return (
    <div className="game-stats-bar-row" data-tone={tone}>
      <span className="game-stats-bar-label">{label}</span>
      <span className="game-stats-bar-track" aria-hidden="true">
        <span className="game-stats-bar-fill" style={{ width: `${percent}%` }} />
      </span>
      <span className="game-stats-bar-value">{value}</span>
      <span className="game-stats-bar-share">
        {winRateLabel && <span className="game-stats-rate-label">{winRateLabel}</span>}
        <span>{percentLabel}</span>
      </span>
    </div>
  );
}

export function GameStatsPanel({
  gamesPlayed,
  onGamesPlayedChange,
  isLoading,
  isError,
  isSyncing = false,
  loadingLabel,
  errorLabel,
  emptyTitle,
  emptyDescription,
  children,
}: GameStatsPanelProps) {
  const showSyncingInsteadOfEmpty = isSyncing && gamesPlayed === 0;
  useEffect(() => {
    onGamesPlayedChange?.(
      isLoading || isError || showSyncingInsteadOfEmpty ? null : (gamesPlayed ?? 0),
    );
  }, [gamesPlayed, isError, isLoading, onGamesPlayedChange, showSyncingInsteadOfEmpty]);

  return (
    <div className="game-stats-panel" data-state={isLoading ? 'pending' : 'ready'}>
      {isLoading ? (
        <Spinner label={loadingLabel} />
      ) : isError ? (
        <p className="game-stats-error" role="alert">
          {errorLabel}
        </p>
      ) : gamesPlayed === 0 ? (
        <div className="game-stats-empty" role={showSyncingInsteadOfEmpty ? 'status' : undefined}>
          {!showSyncingInsteadOfEmpty && <InkIcon name="stats" className="ink-empty-mark" />}
          <PlacedHeading className="game-stats-empty-title">
            {showSyncingInsteadOfEmpty ? '战绩同步中' : emptyTitle}
          </PlacedHeading>
          <p>
            {showSyncingInsteadOfEmpty ? '刚结束的这一局写入后，会显示在这里。' : emptyDescription}
          </p>
        </div>
      ) : (
        <>
          {isSyncing && <GameStatsNote>战绩同步中</GameStatsNote>}
          {children}
        </>
      )}
    </div>
  );
}
