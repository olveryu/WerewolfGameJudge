import { useLayoutEffect, useMemo, useRef } from 'react';

import { roomScreenLog } from '@/utils/logger';

/** An exit animation may keep a confirm key alive after its picker has closed. */
export function usePickerLifetime(scope: string | null) {
  const opening = useMemo(() => (scope === null ? null : { scope }), [scope]);
  const active = useRef(opening);
  useLayoutEffect(() => {
    active.current = opening;
    return () => {
      active.current = null;
    };
  }, [opening]);
  return () => {
    if (opening !== null && active.current === opening) return true;
    roomScreenLog.info('Ignored stale player picker callback', { scope });
    return false;
  };
}
