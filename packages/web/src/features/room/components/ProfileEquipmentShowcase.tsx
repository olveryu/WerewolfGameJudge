/**
 * The 当前装备 section of a player profile: the six equipped cosmetic slots with name, type and
 * rarity, as the previous client's profile card showed them.
 */
import './ProfileEquipmentShowcase.css';

import { getItemRarity, type Rarity } from '@game-judge/game-engine/product/rewards';
import { type ReactNode, use } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { AVATAR_CONCENTRIC_CLASS } from '@/components/avatar/avatarConcentric';
import { parseBuiltinAvatarId } from '@/components/avatar/avatarSources';
import { InkIcon } from '@/components/InkIcon';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import { SectionHeading } from '@/components/SectionHeading';
import { RARITY_VISUAL } from '@/config/rarityVisual';
import type { UserPublicProfile } from '@/features/account/services/accountApi';
import { RewardStill, type StillReward } from '@/features/product/components/RewardStill';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import {
  cosmeticName,
  FLAIR_NAMES,
  FRAME_NAMES,
  NAME_STYLE_NAMES,
  SEAT_ANIMATION_NAMES,
} from '@/features/product/model/cosmeticNames';
import { TESTIDS } from '@/testids';

interface EquipmentSlotInfo {
  readonly typeLabel: string;
  /** Null when the slot has nothing equipped. */
  readonly name: string | null;
  readonly rarity: Rarity | null;
  readonly preview: ReactNode;
}

function emptySlot(typeLabel: string): EquipmentSlotInfo {
  return { typeLabel, name: null, rarity: null, preview: null };
}

function catalogSlot(
  typeLabel: string,
  names: Readonly<Record<string, string>>,
  itemId: string | undefined,
  kind: StillReward['kind'],
): EquipmentSlotInfo {
  if (itemId === undefined) return emptySlot(typeLabel);
  return {
    typeLabel,
    name: cosmeticName(names, itemId),
    rarity: getItemRarity(itemId),
    preview: <RewardStill reward={{ kind, id: itemId }} />,
  };
}

function avatarSlot(
  avatarUrl: string | undefined,
  avatarSeed: string,
  productUi: ClientProductUi,
): EquipmentSlotInfo {
  if (avatarUrl === undefined) return emptySlot('头像');
  const preview = <Avatar userId={avatarSeed} avatarUrl={avatarUrl} size="fill" />;
  const builtinAvatarId = parseBuiltinAvatarId(avatarUrl);
  if (builtinAvatarId === null) return { typeLabel: '头像', name: '自定义', rarity: null, preview };
  return {
    typeLabel: '头像',
    name: productUi.getAvatarDisplayName(builtinAvatarId),
    rarity: getItemRarity(builtinAvatarId),
    preview,
  };
}

function nameStyleSlot(nameStyleId: string | undefined): EquipmentSlotInfo {
  if (nameStyleId === undefined) return emptySlot('名字样式');
  return {
    typeLabel: '名字样式',
    name: cosmeticName(NAME_STYLE_NAMES, nameStyleId),
    rarity: getItemRarity(nameStyleId),
    preview: <NameStyleText styleId={nameStyleId}>Aa</NameStyleText>,
  };
}

function petSlot(
  petId: UserPublicProfile['revealEffect'],
  productUi: ClientProductUi,
): EquipmentSlotInfo {
  if (petId === undefined) return emptySlot('宠物');
  const presentation = productUi.getPetPresentation(petId);
  return {
    typeLabel: '宠物',
    name: presentation.label,
    rarity: petId === 'random' ? null : getItemRarity(petId),
    preview:
      petId === 'random' ? (
        <InkIcon name="dice" />
      ) : (
        <RewardStill reward={{ kind: 'pet', id: petId }} />
      ),
  };
}

/**
 * Every slot's preview box (the avatar slot's avatar fills it) takes the avatar's corners, so the
 * six slots, filled or dashed when empty, read as one row of the same box.
 */
const PREVIEW_CLASS = `profile-equip-preview ${AVATAR_CONCENTRIC_CLASS}`;

function EquipmentSlot({ slot }: { readonly slot: EquipmentSlotInfo }) {
  const visual = slot.rarity === null ? null : RARITY_VISUAL[slot.rarity];
  return (
    <li
      className="profile-equip-slot"
      data-rarity={slot.rarity ?? undefined}
      style={visual === null ? undefined : { '--rarity-color': visual.color }}
    >
      <span className={PREVIEW_CLASS} data-empty={slot.name === null} aria-hidden>
        {slot.preview}
      </span>
      <span className="profile-equip-name" data-empty={slot.name === null}>
        {slot.name ?? '未装备'}
      </span>
      <span className="profile-equip-type">{slot.typeLabel}</span>
      {visual !== null && <span className="profile-equip-rarity">{visual.label}</span>}
    </li>
  );
}

/** Suspends until the product UI resolver loads; render it inside a Suspense boundary. */
export function ProfileEquipmentShowcase({
  profile,
  avatarSeed,
}: {
  readonly profile: UserPublicProfile;
  /** Seeds the fallback avatar the same way as the card's main avatar. */
  readonly avatarSeed: string;
}) {
  const productUi = use(loadClientProductUi());
  const slots = [
    avatarSlot(profile.avatarUrl, avatarSeed, productUi),
    catalogSlot('头像框', FRAME_NAMES, profile.avatarFrame, 'frame'),
    nameStyleSlot(profile.nameStyle),
    catalogSlot('座位特效', FLAIR_NAMES, profile.seatFlair, 'seatFlair'),
    petSlot(profile.revealEffect, productUi),
    catalogSlot('入座动画', SEAT_ANIMATION_NAMES, profile.seatAnimation, 'seatAnimation'),
  ];
  return (
    <section className="profile-equip" data-testid={TESTIDS.playerProfileEquipment}>
      <SectionHeading tier="group">当前装备</SectionHeading>
      <ul className="profile-equip-grid">
        {slots.map((slot) => (
          <EquipmentSlot key={slot.typeLabel} slot={slot} />
        ))}
      </ul>
    </section>
  );
}
