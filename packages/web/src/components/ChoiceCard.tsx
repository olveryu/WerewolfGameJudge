/** 投票 / 出牌的竖版插画卡牌按钮：点选即上报，已选中的那张上浮并显示朱印勾选角标。 */
import './ChoiceCard.css';

import { InkIcon } from './InkIcon';
import { type KeyPressProps, useKeyPressAttributes } from './keyGroup';

/**
 * 大卡片按钮；selected 映射 aria-pressed。省略 isSelected 时不带选择态（即时动作卡：不压暗、不打勾）。
 * 提交卡带 `submit`：它的请求在途时忙（保焦点、吞掉再按），同组其余卡禁用（keyPress.ts 外观表）。
 */
export function ChoiceCard({
  label,
  imageSrc,
  isSelected,
  disabled,
  testId,
  onClick,
  submit,
  look,
}: KeyPressProps<() => void> & {
  /** Short terms wrap as units on narrow cards, but form one accessible name. */
  readonly label: string | readonly string[];
  readonly imageSrc: string;
  readonly isSelected?: boolean;
  readonly disabled?: boolean;
  readonly testId: string;
}) {
  const press = useKeyPressAttributes({
    submit,
    look,
    onClick,
    viaForm: false,
    disabled,
    ariaBusy: undefined,
    ariaDisabled: undefined,
  });
  return (
    <button
      type="button"
      className="choice-card"
      data-press
      aria-label={typeof label === 'string' ? undefined : label.join('')}
      aria-pressed={isSelected}
      disabled={press.disabled}
      aria-busy={press.ariaBusy}
      aria-disabled={press.ariaDisabled}
      data-testid={testId}
      onClick={press.onClick}
    >
      <img
        crossOrigin="anonymous"
        src={imageSrc}
        alt=""
        decoding="async"
        className="choice-image"
      />
      {isSelected && (
        <span className="choice-check" aria-hidden="true">
          <InkIcon name="check" />
        </span>
      )}
      <span className="choice-label">
        {typeof label === 'string'
          ? label
          : label.map((term, index) => <span key={index}>{term}</span>)}
      </span>
    </button>
  );
}
