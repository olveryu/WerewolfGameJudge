/**
 * The identity reveal's skill box grows with short descriptions up to its scroll limit.
 * Sections are `DescriptionField`s, one per
 * heading; the first is always the main section, the rest are small grey details. Content longer than the box scrolls inside it; the bottom fade and the
 * 「下滑看全部」 hint are scroll-driven CSS (IdentitySkillBox.css), no scroll listener. On a first
 * reveal the dialog sets `playsEntrance` once its art is decoded, and the sections slide in on the
 * reveal's timeline; on review and under reduced motion they are simply there.
 */
import './IdentitySkillBox.css';

import { ActionArt } from '@/components/ActionArt';
import { BLOCK_SCROLLER_CLASS } from '@/components/blockScroller';
import { PlacedHeading } from '@/components/SectionHeading';

import type { DescriptionField } from '../../model/DescriptionField';

/** Preserve explicit items; authored skill copy uses 「；」 between clauses. */
export function splitSkillItems(content: DescriptionField['content']): readonly string[] {
  return typeof content === 'string' ? content.split('；') : content;
}

function SkillHeading({ field }: { readonly field: DescriptionField }) {
  const drawing =
    field.drawing ??
    (field.tone === 'warning' ? 'lock' : field.tone === 'success' ? 'seal' : 'book');
  const art = <ActionArt name={drawing} />;
  switch (field.tone) {
    case 'warning':
      return (
        <PlacedHeading className="identity-skill-heading">
          {art}
          <span className="identity-skill-badge ink-circle">{field.label}</span>
        </PlacedHeading>
      );
    case 'success':
      return (
        <PlacedHeading className="identity-skill-heading">
          {art}
          <span className="ink-focus">{field.label}</span>
        </PlacedHeading>
      );
    case 'default':
    case undefined:
      return (
        <PlacedHeading className="identity-skill-heading">
          {art}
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
