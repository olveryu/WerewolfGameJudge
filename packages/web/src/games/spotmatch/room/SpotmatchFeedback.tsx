/**
 * The board's live feedback (idle, a match, a wrong pick, a notice): in the stage HUD's context
 * slot when the room renders the HUD, otherwise in its own panel. The board and the UI gallery's
 * stage-HUD page both render it.
 */
import { SPOTMATCH_SUCCESS_PAUSE_MS } from '@game-judge/game-engine/games/spotmatch/public';
import type { Ref } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { WholeTermsText } from '@/components/WholeTermsText';
import type { RoomStageHudRenderer } from '@/features/room/components/RoomStageHud';
import { RoomStagePanel } from '@/features/room/components/RoomStagePanel';

export interface SpotmatchBoardFeedback {
  readonly kind: 'idle' | 'success' | 'wrong' | 'notice';
  readonly title: string | { readonly playerName: string };
  readonly detail: string;
  readonly until: number;
}

export function SpotmatchFeedbackPanel({
  feedback,
  hud,
  progress,
}: {
  readonly feedback: SpotmatchBoardFeedback;
  readonly hud: RoomStageHudRenderer | undefined;
  /** The success pause's progress bar, animated by the card flight. */
  readonly progress?: Ref<HTMLSpanElement>;
}) {
  const tone =
    feedback.kind === 'success' ? 'success' : feedback.kind === 'wrong' ? 'danger' : 'neutral';
  const content = (
    <div className="spotmatch-feedback" key={`${feedback.kind}:${feedback.until}`}>
      <ActionArt
        className="spotmatch-feedback-icon"
        name={
          feedback.kind === 'success'
            ? 'check'
            : feedback.kind === 'wrong'
              ? 'ban'
              : feedback.kind === 'notice'
                ? 'book'
                : 'target'
        }
      />
      <div className="spotmatch-feedback-copy" role="status" aria-live="polite" aria-atomic="true">
        <strong>
          {typeof feedback.title === 'string' ? (
            feedback.title
          ) : (
            <>
              {feedback.title.playerName} <WholeTermsText text={['出牌成功']} />
            </>
          )}
        </strong>
        <span className={hud ? 'visually-hidden' : undefined}>{feedback.detail}</span>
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
    <div className="spotmatch-feedback-panel" data-inline={hud !== undefined || undefined}>
      {hud ? hud(content, tone) : <RoomStagePanel tone={tone}>{content}</RoomStagePanel>}
    </div>
  );
}
