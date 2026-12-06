/** 投票 / 出牌的竖版插画卡牌按钮：点选即上报，已选中的那张上浮 + 金边 + 打勾角标。 */
import './ChoiceCard.css';

import { busyKeyAttributes } from './keyPress';

/**
 * 大卡片按钮；selected 映射 aria-pressed。省略 isSelected 时不带选择态（即时动作卡：不压暗、不打勾）。
 * 点下这张卡发起的请求在途时 `loading`（忙、保焦点、吞掉再按），同组其余卡 `disabled`（keyPress.ts）。
 */
export function ChoiceCard({
  label,
  imageSrc,
  isSelected,
  disabled,
  loading,
  testId,
  onClick,
}: {
  readonly label: string;
  readonly imageSrc: string;
  readonly isSelected?: boolean;
  readonly disabled: boolean;
  readonly loading: boolean;
  readonly testId: string;
  readonly onClick: () => void;
}) {
  const busy = busyKeyAttributes({
    loading,
    onClick,
    ariaBusy: undefined,
    ariaDisabled: undefined,
  });
  return (
    <button
      type="button"
      className="choice-card"
      aria-pressed={isSelected}
      disabled={disabled}
      aria-busy={busy.ariaBusy}
      aria-disabled={busy.ariaDisabled}
      data-testid={testId}
      onClick={busy.onClick}
    >
      <img src={imageSrc} alt="" decoding="async" className="choice-image" />
      {isSelected && (
        <span className="choice-check" aria-hidden="true">
          ✓
        </span>
      )}
      <span className="choice-label">{label}</span>
    </button>
  );
}
