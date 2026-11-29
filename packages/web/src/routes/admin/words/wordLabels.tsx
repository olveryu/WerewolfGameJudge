/** Shared word-workspace vocabulary: status labels, choice sheets, and
 * submission action eligibility. The old section navigation lived here too;
 * it was deleted with the section split (unified page only). */
import type { WordSubmissionItem } from '@game-judge/game-engine/product/wordSupply';
import { useState } from 'react';

import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { OptionRow } from '@/components/OptionRow';
import { PickerSheet } from '@/components/PickerSheet';
import IconChevronDown from '~icons/ion/chevron-down';

export const SUBMISSION_STATUS_LABELS = {
  pending: '待启动审核',
  approved: '已批准待审核',
  reviewing: '审核中',
  passed: '待确认发布',
  rejected: '模型未通过',
  failed: '审核失败',
  published: '已发布',
  dismissed: '已拒绝',
  unpublished: '已下架',
  duplicate: '重复内容',
} as const;

/** The system agent that owns supply-produced submissions; must match the
 * worker's SUPPLY_AGENT_NAME (ingestion.ts). Supply rows carry this name. */
export const SUPPLY_AGENT_NAME = '系统补词';

/** Match CountryFilter: a labeled trigger opens an accessible choice sheet, never a native select. */
export function WordChoiceFilter({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string; count?: number | undefined }[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value);
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}：${current?.label ?? value}`}
        onClick={() => setOpen(true)}
      >
        <span className="admin-filter-value">{current?.label ?? value}</span>
        <IconChevronDown aria-hidden />
      </Button>
      {open && (
        <PickerSheet
          title={`选择${label}`}
          header={{ description: null, closeLabel: `关闭选择${label}` }}
          onClose={() => setOpen(false)}
        >
          <div className="admin-choice-list">
            {options.map((option) => (
              <OptionRow
                key={option.value}
                label={option.label}
                count={option.count?.toLocaleString('zh-CN')}
                selected={option.value === value}
                onPress={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              />
            ))}
          </div>
        </PickerSheet>
      )}
    </>
  );
}

/** Model rejection and transport failure are intentionally different states. */
export function SubmissionStatus({ status }: { status: WordSubmissionItem['status'] }) {
  return (
    <Badge
      tone={
        status === 'published' || status === 'passed'
          ? 'success'
          : status === 'failed' || status === 'rejected'
            ? 'danger'
            : status === 'reviewing' || status === 'pending' || status === 'approved'
              ? 'warning'
              : 'muted'
      }
    >
      {SUBMISSION_STATUS_LABELS[status]}
    </Badge>
  );
}

/** Only unresolved, unlocked candidates participate in selection. */
export function isSelectableSubmission(item: Pick<WordSubmissionItem, 'status'>) {
  return ['pending', 'approved', 'passed', 'failed', 'rejected'].includes(item.status);
}

/** Human decisions do not depend on a successful provider call or model verdict. */
export function isApprovableSubmission(item: Pick<WordSubmissionItem, 'status'>) {
  return ['pending', 'failed', 'rejected'].includes(item.status);
}

/** Endorsement only sends an item to model review; it never approves publication. */
export function isEndorsableSubmission(item: Pick<WordSubmissionItem, 'status'>) {
  return ['pending', 'failed', 'rejected'].includes(item.status);
}

/** Withdrawing an endorsement only returns an approved item to pending; review never started. */
export function isUnendorsableSubmission(item: Pick<WordSubmissionItem, 'status'>) {
  return item.status === 'approved';
}
