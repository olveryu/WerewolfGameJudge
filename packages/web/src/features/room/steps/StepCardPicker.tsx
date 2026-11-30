import './StepCardPicker.css';

import { defineCopy } from '@game-judge/game-engine/platform/steps';

import { Button } from '@/components/Button';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';
import { showDismissAlert } from '@/utils/alertPresets';

import type { StepCardPickerModel } from './useStepInteraction';

const COPY = defineCopy({ unavailable: '暂不可选', cancel: '取消' });

/**
 * Displays generic step card options without depending on a particular game or role. Always
 * rendered: the sheet is open while the step has a picker and leaves showing the cards it showed.
 */
export function StepCardPicker({ model }: { readonly model: StepCardPickerModel | null }) {
  const shown = useOverlayContent(model);
  if (shown.content === null) return null;
  const { title, hint, cards, onPick, onClose, onAlertShown } = shown.content;
  return (
    <PickerSheet
      open={shown.open}
      title={title}
      onClose={onClose}
      onExitComplete={shown.onExitComplete}
      testId={TESTIDS.stepCardPicker}
    >
      <div className="step-card-picker">
        <h2 className="step-card-picker-title">{title}</h2>
        {hint !== null && <p className="step-card-picker-hint">{hint}</p>}
        <div className="step-card-picker-options" role="group" aria-label={title}>
          {cards.map((card) => {
            const reasonId = `step-card-option-reason-${card.index}`;
            const isUnavailable = card.unavailableReason !== null;
            return (
              <Pressable
                pressFeedback="face"
                key={card.index}
                fullWidth
                aria-disabled={isUnavailable}
                aria-describedby={isUnavailable ? reasonId : undefined}
                data-testid={TESTIDS.stepCardOption(card.index)}
                onClick={() => {
                  if (card.unavailableReason !== null) {
                    showDismissAlert(
                      COPY.unavailable,
                      card.unavailableReason,
                      undefined,
                      onAlertShown,
                    );
                    return;
                  }
                  onPick(card.index);
                }}
              >
                <span className="step-card-picker-option">
                  <span className="step-card-picker-label">{card.label}</span>
                  {card.unavailableReason !== null && (
                    <span id={reasonId} className="step-card-picker-reason">
                      {card.unavailableReason}
                    </span>
                  )}
                </span>
              </Pressable>
            );
          })}
        </div>
        <Button variant="ghost" onClick={onClose}>
          {COPY.cancel}
        </Button>
      </div>
    </PickerSheet>
  );
}
