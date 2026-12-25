/** Appearance page writes: avatar upload and saving the combined draft. */
import type { PetSelection } from '@game-judge/game-engine/product/rewards';
import { useEffect, useRef } from 'react';

import { toast } from '@/components/AppToaster';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { refreshSavedProfile } from '@/features/account/accountMutations';
import { syncActiveRoomProfile } from '@/features/account/syncActiveRoomProfile';
import type { ActiveRoomAccountSnapshot } from '@/features/room/model/RoomAccountCapability';
import { showErrorToast } from '@/utils/alertPresets';
import { getUserFacingMessage } from '@/utils/errorUtils';
import { createLogger } from '@/utils/logger';

import type { Selection } from './types';

const appearanceLog = createLogger('Appearance');

/** The account fields the appearance page writes. */
interface AppearanceProfilePatch {
  avatarUrl?: string;
  avatarFrame?: string;
  seatFlair?: string;
  nameStyle?: string;
  equippedEffect?: string;
  seatAnimation?: string;
}

interface AppearanceSaveParams {
  readonly selected: Selection;
  readonly selectedFrame: Selection;
  readonly selectedFlair: Selection;
  readonly selectedNameStyle: Selection;
  readonly selectedPet: PetSelection | null;
  readonly selectedSeatAnimation: Selection;
  readonly hasSelection: boolean;
  readonly customAvatarUrl: string | null;
  readonly updateProfile: (patch: AppearanceProfilePatch) => Promise<unknown>;
  readonly uploadAvatar: (file: File) => Promise<string>;
  readonly onAvatarUploaded: (url: string) => void;
  readonly refreshUser: () => Promise<void>;
  readonly activeRoom: ActiveRoomAccountSnapshot;
  readonly goBack: () => void;
}

/** `none` clears the item (empty string); null leaves it unchanged. */
function toPatchValue(selection: Selection): string | undefined {
  if (selection === null) return undefined;
  return selection === 'none' ? '' : selection;
}

function resolveAvatarUrl(selected: Selection, customAvatarUrl: string | null): string | undefined {
  if (selected === 'default') return '';
  if (selected === 'custom') return customAvatarUrl ?? undefined;
  return selected === null ? undefined : makeBuiltinAvatarUrl(selected);
}

/** Drops unchanged fields so the account write only carries the draft. */
function definedFields(patch: AppearanceProfilePatch): AppearanceProfilePatch {
  return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
}

interface SaveScope {
  isActive: boolean;
}

/**
 * Appearance writes. Each task stops after any await once the page unmounts; a failure keeps the
 * draft so the user can retry. One write at a time is the page's key group (`useKeyGroup` in
 * AppearancePage), which owns every key that starts one.
 */
export function useAppearanceSave(params: AppearanceSaveParams) {
  const lifetime = useRef<SaveScope | null>(null);
  useEffect(() => {
    const scope: SaveScope = { isActive: true };
    lifetime.current = scope;
    return () => {
      scope.isActive = false;
    };
  }, []);

  /** The mounted page's scope; a write starts only from a key of the mounted page. */
  const beginTask = (): SaveScope => {
    const scope = lifetime.current;
    if (scope === null || !scope.isActive) {
      throw new Error('[FAIL-FAST] Appearance write started outside the mounted page');
    }
    return scope;
  };

  const handleUpload = async (file: File) => {
    const scope = beginTask();
    try {
      const url = await params.uploadAvatar(file);
      if (!scope.isActive) return;
      params.onAvatarUploaded(url);
      const isProfileRefreshed = await refreshSavedProfile(params.refreshUser);
      if (!scope.isActive) return;
      const roomSynced = await syncActiveRoomProfile(params.activeRoom, { avatarUrl: url });
      if (!scope.isActive) return;
      if (!isProfileRefreshed) toast.warning('头像已保存，资料刷新失败');
      else if (roomSynced) toast.success('头像已更新');
      else toast.warning('头像已保存，房间内同步失败');
    } catch (error: unknown) {
      if (!scope.isActive) return;
      appearanceLog.error('Avatar upload failed', {}, error);
      showErrorToast('上传失败', getUserFacingMessage(error));
    }
  };

  const handleConfirm = async () => {
    if (!params.hasSelection) {
      throw new Error('[FAIL-FAST] Appearance confirm requires a pending selection');
    }
    const scope = beginTask();
    try {
      const patch = definedFields({
        avatarUrl: resolveAvatarUrl(params.selected, params.customAvatarUrl),
        avatarFrame: toPatchValue(params.selectedFrame),
        seatFlair: toPatchValue(params.selectedFlair),
        nameStyle: toPatchValue(params.selectedNameStyle),
        equippedEffect: toPatchValue(params.selectedPet),
        seatAnimation: toPatchValue(params.selectedSeatAnimation),
      });
      if (Object.keys(patch).length > 0) await params.updateProfile(patch);
      if (!scope.isActive) return;
      const isProfileRefreshed = await refreshSavedProfile(params.refreshUser);
      if (!scope.isActive) return;
      const roomSynced =
        Object.keys(patch).length === 0 ||
        (await syncActiveRoomProfile(params.activeRoom, {
          avatarUrl: patch.avatarUrl,
          avatarFrame: patch.avatarFrame,
          seatFlair: patch.seatFlair,
          nameStyle: patch.nameStyle,
          revealEffect: patch.equippedEffect,
          seatAnimation: patch.seatAnimation,
        }));
      if (!scope.isActive) return;
      if (!isProfileRefreshed) toast.warning('形象已保存，资料刷新失败');
      else if (!roomSynced) toast.warning('形象已保存，游戏内可能需要重新入座刷新');
      else toast.success('形象已更新');
      params.goBack();
    } catch (error: unknown) {
      if (!scope.isActive) return;
      appearanceLog.error('Appearance save failed', {}, error);
      showErrorToast('保存失败', getUserFacingMessage(error));
    }
  };

  const handleConfirmUnavailable = () => {
    if (params.hasSelection) {
      throw new Error('[FAIL-FAST] Appearance unavailable feedback requires no pending selection');
    }
    toast.info('未做更改');
  };

  return {
    handleUpload,
    handleConfirm,
    handleConfirmUnavailable,
  };
}
