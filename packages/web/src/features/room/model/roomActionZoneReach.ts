/**
 * How far the action zone reaches above the bottom of the viewport, in CSS pixels; 0 while the
 * zone is absent. The zone reports it; floating UI that must never cover the zone's keys (the
 * werewolf helper bubble) subscribes to it.
 */
let reach = 0;
const listeners = new Set<() => void>();

export function subscribeRoomActionZoneReach(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function getRoomActionZoneReach(): number {
  return reach;
}

/** Called by the zone with its rendered height, and with 0 when it leaves the screen. */
export function reportRoomActionZoneReach(next: number): void {
  const rounded = Math.ceil(next);
  if (rounded === reach) return;
  reach = rounded;
  for (const listener of listeners) listener();
}
