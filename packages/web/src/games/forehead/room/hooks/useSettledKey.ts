import { useEffect, useState } from 'react';

/**
 * Whether what `key` names has been on screen for `delayMs`. Something new can appear under a
 * finger that is already pressing; until this holds, a press was not meant for it. `null`: nothing
 * is on screen; the same key coming back counts from the start.
 */
export function useSettledKey(key: string | null, delayMs: number): boolean {
  const [settledKey, setSettledKey] = useState<string | null>(null);
  useEffect(() => {
    if (key === null) return undefined;
    const timer = setTimeout(() => setSettledKey(key), delayMs);
    return () => {
      clearTimeout(timer);
      setSettledKey(null);
    };
  }, [key, delayMs]);
  return key !== null && settledKey === key;
}
