import { CANCEL_KEY, showAlert } from '@/utils/alert';

/**
 * Presents a confirmation whose title is derived from the action label.
 */
export function confirmAction(input: {
  readonly label: string;
  readonly body?: string;
  readonly tone?: 'default' | 'danger';
  readonly confirmText?: string;
  readonly onConfirm: () => void | Promise<void>;
}): void {
  const title = input.label.endsWith('？') ? input.label : `${input.label}？`;
  const actionText = input.confirmText ?? input.label.replace(/？$/, '');
  showAlert(title, input.body, {
    kind: 'confirm',
    danger: input.tone === 'danger',
    confirm: {
      label: input.tone === 'danger' ? actionText : (input.confirmText ?? '确定'),
      onPress: input.onConfirm,
    },
    dismiss: CANCEL_KEY,
  });
}
