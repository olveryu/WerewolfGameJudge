/** Document structure rules, the JSON projection, and the shared entry builders. */

import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';

import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { reviewSlot } from '@/features/room/model/roomLookupSlot';
import { TESTIDS } from '@/testids';
import { InvariantError } from '@/utils/invariantError';

import { assertReviewDocument } from '../assertReviewDocument';
import { buildRequiredReviewButton, buildReviewBottomButton } from '../roomReviewActions';
import { serializeReviewDocument } from '../serializeReviewDocument';
import { reviewImageFilename } from '../useRoomReviewExport';
import { imageBlock, page, reviewDocument, twoPageDocument } from './reviewFixtures';

describe('assertReviewDocument', () => {
  it('accepts single-page and labelled multi-page documents', () => {
    expect(() => assertReviewDocument(reviewDocument())).not.toThrow();
    expect(() => assertReviewDocument(twoPageDocument())).not.toThrow();
  });

  it.each([
    ['no pages', reviewDocument({ pages: [] }), 'has no pages'],
    [
      'an empty page',
      reviewDocument({ pages: [page('only', null, [])] }),
      'page only has no blocks',
    ],
    [
      'a repeated page key',
      reviewDocument({
        pages: [
          page('same', '第 1 篇', [{ kind: 'divider' }]),
          page('same', '第 2 篇', [{ kind: 'divider' }]),
        ],
      }),
      'repeats page key same',
    ],
    [
      'an unlabelled page of a multi-page document',
      reviewDocument({
        pages: [
          page('a', '第 1 篇', [{ kind: 'divider' }]),
          page('b', null, [{ kind: 'divider' }]),
        ],
      }),
      'page b must carry a label',
    ],
    [
      'a labelled single page',
      reviewDocument({ pages: [page('only', '第 1 篇', [{ kind: 'divider' }])] }),
      'page only must carry a label',
    ],
  ])('rejects %s', (_name, document, message) => {
    expect(() => assertReviewDocument(document)).toThrow(message);
  });
});

describe('serializeReviewDocument', () => {
  it('replaces image loaders with their asset ids so the document is canonical JSON', () => {
    const document = reviewDocument({
      pages: [page('only', null, [imageBlock('turn-1'), { kind: 'divider' }])],
    });
    expect(() => canonicalJson(document)).toThrow();
    const serialized = serializeReviewDocument(document);
    expect(serialized.pages[0]?.blocks).toEqual([
      { kind: 'image', assetId: 'turn-1', caption: '画作 turn-1', aspectRatio: 4 / 3 },
      { kind: 'divider' },
    ]);
    expect(canonicalJson(serialized)).toBe(canonicalJson(serializeReviewDocument(document)));
  });

  it('distinguishes documents by content, not by loader identity', () => {
    const first = reviewDocument({ pages: [page('only', null, [imageBlock('a')])] });
    const second = reviewDocument({ pages: [page('only', null, [imageBlock('a')])] });
    const third = reviewDocument({ pages: [page('only', null, [imageBlock('b')])] });
    expect(canonicalJson(serializeReviewDocument(first))).toBe(
      canonicalJson(serializeReviewDocument(second)),
    );
    expect(canonicalJson(serializeReviewDocument(first))).not.toBe(
      canonicalJson(serializeReviewDocument(third)),
    );
  });
});

describe('reviewImageFilename', () => {
  it('names a single page by the stem and each page of a longer document by position', () => {
    expect(reviewImageFilename(reviewDocument(), 0)).toBe('room-1234-1.png');
    expect(reviewImageFilename(twoPageDocument(), 1)).toBe('room-1234-1-p2.png');
  });
  it('keeps single works in reading order beyond nine pages', () => {
    const document = twoPageDocument({
      pages: Array.from({ length: 6 }, () => twoPageDocument().pages).flat(),
    });
    const names = document.pages.map((_, index) => reviewImageFilename(document, index));
    expect(names).toEqual(names.toSorted());
    expect(new Set(names).size).toBe(12);
  });
});

describe('review entry builders', () => {
  it('builds the one review entry: a lookup in the review slot, addressed to anyone', () => {
    const onPress = vi.fn();
    expect(buildReviewBottomButton({ isEnabled: true, onPress })).toEqual({
      key: HOST_ACTION_KEYS.review,
      label: '本局复盘',
      audience: 'anyone',
      icon: 'document-text-outline',
      category: 'resource',
      standing: 'available',
      slot: reviewSlot('本局复盘'),
      testID: TESTIDS.roomReviewOpenButton,
      opensDialog: true,
      press: { kind: 'open', onPress },
    });
    expect(
      buildReviewBottomButton({ isEnabled: false, disabledReason: '房主尚未向你开放复盘' }),
    ).toMatchObject({
      press: { kind: 'blocked', reason: '房主尚未向你开放复盘' },
    });
  });

  it('builds a required review key and fails fast, naming game and phase, without an entry', () => {
    const entry = { isEnabled: true as const, onPress: vi.fn() };
    const scope = { gameType: 'decrypto', phase: 'ended' } as const;
    expect(buildRequiredReviewButton(entry, scope)).toEqual(buildReviewBottomButton(entry));
    const missing = (() => {
      try {
        buildRequiredReviewButton(null, scope);
      } catch (error) {
        return error;
      }
      throw new Error('a missing review entry did not throw');
    })();
    expect(missing).toBeInstanceOf(InvariantError);
    expect(missing).toMatchObject({
      message: 'Review entry missing in a phase that shows the review',
      context: { game: 'decrypto', phase: 'ended', step: null, rule: 'review-entry-required' },
    });
  });
});
