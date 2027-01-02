import './SubmissionControls.css';

import type { ReactElement } from 'react';

import { Button } from '@/components/Button';
import type { SubmitKey } from '@/components/keyPress';

type SubmissionControlsProps = {
  readonly remainingSeconds: number | null;
  readonly busy: boolean;
  readonly finalizing?: boolean;
  readonly local?: boolean;
  readonly inlineField?: ReactElement | null;
  readonly formAction?: { readonly label: string; readonly name: string };
  readonly disabled?: boolean;
  readonly submitTestId?: string;
  readonly editTestId?: string;
} & (
  | { readonly editing: true; readonly submitKey: SubmitKey; readonly editKey?: SubmitKey }
  | { readonly editing: false; readonly submitKey?: SubmitKey; readonly editKey: SubmitKey }
);

/** A pinned action with an optional inline field, or the action to resume editing. */
export function SubmissionControls({
  remainingSeconds,
  editing,
  busy,
  finalizing,
  local,
  inlineField,
  formAction,
  disabled,
  editKey,
  submitKey,
  submitTestId,
  editTestId,
}: SubmissionControlsProps) {
  const locked = remainingSeconds === 0 || busy;
  return (
    <div className="submission-controls" data-inline={inlineField ? true : undefined}>
      {editing && remainingSeconds !== null && remainingSeconds > 0 && (
        <span className="submission-warning">
          {local ? '到时自动收取本机作品' : '未提交的修改不会生效'}
        </span>
      )}
      {inlineField}
      {finalizing ? (
        <span>定稿中，可直接修改，无需再点完成</span>
      ) : editing ? (
        <Button
          {...(formAction && { type: 'submit' as const, 'aria-label': formAction.name })}
          disabled={locked || disabled}
          data-testid={submitTestId}
          submit={submitKey}
        >
          {formAction?.label ?? '完成编辑'}
        </Button>
      ) : (
        <Button variant="secondary" disabled={locked} data-testid={editTestId} submit={editKey}>
          继续编辑
        </Button>
      )}
    </div>
  );
}
