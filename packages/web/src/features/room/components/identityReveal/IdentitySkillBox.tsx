/**
 * The identity reveal's skill box: the same fixed height for every role and game, so the card,
 * the left column and the confirm key never move. Sections are `DescriptionField`s, one per
 * heading; the first is always the main section, the rest are small grey details. Content longer than the box scrolls inside it; the bottom fade and the
 * 「下滑看全部」 hint are scroll-driven CSS (IdentitySkillBox.css), no scroll listener. On a first
 * reveal the dialog sets `playsEntrance` once its art is decoded, and the sections slide in on the
 * reveal's timeline; on review and under reduced motion they are simply there.
 */
import './IdentitySkillBox.css';

import { BLOCK_SCROLLER_CLASS } from '@/components/blockScroller';
import { PlacedHeading } from '@/components/SectionHeading';
import IonTrophy from '~icons/ion/trophy';

import type { DescriptionField } from '../../model/DescriptionField';

/** One section's items: the copy writes them as one string separated by 「；」. */
export function splitSkillItems(content: string): readonly string[] {
  return content.split('；');
}

function SkillHeading({ field }: { readonly field: DescriptionField }) {
  switch (field.tone) {
    case 'warning':
      return (
        <PlacedHeading className="identity-skill-heading">
          <span className="identity-skill-badge">{field.label}</span>
        </PlacedHeading>
      );
    case 'success':
      return (
        <PlacedHeading className="identity-skill-heading">
          <IonTrophy className="identity-skill-trophy" aria-hidden />
          {field.label}
        </PlacedHeading>
      );
    case 'default':
    case undefined:
      return (
        <PlacedHeading className="identity-skill-heading">
          <span className="identity-skill-bar" aria-hidden />
          {field.label}
        </PlacedHeading>
      );
  }
}

export function IdentitySkillBox({
  fields,
  playsEntrance,
}: {
  readonly fields: readonly DescriptionField[];
  readonly playsEntrance: boolean;
}) {
  if (fields.length === 0) {
    throw new Error('[FAIL-FAST] IdentitySkillBox: an identity shows at least one section');
  }
  const labels = fields.map((field) => field.label);
  if (new Set(labels).size !== labels.length) {
    // A section is named by its heading (and keyed by it below); two equal headings on one card
    // are broken copy, not something to render.
    throw new Error(
      `[FAIL-FAST] IdentitySkillBox: section headings must be distinct (got ${labels.join(', ')})`,
    );
  }
  return (
    <div className="identity-skill-box" data-entrance={playsEntrance ? 'play' : 'still'}>
      <div
        className={`identity-skill-scroll ${BLOCK_SCROLLER_CLASS}`}
        // eslint-disable-next-line no-restricted-syntax -- a focusable scroll container needs a name, and region carries it
        role="region"
        aria-label="角色说明"
        tabIndex={0}
      >
        {fields.map((field, index) => (
          <div
            key={field.label}
            className="identity-skill-section"
            data-rank={index === 0 ? 'main' : 'detail'}
            style={{ '--identity-reveal-section-order': index }}
            data-testid={field.testID}
          >
            <SkillHeading field={field} />
            <ul className="identity-skill-items" data-testid={field.contentTestID}>
              {/* Items are a stateless split of one string, never reordered: the position is the key. */}
              {splitSkillItems(field.content).map((item, itemIndex) => (
                <li key={itemIndex}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="identity-skill-hint" aria-hidden="true">
        <span className="identity-skill-hint-label">下滑看全部</span>
      </div>
    </div>
  );
}
