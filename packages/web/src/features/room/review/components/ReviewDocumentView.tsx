/**
 * One review page. The in-room dialog and the exported image render this
 * same content. The export uses the paginator's print scale and adds
 * the share title, page position, border and rounded corners.
 */
import './review.css';

import { GalleryAlbumHeading } from '../../components/GalleryAlbumHeading';
import type { RoomReviewDocument } from '../types';
import { ReviewBlockView } from './ReviewBlockView';

export type ReviewDocumentViewProps = {
  readonly document: RoomReviewDocument;
  readonly pageIndex: number;
} & (
  | { readonly mode: 'screen' }
  | {
      readonly mode: 'export';
      /** `formatReviewShareTitle` of the room, printed in the image masthead. */
      readonly shareTitle: string;
    }
);

export function ReviewDocumentView(props: ReviewDocumentViewProps) {
  const { document, pageIndex } = props;
  const page = document.pages[pageIndex];
  if (page === undefined) {
    throw new Error(`[FAIL-FAST] Review ${document.fileStem} has no page ${pageIndex}`);
  }
  const isExport = props.mode === 'export';
  const journalHero = document.presentation === 'journal' && page.blocks[0]?.kind === 'hero';
  return (
    <article
      className="review-page"
      data-mode={props.mode}
      data-relay={page.relay?.key}
      data-presentation={document.presentation}
      data-night-report={document.nightReport ? true : undefined}
    >
      <div className="review-chrome">
        {document.presentation !== 'journal' && <div className="review-accent-bar" />}
        <div className="review-masthead">
          {document.nightReport ? (
            <div className="review-night-masthead">
              <strong>{document.kicker}</strong>
              <span>{document.nightReport.room}</span>
            </div>
          ) : (
            !journalHero && <p className="review-kicker">{document.kicker}</p>
          )}
          {props.mode === 'export' && !document.nightReport && (
            <p className="review-masthead-title">{props.shareTitle}</p>
          )}
        </div>
        {isExport && !page.relay && page.label !== null && (
          <p className="review-page-label">
            {`${page.label} · ${pageIndex + 1}/${document.pages.length}`}
          </p>
        )}
      </div>
      <div className="review-body">
        {page.relay && (
          <GalleryAlbumHeading
            gameType={page.relay.gameType}
            eyebrow={
              page.continuation
                ? `${page.relay.eyebrow}（${page.continuation.part}/${page.continuation.total}）`
                : page.relay.eyebrow
            }
            title={page.relay.title}
          />
        )}
        {page.blocks.map((block, index) => (
          <ReviewBlockView
            key={index}
            block={block}
            blockId={`${page.key}/${index}`}
            illustrated={document.presentation === 'journal'}
            kicker={
              journalHero && index === 0 ? (document.nightReport?.table ?? document.kicker) : null
            }
          />
        ))}
        {document.footer && <p className="review-footer">{document.footer}</p>}
      </div>
    </article>
  );
}
