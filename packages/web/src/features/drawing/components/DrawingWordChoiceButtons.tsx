import { Button } from '@/components/Button';
import type { SubmitKey } from '@/components/keyPress';

export function DrawingWordChoiceButtons({
  choices,
  chooseKey,
  testId,
}: {
  readonly choices: readonly string[];
  readonly chooseKey: (word: string, index: number) => SubmitKey;
  readonly testId?: (index: number) => string;
}) {
  return choices.map((word, index) => (
    <Button
      key={word}
      variant="soft"
      size="lg"
      data-testid={testId?.(index)}
      submit={chooseKey(word, index)}
    >
      {word}
    </Button>
  ));
}
