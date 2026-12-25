import './StepCardPicker.css';

import { defineCopy } from '@game-judge/game-engine/platform/steps';

import { ActionArt } from '@/components/ActionArt';
import { SheetTitle } from '@/components/BottomSheet';
import { InkIcon } from '@/components/InkIcon';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { RolePortrait } from '@/components/RolePortrait';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import type { StepCardPickerModel } from './useStepInteraction';

const COPY = defineCopy({ unavailable: '暂不可选', cancel: '取消', confirm: '确认' });

/**
 * Displays generic step card options without depending on a particular game or role. Always
 * rendered: the sheet is open while the step has a picker and leaves showing the cards it showed.
 */
export function StepCardPicker({ model }: { readonly model: StepCardPickerModel | null }) {
  const shown = useOverlayContent(model);
  if (shown.content === null) return null;
  const { title, portrait, hint, cards, selectedIndex, onSelect, onClose, isBlocked, confirm } =
    shown.content;
  return (
    <PickerSheet
      open={shown.open}
      title={title}
      onClose={onClose}
      onExitComplete={shown.onExitComplete}
      testId={TESTIDS.stepCardPicker}
      confirm={{
        label: confirm?.label ?? COPY.confirm,
        note: confirm?.note,
        // Disabled until a card is picked (no card, no work to run), and while narration plays or a
        // durable command awaits the server.
        disabled: confirm === null || isBlocked,
        press:
          confirm === null
            ? {
                onPress: () => {
                  throw new Error('[FAIL-FAST] card picker confirmed with no card');
                },
              }
            : { submit: confirm.submit },
        testId: TESTIDS.stepCardConfirm,
        secondary: { label: COPY.cancel, onClick: onClose },
      }}
    >
      <div className="step-card-picker">
        {/* A size smaller than the zone's: stacked above the title, it must not outweigh it. */}
        <div className="step-card-picker-head">
          <RolePortrait image={portrait} size="md" />
          <SheetTitle className="step-card-picker-title">
            <ActionArt name="cards" />
            {title}
          </SheetTitle>
        </div>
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
                aria-pressed={selectedIndex === card.index}
                aria-describedby={isUnavailable ? reasonId : undefined}
                data-testid={TESTIDS.stepCardOption(card.index)}
                onClick={() => {
                  if (card.unavailableReason !== null) {
                    showNoticeToast(COPY.unavailable, card.unavailableReason);
                    return;
                  }
                  onSelect(card.index);
                }}
              >
                <span className="step-card-picker-option">
                  {card.portrait && (
                    <span className="step-card-picker-art">
                      <RolePortrait image={card.portrait} size="fill" />
                    </span>
                  )}
                  <span className="step-card-picker-label">
                    {card.label}
                    {selectedIndex === card.index && <InkIcon name="check" />}
                  </span>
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
      </div>
    </PickerSheet>
  );
}
