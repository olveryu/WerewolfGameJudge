/** Human confirmation binds the selected content snapshot and retains one request id for retries. */
import './SubmissionActionDialog.css';
import './wordSubmissions.css';

import type { WordSubmissionAction } from '@game-judge/game-engine/product/wordSupply';
import { useId, useState } from 'react';

import { DecisionDialog } from '@/components/DecisionDialog';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { type ReadingFacts, ReadingRows } from '@/components/ReadingRows';
import { TextArea } from '@/components/TextArea';
import { wordSubmissionsApi } from '@/features/admin/services/wordSubmissionsApi';

import { useSubmissionCommand } from './useSubmissionCommand';

const SUBMISSION_ACTION_LABELS = {
  review: '启动独立审核',
  publish: '确认发布',
  dismiss: '拒绝候选',
  approve: '人工通过',
  endorse: '批准进入审核',
  unendorse: '撤回批准',
  unpublish: '下架词条',
} as const;

const ACTION_EFFECTS = {
  review: [
    [
      '审核方式',
      '按分类分组调用现有独立审核器，不受应用模型或资料检索额度限制。供应商限制和内容校验不变。',
    ],
    ['费用', '调用仍记账且可能产生费用。'],
    ['下一步', '审核不会自动发布；服务故障可能使部分候选失败，请刷新查看。'],
  ],
  publish: [
    ['立即生效', '这些词条将进入游戏可抽词库。'],
    ['范围', '只发布本次确认所绑定的内容与修订，操作会留下记录。'],
  ],
  approve: [
    ['人工决定', '由你确认这些材料可以使用，不依赖模型或独立资料检索成功，不调用外部服务。'],
    ['保留', '保留原审核结果并记录人工决定。'],
    ['下一步', '通过后仍须单独确认发布。'],
  ],
  endorse: [
    ['本次操作', '只表示你看过并同意送审，不调用模型，不改变原审核结论。'],
    ['下一步', '之后仍需启动独立审核，通过后单独确认发布。'],
  ],
  unendorse: [
    ['本次操作', '只把已批准的词条退回待批准队列，不调用模型，不改变原审核结论。'],
    ['下一步', '之后仍可重新批准进入审核。'],
  ],
  unpublish: [
    ['影响', '停止抽取。'],
    ['保留', '不删除词条、稳定编号、来源和账号已见历史。'],
  ],
  dismiss: [['影响', '关闭这些候选，不会修改任何线上词语。']],
} satisfies Record<WordSubmissionAction['action'], ReadingFacts>;
/** The dialog only binds the action payload (id + content hash + revision) and the title. */
export interface SubmissionConfirmationItem {
  readonly id: string;
  readonly title: string;
  readonly contentHash: string;
  readonly revision: number;
}
export interface SubmissionConfirmation {
  readonly action: WordSubmissionAction['action'];
  readonly items: readonly SubmissionConfirmationItem[];
}

/** Repeated confirmation never manufactures a fresh command after an uncertain network result. */
export function SubmissionActionDialog({
  open,
  onExitComplete,
  batchId,
  confirmation,
  multiBatch = false,
  onClose,
  onComplete,
}: {
  open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  onExitComplete: () => void;
  batchId: string;
  confirmation: SubmissionConfirmation;
  /** The selection spans several batches; each batch confirms separately. */
  multiBatch?: boolean;
  onClose: () => void;
  onComplete: () => void;
}) {
  const formId = useId();
  const [reason, setReason] = useState('');
  const [request, setRequest] = useState<WordSubmissionAction | null>(null);
  const command = useSubmissionCommand(async (input: WordSubmissionAction) => {
    await wordSubmissionsApi.action(batchId, input);
    onComplete();
  });
  const keys = useKeyGroup('词条操作确认');
  // A failure is shown in place (`command.error`); the mutation already reported it.
  const confirmKey: SubmitKey = {
    key: 'confirm',
    label: SUBMISSION_ACTION_LABELS[confirmation.action],
    action: async () => {
      const input = request ?? {
        id: crypto.randomUUID(),
        action: confirmation.action,
        reason: reason.trim(),
        items: confirmation.items.map((item) => ({
          id: item.id,
          contentHash: item.contentHash,
          revision: item.revision,
        })),
      };
      setRequest(input);
      await command.mutateAsync(input);
    },
  };
  const sending = keys.lookOf(confirmKey.key).busy;
  // Dismiss and unpublish are destructive: an alert dialog with the danger key.
  // The reason is optional for every action.
  const isDangerousAction = ['dismiss', 'unpublish'].includes(confirmation.action);
  const title = SUBMISSION_ACTION_LABELS[confirmation.action];
  return (
    <KeyGroupProvider group={keys}>
      <DecisionDialog
        logName={`SubmissionActionDialog「${title}」`}
        open={open}
        onExitComplete={onExitComplete}
        role={isDangerousAction ? 'alertdialog' : 'dialog'}
        title={title}
        onClose={onClose}
        heldBy="any"
        actions={{
          kind: 'keys',
          keys: {
            kind: 'submit',
            size: 'md',
            danger: isDangerousAction,
            dismiss: { label: '取消', onPress: onClose },
            submit: {
              label: sending
                ? '正在处理…'
                : request !== null && command.error !== null
                  ? '重试同一请求'
                  : `${title} (${confirmation.items.length})`,
              // The key submits the form below; the form's onSubmit sends the request.
              form: formId,
              submit: confirmKey,
            },
          },
        }}
      >
        <form
          id={formId}
          className="admin-submission-form"
          onSubmit={keys.form(confirmKey).onSubmit}
        >
          <ReadingRows rows={ACTION_EFFECTS[confirmation.action]} />
          {multiBatch && (
            <p className="admin-submission-note">
              所选条目分属多个批次，将按批次分别确认；本次确认只针对当前批次的词条。
            </p>
          )}
          <ul>
            {confirmation.items.map((item) => (
              <li key={item.id}>{item.title}</li>
            ))}
          </ul>
          {isDangerousAction && (
            <label>
              操作原因{' '}
              <TextArea
                maxLength={1000}
                rows={3}
                value={reason}
                disabled={request !== null}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          )}
          {command.error !== null && (
            <p role="alert" className="admin-error-box">
              操作未确认：{command.error.message}
              。可以重试同一请求；如选择已过期，请关闭并刷新页面后重新选择。
            </p>
          )}
          {request !== null && <p className="admin-submission-note">请求标识：{request.id}</p>}
        </form>
      </DecisionDialog>
    </KeyGroupProvider>
  );
}
