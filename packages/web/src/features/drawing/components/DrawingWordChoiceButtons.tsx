import './DrawingWordChoiceButtons.css';

import { Button } from '@/components/Button';
import type { SubmitKey } from '@/components/keyPress';

export function DrawingWordChoiceButtons({
  choices,
  chooseKey,
  testId,
  slips = false,
}: {
  readonly choices: readonly string[];
  readonly chooseKey: (word: string, index: number) => SubmitKey;
  readonly testId?: (index: number) => string;
  readonly slips?: boolean;
}) {
  return (
    <div className="drawing-word-hand" data-slips={slips || undefined}>
      {choices.map((word, index) => (
        <Button
          key={word}
          variant="secondary"
          fullWidth
          cell={slips ? 'flush' : 'regular'}
          size="lg"
          data-testid={testId?.(index)}
          submit={chooseKey(word, index)}
        >
          {slips ? (
            <span className="drawing-word-ticket">
              <span
                className="drawing-word-number"
                aria-hidden
                data-label={['壹', '贰', '叁'][index] ?? index + 1}
              />
              <span className="drawing-word-slip">{word}</span>
              <span className="drawing-word-pick" aria-hidden data-label="选" />
            </span>
          ) : (
            <span className="drawing-word-slip">{word}</span>
          )}
        </Button>
      ))}
    </div>
  );
}
