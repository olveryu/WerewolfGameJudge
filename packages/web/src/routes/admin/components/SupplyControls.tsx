import { useId, useRef, useState } from 'react';

import { Button } from '@/components/Button';
import { DecisionDialog } from '@/components/DecisionDialog';
import { useKeyGroupContext } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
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

const SUPPLY_KEY = 'supply';

/**
 * Offer explicit batch sizes in a short decision card (category and count, then submit). 补词 is a
 * submit key of the enclosing group that asks first: its press opens the card, the chosen batch is
 * confirmed (`confirmSupply`), and the request (`supply`) then runs on 补词 (busy while it runs).
 */
export function SupplyControls({
  categories,
  unavailable,
  gameLabel,
  confirmSupply,
  supply,
}: {
  /** The categories that can be supplied; null while they are not known yet (supply is off). */
  categories: readonly { id: string; name: string; active: number }[] | null;
  /** Supply is off, or the game has no category to supply. */
  unavailable: boolean;
  gameLabel: string;
  /** Asks the user to confirm `action`; `proceed` starts it. */
  confirmSupply: (action: SupplyAction, proceed: () => void) => void;
  /** The supply request; it presents its own outcome. */
  supply: (action: SupplyAction) => Promise<void>;
}) {
  // The asking press: the card is open while it waits for a batch.
  const [asking, setAsking] = useState<{ readonly run: () => void } | null>(null);
  const chosen = useRef<SupplyAction | null>(null);
  const card = useOverlayContent(asking);
  const supplyKey: SubmitKey = {
    key: SUPPLY_KEY,
    label: '触发补词',
    action: () => {
      const action = chosen.current;
      if (action === null) throw new Error('[FAIL-FAST] supply started without a confirmed batch');
      return supply(action);
    },
    ask: (run) => setAsking({ run }),
  };
  const isBusy = useKeyGroupContext('SupplyControls').lookOf(SUPPLY_KEY).busy;
  const asked = card.content;
  return (
    <>
      <Button
        submit={supplyKey}
        disabled={unavailable || categories === null}
        aria-haspopup="dialog"
      >
        <IconAddOutline aria-hidden />
        {isBusy ? '正在触发…' : '补词'}
      </Button>
      {asked !== null && categories !== null && (
        <SupplyDialog
          open={card.open}
          onExitComplete={card.onExitComplete}
          categories={categories}
          gameLabel={gameLabel}
          onClose={() => setAsking(null)}
          onSelect={(action) => {
            setAsking(null);
            confirmSupply(action, () => {
              chosen.current = action;
              asked.run();
            });
          }}
        />
      )}
    </>
  );
}

/** The dialog's default category; it opens only when the game has one (`unavailable`). */
function firstCategory<C>(categories: readonly C[]): C {
  const [first] = categories;
  if (first === undefined) throw new Error('[FAIL-FAST] supply dialog opened with no category');
  return first;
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
  const labelId = useId();
  const fieldId = useId();
  // Only the category the admin picked: a refetch that drops it falls back to the first one.
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = categories.find((option) => option.id === picked) ?? firstCategory(categories);
  return (
    <DecisionDialog
      logName="SupplyControlsDialog"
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
            onPress: () => onSelect({ count, category: chosen.id }),
          },
        },
      }}
    >
      <div className="admin-supply-category">
        <label htmlFor={fieldId} id={labelId}>
          目标类别
        </label>
        <Select
          id={fieldId}
          labelId={labelId}
          name="supply-category"
          title="选择目标类别"
          value={chosen.id}
          options={categories.map((option) => ({
            value: option.id,
            label: `${option.name}（${new Intl.NumberFormat('zh-CN').format(option.active)}）`,
          }))}
          onChange={setPicked}
        />
      </div>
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
