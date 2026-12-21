import { useNavigate } from 'react-router';

import { useAdminShortcut } from '@/features/admin/hooks/useAdminShortcut';

export function useRoomTitleActions() {
  const navigate = useNavigate();
  const { onPress: handleTitlePress } = useAdminShortcut(() => {
    void navigate('/admin');
  });
  return { handleTitlePress };
}
