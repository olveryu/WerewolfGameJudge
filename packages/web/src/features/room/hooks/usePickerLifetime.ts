import { useLayoutEffect, useRef, useState } from 'react';

import { roomScreenLog } from '@/utils/logger';

/** An exit animation may keep a confirm key alive after its picker has closed. */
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
  function isCurrentPicker() {
    if (opening.scope !== null && active.current === opening) return true;
    roomScreenLog.info('Ignored stale player picker callback', { scope });
    return false;
  }
  return { openingKey: opening.run, isCurrentPicker };
}
