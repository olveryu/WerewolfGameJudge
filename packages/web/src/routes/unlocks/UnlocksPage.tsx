import './UnlocksPage.css';

import { useQuery } from '@tanstack/react-query';
import { Suspense, use, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';

import album from '@/assets/journal/album.webp';
import tide from '@/assets/journal/sea.svg';
import { Avatar } from '@/components/avatar/Avatar';
import { AVATAR_CONCENTRIC_CLASS } from '@/components/avatar/avatarConcentric';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { Button } from '@/components/Button';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import { ScreenHeader } from '@/components/ScreenHeader';
import { PlacedHeading } from '@/components/SectionHeading';
import { Spinner } from '@/components/Spinner';
import { TabPanel, Tabs } from '@/components/Tabs';
import { RARITY_VISUAL } from '@/config/rarityVisual';
import { useAuthContext } from '@/contexts/AuthContext';
import { userUnlocksOptions } from '@/features/account/queries/accountQueryOptions';
import { ownUnlockedItems, useUserStatsQuery } from '@/features/account/queries/useUserStatsQuery';
import { COLLECTION_GRID_CLASS, collectionCellLoading } from '@/features/product/collectionGrid';
import {
  type CosmeticTab,
  cosmeticTab,
  CosmeticTabList,
  parseCosmeticTab,
  type RarityFilter,
  REWARD_TYPE_OF_COSMETIC_TAB,
} from '@/features/product/components/CosmeticTabs';
import {
  RewardStill,
  type StillReward,
  stillRewardOf,
} from '@/features/product/components/RewardStill';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import { roomPath } from '@/features/room/navigation/roomFlowNavigation';
import { TESTIDS } from '@/testids';

import {
  buildUnlockedSet,
  buildUnlockItems,
  filterUnlockItems,
  summarizeProgress,
  type UnlockItem,
} from './unlockItems';

interface ThumbProps {
  readonly item: UnlockItem;
  /** The cell's place in the grid: cells after the first screen load lazily. */
  readonly index: number;
  readonly tab: CosmeticTab;
}

/** What a cell previews: an avatar, a stage-drawn reward's still, or its name. */
type ThumbContent =
  | { readonly kind: 'avatar' }
  | { readonly kind: 'still'; readonly reward: StillReward }
  | { readonly kind: 'text' };

function thumbContentOf(item: UnlockItem, tab: CosmeticTab): ThumbContent {
  const rewardType = REWARD_TYPE_OF_COSMETIC_TAB[tab];
  switch (rewardType) {
    case 'avatar':
      return { kind: 'avatar' };
    case 'nameStyle':
      return { kind: 'text' };
    default:
      return { kind: 'still', reward: stillRewardOf(rewardType, item.id) };
  }
}

function UnlockThumb({ item, index, content }: ThumbProps & { readonly content: ThumbContent }) {
  switch (content.kind) {
    case 'avatar':
      return (
        <span className="unlocks-thumb" data-locked={!item.unlocked}>
          <Avatar
            userId={item.id}
            avatarUrl={makeBuiltinAvatarUrl(item.id)}
            size="fill"
            loading={collectionCellLoading(index)}
          />
        </span>
      );
    case 'text':
      return (
        <span className="unlocks-thumb unlocks-thumb-text" data-locked={!item.unlocked}>
          {item.unlocked ? <NameStyleText styleId={item.id}>松月</NameStyleText> : '墨'}
        </span>
      );
    case 'still':
      return (
        <span className="unlocks-thumb" data-locked={!item.unlocked}>
          <RewardStill reward={content.reward} loading={collectionCellLoading(index)} />
        </span>
      );
  }
}

/** A cell previewing an avatar (bare or framed): its corners are concentric with it. */
const AVATAR_CELL_FRAME_CLASS = `unlocks-cell-frame ${AVATAR_CONCENTRIC_CLASS}`;

function UnlockCell(props: ThumbProps) {
  const { item, tab } = props;
  const content = thumbContentOf(item, tab);
  const holdsAvatar =
    content.kind === 'avatar' || (content.kind === 'still' && content.reward.kind === 'frame');
  return (
    <li
      className="unlocks-cell"
      aria-label={item.unlocked ? item.displayName : '未解锁'}
      aria-description={item.unlocked ? RARITY_VISUAL[item.rarity].label : undefined}
    >
      <span
        className={holdsAvatar ? AVATAR_CELL_FRAME_CLASS : 'unlocks-cell-frame'}
        data-kind={content.kind}
        aria-hidden
      >
        <UnlockThumb {...props} content={content} />
      </span>
      <span
        className="unlocks-cell-name"
        data-locked={!item.unlocked}
        aria-hidden
        style={{ '--rarity-color': item.unlocked ? RARITY_VISUAL[item.rarity].color : undefined }}
      >
        {tab === 'nameStyle' && item.unlocked ? (
          <NameStyleText styleId={item.id}>{item.displayName}</NameStyleText>
        ) : item.unlocked ? (
          item.displayName
        ) : (
          <>
            <InkIcon name="lock" />
            未解锁
          </>
        )}
      </span>
    </li>
  );
}

function SummaryCard({
  category,
  items,
  isViewer,
}: {
  readonly category: CosmeticTab;
  readonly items: readonly UnlockItem[];
  readonly isViewer: boolean;
}) {
  const { unlockedCount, totalCount, percent } = summarizeProgress(items);
  return (
    <div className="unlocks-summary ink-scene">
      <InkWash src={tide} className="ink-landscape" />
      <InkWash src={album} className="unlocks-album" />
      <div className="unlocks-summary-body">
        <span className="unlocks-summary-owner">{isViewer ? 'TA 的藏册' : '我的藏册'}</span>
        <PlacedHeading className="unlocks-summary-title">
          {cosmeticTab(category).label}进度
        </PlacedHeading>
        <p className="unlocks-summary-subtitle">
          {unlockedCount === totalCount ? '本类已集齐' : '已收集'} · {percent}%
        </p>
      </div>
      <div className="unlocks-summary-meter">
        <progress className="unlocks-summary-bar" max={100} value={percent} aria-label="收集进度" />
        <span className="unlocks-summary-ring">
          {unlockedCount}/{totalCount}
        </span>
      </div>
    </div>
  );
}

interface UnlocksContentProps {
  readonly unlockedItems: readonly string[];
  readonly isViewer: boolean;
}

function UnlocksContent({ unlockedItems, isViewer }: UnlocksContentProps) {
  const productUi = use(loadClientProductUi());
  const [activeTab, setActiveTab] = useState<CosmeticTab>('avatar');
  const [rarityFilter, setRarityFilter] = useState<RarityFilter>('all');
  const items = buildUnlockItems(activeTab, buildUnlockedSet(unlockedItems), productUi);
  const filteredItems = filterUnlockItems(items, rarityFilter);
  const noMatches = rarityFilter !== 'all' && items.length > 0 && filteredItems.length === 0;

  const changeTab = (tab: CosmeticTab) => {
    setActiveTab(tab);
    setRarityFilter('all');
  };

  return (
    <div className="unlocks-body">
      <div className="unlocks-scroll">
        <Tabs value={activeTab} onValueChange={(value) => changeTab(parseCosmeticTab(value))}>
          <SummaryCard category={activeTab} items={items} isViewer={isViewer} />
          <CosmeticTabList activeTab={activeTab} value={rarityFilter} onChange={setRarityFilter} />
          <TabPanel value={activeTab}>
            <div role="status" className={noMatches ? 'unlocks-status' : 'visually-hidden'}>
              {noMatches && '本类没有符合该稀有度的物品'}
            </div>
            {!noMatches && (
              <ul className={`unlocks-grid ${COLLECTION_GRID_CLASS}`}>
                {filteredItems.map((item, index) => (
                  <UnlockCell key={item.id} item={item} tab={activeTab} index={index} />
                ))}
              </ul>
            )}
          </TabPanel>
        </Tabs>
      </div>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="unlocks-status">
      <Spinner label="正在加载收藏" />
    </div>
  );
}

interface UnlocksQueryState {
  readonly unlockedItems: readonly string[] | undefined;
  readonly isError: boolean;
  readonly refetch: () => Promise<unknown>;
}

/** Waits for the unlock list, then shows the collection. */
function UnlocksLoader({
  query,
  isViewer,
}: {
  readonly query: UnlocksQueryState;
  readonly isViewer: boolean;
}) {
  const keys = useKeyGroup('收藏');
  if (query.unlockedItems === undefined) {
    return query.isError ? (
      <div className="unlocks-status">
        <p role="alert">收藏加载失败</p>
        <KeyGroupProvider group={keys}>
          <Button submit={{ key: 'retry', label: '重试加载收藏', action: () => query.refetch() }}>
            重试
          </Button>
        </KeyGroupProvider>
      </div>
    ) : (
      <LoadingState />
    );
  }
  return (
    <Suspense fallback={<LoadingState />}>
      <UnlocksContent unlockedItems={query.unlockedItems} isViewer={isViewer} />
    </Suspense>
  );
}

/** Another player's collection, opened from their profile card in a room. */
function ViewerUnlocks({ userId }: { readonly userId: string }) {
  const query = useQuery(userUnlocksOptions(userId));
  return (
    <UnlocksLoader
      query={{
        unlockedItems: query.data?.unlockedItems,
        isError: query.isError,
        refetch: query.refetch,
      }}
      isViewer
    />
  );
}

/** The signed-in player's own collection; guests see only the free items. */
function SelfUnlocks() {
  const auth = useAuthContext();
  const stats = useUserStatsQuery();
  return (
    <UnlocksLoader
      query={{
        unlockedItems: ownUnlockedItems(auth, stats.data),
        isError: stats.isError,
        refetch: stats.refetch,
      }}
      isViewer={false}
    />
  );
}

/**
 * Unlocks: every collection item by category with the owned share. Without a `userId` it shows
 * the signed-in player's own collection (back to settings); with `userId` and `displayName`
 * search params it shows another player's (back to the room it was opened from).
 */
export function UnlocksPage() {
  const { roomCode } = useParams();
  const [searchParams] = useSearchParams();
  const viewingUserId = searchParams.get('userId');
  const viewingDisplayName = searchParams.get('displayName');
  const isViewer = viewingUserId !== null;
  const settingsPath = roomCode === undefined ? '/settings' : `/settings/${roomCode}`;
  const viewerParentPath = roomCode === undefined ? '/' : roomPath(roomCode);
  return (
    <div className="unlocks-page" data-testid={TESTIDS.unlocksScreen}>
      <ScreenHeader
        title={isViewer ? `${viewingDisplayName ?? 'TA'}的收藏` : '解锁一览'}
        parentPath={isViewer ? viewerParentPath : settingsPath}
      />
      {isViewer ? <ViewerUnlocks userId={viewingUserId} /> : <SelfUnlocks />}
    </div>
  );
}
