/** Appearance page draft state: current items, the draft selection, grids and press handlers. */
import type { PetSelection } from '@game-judge/game-engine/product/rewards';
import {
  getUnlockedAvatars,
  isFlairUnlocked,
  isFrameUnlocked,
  isNameStyleUnlocked,
  isSeatAnimationUnlocked,
} from '@game-judge/game-engine/product/rewards';
import { useMemo, useState } from 'react';

import { makeBuiltinAvatarUrl, parseBuiltinAvatarId } from '@/components/avatar/avatarSources';
import type { User } from '@/contexts/AuthContext';
import type { CosmeticTab, RarityFilter } from '@/features/product/components/CosmeticTabs';
import { buildAvatarGridData } from '@/features/product/model/avatarGrid';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { cosmeticName, FRAME_NAMES } from '@/features/product/model/cosmeticNames';
import { showNoticeToast } from '@/utils/alertPresets';

import {
  buildFlairGridData,
  buildFrameGridData,
  buildNameStyleGridData,
  buildPetGridData,
  buildSeatAnimationGridData,
  filterAvatarGridData,
  filterGridDataByRarity,
} from './gridData';
import type { Selection } from './types';

/** The draft value wins; `none` clears; otherwise the equipped item stays. */
function effectiveItem(selection: Selection, current: string | null): string | null {
  if (selection === 'none') return null;
  return selection ?? current;
}

function alertLockedReward() {
  showNoticeToast('未解锁', '提升等级后随机解锁');
}

/** A picker's press handler: read-only accounts ignore presses; locked items explain why. */
function makeItemPress(
  readOnly: boolean,
  isUnlocked: (id: string) => boolean,
  select: (id: string) => void,
) {
  return (id: string) => {
    if (readOnly) return;
    if (id !== 'none' && !isUnlocked(id)) {
      alertLockedReward();
      return;
    }
    select(id);
  };
}

interface AppearanceStateParams {
  readonly user: User | null;
  readonly unlockedIds: readonly string[];
  readonly productUi: ClientProductUi;
}

/** Draft state for the appearance page; the save hook turns the selection into account writes. */
export function useAppearanceState({ user, unlockedIds, productUi }: AppearanceStateParams) {
  const readOnly = !user || user.isAnonymous;
  const customAvatarUrl = user?.customAvatarUrl ?? null;
  const currentAvatarId = parseBuiltinAvatarId(user?.avatarUrl ?? null);
  const currentFrameId = user?.avatarFrame ?? null;
  const currentFlairId = user?.seatFlair ?? null;
  const currentNameStyleId = user?.nameStyle ?? null;
  const currentEquippedPet = user?.equippedEffect ?? null;
  const currentSeatAnimationId = user?.seatAnimation ?? null;

  const [selected, setSelected] = useState<Selection>(null);
  const [previewAvatarId, setPreviewAvatarId] = useState<string | null>(null);
  const [selectedFrame, setSelectedFrame] = useState<Selection>(null);
  const [selectedFlair, setSelectedFlair] = useState<Selection>(null);
  const [selectedNameStyle, setSelectedNameStyle] = useState<Selection>(null);
  const [draftPet, setDraftPet] = useState<PetSelection | null>(null);
  const [previewPet, setPreviewPet] = useState<PetSelection | null>(null);
  const [selectedSeatAnimation, setSelectedSeatAnimation] = useState<Selection>(null);
  const [activeTab, setActiveTab] = useState<CosmeticTab>('avatar');
  const [rarityFilter, setRarityFilter] = useState<RarityFilter>('all');

  const unlockedAvatars = useMemo(() => getUnlockedAvatars(unlockedIds), [unlockedIds]);
  const avatarGrid = useMemo(
    () => buildAvatarGridData(unlockedAvatars, readOnly, customAvatarUrl),
    [unlockedAvatars, readOnly, customAvatarUrl],
  );
  const frameGrid = useMemo(
    () => buildFrameGridData(unlockedIds, currentFrameId),
    [unlockedIds, currentFrameId],
  );
  const flairGrid = useMemo(
    () => buildFlairGridData(unlockedIds, currentFlairId),
    [unlockedIds, currentFlairId],
  );
  const nameStyleGrid = useMemo(
    () => buildNameStyleGridData(unlockedIds, currentNameStyleId),
    [unlockedIds, currentNameStyleId],
  );
  const petGrid = useMemo(
    () => buildPetGridData(productUi, unlockedIds, currentEquippedPet),
    [productUi, unlockedIds, currentEquippedPet],
  );
  const seatAnimationGrid = useMemo(
    () => buildSeatAnimationGridData(unlockedIds, currentSeatAnimationId),
    [unlockedIds, currentSeatAnimationId],
  );

  const isDefaultActive = !user?.avatarUrl;
  const isCustomActive = !!customAvatarUrl && user?.avatarUrl === customAvatarUrl;

  let previewAvatarUrl: string | null;
  if (selected === 'default') previewAvatarUrl = null;
  else if (selected === 'custom') previewAvatarUrl = customAvatarUrl;
  else if (selected !== null) previewAvatarUrl = makeBuiltinAvatarUrl(selected);
  else previewAvatarUrl = user?.avatarUrl ?? null;

  const effectiveFrame = effectiveItem(selectedFrame, currentFrameId);
  const effectiveFlair = effectiveItem(selectedFlair, currentFlairId);
  const effectiveNameStyle = effectiveItem(selectedNameStyle, currentNameStyleId);
  const frameLabel = effectiveFrame ? cosmeticName(FRAME_NAMES, effectiveFrame) : '无框';

  const equippedPet = petGrid.find((item) => item.isActive);
  if (!equippedPet) throw new Error('[FAIL-FAST] Missing equipped pet in the catalog');
  const pendingPet = petGrid.find(
    (item) => item.id === draftPet && item.unlocked && !item.isActive,
  );
  const selectedPet = pendingPet?.id ?? null;
  const effectivePet = pendingPet ?? equippedPet;
  const hasSelection =
    selected !== null ||
    selectedFrame !== null ||
    selectedFlair !== null ||
    selectedNameStyle !== null ||
    selectedPet !== null ||
    selectedSeatAnimation !== null;

  const heroPet = petGrid.find((item) => item.id === previewPet && !item.unlocked) ?? effectivePet;

  const handleSelectAvatar = (cellId: string) => {
    if (readOnly) return;
    if (cellId !== 'default' && cellId !== 'custom' && !unlockedAvatars.has(cellId)) {
      showNoticeToast('未解锁', '提升等级后可解锁更多头像');
      return;
    }
    setSelected(cellId);
  };

  const handleSelectPet = (id: PetSelection) => {
    if (readOnly) return;
    const pet = petGrid.find((item) => item.id === id);
    if (!pet) throw new Error(`[FAIL-FAST] Unknown pet: ${id}`);
    setPreviewPet(pet.unlocked ? null : id);
    if (pet.unlocked) setDraftPet(pet.isActive ? null : id);
  };

  const handleChangeTab = (tab: CosmeticTab) => {
    setPreviewPet(null);
    setActiveTab(tab);
    setRarityFilter('all');
  };

  return {
    readOnly,
    customAvatarUrl,
    currentAvatarId,
    isDefaultActive,
    isCustomActive,
    unlockedAvatars,
    selected,
    selectedFrame,
    selectedFlair,
    selectedNameStyle,
    selectedPet,
    selectedSeatAnimation,
    hasSelection,
    previewAvatarUrl,
    previewAvatarId,
    effectiveFrame,
    effectiveFlair,
    effectiveNameStyle,
    frameLabel,
    activeTab,
    rarityFilter,
    avatarGrid: filterAvatarGridData(avatarGrid, rarityFilter),
    frameGrid: filterGridDataByRarity(frameGrid, rarityFilter),
    flairGrid: filterGridDataByRarity(flairGrid, rarityFilter),
    nameStyleGrid: filterGridDataByRarity(nameStyleGrid, rarityFilter),
    petGrid: filterGridDataByRarity(petGrid, rarityFilter),
    seatAnimationGrid: filterGridDataByRarity(seatAnimationGrid, rarityFilter),
    heroPetId: heroPet.id,
    heroPetPresentation: productUi.getPetPresentation(heroPet.id),
    heroPetRarity: heroPet.rarity,
    heroPetUnlocked: heroPet.unlocked,
    effectiveSeatAnimation: effectiveItem(selectedSeatAnimation, currentSeatAnimationId),
    handleSelectAvatar,
    handleSelectFrame: makeItemPress(
      readOnly,
      (id) => isFrameUnlocked(id, unlockedIds),
      setSelectedFrame,
    ),
    handleSelectFlair: makeItemPress(
      readOnly,
      (id) => isFlairUnlocked(id, unlockedIds),
      setSelectedFlair,
    ),
    handleSelectNameStyle: makeItemPress(
      readOnly,
      (id) => isNameStyleUnlocked(id, unlockedIds),
      setSelectedNameStyle,
    ),
    handleSelectSeatAnimation: makeItemPress(
      readOnly,
      (id) => isSeatAnimationUnlocked(id, unlockedIds),
      setSelectedSeatAnimation,
    ),
    handleSelectPet,
    handleChangeTab,
    setRarityFilter,
    setPreviewAvatarId,
  };
}

export type AppearanceState = ReturnType<typeof useAppearanceState>;
