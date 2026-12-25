import type { ActionDrawing } from '@/components/ActionArt';
import type { ReadingFacts } from '@/components/ReadingRows';
import { CANCEL_KEY, showAlertWithGeneration } from '@/utils/alert';

/**
 * Presents a confirmation whose title is derived from the action label.
 */
export function confirmAction(input: {
  readonly label: string;
  readonly body?: string;
  readonly facts?: ReadingFacts;
  readonly drawing?: ActionDrawing;
  readonly tone?: 'default' | 'danger';
  readonly confirmText?: string;
  readonly onConfirm: () => void;
  readonly onShown?: (generation: number | null) => void;
}): void {
  const title = input.label.endsWith('？') ? input.label : `${input.label}？`;
  const actionText = input.confirmText ?? input.label.replace(/？$/, '');
  const generation = showAlertWithGeneration(
    title,
    input.body,
    {
      kind: 'confirm',
      danger: input.tone === 'danger',
      confirm: {
        label: input.tone === 'danger' ? actionText : (input.confirmText ?? '确定'),
        onPress: input.onConfirm,
      },
      dismiss: CANCEL_KEY,
    },
    input.facts,
    input.drawing,
  );
  input.onShown?.(generation);
}
