import { useState } from 'react';

import { Button } from '@/components/Button';
import { DecisionDialog } from '@/components/DecisionDialog';
import type { KeyLook } from '@/components/keyPress';
import { Select } from '@/components/Select';
import { SegmentedChoice } from '@/components/Tabs';
import { useOverlayContent } from '@/components/useOverlayContent';
import IconAddOutline from '~icons/ion/add-outline';

export interface SupplyAction {
  count: 1 | 10 | 100;
  category: string;
}

const SUPPLY_COUNTS = ([1, 10, 100] as const).map((count) => ({
  value: String(count),
  label: `${count} 次`,
  count,
}));

/** Offer explicit batch sizes in a short decision card (category and count, then submit). */
export function SupplyControls({
  categories,
  unavailable,
  supplyLook,
  gameLabel,
  onSelect,
}: {
  categories: readonly { id: string; name: string; active: number }[];
  /** Supply is off, or the game has no category to supply. */
  unavailable: boolean;
  /**
   * The 补词 key's look in the supply group: it opens the decision cards, and the supply request
   * they confirm runs on it (busy while it runs).
   */
  supplyLook: KeyLook;
  gameLabel: string;
  onSelect: (action: SupplyAction) => void;
}) {
  const [open, setOpen] = useState(false);
  const supply = useOverlayContent(open || null);
  return (
    <>
      <Button
        look={supplyLook}
        disabled={unavailable}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <IconAddOutline aria-hidden />
        {supplyLook.busy ? '正在触发…' : '补词'}
      </Button>
      {supply.content !== null && (
        <SupplyDialog
          open={supply.open}
          onExitComplete={supply.onExitComplete}
          categories={categories}
          gameLabel={gameLabel}
          onClose={() => setOpen(false)}
          onSelect={(action) => {
            setOpen(false);
            onSelect(action);
          }}
        />
      )}
    </>
  );
}

function SupplyDialog({
  open,
  onExitComplete,
  categories,
  gameLabel,
  onClose,
  onSelect,
}: {
  open: boolean;
  onExitComplete: () => void;
  categories: readonly { id: string; name: string; active: number }[];
  gameLabel: string;
  onClose: () => void;
  onSelect: (action: SupplyAction) => void;
}) {
  const [count, setCount] = useState<SupplyAction['count']>(1);
  const [category, setCategory] = useState(categories[0]?.id ?? '');
  return (
    <DecisionDialog
      open={open}
      onExitComplete={onExitComplete}
      onClose={onClose}
      title="补充词库"
      subtitle={`${gameLabel} · 触发新的词库供给任务`}
      actions={{
        kind: 'keys',
        keys: {
          kind: 'confirm',
          size: 'md',
          note: '触发后生成并入队等待审核，不自动审核发布。完成后请手动刷新。',
          dismiss: { label: '取消', onPress: onClose },
          confirm: {
            label: `提交 ${count} 次任务`,
            disabled: category === '',
            onPress: () => onSelect({ count, category }),
          },
        },
      }}
    >
      <label className="admin-supply-category">
        <span>目标类别</span>
        <Select value={category} onChange={(event) => setCategory(event.currentTarget.value)}>
          {categories.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}（{new Intl.NumberFormat('zh-CN').format(option.active)}）
            </option>
          ))}
        </Select>
      </label>
      <div className="admin-supply-options">
        <span>触发次数</span>
        <SegmentedChoice
          label="触发次数"
          value={String(count)}
          options={SUPPLY_COUNTS}
          onValueChange={(value) => {
            const picked = SUPPLY_COUNTS.find((option) => option.value === value);
            if (picked !== undefined) setCount(picked.count);
          }}
        />
      </div>
    </DecisionDialog>
  );
}
