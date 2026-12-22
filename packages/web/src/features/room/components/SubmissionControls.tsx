import { Button } from '@/components/Button';
import type { SubmitKey } from '@/components/keyPress';

import { StageSettleCountdown } from './StageSettleCountdown';

type SubmissionControlsProps = {
  readonly deadlineAt: number | null;
  readonly busy: boolean;
  readonly disabled?: boolean;
  readonly submitTestId?: string;
  readonly editTestId?: string;
  readonly type?: 'button' | 'submit';
} & (
  | { readonly editing: true; readonly submitKey: SubmitKey; readonly onEdit?: () => void }
  | { readonly editing: false; readonly submitKey?: SubmitKey; readonly onEdit: () => void }
);

export function SubmissionControls({
  deadlineAt,
  editing,
  busy,
  disabled,
  onEdit,
  submitKey,
  submitTestId,
  editTestId,
  type = 'button',
}: SubmissionControlsProps) {
  return (
    <div className="submission-controls">
      <StageSettleCountdown deadlineAt={deadlineAt} editing={editing}>
        {(expired) =>
          editing ? (
            <Button
              type={type}
              disabled={expired || busy || disabled}
              data-testid={submitTestId}
              submit={submitKey}
            >
              完成编辑
            </Button>
          ) : (
            <Button
              variant="secondary"
              disabled={expired || busy}
              data-testid={editTestId}
              onClick={onEdit}
            >
              继续编辑
            </Button>
          )
        }
      </StageSettleCountdown>
    </div>
  );
}
