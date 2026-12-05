/**
 * The role card's content: faction badge, portrait (or faction-colored initial), name, and the
 * role description — one centered single-clause field, or structured fields with icons and bullets.
 * Game-neutral: games hand in `RevealRoleData`. Drawn inside the role introduction
 * (`RoleIntroSheet`); a player's own identity is the identity reveal (`identityReveal/`).
 */
import './RoleCard.css';

import type { ReactNode } from 'react';

import { IonIcon } from '@/components/icons/IonIcon';
import { RolePortrait } from '@/components/RolePortrait';
import type { DescriptionField, RevealRoleData } from '@/features/room/model/RevealRoleData';
import { TESTIDS } from '@/testids';

/** Chinese-semicolon separated text reads as bullets. */
function splitBullets(text: string): readonly string[] {
  return text.split('；').filter((part) => part.length > 0);
}

/** Structured description fields; the accent follows the surrounding `--faction-color`. */
function DescriptionFields({ fields }: { readonly fields: readonly DescriptionField[] }) {
  return (
    <div className="role-card-fields">
      {fields.map((field) => {
        const bullets = splitBullets(field.content);
        return (
          <section
            key={field.label}
            className="role-card-field"
            data-tone={field.tone ?? 'default'}
            data-testid={field.testID}
          >
            <h3 className="role-card-field-label">
              <IonIcon name={field.icon ?? 'information-circle-outline'} />
              {field.label}
            </h3>
            <div data-testid={field.contentTestID}>
              {bullets.length > 1 ? (
                <ul className="role-card-field-bullets">
                  {bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              ) : (
                <p className="role-card-field-text">{field.content}</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/**
 * One single-clause field reads as a centered titled text. Two or more fields, or one field
 * holding several clauses, read as structured fields so every clause gets its bullet. A role
 * always has at least one filled field; none is a broken adapter.
 */
export function RoleDescription({
  fields,
  title,
  roleId,
}: {
  readonly fields: readonly DescriptionField[];
  readonly title: string;
  /** Names the broken role in the fail-fast error. */
  readonly roleId: string;
}) {
  const filledFields = fields.filter((field) => field.content.length > 0);
  const [onlyField] = filledFields;
  if (onlyField === undefined) {
    throw new Error(`[FAIL-FAST] role ${roleId} description "${title}" has no filled field`);
  }
  if (filledFields.length > 1 || splitBullets(onlyField.content).length > 1) {
    return <DescriptionFields fields={filledFields} />;
  }
  return (
    <div className="role-description-single">
      <h3 className="role-description-title">{title}</h3>
      <p className="role-description-text" data-testid={onlyField.testID}>
        {onlyField.content}
      </p>
    </div>
  );
}

/** The card face: faction band, portrait, name and the skill text. */
export function RoleCardContent({
  role,
  nameTestId,
  descriptionTitle,
  subtitle,
  tags,
}: {
  readonly role: RevealRoleData;
  readonly nameTestId: string;
  readonly descriptionTitle: string;
  /** A line under the name (the encyclopedia's English name). */
  readonly subtitle?: string;
  /** Chips between the name and the skill text (the encyclopedia's ability tags). */
  readonly tags?: ReactNode;
}) {
  return (
    <div className="role-card" data-alignment={role.alignment}>
      {role.factionName !== undefined && role.factionName.length > 0 && (
        <span className="role-card-faction">{role.factionName}</span>
      )}
      <span className="role-card-portrait-slot">
        {role.portrait !== null ? (
          <RolePortrait image={role.portrait} size="card" testId={TESTIDS.roleBadge} />
        ) : (
          <span className="role-card-placeholder" data-testid={TESTIDS.roleBadge}>
            {role.name.charAt(0)}
          </span>
        )}
      </span>
      <h2 className="role-card-name" data-testid={nameTestId}>
        {role.name}
      </h2>
      {subtitle !== undefined && subtitle.length > 0 && (
        <p className="role-card-subtitle">{subtitle}</p>
      )}
      {tags}
      <hr className="role-card-divider" />
      <div className="role-card-description">
        <RoleDescription fields={role.description} title={descriptionTitle} roleId={role.id} />
      </div>
    </div>
  );
}
