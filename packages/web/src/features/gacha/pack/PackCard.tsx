/**
 * One pack card's face: the frame, the art window, the name row and the reward mark, with its
 * holo layers. The opening deals it; the run's summary shows the run's best cards with it.
 */
import type { Ref } from 'react';

import common from '@/assets/journal/common.webp';
import epic from '@/assets/journal/epic.webp';
import legendary from '@/assets/journal/legendary.webp';
import mythic from '@/assets/journal/mythic.webp';
import rare from '@/assets/journal/rare.webp';
import { InkWash } from '@/components/InkWash';
import { RARITY_VISUAL } from '@/config/rarityVisual';
import { REWARD_TYPE_LABELS } from '@/features/gacha/rewardTypeLabels';
import type { GachaCard } from '@/features/gacha/services/gachaApi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';

import { PackCardArt } from './PackCardArt';

const cardPapers = { common, rare, epic, legendary, mythic };

/** A card's spoken label: name, rarity and kind, 保底, and what it brought. */
export function cardLabel(item: GachaCard, name: string): string {
  const parts = [
    name,
    `${RARITY_VISUAL[item.rarity].label}${REWARD_TYPE_LABELS[item.rewardType]}`,
    ...(item.isPityTriggered ? ['保底'] : []),
    item.isDuplicate ? `已拥有，碎片加 ${item.shardsAwarded}` : '新获得',
  ];
  return parts.join('，');
}

/** The inside of a `.pack-card` element; the element itself (place, label, tilt) is the host's. */
export function PackCardFace({
  item,
  name,
  productUi,
  glareRef,
}: {
  readonly item: GachaCard;
  readonly name: string;
  readonly productUi: ClientProductUi;
  /** The glare the opening flashes on its top card. */
  readonly glareRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div className="pack-card-bob">
      <div className="pack-card-tilt">
        <div className="pack-card-slab" />
        <div className="pack-card-face">
          <InkWash src={cardPapers[item.rarity]} className="pack-card-paper" />
          <div className="pack-card-window">
            <div className="pack-card-pop" data-art={item.rewardType}>
              <PackCardArt
                rewardType={item.rewardType}
                rewardId={item.rewardId}
                productUi={productUi}
              />
            </div>
            <div className="pack-card-stamps">
              <span className="pack-card-rank">{RARITY_VISUAL[item.rarity].label}</span>
              {item.isPityTriggered && <span className="pack-card-pity">保底</span>}
            </div>
          </div>
          <div className="pack-card-row">
            <span className="pack-card-name">{name}</span>
          </div>
          <div className="pack-card-rule" />
          <div className="pack-card-meta">
            <span>{REWARD_TYPE_LABELS[item.rewardType]}</span>
            <span>{item.isDuplicate ? `碎片 +${item.shardsAwarded}` : '新获得'}</span>
          </div>
        </div>
        <div className="pack-card-gloss" />
        <div className="pack-card-foil" />
        <div className="pack-card-glitter" />
        <div ref={glareRef} className="pack-card-glare" />
      </div>
    </div>
  );
}
