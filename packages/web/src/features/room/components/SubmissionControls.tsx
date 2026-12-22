import './SubmissionControls.css';

import type { ReactElement } from 'react';

import { Button } from '@/components/Button';
import type { SubmitKey } from '@/components/keyPress';

type SubmissionControlsProps = {
  readonly remainingSeconds: number | null;
  readonly busy: boolean;
  readonly inlineField?: ReactElement | null;
  readonly disabled?: boolean;
  readonly submitTestId?: string;
  readonly editTestId?: string;
} & (
  | { readonly editing: true; readonly submitKey: SubmitKey; readonly onEdit?: () => void }
  | { readonly editing: false; readonly submitKey?: SubmitKey; readonly onEdit: () => void }
);

export function SubmissionControls({
  remainingSeconds,
  editing,
  busy,
  inlineField,
  disabled,
  onEdit,
  submitKey,
  submitTestId,
  editTestId,
}: SubmissionControlsProps) {
  const locked = remainingSeconds === 0 || busy;
  return (
    <div className="submission-controls" data-inline={inlineField ? true : undefined}>
      {editing && remainingSeconds !== null && remainingSeconds > 0 && (
        <span className="submission-warning">未提交的修改不会生效</span>
      )}
      {inlineField}
      {editing ? (
        <Button disabled={locked || disabled} data-testid={submitTestId} submit={submitKey}>
          完成编辑
        </Button>
      ) : (
        <Button variant="secondary" disabled={locked} data-testid={editTestId} onClick={onEdit}>
          继续编辑
        </Button>
      )}
    </div>
  );
}
