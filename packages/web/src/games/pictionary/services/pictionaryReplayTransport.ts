/** Bounded replay upload and cached gallery assets; PNG remains the permanent presentation path. */

import { queryOptions } from '@tanstack/react-query';

import { drawingReplayTransport } from '@/features/drawing/services/drawingArchive';
import { roomScreenLog } from '@/utils/logger';

import { pictionaryMediaTransport } from './pictionaryMediaTransport';

/** Query cache shares prefetch with the active drawing and avoids storing strokes in room state. */
export function pictionaryReplayOptions(roomCode: string, entryId: string, scope: string) {
  return queryOptions({
    queryKey: ['pictionary', scope, 'replay', roomCode, entryId] as const,
    queryFn: async ({ signal }) => {
      try {
        return await drawingReplayTransport.read('pictionary', roomCode, entryId, signal);
      } catch (error: unknown) {
        if (!signal.aborted)
          roomScreenLog.warn('Pictionary replay unavailable; displaying PNG', { entryId }, error);
        throw error;
      }
    },
    staleTime: 60_000,
    gcTime: 120_000,
    retry: false,
  });
}

/** Prefetch the next PNG without changing the existing image component's retry behavior. */
export function pictionaryGalleryImageOptions(roomCode: string, entryId: string, scope: string) {
  return queryOptions({
    queryKey: ['pictionary', scope, 'gallery-image', roomCode, entryId] as const,
    queryFn: async ({ signal }) => {
      try {
        return await pictionaryMediaTransport.readDrawingDataUri(roomCode, entryId, null, signal);
      } catch (error: unknown) {
        if (!signal.aborted)
          roomScreenLog.warn('Pictionary gallery PNG prefetch failed', { entryId }, error);
        throw error;
      }
    },
    staleTime: 60_000,
    gcTime: 120_000,
    retry: false,
  });
}
