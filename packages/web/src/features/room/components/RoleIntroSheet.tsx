/**
 * RoleIntroSheet — the one role introduction (overlay class 3, docs/DESIGN.md「浮层」): a role
 * chip, board row or encyclopedia entry opens the role's card in a look sheet. The game hands in
 * its own actions (AI pill, variant bar, add to / remove from the board) as `footer`; the sheet's
 * corner key, backdrop and swipe are its one way out. The identity card of the view-identity
 * flow stays `RoleCardDialog`.
 */
import './RoleCard.css';
import './RoleIntroSheet.css';

import type { ReactNode } from 'react';

import { InfoSheet } from '@/components/InfoSheet';
import type { RevealRoleData } from '@/features/room/model/RevealRoleData';
import { TESTIDS } from '@/testids';

import { RoleCardContent } from './RoleCard';

/** Mounted means open. */
export function RoleIntroSheet({
  role,
  onClose,
  footer,
  subtitle,
  tags,
  testId = TESTIDS.roleCardModal,
  nameTestId = TESTIDS.roleCardName,
  descriptionTitle = '技能介绍',
}: {
  readonly role: RevealRoleData;
  readonly onClose: () => void;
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
      title={role.name}
      onClose={onClose}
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
