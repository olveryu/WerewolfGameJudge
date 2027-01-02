import './DrawingWordChoiceButtons.css';

import { Button } from '@/components/Button';
import type { SubmitKey } from '@/components/keyPress';

export function DrawingWordChoiceButtons({
  choices,
  disabled = false,
  chooseKey,
  testId,
}: {
  readonly choices: readonly string[];
  readonly disabled?: boolean;
  readonly chooseKey: (word: string, index: number) => SubmitKey;
  readonly testId?: (index: number) => string;
}) {
  return (
    <div className="drawing-word-hand">
      {choices.map((word, index) => (
        <Button
          key={word}
          disabled={disabled}
          variant="secondary"
          fullWidth
          cell="regular"
          size="lg"
          data-testid={testId?.(index)}
          submit={chooseKey(word, index)}
        >
          <span className="drawing-word-slip">{word}</span>
        </Button>
      ))}
    </div>
  );
}
