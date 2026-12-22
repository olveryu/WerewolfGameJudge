/** The appearance page's picker grids: one cell component, a thumbnail per category. */
import { getItemRarity, type Rarity } from '@game-judge/game-engine/product/rewards';
import { type ReactNode, useRef } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { AVATAR_CONCENTRIC_CLASS } from '@/components/avatar/avatarConcentric';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { IonIcon } from '@/components/icons/IonIcon';
import type { SubmitKey } from '@/components/keyPress';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import { Pressable } from '@/components/Pressable';
import { getRarityGlow, getRaritySelectedTint } from '@/config/rarityVisual';
import { COLLECTION_GRID_CLASS, collectionCellLoading } from '@/features/product/collectionGrid';
import { REWARD_TYPE_OF_COSMETIC_TAB } from '@/features/product/components/CosmeticTabs';
import { RarityCellBg } from '@/features/product/components/RarityCellBg';
import { RewardStill, stillRewardOf } from '@/features/product/components/RewardStill';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { TESTIDS } from '@/testids';
import IconCameraOutline from '~icons/ion/camera-outline';
import IconCheckmark from '~icons/ion/checkmark';
import IconCloseCircleOutline from '~icons/ion/close-circle-outline';
import IconLockClosed from '~icons/ion/lock-closed';

import type { CosmeticGridItem, PetGridItem } from './types';
import type { AppearanceState } from './useAppearanceState';

const LONG_PRESS_MS = 500;
/** Long press (touch or mouse) and the context menu open the item's preview. */
function useLongPress(onLongPress: (() => void) | undefined) {
  const timerRef = useRef<number | null>(null);
  const firedRef = useRef(false);
  const cancel = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
  };
  if (onLongPress === undefined) return { handlers: {}, consumeClick: () => false };
  return {
    handlers: {
      onPointerDown: () => {
        firedRef.current = false;
        cancel();
        timerRef.current = window.setTimeout(() => {
          firedRef.current = true;
          onLongPress();
        }, LONG_PRESS_MS);
      },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onContextMenu: (event: { preventDefault: () => void }) => {
        event.preventDefault();
        cancel();
        if (!firedRef.current) onLongPress();
        firedRef.current = true;
      },
    },
    /** True once after a long press, so its trailing click does not also select. */
    consumeClick: () => {
      const fired = firedRef.current;
      firedRef.current = false;
      return fired;
    },
  };
}

interface PickerCellProps {
  /** The accessible name; locked items do not reveal theirs. */
  readonly label: string;
  /** The caption under the thumbnail, or none (avatars). */
  readonly caption?: string;
  readonly unlocked: boolean;
  readonly rarity: Rarity | null;
  readonly isSelected: boolean;
  /** The equipped item while nothing is selected. */
  readonly showActive: boolean;
  /** A check badge on the equipped item. */
  readonly showCheck?: boolean;
  /** Leaves room around the thumbnail for artwork drawn past its edge (avatar frames). */
  readonly inset?: boolean;
  /** The thumbnail is a bare avatar (the avatar grid): the cell is concentric with it. */
  readonly holdsAvatar?: boolean;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
  readonly testId?: string;
  readonly children: ReactNode;
}

function PickerCell({
  label,
  caption,
  unlocked,
  rarity,
  isSelected,
  showActive,
  showCheck = false,
  inset = false,
  holdsAvatar = false,
  onPress,
  onLongPress,
  testId,
  children,
}: PickerCellProps) {
  const longPress = useLongPress(onLongPress);
  // The face's class is spelled out in the JSX, not taken from a constant: the press lock reads a
  // face's class from the JSX literal (PRESS_SELECTORS, components/pressSelectors.mjs).
  return (
    <Pressable
      pressFeedback="face"
      {...longPress.handlers}
      fullWidth
      aria-label={label}
      aria-pressed={isSelected}
      data-testid={testId}
      onClick={() => {
        if (!longPress.consumeClick()) onPress();
      }}
    >
      <span
        className={holdsAvatar ? `appearance-cell ${AVATAR_CONCENTRIC_CLASS}` : 'appearance-cell'}
        data-active={showActive}
        style={{
          '--rest-shadow': getRarityGlow(rarity),
          '--rest-fill': isSelected && rarity !== null ? getRaritySelectedTint(rarity) : undefined,
        }}
      >
        <RarityCellBg rarity={rarity} />
        <span className="appearance-cell-thumb" data-inset={inset} data-locked={!unlocked}>
          {children}
        </span>
        {caption !== undefined && (
          <span className="appearance-cell-caption" data-locked={!unlocked}>
            {unlocked ? caption : '???'}
          </span>
        )}
        {!unlocked && (
          <span className="appearance-cell-lock">
            <IconLockClosed aria-hidden />
          </span>
        )}
        {(isSelected || showCheck) && (
          <span
            className="appearance-cell-check"
            data-state={isSelected ? 'selected' : 'active'}
            aria-hidden
          >
            <IconCheckmark aria-hidden />
            <span>{isSelected ? '已选' : '已装备'}</span>
          </span>
        )}
      </span>
    </Pressable>
  );
}

function NoneThumb() {
  return (
    <span className="appearance-cell-icon">
      <IconCloseCircleOutline aria-hidden />
    </span>
  );
}

function itemLabel(item: CosmeticGridItem<string>): string {
  return item.unlocked ? item.name : '未解锁';
}

interface PickerPanelProps {
  readonly state: AppearanceState;
  readonly productUi: ClientProductUi;
  readonly userId: string;
  /**
   * The upload's key in the page's write group: it asks for the file (the file picker), then is
   * busy while the picked file uploads.
   */
  readonly uploadKey: SubmitKey;
}

/** The first avatar cell of an editable account: upload (or replace) the custom avatar. */
function UploadCell({
  hasCustomAvatar,
  uploadKey,
}: {
  readonly hasCustomAvatar: boolean;
  readonly uploadKey: SubmitKey;
}) {
  // The face's class is spelled out for the press lock, as in PickerCell.
  return (
    <Pressable
      pressFeedback="face"
      fullWidth
      aria-label={hasCustomAvatar ? '更换自定义头像' : '上传自定义头像'}
      submit={uploadKey}
    >
      <span className={`appearance-cell ${AVATAR_CONCENTRIC_CLASS}`}>
        <span className="appearance-cell-thumb">
          <span className={`appearance-cell-upload ${AVATAR_CONCENTRIC_CLASS}`}>
            <IconCameraOutline aria-hidden />
            <span>{hasCustomAvatar ? '更换' : '上传'}</span>
          </span>
        </span>
      </span>
    </Pressable>
  );
}

/** The avatar grid runs past the first screen: cells after it load lazily (`collectionGrid.ts`). */
function AvatarCells({ state, productUi, userId }: PickerPanelProps) {
  return state.avatarGrid.map((item, index) => {
    if (item.type === 'default') {
      return (
        <PickerCell
          key={item.key}
          holdsAvatar
          label="默认头像"
          unlocked
          rarity={null}
          isSelected={state.selected === 'default'}
          showActive={false}
          showCheck={state.isDefaultActive && state.selected !== 'default'}
          onPress={() => state.handleSelectAvatar('default')}
        >
          <Avatar userId={userId} avatarUrl={null} size="fill" />
        </PickerCell>
      );
    }
    if (item.type === 'custom') {
      return (
        <PickerCell
          key={item.key}
          holdsAvatar
          label="自定义头像"
          unlocked
          rarity={null}
          isSelected={state.selected === 'custom'}
          showActive={false}
          showCheck={state.isCustomActive && state.selected !== 'custom'}
          onPress={() => state.handleSelectAvatar('custom')}
        >
          <Avatar
            userId={userId}
            avatarUrl={state.customAvatarUrl}
            size="fill"
            loading={collectionCellLoading(index)}
          />
        </PickerCell>
      );
    }
    const { avatarId } = item;
    const unlocked = state.unlockedAvatars.has(avatarId);
    const isSelected = state.selected === avatarId;
    return (
      <PickerCell
        key={item.key}
        holdsAvatar
        label={unlocked ? productUi.getAvatarDisplayName(avatarId) : '未解锁头像'}
        unlocked={unlocked}
        rarity={getItemRarity(avatarId)}
        isSelected={isSelected}
        showActive={false}
        showCheck={avatarId === state.currentAvatarId && !isSelected && unlocked}
        onPress={() => state.handleSelectAvatar(avatarId)}
        onLongPress={() => state.setPreviewAvatarId(avatarId)}
      >
        <span>
          <Avatar
            userId={userId}
            avatarUrl={makeBuiltinAvatarUrl(avatarId)}
            size="fill"
            loading={collectionCellLoading(index)}
          />
        </span>
      </PickerCell>
    );
  });
}

/** Frame, flair and seat-entrance grids: each item's still, a frame around the user's avatar. */
function StillGrid({
  tab,
  items,
  selection,
  onSelect,
  previewAvatarUrl,
  userId,
}: {
  readonly tab: 'frame' | 'flair' | 'seatAnimation';
  readonly items: readonly CosmeticGridItem<string>[];
  readonly selection: string | null;
  readonly onSelect: (id: string) => void;
  readonly previewAvatarUrl: string | null;
} & Pick<PickerPanelProps, 'userId'>) {
  const rewardType = REWARD_TYPE_OF_COSMETIC_TAB[tab];
  return items.map((item, index) => (
    <PickerCell
      key={item.id}
      label={itemLabel(item)}
      caption={item.name}
      unlocked={item.unlocked}
      rarity={item.rarity}
      isSelected={selection === item.id}
      showActive={item.isActive && selection === null}
      showCheck={item.isActive && selection !== item.id}
      inset
      testId={TESTIDS.appearanceStillCell(item.id)}
      onPress={() => onSelect(item.id)}
    >
      {item.id === 'none' ? (
        <NoneThumb />
      ) : (
        <span>
          <RewardStill
            reward={stillRewardOf(rewardType, item.id)}
            frameAvatar={{ userId, avatarUrl: previewAvatarUrl }}
            loading={collectionCellLoading(index)}
          />
        </span>
      )}
    </PickerCell>
  ));
}

function NameStyleGrid({ state }: Pick<PickerPanelProps, 'state'>) {
  return state.nameStyleGrid.map((item) => (
    <PickerCell
      key={item.id}
      label={itemLabel(item)}
      caption={item.name}
      unlocked={item.unlocked}
      rarity={item.rarity}
      isSelected={state.selectedNameStyle === item.id}
      showActive={item.isActive && state.selectedNameStyle === null}
      showCheck={item.isActive && state.selectedNameStyle !== item.id}
      onPress={() => state.handleSelectNameStyle(item.id)}
    >
      {item.id === 'none' ? (
        <NoneThumb />
      ) : (
        <span className="appearance-cell-name-style">
          <NameStyleText styleId={item.id}>{item.name}</NameStyleText>
        </span>
      )}
    </PickerCell>
  ));
}

function PetGrid({ state }: Pick<PickerPanelProps, 'state'>) {
  return state.petGrid.map((item: PetGridItem) => (
    <PickerCell
      key={item.id}
      label={itemLabel(item)}
      caption={item.name}
      unlocked={item.unlocked}
      rarity={item.rarity}
      isSelected={state.selectedPet === item.id}
      showActive={item.isActive && state.selectedPet === null}
      showCheck={item.isActive && state.selectedPet !== item.id}
      onPress={() => state.handleSelectPet(item.id)}
    >
      <span className="appearance-cell-icon" data-locked={!item.unlocked}>
        <IonIcon name={item.icon} />
      </span>
    </PickerCell>
  ));
}

/** The active category's grid. */
export function AppearancePickerGrid(props: PickerPanelProps) {
  const { state } = props;
  const stillProps = { previewAvatarUrl: state.previewAvatarUrl, userId: props.userId };
  switch (state.activeTab) {
    case 'avatar':
      return (
        <div className={`appearance-grid ${COLLECTION_GRID_CLASS}`}>
          {!state.readOnly && state.rarityFilter === 'all' && (
            <UploadCell
              hasCustomAvatar={state.customAvatarUrl !== null}
              uploadKey={props.uploadKey}
            />
          )}
          <AvatarCells {...props} />
        </div>
      );
    case 'frame':
      return (
        <div className={`appearance-grid ${COLLECTION_GRID_CLASS}`}>
          <StillGrid
            tab="frame"
            items={state.frameGrid}
            selection={state.selectedFrame}
            onSelect={state.handleSelectFrame}
            {...stillProps}
          />
        </div>
      );
    case 'flair':
      return (
        <div className={`appearance-grid ${COLLECTION_GRID_CLASS}`}>
          <StillGrid
            tab="flair"
            items={state.flairGrid}
            selection={state.selectedFlair}
            onSelect={state.handleSelectFlair}
            {...stillProps}
          />
        </div>
      );
    case 'nameStyle':
      return (
        <div className={`appearance-grid ${COLLECTION_GRID_CLASS}`}>
          <NameStyleGrid state={state} />
        </div>
      );
    case 'effect':
      return (
        <div className={`appearance-grid ${COLLECTION_GRID_CLASS}`}>
          <PetGrid state={state} />
        </div>
      );
    case 'seatAnimation':
      return (
        <div className={`appearance-grid ${COLLECTION_GRID_CLASS}`}>
          <StillGrid
            tab="seatAnimation"
            items={state.seatAnimationGrid}
            selection={state.selectedSeatAnimation}
            onSelect={state.handleSelectSeatAnimation}
            {...stillProps}
          />
        </div>
      );
  }
}
