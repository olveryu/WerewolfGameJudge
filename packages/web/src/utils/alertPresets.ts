/**
 * The app's two error outlets and the common alert shapes built on `showAlert`.
 *
 * An error the user can carry on past is a toast (`showErrorToast`): the screen stays as it was and
 * the action can be retried in place. An error the user must act on before going on is an alert
 * whose one key is that action (`showActionAlert`: 返回房间, 重新进入, 返回大厅).
 */
import { toast } from '@/components/AppToaster';

import { CANCEL_BUTTON, DISMISS_BUTTON, showAlert, showAlertWithGeneration } from './alert';

/** Error toast titled `title`, with `message` (default 请稍后重试) under it. */
export function showErrorToast(title: string, message?: string): void {
  toast.error(title, { description: message ?? '请稍后重试' });
}

/** The one action a blocking error asks for, shown as the alert's only key. */
export interface ErrorAlertAction {
  readonly text: string;
  readonly onPress: () => void;
}

/** Error alert whose only key performs the action the message asks for. */
export function showActionAlert(title: string, message: string, action: ErrorAlertAction): void {
  showAlert(title, message, [{ text: action.text, onPress: action.onPress }]);
}

/** A single 知道了 button, optionally running `onDismiss` when pressed. */
export function showDismissAlert(
  title: string,
  message: string,
  onDismiss?: () => void | Promise<void>,
  onShown?: (generation: number | null) => void,
): void {
  const generation = showAlertWithGeneration(title, message, [
    onDismiss === undefined ? DISMISS_BUTTON : { ...DISMISS_BUTTON, onPress: onDismiss },
  ]);
  onShown?.(generation);
}

/** 取消 plus a confirm button (确定 unless `confirmText` is given). */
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
  const generation = showAlertWithGeneration(title, message, [
    { ...CANCEL_BUTTON, onPress: options?.onCancel },
    { text: options?.confirmText ?? '确定', onPress: onConfirm },
  ]);
  options?.onShown?.(generation);
}

/** 取消 plus a destructive action button. */
export function showDestructiveAlert(
  title: string,
  message: string,
  actionText: string,
  onConfirm: () => void | Promise<void>,
): void {
  showAlert(title, message, [
    CANCEL_BUTTON,
    { text: actionText, style: 'destructive', onPress: onConfirm },
  ]);
}
