/** Bind the coordinator to a mounted collection, not to individual snapshot renders. */
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import {
  type RelayCollection,
  relayCollectionKey,
  type RelayCollectionState,
  type RelayCollectionStatus,
  startRelayCollection,
} from '@/features/room/model/relayCollection';
import type { RoomLink } from '@/platform/realtime/types';

export function useRelayCollection<S extends RelayCollectionState>(
  state: S,
  userId: string,
  session: Pick<RoomLink<S, object>, 'getSnapshot' | 'subscribe'>,
  collection: RelayCollection<S>,
) {
  const key = relayCollectionKey(state);
  const [record, setRecord] = useState<{ key: string; status: RelayCollectionStatus }>();
  const active = useRef<ReturnType<typeof startRelayCollection> | null>(null);
  const start = useEffectEvent((collectionKey: string) => {
    const initial = session.getSnapshot();
    if (
      initial.phase !== 'ready' ||
      initial.identity.userId !== userId ||
      relayCollectionKey(initial.room.state) !== collectionKey
    )
      return null;
    return startRelayCollection(session, initial, collection, (status) => {
      setRecord({ key: collectionKey, status });
    });
  });
  useEffect(() => {
    if (key === null) return;
    active.current = start(key);
    return () => {
      active.current?.dispose();
      active.current = null;
    };
  }, [key, session, userId]);
  const status: RelayCollectionStatus = record?.key === key ? record.status : 'idle';
  return { status, retry: () => active.current?.retry() };
}
