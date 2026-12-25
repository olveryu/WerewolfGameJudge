import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { roomScreenLog } from '@/utils/logger';

/** A retained handler may outlive a decision, even when the same picker later reopens. */
export function usePickerLifetime(scope: string | null) {
  const [opening, setOpening] = useState({ scope, run: 0 });
  // Keep the exiting draft mounted. Only a new opening gets a fresh selection.
  if (opening.scope !== scope) {
    setOpening({ scope, run: scope === null ? opening.run : opening.run + 1 });
  }
  const active = useRef<typeof opening | null>(null);
  useLayoutEffect(() => {
    active.current = opening;
    return () => {
      active.current = null;
    };
  }, [opening]);
  const isCurrentPicker = useCallback(() => {
    if (opening.scope !== null && active.current === opening) return true;
    roomScreenLog.info('Ignored stale room interaction callback');
    return false;
  }, [opening]);
  return { openingKey: opening.run, isCurrentPicker };
}
