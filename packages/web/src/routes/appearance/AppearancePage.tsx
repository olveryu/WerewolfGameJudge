import './AppearancePage.css';

import { getItemRarity } from '@game-judge/game-engine/product/rewards';
import { type ChangeEvent, Suspense, use, useRef } from 'react';
import { useParams } from 'react-router';

import { Avatar } from '@/components/avatar/Avatar';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { InfoSheet } from '@/components/InfoSheet';
import type { KeyPress } from '@/components/keyPress';
import { ScreenHeader, useScreenBack } from '@/components/ScreenHeader';
import { Spinner } from '@/components/Spinner';
import { TabPanel, Tabs } from '@/components/Tabs';
import { useKeyGroup } from '@/components/useKeyGroup';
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

import { AppearanceFooter, HeroPreview, PetHeroPreview } from './AppearanceHero';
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
  /** Re-reads the collection after a failed background refresh. */
  readonly retryKey: KeyPress;
}

function AppearanceEditor({ user, unlockedIds, isRefreshError, retryKey }: AppearanceEditorProps) {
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
    heroPetOptionLabel: state.heroPetPresentation.label,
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
  const keys = useKeyGroup<'upload' | 'equip' | 'confirm'>('形象');
  // The upload starts from the file picker's change, not from the cell's press.
  const uploadKey = keys.state('upload');

  const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Reset so picking the same file again still fires `change`.
    input.value = '';
    if (file !== undefined) keys.key('upload', '上传头像', () => save.handleUpload(file)).onClick();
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
            {isRefreshError && <Button {...retryKey}>藏品刷新失败，重试</Button>}
            {state.activeTab === 'effect' ? (
              <PetHeroPreview
                state={state}
                userId={userId}
                sceneHostRef={sceneHostRef}
                scrollRootRef={scrollRootRef}
                equipKey={keys.key('equip', '装备宠物', save.handleEquipPet)}
                onEquipUnavailable={save.handleEquipPetUnavailable}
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
              {/* The picks are the draft 确认使用 and 装备宠物 submit. The upload cell sits inside the
                  grid and must keep its focus while its own upload runs, so an upload does not
                  freeze the grid; a pick made meanwhile is left behind when the upload saves. */}
              <DraftFieldset
                label="外观选择"
                held={keys.pending === 'confirm' || keys.pending === 'equip'}
              >
                <AppearancePickerGrid
                  state={state}
                  productUi={productUi}
                  userId={userId}
                  sceneHostRef={sceneHostRef}
                  scrollRootRef={scrollRootRef}
                  uploadKey={uploadKey}
                  onUpload={() => fileInputRef.current?.click()}
                />
              </DraftFieldset>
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
            hasUser={user !== null}
            confirmKey={keys.key('confirm', '确认使用', save.handleConfirm)}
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
    </div>
  );
}

/** Loads the unlocked collection before the editor; guests and anonymous players skip it. */
function AppearanceSession() {
  const { user } = useAuthContext();
  const stats = useUserStatsQuery();
  const readOnly = user === null || user.isAnonymous;
  const keys = useKeyGroup<'retry'>('藏品');
  const retryKey = keys.key('retry', '重试加载藏品', () => stats.refetch());
  if (!readOnly && stats.data === undefined) {
    return stats.isError ? (
      <div className="appearance-query-status">
        <p role="alert">藏品加载失败</p>
        <Button {...retryKey}>重试</Button>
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
        retryKey={retryKey}
      />
    </Suspense>
  );
}

/**
 * Appearance: pick an avatar (or upload a custom one), frame, seat flair, name style, seat pet
 * and seat entrance, previewed with the room's own scene code. The preview, category tabs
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
