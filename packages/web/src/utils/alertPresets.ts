/**
 * The app's error and notice outlets and the common alert shapes built on `showAlert`.
 *
 * An error the user can carry on past is a toast (`showErrorToast`): the screen stays as it was and
 * the action can be retried in place. An action the app turned down by its rules, with nothing
 * broken (locked, unavailable, invalid input), is a notice toast (`showNoticeToast`). An error the
 * user must act on before going on is an alert whose one key is that action (`showActionAlert`:
 * 返回房间, 重新进入, 返回首页).
 */
import { toast } from '@/components/AppToaster';

import { ACKNOWLEDGE_KEYS, CANCEL_KEY, showAlert, showAlertWithGeneration } from './alert';

/** Error toast titled `title`, with `message` (default 请稍后重试) under it. */
export function showErrorToast(title: string, message?: string): void {
  toast.error(title, { description: message ?? '请稍后重试' });
}

/** Neutral notice toast: `title`, with the reason `message` under it. */
export function showNoticeToast(title: string, message: string): void {
  toast.notice(title, { description: message });
}

/** The one action a blocking error asks for, shown as the alert's only key. */
export interface ErrorAlertAction {
  readonly text: string;
  readonly onPress: () => void;
}

/** Error alert whose only key performs the action the message asks for. */
export function showActionAlert(title: string, message: string, action: ErrorAlertAction): void {
  showAlert(title, message, {
    kind: 'confirm',
    confirm: { label: action.text, tone: 'default', onPress: action.onPress },
  });
}

/** A single 知道了 key, optionally running `onDismiss` when pressed. */
export function showDismissAlert(
  title: string,
  message: string,
  onDismiss?: () => void | Promise<void>,
  onShown?: (generation: number | null) => void,
): void {
  const generation = showAlertWithGeneration(
    title,
    message,
    onDismiss === undefined
      ? ACKNOWLEDGE_KEYS
      : { kind: 'confirm', confirm: { label: '知道了', tone: 'default', onPress: onDismiss } },
  );
  onShown?.(generation);
}

/** 取消 plus a confirm key (确定 unless `confirmText` is given). */
export function showConfirmAlert(
  title: string,
  message: string,
  onConfirm: () => void | Promise<void>,
  options?: {
    onCancel?: () => void;
    confirmText?: string;
    onShown?: (generation: number | null) => void;
  },
): void {
  const onCancel = options?.onCancel;
  const generation = showAlertWithGeneration(title, message, {
    kind: 'confirm',
    confirm: { label: options?.confirmText ?? '确定', tone: 'default', onPress: onConfirm },
    dismiss: onCancel === undefined ? CANCEL_KEY : { ...CANCEL_KEY, onPress: onCancel },
  });
  options?.onShown?.(generation);
}

/** 取消 plus a destructive action key. */
export function showDestructiveAlert(
  title: string,
  message: string,
  actionText: string,
  onConfirm: () => void | Promise<void>,
): void {
  showAlert(title, message, {
    kind: 'confirm',
    confirm: { label: actionText, tone: 'danger', onPress: onConfirm },
    dismiss: CANCEL_KEY,
  });
}
