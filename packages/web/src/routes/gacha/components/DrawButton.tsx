import './DrawButton.css';

import { PITY_THRESHOLD } from '@game-judge/game-engine/product/rewards';

import { Pressable } from '@/components/Pressable';
import IconSparkles from '~icons/ion/sparkles';
import IconStar from '~icons/ion/star';

interface DrawButtonProps {
  label: string;
  disabled: boolean;
  onPress: () => void;
  golden?: boolean;
  /** Tickets left: a multi-pull makes this many draws when fewer than a full pack remain. */
  multiPullCount?: number;
  reducedMotion: boolean;
  /** False while the app is in the background: the shimmer stops. */
  isAnimationActive: boolean;
}

/** A tactile draw button with an active shimmer and ticket shortfall note. */
export function DrawButton({
  label,
  disabled,
  onPress,
  golden = false,
  multiPullCount,
  reducedMotion,
  isAnimationActive,
}: DrawButtonProps) {
  const showShimmer = isAnimationActive && !reducedMotion && !disabled;
  const Icon = golden ? IconStar : IconSparkles;
  return (
    <Pressable
      pressFeedback="face"
      fullWidth

      disabled={disabled}
      aria-label={label}
      onClick={onPress}
    >
      <span className="draw-button" data-golden={golden}>
        {showShimmer && <span className="draw-button-shimmer" data-testid="draw-button-shimmer" />}
        <span className="draw-button-highlight" />
        <span className="draw-button-content">
          <Icon className="draw-button-icon" aria-hidden />
          <span className="draw-button-label">{label}</span>
        </span>
        {disabled ? (
          <span className="draw-button-note">券不足</span>
        ) : (
          multiPullCount !== undefined &&
          multiPullCount < PITY_THRESHOLD && (
            <span className="draw-button-note" data-partial="true">
              仅剩 {multiPullCount} 抽
            </span>
          )
        )}
      </span>
    </Pressable>
  );
}
