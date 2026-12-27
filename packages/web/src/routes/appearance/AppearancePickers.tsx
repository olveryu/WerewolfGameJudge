/** The appearance page's picker grids: one cell component, a thumbnail per category. */
import { getItemRarity, type Rarity } from '@game-judge/game-engine/product/rewards';
import { type ReactNode, useRef } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { InkIcon } from '@/components/InkIcon';
import type { SubmitKey } from '@/components/keyPress';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import { Pressable } from '@/components/Pressable';
import { RARITY_VISUAL } from '@/config/rarityVisual';
import { COLLECTION_GRID_CLASS, collectionCellLoading } from '@/features/product/collectionGrid';
import { REWARD_TYPE_OF_COSMETIC_TAB } from '@/features/product/components/CosmeticTabs';
import { RewardStill, stillRewardOf } from '@/features/product/components/RewardStill';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { TESTIDS } from '@/testids';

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
  readonly unlocked: boolean;
  readonly rarity: Rarity | null;
  readonly isSelected: boolean;
  readonly isEquipped: boolean;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
  readonly testId?: string;
  readonly children?: ReactNode;
  readonly caption?: ReactNode;
}

function PickerCell({
  label,
  unlocked,
  rarity,
  isSelected,
  isEquipped,
  onPress,
  onLongPress,
  testId,
  children,
  caption = label,
}: PickerCellProps) {
  const longPress = useLongPress(onLongPress);
  const rarityLabel = unlocked && rarity !== null ? RARITY_VISUAL[rarity].label : undefined;
  const description = isEquipped
    ? rarityLabel
      ? `已装备，${rarityLabel}`
      : '已装备'
    : rarityLabel;
  // The face's class is spelled out in the JSX, not taken from a constant: the press lock reads a
  // face's class from the JSX literal (PRESS_SELECTORS, components/pressSelectors.mjs).
  return (
    <Pressable
      pressFeedback="face"
      {...longPress.handlers}
      fullWidth
      aria-label={label}
      aria-description={description}
      aria-pressed={isSelected}
      data-testid={testId}
      onClick={() => {
        if (!longPress.consumeClick()) onPress();
      }}
    >
      <span
        className="appearance-cell"
        style={{
          '--rarity-color': unlocked && rarity !== null ? RARITY_VISUAL[rarity].color : undefined,
        }}
      >
        {children != null && (
          <span className="appearance-cell-thumb" data-locked={!unlocked}>
            {children}
          </span>
        )}
        <span className="appearance-cell-caption" data-locked={!unlocked}>
          {unlocked ? caption : '未解锁'}
        </span>
        {!unlocked && (
          <span className="appearance-cell-lock" aria-hidden>
            <InkIcon name="lock" />
          </span>
        )}
        {isEquipped && (
          <span className="appearance-cell-equipped" aria-hidden>
            已装备
          </span>
        )}
        {isSelected && (
          <span className="appearance-cell-check" aria-hidden>
            <InkIcon name="check" />
          </span>
        )}
      </span>
    </Pressable>
  );
}

function NoneThumb() {
  return (
    <span className="appearance-cell-icon">
      <InkIcon name="close" />
    </span>
  );
}

function itemLabel(item: CosmeticGridItem<string>): string {
  return item.unlocked ? item.name : '未解锁';
}

interface PickerPanelProps {
  readonly state: AppearanceState;
  readonly displayName: string;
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
      <span className="appearance-cell">
        <span className="appearance-cell-thumb">
          <span className="appearance-cell-upload">
            <InkIcon name="camera" />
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
          label="默认头像"
          unlocked
          rarity={null}
          isSelected={state.selected === 'default'}
          isEquipped={state.isDefaultActive}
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
          label="自定义头像"
          unlocked
          rarity={null}
          isSelected={state.selected === 'custom'}
          isEquipped={state.isCustomActive}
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
        label={unlocked ? productUi.getAvatarDisplayName(avatarId) : '未解锁头像'}
        unlocked={unlocked}
        rarity={getItemRarity(avatarId)}
        isSelected={isSelected}
        isEquipped={avatarId === state.currentAvatarId && unlocked}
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
      unlocked={item.unlocked}
      rarity={item.rarity}
      isSelected={selection === item.id}
      isEquipped={item.isActive}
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

function NameStyleGrid({ state, displayName }: Pick<PickerPanelProps, 'state' | 'displayName'>) {
  return state.nameStyleGrid.map((item) => (
    <PickerCell
      key={item.id}
      label={itemLabel(item)}
      unlocked={item.unlocked}
      rarity={item.rarity}
      isSelected={state.selectedNameStyle === item.id}
      isEquipped={item.isActive}
      onPress={() => state.handleSelectNameStyle(item.id)}
      caption={
        item.id === 'none' ? (
          itemLabel(item)
        ) : (
          <NameStyleText styleId={item.id}>{displayName}</NameStyleText>
        )
      }
    />
  ));
}

function PetGrid({ state }: Pick<PickerPanelProps, 'state'>) {
  return state.petGrid.map((item: PetGridItem, index) => (
    <PickerCell
      key={item.id}
      label={itemLabel(item)}
      unlocked={item.unlocked}
      rarity={item.rarity}
      isSelected={state.selectedPet === item.id}
      isEquipped={item.isActive}
      onPress={() => state.handleSelectPet(item.id)}
    >
      {item.id === 'none' ? (
        <NoneThumb />
      ) : item.id === 'random' ? (
        <span className="appearance-cell-icon">
          <InkIcon name="dice" />
        </span>
      ) : (
        <span>
          <RewardStill
            reward={{ kind: 'pet', id: item.id }}
            loading={collectionCellLoading(index)}
          />
        </span>
      )}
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
          <NameStyleGrid state={state} displayName={props.displayName} />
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
