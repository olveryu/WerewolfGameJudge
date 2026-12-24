import './ConfigLineup.css';

import { type ReactNode, useState } from 'react';

import { Pressable } from '@/components/Pressable';
import { RolePortrait } from '@/components/RolePortrait';
import { PlacedHeading } from '@/components/SectionHeading';
import { useOverlayContent } from '@/components/useOverlayContent';
import {
  NO_INTRO_ACTIONS,
  type PortraitIntroContent,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';

/** A public configuration preview, never a list of dealt identities. */
export function ConfigLineup({
  title,
  roles,
  children,
}: {
  readonly title: string;
  readonly roles: readonly {
    readonly intro: PortraitIntroContent;
    readonly count?: number;
  }[];
  readonly children?: ReactNode;
}) {
  const [selected, setSelected] = useState<PortraitIntroContent | null>(null);
  const preview = useOverlayContent(selected);
  return (
    <section className="config-lineup">
      <PlacedHeading className="config-lineup-title ink-underline">{title}</PlacedHeading>
      {children}
      <span className="config-lineup-tip">点角色卡查看技能</span>
      <ul className="config-lineup-roles">
        {roles.map(({ intro, count }, index) => (
          <li key={`${intro.face.portrait.roleId}-${index}`}>
            <Pressable fill aria-haspopup="dialog" onClick={() => setSelected(intro)}>
              <span className="config-lineup-role">
                <RolePortrait image={intro.face.portrait} size="lg" loading="lazy" />
                <span>{intro.role.name}</span>
                {count !== undefined && <span className="config-lineup-count">{count} 人</span>}
              </span>
            </Pressable>
          </li>
        ))}
      </ul>
      {preview.content !== null && (
        <RoleIntroDialog
          open={preview.open}
          onExitComplete={preview.onExitComplete}
          intro={preview.content}
          gameType={preview.content.face.portrait.gameType}
          actions={NO_INTRO_ACTIONS}
          testIds={ROLE_INTRO_TEST_IDS}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}
