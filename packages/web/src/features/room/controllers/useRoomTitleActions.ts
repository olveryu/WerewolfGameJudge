/** Shared room title gestures: admin navigation and password-gated debug visibility. */

import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';

import { pressSubmitKey, useKeyGroup } from '@/components/keyGroup';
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
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const navigate = useNavigate();
  const { onPress: handleTitlePress, reset: resetAdminShortcut } = useAdminShortcut(() => {
    void navigate('/admin');
  });
  // The verification is this group's one key: pressed by the long press with a cached credential,
  // or from the prompt's answer (the prompt only asks and closes). A second long press while it runs
  // is held, not run twice.
  const keys = useKeyGroup('调试日志');
  const verify = (credential: string) =>
    pressSubmitKey(keys, {
      key: 'verify',
      label: '打开调试日志',
      action: () => verifyAndToggle(credential),
    });

  const verifyAndToggle = async (credential: string) => {
    try {
      const valid = await verifyAdminPassword(credential);
      if (!mounted.current) return;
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
    if (keys.running() !== null) {
      // The title is a gesture surface, not a key that can be drawn held.
      roomScreenLog.info('Title long press held while the admin credential is verified');
      return;
    }
    const cached = readAdminCredential();
    if (cached) {
      verify(cached);
      return;
    }
    showPrompt('管理员密码', {
      placeholder: '请输入管理员密码',
      onConfirm: (value: string) => {
        const credential = value.trim();
        if (credential) verify(credential);
      },
    });
  };

  return { handleTitlePress, handleTitleLongPress };
}
