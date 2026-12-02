/**
 * Static identity card in a dialog: faction badge, portrait (or faction-colored initial), name,
 * and the role description — one centered single-clause text, or structured fields with icons
 * and bullets.
 * Game-neutral: games hand in `RevealRoleData`. Reveal animations (P3) wrap this card.
 */
import './RoleCard.css';

import type { ReactNode } from 'react';

import { AppDialog } from '@/components/AppDialog';
import { Button } from '@/components/Button';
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
 * One single-clause field (or none) reads as a centered titled text. Two or more fields, or one
 * field holding several clauses, read as structured fields so every clause gets its bullet.
 */
export function RoleDescription({
  fields,
  fallbackText,
  title,
}: {
  readonly fields: readonly DescriptionField[];
  readonly fallbackText: string;
  readonly title: string;
}) {
  const filledFields = fields.filter((field) => field.content.length > 0);
  const [onlyField] = filledFields;
  const hasSeveralClauses = onlyField !== undefined && splitBullets(onlyField.content).length > 1;
  if (filledFields.length > 1 || hasSeveralClauses) {
    return <DescriptionFields fields={filledFields} />;
  }
  return (
    <div className="role-description-single">
      <h3 className="role-description-title">{title}</h3>
      <p className="role-description-text" data-testid={onlyField?.testID}>
        {onlyField?.content ?? fallbackText}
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
  const description = role.description;
  return (
    <div className="role-card" data-alignment={role.alignment}>
      {role.factionName !== undefined && role.factionName.length > 0 && (
        <span className="role-card-faction">{role.factionName}</span>
      )}
      <span className="role-card-portrait-slot">
        {role.portrait !== null ? (
          <RolePortrait
            image={role.portrait}
            size="card"
            loading="eager"
            testId={TESTIDS.roleBadge}
          />
        ) : (
          <span className="role-card-placeholder" data-testid={TESTIDS.roleBadge}>
            {role.placeholderText ?? role.name.charAt(0)}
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
        <RoleDescription
          fields={description === undefined || typeof description === 'string' ? [] : description}
          fallbackText={typeof description === 'string' ? description : '无技能描述'}
          title={descriptionTitle}
        />
      </div>
    </div>
  );
}

/**
 * The identity card of the view-identity flow (overlay class 5): controlled, its presence plays the
 * exit (`useRoleCardPresence`); the confirm button wears the faction color. A role introduction opened from a chip uses `RoleIntroSheet`.
 */
export function RoleCardDialog({
  open,
  onExitComplete,
  role,
  onClose,
  confirmText = '知道了',
  footer,
  testId = TESTIDS.roleCardModal,
  nameTestId = TESTIDS.roleCardName,
  descriptionTitle = '技能介绍',
  requireConfirmation = false,
  confirmLoading = false,
  confirmDisabled = false,
}: {
  readonly open: boolean;
  /** After the exit has played. */
  readonly onExitComplete: () => void;
  readonly role: RevealRoleData;
  readonly onClose: () => void;
  readonly confirmText?: string;
  /** Extra content under the card (variant switch, AI button), owned by the game. */
  readonly footer?: ReactNode;
  readonly testId?: string;
  readonly nameTestId?: string;
  /** Section title of a single-text description. */
  readonly descriptionTitle?: string;
  readonly requireConfirmation?: boolean;
  readonly confirmLoading?: boolean;
  readonly confirmDisabled?: boolean;
}) {
  return (
    <AppDialog.Root
      open={open}
      lazyMount
      unmountOnExit
      onExitComplete={onExitComplete}
      closeOnEscape={!requireConfirmation}
      closeOnInteractOutside={!requireConfirmation}
      onOpenChange={(details) => {
        if (!details.open && !requireConfirmation) onClose();
      }}
    >
      <AppDialog.Portal>
        <AppDialog.Backdrop tone="scrim" />
        <AppDialog.Positioner placement="center">
          <AppDialog.Content
            className="role-card-dialog"
            motion="pop"
            data-testid={testId}
            aria-label={role.name}
          >
            <div className="role-card-scroll">
              <RoleCardContent
                role={role}
                descriptionTitle={descriptionTitle}
                nameTestId={nameTestId}
              />
            </div>
            {footer}
            <Button
              tone={role.alignment}
              fullWidth
              onClick={onClose}
              loading={confirmLoading}
              disabled={confirmDisabled}
              data-testid={TESTIDS.roleCardConfirmButton}
            >
              {confirmText}
            </Button>
          </AppDialog.Content>
        </AppDialog.Positioner>
      </AppDialog.Portal>
    </AppDialog.Root>
  );
}
