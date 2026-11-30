import './AppearancePage.css';

import { getItemRarity } from '@game-judge/game-engine/product/rewards';
import { type ChangeEvent, Suspense, use, useRef } from 'react';
import { useParams } from 'react-router';

import { Avatar } from '@/components/avatar/Avatar';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { Button } from '@/components/Button';
import { InfoSheet } from '@/components/InfoSheet';
import { ScreenHeader, useScreenBack } from '@/components/ScreenHeader';
import { Spinner } from '@/components/Spinner';
import { TabPanel, Tabs } from '@/components/Tabs';
import { useOverlayContent } from '@/components/useOverlayContent';
import { rarityStarLabel } from '@/config/rarityVisual';
import { useAuthContext, type User } from '@/contexts/AuthContext';
import { useUpdateProfile, useUploadAvatar } from '@/features/account/accountMutations';
import { useUserStatsQuery } from '@/features/account/queries/useUserStatsQuery';
import {
  CosmeticTabList,
  parseCosmeticTab,
  RarityFilterBar,
} from '@/features/product/components/CosmeticTabs';
import { ResidentSceneLayer } from '@/features/product/components/ResidentPreview';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { useActiveRoomAccount } from '@/games/clientModules';
import { TESTIDS } from '@/testids';

import { AppearanceFooter, EffectHeroPreview, HeroPreview } from './AppearanceHero';
import { AppearancePickerGrid } from './AppearancePickers';
import { useAppearanceSave } from './useAppearanceSave';
import { type AppearanceState, useAppearanceState } from './useAppearanceState';

const AVATAR_ACCEPT = 'image/jpeg,image/png,image/webp';
/** The previous client's preview overlay size. */
const AVATAR_PREVIEW_SIZE = 200;
/** Signed-out viewers still see the wolf-paw default, keyed like the previous client. */
const GUEST_USER_ID = 'anonymous';

function useParentPath(): string {
  const { roomCode } = useParams();
  return roomCode === undefined ? '/settings' : `/settings/${roomCode}`;
}

/** Long-press preview of a built-in avatar at full size. */
function AvatarPreviewSheet({
  state,
  productUi,
  userId,
}: {
  readonly state: AppearanceState;
  readonly productUi: ClientProductUi;
  readonly userId: string;
}) {
  const preview = useOverlayContent(state.previewAvatarId);
  const avatarId = preview.content;
  if (avatarId === null) return null;
  const name = productUi.getAvatarDisplayName(avatarId);
  return (
    <InfoSheet
      open={preview.open}
      title={name}
      onClose={() => state.setPreviewAvatarId(null)}
      onExitComplete={preview.onExitComplete}
      header={{
        description: rarityStarLabel(getItemRarity(avatarId)),
        closeLabel: `关闭${name}预览`,
      }}
    >
      <div className="appearance-avatar-preview">
        <Avatar
          userId={userId}
          avatarUrl={makeBuiltinAvatarUrl(avatarId)}
          size={AVATAR_PREVIEW_SIZE}
        />
      </div>
    </InfoSheet>
  );
}

interface AppearanceEditorProps {
  readonly user: User | null;
  readonly unlockedIds: readonly string[];
  readonly isRefreshError: boolean;
  readonly retry: () => void;
}

function AppearanceEditor({ user, unlockedIds, isRefreshError, retry }: AppearanceEditorProps) {
  const productUi = use(loadClientProductUi());
  const { refreshUser } = useAuthContext();
  const updateProfile = useUpdateProfile();
  const uploadAvatar = useUploadAvatar();
  const activeRoom = useActiveRoomAccount();
  const parentPath = useParentPath();
  const goBack = useScreenBack(parentPath);
  const state = useAppearanceState({ user, unlockedIds, productUi });
  const save = useAppearanceSave({
    ...state,
    heroEffectOptionLabel: state.heroEffectPresentation.label,
    updateProfile: (patch) => updateProfile.mutateAsync(patch),
    uploadAvatar: (file) => uploadAvatar.mutateAsync(file),
    refreshUser,
    activeRoom,
    goBack,
  });
  const sceneHostRef = useRef<HTMLDivElement>(null);
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const userId = user?.id ?? GUEST_USER_ID;
  const RevealEffectPreview = state.heroEffectPresentation.Preview;

  const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Reset so picking the same file again still fires `change`.
    input.value = '';
    if (file !== undefined) void save.handleUpload(file);
  };

  return (
    <div className="appearance-body">
      <ResidentSceneLayer hostRef={sceneHostRef} />
      <div ref={scrollRootRef} className="appearance-scroll">
        <Tabs
          value={state.activeTab}
          onValueChange={(value) => state.handleChangeTab(parseCosmeticTab(value))}
        >
          <div className="appearance-top">
            {isRefreshError && <Button onClick={retry}>藏品刷新失败，重试</Button>}
            {state.activeTab === 'effect' ? (
              <EffectHeroPreview
                state={state}
                userId={userId}
                sceneHostRef={sceneHostRef}
                scrollRootRef={scrollRootRef}
                saving={save.saving}
                onEquip={() => void save.handleEquipEffect()}
                onEquipUnavailable={save.handleEquipEffectUnavailable}
              />
            ) : (
              <HeroPreview
                state={state}
                userId={userId}
                displayName={user?.displayName ?? '玩家'}
                sceneHostRef={sceneHostRef}
                scrollRootRef={scrollRootRef}
              />
            )}
            <CosmeticTabList />
            <RarityFilterBar value={state.rarityFilter} onChange={state.setRarityFilter} />
          </div>
          <TabPanel value={state.activeTab} fill>
            <div className="appearance-panel">
              <AppearancePickerGrid
                state={state}
                productUi={productUi}
                userId={userId}
                sceneHostRef={sceneHostRef}
                scrollRootRef={scrollRootRef}
                onUpload={() => fileInputRef.current?.click()}
              />
            </div>
          </TabPanel>
        </Tabs>
      </div>
      <footer className="appearance-footer">
        <div className="appearance-footer-content">
          {state.hasSelection && (
            <p className="appearance-status" aria-live="polite">
              有未保存的更改
            </p>
          )}
          <AppearanceFooter
            readOnly={state.readOnly}
            hasSelection={state.hasSelection}
            saving={save.saving}
            hasUser={user !== null}
            onConfirm={() => void save.handleConfirm()}
            onConfirmUnavailable={save.handleConfirmUnavailable}
            onUpgrade={goBack}
          />
        </div>
      </footer>
      {!state.readOnly && (
        // eslint-disable-next-line react/forbid-elements -- native file picker primitive, hidden and opened by the upload button
        <input
          ref={fileInputRef}
          type="file"
          accept={AVATAR_ACCEPT}
          hidden
          data-testid={TESTIDS.appearanceAvatarInput}
          onChange={pickFile}
        />
      )}
      <AvatarPreviewSheet state={state} productUi={productUi} userId={userId} />
      {state.previewEffectId !== null && (
        <RevealEffectPreview
          effectId={state.previewEffectId}
          onComplete={state.closeEffectPreview}
        />
      )}
    </div>
  );
}

/** Loads the unlocked collection before the editor; guests and anonymous players skip it. */
function AppearanceSession() {
  const { user } = useAuthContext();
  const stats = useUserStatsQuery();
  const readOnly = user === null || user.isAnonymous;
  if (!readOnly && stats.data === undefined) {
    return stats.isError ? (
      <div className="appearance-query-status">
        <p role="alert">藏品加载失败</p>
        <Button loading={stats.isFetching} onClick={() => void stats.refetch()}>
          重试
        </Button>
      </div>
    ) : (
      <div className="appearance-query-status">
        <Spinner label="正在加载藏品" />
      </div>
    );
  }
  return (
    <Suspense
      fallback={
        <div className="appearance-query-status">
          <Spinner label="正在加载藏品" />
        </div>
      }
    >
      <AppearanceEditor
        user={user}
        unlockedIds={stats.data?.unlockedItems ?? []}
        isRefreshError={stats.isError}
        retry={() => void stats.refetch()}
      />
    </Suspense>
  );
}

/**
 * Appearance: pick an avatar (or upload a custom one), frame, seat flair, name style, reveal
 * effect and seat entrance, previewed with the room's own scene code. The preview, category tabs
 * and rarity filter stay in place while the grid scrolls (on short screens the whole page
 * scrolls), and nothing above the grid changes height once loaded. Opened from a room
 * (`/appearance/:roomCode`), it returns to that room's settings and applies saves to the room.
 */
export function AppearancePage() {
  const { user } = useAuthContext();
  return (
    <div className="appearance-page" data-testid={TESTIDS.appearanceScreen}>
      <ScreenHeader title="选择形象" parentPath={useParentPath()} />
      {/* A new account (or a bind) starts a fresh draft. */}
      <AppearanceSession key={`${user?.id ?? GUEST_USER_ID}:${user?.isAnonymous ?? true}`} />
    </div>
  );
}
