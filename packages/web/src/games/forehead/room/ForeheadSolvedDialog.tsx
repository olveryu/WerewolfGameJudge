/**
 * The moment a card is guessed. On the solver's own device it is a celebration they close
 * themselves; on every other device a notice that says who it was and closes itself
 * (`useForeheadSolvedNews`).
 */
import './ForeheadSolvedDialog.css';

import { getForeheadCard } from '@game-judge/game-engine/games/forehead/public';

import { DecisionDialog } from '@/components/DecisionDialog';
import { InkIcon } from '@/components/InkIcon';
import { useOverlayContent } from '@/components/useOverlayContent';
import { ForeheadCardArt, ForeheadPenalty } from '@/games/forehead/components/ForeheadCardArt';
import { TESTIDS } from '@/testids';

import type { ForeheadSolvedAnnouncer, ForeheadSolvedNews } from './hooks/useForeheadSolvedNews';
import { useSettledKey } from './hooks/useSettledKey';

/** The confetti of the solver's own celebration: where each piece flies and how far. */
const CONFETTI = [
  { angle: 8, reach: 104, tone: 'seal' },
  { angle: 38, reach: 132, tone: 'leaf' },
  { angle: 66, reach: 150, tone: 'sun' },
  { angle: 97, reach: 138, tone: 'seal' },
  { angle: 128, reach: 146, tone: 'sky' },
  { angle: 156, reach: 112, tone: 'leaf' },
  { angle: 201, reach: 108, tone: 'sun' },
  { angle: 232, reach: 142, tone: 'seal' },
  { angle: 263, reach: 152, tone: 'leaf' },
  { angle: 291, reach: 140, tone: 'sky' },
  { angle: 322, reach: 128, tone: 'sun' },
  { angle: 349, reach: 96, tone: 'sky' },
] as const;

/** The card over turning rays; a viewer who may not know the card sees a trophy in its place. */
function SolvedHero({ news }: { readonly news: ForeheadSolvedNews }) {
  return (
    <div className="forehead-solved-hero" aria-hidden="true">
      {news.isSelf &&
        CONFETTI.map(({ angle, reach, tone }) => (
          <span
            key={angle}
            className="forehead-solved-piece"
            data-tone={tone}
            style={{ '--piece-angle': angle, '--piece-reach': reach }}
          />
        ))}
      <span className="forehead-solved-card" data-unknown={news.cardId === null || undefined}>
        {news.cardId === null ? (
          <InkIcon name="trophy" />
        ) : (
          <ForeheadCardArt cardId={news.cardId} />
        )}
      </span>
    </div>
  );
}

/** What comes after the guess: who is still guessing, or that the game is over. */
function describeRest({ isSelf, remaining }: ForeheadSolvedNews): string {
  if (remaining === 0) return isSelf ? '大家都猜完了，去看排名吧' : '大家都猜完了，本局结束';
  return isSelf ? `还有 ${remaining} 人在猜，名次等结束揭晓` : `还有 ${remaining} 人在猜，加油`;
}

/** An announcement can open in the middle of a run of taps, and it has to be read. */
const SETTLE_MS = 800;

export function ForeheadSolvedDialog({
  announcer,
}: {
  readonly announcer: ForeheadSolvedAnnouncer;
}) {
  const { content, open, onExitComplete } = useOverlayContent(announcer.news);
  const isSettled = useSettledKey(content?.key ?? null, SETTLE_MS);
  if (content === null) return null;
  const close = () => {
    if (isSettled) announcer.dismiss(content.key);
  };
  const cardName = content.cardId === null ? null : getForeheadCard(content.cardId).name;
  return (
    <DecisionDialog
      open={open}
      onClose={close}
      onExitComplete={onExitComplete}
      logName="ForeheadSolvedDialog"
      testId={TESTIDS.foreheadSolvedDialog}
      contentKey={content.key}
      beforeTitle={<SolvedHero news={content} />}
      title={content.isSelf ? '猜中了！' : `${content.name} 猜中了！`}
      subtitle={
        cardName === null ? undefined : content.isSelf ? `你就是${cardName}` : `身份是${cardName}`
      }
      subtitleTone="lead"
      actions={
        content.isSelf
          ? {
              kind: 'keys',
              keys: {
                size: 'lg',
                kind: 'confirm',
                confirm: {
                  label: content.remaining === 0 ? '看排名' : '继续帮大家回答',
                  onPress: close,
                  'data-testid': TESTIDS.foreheadSolvedClose,
                  'data-armed': isSettled ? 'true' : 'false',
                },
              },
            }
          : { kind: 'auto', reason: '几秒后自己关上，也可以点空白处关掉' }
      }
    >
      <p className="forehead-solved-facts">
        <span className="forehead-solved-cost">
          累计
          <ForeheadPenalty count={content.penalty} />
        </span>
        <span>{describeRest(content)}</span>
      </p>
    </DecisionDialog>
  );
}
