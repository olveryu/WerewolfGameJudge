/**
 * The identity reveal's skill box: the same fixed height for every role and game, so the card,
 * the left column and the confirm key never move. Sections come from the shared field table
 * (`model/roleDescriptionFields.ts`); the first is always the main section, the rest are small
 * grey details. Content longer than the box scrolls inside it; the bottom fade and the
 * 「下滑看全部」 hint are scroll-driven CSS (IdentitySkillBox.css), no scroll listener. On a first
 * reveal the dialog sets `playsEntrance` once its art is decoded, and the sections slide in on the
 * reveal's timeline; on review and under reduced motion they are simply there.
 */
import './IdentitySkillBox.css';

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
        <h2 className="identity-skill-heading" data-mark="warning">
          <span className="identity-skill-badge">{field.label}</span>
        </h2>
      );
    case 'success':
      return (
        <h2 className="identity-skill-heading" data-mark="success">
          <IonTrophy className="identity-skill-trophy" aria-hidden />
          {field.label}
        </h2>
      );
    case 'default':
    case undefined:
      return <h2 className="identity-skill-heading">{field.label}</h2>;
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
  return (
    <div className="identity-skill-box" data-entrance={playsEntrance ? 'play' : 'still'}>
      <div className="identity-skill-scroll" role="region" aria-label="角色说明" tabIndex={0}>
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
              {splitSkillItems(field.content).map((item) => (
                <li key={item}>{item}</li>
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
