/** Shared room title gestures: admin navigation and password-gated debug visibility. */

import { useNavigate } from 'react-router';

import { useKeyGroup } from '@/components/useKeyGroup';
import { useAdminShortcut } from '@/features/admin/hooks/useAdminShortcut';
import { verifyAdminPassword } from '@/features/admin/services/adminAuth';
import {
  clearAdminCredential,
  readAdminCredential,
  writeAdminCredential,
} from '@/features/admin/services/adminCredentialStore';
import { showPrompt } from '@/utils/alert';
import { showErrorToast } from '@/utils/alertPresets';
import { debugLogStore } from '@/utils/debugLogStore';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

/** Compose title callbacks without reading or mutating game state. */
export function useRoomTitleActions() {
  const navigate = useNavigate();
  const { onPress: handleTitlePress, reset: resetAdminShortcut } = useAdminShortcut(() => {
    void navigate('/admin');
  });
  // A cached credential is verified with no dialog key to hold: the long press is the press of
  // this group's one key, so a second long press mid-verification is held, not run twice.
  const keys = useKeyGroup<'verify'>('调试日志');

  const verifyAndToggle = async (credential: string) => {
    try {
      const valid = await verifyAdminPassword(credential);
      if (!valid) {
        clearAdminCredential();
        roomScreenLog.warn('Admin password rejected');
        showErrorToast('打开调试日志失败', '管理员密码无效，请重试');
        return;
      }
      writeAdminCredential(credential);
      debugLogStore.toggleVisibility();
    } catch (error: unknown) {
      handleError(error, { label: '打开调试日志', logger: roomScreenLog });
    }
  };

  const handleTitleLongPress = () => {
    resetAdminShortcut();
    if (keys.pending !== null) {
      // The title is a gesture surface, not a key that can be drawn held.
      roomScreenLog.info('Title long press held while the admin credential is verified');
      return;
    }
    const cached = readAdminCredential();
    if (cached) {
      keys.key('verify', '打开调试日志', () => verifyAndToggle(cached)).onClick();
      return;
    }
    showPrompt('管理员密码', {
      placeholder: '请输入管理员密码',
      onConfirm: (value: string) => {
        const credential = value.trim();
        return credential ? verifyAndToggle(credential) : undefined;
      },
    });
  };

  return { handleTitlePress, handleTitleLongPress };
}
