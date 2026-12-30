/**
 * The document as plain data: every block is already JSON except an image's
 * loader, which is identified by its `assetId`. Export cache scopes and the
 * cross-game contract compare documents through this one projection.
 */

import type { ReviewBlock, ReviewImageBlock, RoomReviewDocument, RoomReviewPage } from './types';

type SerializedBlock =
  Exclude<ReviewBlock, { readonly kind: 'image' }> | Omit<ReviewImageBlock, 'load'>;

interface SerializedPage extends Omit<RoomReviewPage, 'blocks'> {
  readonly blocks: readonly SerializedBlock[];
}

export interface SerializedReviewDocument extends Omit<RoomReviewDocument, 'pages'> {
  readonly pages: readonly SerializedPage[];
}

function serializeBlock(block: ReviewBlock): SerializedBlock {
  if (block.kind !== 'image') return block;
  return {
    kind: 'image',
    assetId: block.assetId,
    caption: block.caption,
    ...(block.relay && { relay: block.relay }),
    ...(block.credit && { credit: block.credit }),
    aspectRatio: block.aspectRatio,
  };
}

export function serializeReviewDocument(document: RoomReviewDocument): SerializedReviewDocument {
  return {
    ...document,
    pages: document.pages.map((page) => ({ ...page, blocks: page.blocks.map(serializeBlock) })),
  };
}
