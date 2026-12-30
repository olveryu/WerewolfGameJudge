/**
 * Report theme — the one visual language of every game's review page. Colors live in
 * review.css (tone → text / swatch / accent, total over `ReviewTone`); this module holds
 * the export size limit.
 */
import { SEGMENTED_CAPTURE_BAND_HEIGHT_PX } from '@/features/room/services/captureElementPng';

/**
 * Tallest output sheet in CSS pixels, independent of the reading pager.
 */
export const REVIEW_PAGE_MAX_HEIGHT = SEGMENTED_CAPTURE_BAND_HEIGHT_PX * 8;

/** POST /share/image limits the encoded string, not the decoded PNG bytes. */
export const REVIEW_UPLOAD_MAX_BASE64 = 4 * 1024 * 1024;
