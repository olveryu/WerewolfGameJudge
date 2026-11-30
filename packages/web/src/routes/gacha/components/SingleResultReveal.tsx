import './gachaResult.css';
import './SingleResultReveal.css';

import type { Rarity, RewardType } from '@game-judge/game-engine/product/rewards';
import { useRef } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { RARITY_VISUAL } from '@/config/rarityVisual';
import type { DrawResultItem } from '@/features/gacha/services/gachaApi';
import { ResidentSceneLayer } from '@/features/product/components/ResidentPreview';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { withAlpha } from '@/theme/colorUtils';
import IconClose from '~icons/ion/close';

import { GACHA_PALETTE_VARS } from '../gachaPalette';
import { getRewardDisplayName, RewardPreview } from './RewardPreview';

const PREVIEW_SIZES: Readonly<Record<Rarity, number>> = {
  mythic: 140,
  common: 80,
  rare: 100,
  epic: 120,
  legendary: 140,
};

const BORDER_WIDTHS: Readonly<Record<Rarity, number>> = {
  mythic: 3,
  common: 1,
  rare: 2,
  epic: 2,
  legendary: 3,
};

/** The card's outer glow: blur radius and colour alpha; common has none. */
const CARD_GLOWS: Readonly<Record<Rarity, { blur: number; alpha: number } | null>> = {
  mythic: { blur: 24, alpha: 0.3 },
  common: null,
  rare: { blur: 16, alpha: 0.2 },
  epic: { blur: 24, alpha: 0.3 },
  legendary: { blur: 40, alpha: 0.3 },
};

const REWARD_TYPE_LABELS: Readonly<Record<RewardType, string>> = {
  avatar: '头像',
  frame: '头像框',
  seatFlair: '座位装饰',
  seatAnimation: '入座动画',
  nameStyle: '名称样式',
  roleRevealEffect: '翻牌特效',
};

interface SingleResultRevealProps {
  open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  onExitComplete: () => void;
  item: DrawResultItem;
  productUi: ClientProductUi;
  onDismiss: () => void;
  onGoEquip?: () => void;
}

/** The single-draw result card; its entrance and glow scale with rarity. */
export function SingleResultReveal({
  open,
  onExitComplete,
  item,
  productUi,
  onDismiss,
  onGoEquip,
}: SingleResultRevealProps) {
  const sceneHostRef = useRef<HTMLDivElement>(null);
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const { rarity } = item;
  const visual = RARITY_VISUAL[rarity];
  const glow = CARD_GLOWS[rarity];
  const isTopTier = rarity === 'legendary' || rarity === 'mythic';
  return (
    <AppDialog.Root
      open={open}
      onOpenChange={(details) => {
        if (!details.open) onDismiss();
      }}
      onExitComplete={onExitComplete}
      lazyMount
      unmountOnExit
    >
      <AppDialog.Portal>
        <AppDialog.Backdrop tone="scrim" />
        <AppDialog.Positioner
          className="gacha-result-positioner"
          data-rarity={rarity}
          style={{
            ...GACHA_PALETTE_VARS,
            '--rarity-color': visual.color,
            '--rarity-glow': withAlpha(visual.color, 0.15),
          }}
        >
          {rarity !== 'common' && <span className="single-reveal-glow" aria-hidden />}
          {isTopTier && <span className="single-reveal-pillar" aria-hidden />}
          <AppDialog.Content
            className="single-reveal-card"
            motion="pop-exit"
            data-testid="gacha-single-result"
            style={{
              borderWidth: BORDER_WIDTHS[rarity],
              boxShadow:
                glow === null
                  ? undefined
                  : `var(--shadow-lg), 0 0 ${glow.blur}px ${withAlpha(visual.color, glow.alpha)}`,
            }}
          >
            <ResidentSceneLayer hostRef={sceneHostRef} />
            <span className="single-reveal-close">
              <IconButton label="关闭" icon={<IconClose aria-hidden />} onClick={onDismiss} />
            </span>
            <div ref={scrollRootRef} className="single-reveal-body">
              <span className="single-reveal-badge" data-top-tier={isTopTier}>
                {visual.label}
              </span>
              {item.isPityTriggered && <span className="single-reveal-pity">保底</span>}
              <span className="single-reveal-preview">
                <RewardPreview
                  rewardType={item.rewardType}
                  rewardId={item.rewardId}
                  size={PREVIEW_SIZES[rarity]}
                  productUi={productUi}
                  sceneHostRef={sceneHostRef}
                  scrollRootRef={scrollRootRef}
                />
              </span>
              <AppDialog.Title className="single-reveal-name">
                {getRewardDisplayName(productUi, item.rewardType, item.rewardId)}
              </AppDialog.Title>
              <AppDialog.Description className="single-reveal-type">
                {REWARD_TYPE_LABELS[item.rewardType]}
              </AppDialog.Description>
              {item.isDuplicate ? (
                <span className="single-reveal-duplicate">
                  <span className="single-reveal-owned">已拥有</span>
                  <span className="gacha-shard-award">◆ +{item.shardsAwarded}</span>
                </span>
              ) : (
                item.isNew && <span className="gacha-new-tag">NEW</span>
              )}
            </div>
            {onGoEquip && (
              <div className="gacha-equip-action">
                <Button fullWidth onClick={onGoEquip}>
                  去装扮
                </Button>
              </div>
            )}
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}
