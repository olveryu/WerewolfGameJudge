/**
 * RoleIntroSheet — the one role introduction (overlay class 3, docs/DESIGN.md「浮层」): a role
 * chip, board row or encyclopedia entry opens the role's card in a look sheet. The game hands in
 * its own actions (AI pill, variant bar, add to / remove from the board) as `footer`; the sheet's
 * corner key, backdrop and Escape are its way out. The identity card of the view-identity
 * flow stays `RoleCardDialog`.
 */
import './RoleCard.css';
import './RoleIntroSheet.css';

import type { ReactNode } from 'react';

import { InfoSheet } from '@/components/InfoSheet';
import type { RevealRoleData } from '@/features/room/model/RevealRoleData';
import { TESTIDS } from '@/testids';

import { RoleCardContent } from './RoleCard';

/** Controlled by the caller's `open`; a caller whose role clears on close holds it with `useOverlayContent`. */
export function RoleIntroSheet({
  open,
  role,
  onClose,
  onExitComplete,
  footer,
  subtitle,
  tags,
  testId = TESTIDS.roleCardModal,
  nameTestId = TESTIDS.roleCardName,
  descriptionTitle = '技能介绍',
}: {
  readonly open: boolean;
  readonly role: RevealRoleData;
  readonly onClose: () => void;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  /** Game-owned content under the card (AI pill, variant bar, board action). */
  readonly footer?: ReactNode;
  /** Encyclopedia slot: a line under the name. */
  readonly subtitle?: string;
  /** Encyclopedia slot: ability tag chips under the name. */
  readonly tags?: ReactNode;
  readonly testId?: string;
  readonly nameTestId?: string;
  /** Section title of a single-text description. */
  readonly descriptionTitle?: string;
}) {
  return (
    <InfoSheet
      open={open}
      title={role.name}
      onClose={onClose}
      onExitComplete={onExitComplete}
      cornerCloseLabel={`关闭${role.name}介绍`}
      testId={testId}
    >
      <div className="role-intro">
        <div className="role-intro-stack" data-alignment={role.alignment}>
          <div className="role-card-scroll">
            <RoleCardContent
              role={role}
              nameTestId={nameTestId}
              descriptionTitle={descriptionTitle}
              subtitle={subtitle}
              tags={tags}
            />
          </div>
          {footer}
        </div>
      </div>
    </InfoSheet>
  );
}
