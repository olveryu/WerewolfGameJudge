import { CANCEL_KEY, showAlertWithGeneration } from '@/utils/alert';

/**
 * Presents a confirmation whose title is derived from the action label.
 */
export function confirmAction(input: {
  readonly label: string;
  readonly body?: string;
  readonly tone?: 'default' | 'danger';
  readonly confirmText?: string;
  readonly onCancel?: () => void;
  readonly onConfirm: () => void | Promise<void>;
  readonly onShown?: (generation: number | null) => void;
}): void {
  const title = input.label.endsWith('？') ? input.label : `${input.label}？`;
  const actionText = input.confirmText ?? input.label.replace(/？$/, '');
  const { onCancel } = input;
  const generation = showAlertWithGeneration(title, input.body, {
    kind: 'confirm',
    confirm: {
      label: input.tone === 'danger' ? actionText : (input.confirmText ?? '确定'),
      tone: input.tone ?? 'default',
      onPress: input.onConfirm,
    },
    dismiss: onCancel === undefined ? CANCEL_KEY : { ...CANCEL_KEY, onPress: onCancel },
  });
  input.onShown?.(generation);
}
